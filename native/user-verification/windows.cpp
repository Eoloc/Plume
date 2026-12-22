// Windows Hello pour Plume (PLU-120) : demande le visage, l'empreinte ou le
// code PIN avant d'afficher, copier ou exporter un mot de passe enregistré.
//
// Electron n'a pas d'API pour ça sous Windows : ce module natif, chargé par
// le main (src/main/user-verification.ts), appelle UserConsentVerifier de
// Windows, avec WRL (livré avec le SDK de Windows ; C++/WinRT, plus récent, ne
// se compile pas avec toutes les versions du SDK). Côté Node, il n'utilise que
// Node-API (node_api.h), stable d'une version à l'autre : compilé une fois
// (scripts/build-user-verification.mjs), il se charge dans n'importe quel Electron.
//
// Les deux fonctions renvoient une promesse, tenue quand Windows répond : le
// processus principal n'est jamais bloqué, même fenêtre de Windows Hello
// ouverte. La réponse est un texte, interprété par
// src/shared/user-verification.ts ; « error 0x… » : Windows a refusé l'appel.

#include <windows.h>
// Après windows.h.
#include <delayimp.h>
#include <node_api.h>
#include <userconsentverifierinterop.h>
#include <windows.security.credentials.ui.h>
#include <wrl/client.h>
#include <wrl/event.h>
#include <wrl/wrappers/corewrappers.h>

#include <cstdio>
#include <memory>
#include <string>

using ABI::Windows::Foundation::GetActivationFactory;
using ABI::Windows::Foundation::IAsyncOperation;
using ABI::Windows::Foundation::IAsyncOperationCompletedHandler;
using ABI::Windows::Security::Credentials::UI::IUserConsentVerifierStatics;
using ABI::Windows::Security::Credentials::UI::UserConsentVerificationResult;
using ABI::Windows::Security::Credentials::UI::UserConsentVerifierAvailability;
using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
using Microsoft::WRL::FtmBase;
using Microsoft::WRL::Implements;
using Microsoft::WRL::RuntimeClassFlags;
using Microsoft::WRL::Wrappers::HStringReference;

// Les fonctions de Node-API sont dans l'exécutable qui charge le module :
// Plume.exe (ou electron.exe), pas node.exe. Le module est lié à node.exe en
// chargement différé (/DELAYLOAD), et on donne ici l'exécutable en cours à la place.
static FARPROC WINAPI UseRunningExecutable(unsigned notification, PDelayLoadInfo info) {
  if (notification != dliNotePreLoadLibrary || _stricmp(info->szDll, "node.exe") != 0) {
    return nullptr;
  }
  return reinterpret_cast<FARPROC>(GetModuleHandleW(nullptr));
}
extern "C" const PfnDliHook __pfnDliNotifyHook2 = UseRunningExecutable;

static std::string ErrorText(HRESULT code) {
  char text[24];
  snprintf(text, sizeof(text), "error 0x%08lX", static_cast<unsigned long>(code));
  return text;
}

static std::string TextOf(UserConsentVerifierAvailability availability) {
  switch (availability) {
    case UserConsentVerifierAvailability::UserConsentVerifierAvailability_Available: return "available";
    case UserConsentVerifierAvailability::UserConsentVerifierAvailability_DeviceNotPresent: return "deviceNotPresent";
    case UserConsentVerifierAvailability::UserConsentVerifierAvailability_NotConfiguredForUser: return "notConfiguredForUser";
    case UserConsentVerifierAvailability::UserConsentVerifierAvailability_DisabledByPolicy: return "disabledByPolicy";
    case UserConsentVerifierAvailability::UserConsentVerifierAvailability_DeviceBusy: return "deviceBusy";
  }
  return "unknown";
}

static std::string TextOf(UserConsentVerificationResult result) {
  switch (result) {
    case UserConsentVerificationResult::UserConsentVerificationResult_Verified: return "verified";
    case UserConsentVerificationResult::UserConsentVerificationResult_DeviceNotPresent: return "deviceNotPresent";
    case UserConsentVerificationResult::UserConsentVerificationResult_NotConfiguredForUser: return "notConfiguredForUser";
    case UserConsentVerificationResult::UserConsentVerificationResult_DisabledByPolicy: return "disabledByPolicy";
    case UserConsentVerificationResult::UserConsentVerificationResult_DeviceBusy: return "deviceBusy";
    case UserConsentVerificationResult::UserConsentVerificationResult_RetriesExhausted: return "retriesExhausted";
    case UserConsentVerificationResult::UserConsentVerificationResult_Canceled: return "canceled";
  }
  return "unknown";
}

// Promesse JavaScript tenue depuis n'importe quel fil : Windows répond sur le
// sien, la réponse repasse par la file de Node (threadsafe function).
struct Answer {
  napi_deferred deferred = nullptr;
  napi_threadsafe_function queue = nullptr;
};

static void ResolveAnswer(napi_env env, napi_value, void* context, void* data) {
  std::unique_ptr<std::string> text(static_cast<std::string*>(data));
  // Plume se ferme : plus personne n'attend la réponse.
  if (env == nullptr) return;
  napi_value value;
  if (napi_create_string_utf8(env, text->c_str(), text->size(), &value) != napi_ok) return;
  napi_resolve_deferred(env, static_cast<Answer*>(context)->deferred, value);
}

static void DeleteAnswer(napi_env, void* data, void*) { delete static_cast<Answer*>(data); }

