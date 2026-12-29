// Langue du clavier actif sous Windows (PLU-144) : FRA donne « fr-FR », ENG
// « en-US ». Le correcteur de Plume la suit (src/main/spelling.ts).
//
// Electron n'a pas d'API pour ça : il signale au mieux que le clavier a changé
// (hookWindowMessage), pas lequel est actif au démarrage ni au retour d'un
// autre logiciel. Ce module n'utilise que Node-API, comme celui de Windows
// Hello : compilé une fois (scripts/build-keyboard-language.mjs), il se charge
// dans n'importe quel Electron.

#include <windows.h>
// Après windows.h.
#include <delayimp.h>
#include <node_api.h>

// Node-API est dans l'exécutable en cours, pas dans node.exe (voir
// native/user-verification/windows.cpp).
static FARPROC WINAPI UseRunningExecutable(unsigned notification, PDelayLoadInfo info) {
  if (notification != dliNotePreLoadLibrary || _stricmp(info->szDll, "node.exe") != 0) {
    return nullptr;
  }
  return reinterpret_cast<FARPROC>(GetModuleHandleW(nullptr));
}
extern "C" const PfnDliHook __pfnDliNotifyHook2 = UseRunningExecutable;

// keyboardLanguage() : langue du clavier du fil en cours, celui des fenêtres de
// Plume ; null si elle n'a pas de nom. Les 16 bits bas donnent la langue, les
// autres la disposition des touches : un clavier « ENG » peut être en AZERTY.
static napi_value KeyboardLanguage(napi_env env, napi_callback_info) {
  const LANGID language = LOWORD(GetKeyboardLayout(0));
  wchar_t name[LOCALE_NAME_MAX_LENGTH];
  napi_value answer = nullptr;
  if (LCIDToLocaleName(MAKELCID(language, SORT_DEFAULT), name, LOCALE_NAME_MAX_LENGTH, 0) > 0) {
    napi_create_string_utf16(env, reinterpret_cast<const char16_t*>(name), NAPI_AUTO_LENGTH,
                             &answer);
  } else {
    napi_get_null(env, &answer);
  }
  return answer;
}

NAPI_MODULE_INIT() {
  napi_value keyboardLanguage;
  if (napi_create_function(env, "keyboardLanguage", NAPI_AUTO_LENGTH, KeyboardLanguage, nullptr,
                           &keyboardLanguage) != napi_ok) {
    return nullptr;
  }
  napi_set_named_property(env, exports, "keyboardLanguage", keyboardLanguage);
  return exports;
}