// À appeler une seule fois par réponse.
static void Send(napi_threadsafe_function queue, std::string text) {
  auto data = std::make_unique<std::string>(std::move(text));
  if (napi_call_threadsafe_function(queue, data.get(), napi_tsfn_nonblocking) == napi_ok) {
    data.release();
  }
  napi_release_threadsafe_function(queue, napi_tsfn_release);
}

static napi_value CreateAnswer(napi_env env, napi_threadsafe_function* queue) {
  auto answer = std::make_unique<Answer>();
  napi_value promise;
  if (napi_create_promise(env, &answer->deferred, &promise) != napi_ok) return nullptr;
  napi_value name;
  napi_create_string_utf8(env, "plumeUserVerification", NAPI_AUTO_LENGTH, &name);
  Answer* context = answer.get();
  if (napi_create_threadsafe_function(env, nullptr, nullptr, name, 0, 1, context, DeleteAnswer,
                                      context, ResolveAnswer, &context->queue) != napi_ok) {
    return nullptr;
  }
  *queue = context->queue;
  answer.release();
  return promise;
}

// Service de Windows Hello, sous l'une de ses deux interfaces.
template <typename Interface>
static HRESULT GetVerifier(ComPtr<Interface>& verifier) {
  return GetActivationFactory(
      HStringReference(RuntimeClass_Windows_Security_Credentials_UI_UserConsentVerifier).Get(),
      verifier.GetAddressOf());
}

// Envoie la réponse de l'opération une fois terminée. FtmBase : Windows peut
// l'annoncer depuis n'importe quel fil, sans repasser par celui de Plume.
template <typename Result>
static HRESULT SendWhenDone(IAsyncOperation<Result>* operation, napi_threadsafe_function queue) {
  using Handler = IAsyncOperationCompletedHandler<Result>;
  using Agile = Implements<RuntimeClassFlags<Microsoft::WRL::ClassicCom>, Handler, FtmBase>;
  auto handler = Callback<Agile>([queue](IAsyncOperation<Result>* done, AsyncStatus status) {
    if (status == AsyncStatus::Canceled) {
      Send(queue, "canceled");
      return S_OK;
    }
    Result result;
    const HRESULT code = done->GetResults(&result);
    Send(queue, SUCCEEDED(code) ? TextOf(result) : ErrorText(code));
    return S_OK;
  });
  return handler ? operation->put_Completed(handler.Get()) : E_OUTOFMEMORY;
}

// checkAvailability() : Windows Hello est-il configuré ? N'ouvre rien.
static napi_value CheckAvailability(napi_env env, napi_callback_info) {
  napi_threadsafe_function queue;
  napi_value promise = CreateAnswer(env, &queue);
  if (promise == nullptr) return nullptr;
  ComPtr<IUserConsentVerifierStatics> verifier;
  ComPtr<IAsyncOperation<UserConsentVerifierAvailability>> operation;
  HRESULT code = GetVerifier(verifier);
  if (SUCCEEDED(code)) code = verifier->CheckAvailabilityAsync(&operation);
  if (SUCCEEDED(code)) code = SendWhenDone(operation.Get(), queue);
  if (FAILED(code)) Send(queue, ErrorText(code));
  return promise;
}

// requestVerification(handle, message) : ouvre Windows Hello au-dessus de la
// fenêtre (handle : window.getNativeWindowHandle()), avec le message.
// « unsupported » : ce Windows ne sait pas le faire pour une application de bureau.
static napi_value RequestVerification(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  void* handle = nullptr;
  size_t handleSize = 0;
  bool isBuffer = false;
  size_t length = 0;
  if (napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr) != napi_ok || argc < 2 ||
      napi_is_buffer(env, argv[0], &isBuffer) != napi_ok || !isBuffer ||
      napi_get_buffer_info(env, argv[0], &handle, &handleSize) != napi_ok ||
      handleSize != sizeof(HWND) ||
      napi_get_value_string_utf16(env, argv[1], nullptr, 0, &length) != napi_ok) {
    napi_throw_type_error(env, nullptr, "requestVerification(handle, message)");
    return nullptr;
  }
  const HWND window = *static_cast<HWND*>(handle);
  std::u16string message(length + 1, u'\0');
  napi_get_value_string_utf16(env, argv[1], message.data(), message.size(), &length);

  napi_threadsafe_function queue;
  napi_value promise = CreateAnswer(env, &queue);
  if (promise == nullptr) return nullptr;
  ComPtr<IUserConsentVerifierInterop> verifier;
  HRESULT code = GetVerifier(verifier);
  if (code == E_NOINTERFACE || code == REGDB_E_CLASSNOTREG) {
    Send(queue, "unsupported");
    return promise;
  }
  ComPtr<IAsyncOperation<UserConsentVerificationResult>> operation;
  if (SUCCEEDED(code)) {
    const HStringReference text(reinterpret_cast<const wchar_t*>(message.c_str()),
                                static_cast<unsigned int>(length));
    code = verifier->RequestVerificationForWindowAsync(window, text.Get(),
                                                       IID_PPV_ARGS(&operation));
  }
  if (SUCCEEDED(code)) code = SendWhenDone(operation.Get(), queue);
  if (FAILED(code)) Send(queue, ErrorText(code));
  return promise;
}

NAPI_MODULE_INIT() {
  const napi_property_descriptor functions[] = {
      {"checkAvailability", nullptr, CheckAvailability, nullptr, nullptr, nullptr, napi_enumerable,
       nullptr},
      {"requestVerification", nullptr, RequestVerification, nullptr, nullptr, nullptr,
       napi_enumerable, nullptr}};
  napi_define_properties(env, exports, 2, functions);
  return exports;
}
