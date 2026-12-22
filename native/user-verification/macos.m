// Touch ID ou mot de passe du Mac (PLU-120) : dit si la session peut être
// vérifiée avant d'afficher, copier ou exporter un mot de passe enregistré.
//
// La demande elle-même passe par Electron (systemPreferences.promptTouchID).
// Mais Electron ne dit pas pourquoi elle échoue (un message traduit, sans
// code), et canPromptTouchID ne regarde que Touch ID : ce module lui ajoute
// la seule réponse qui manque, « cette session n'a aucun mot de passe ».
// Sans elle, Plume confondrait une annulation et un Mac où rien n'est
// vérifiable. Même interface que le module de Windows (windows.cpp), sans
// requestVerification ; compilé par scripts/build-user-verification.mjs pour
// les deux processeurs des Mac, avec Node-API seulement.

#import <LocalAuthentication/LocalAuthentication.h>
#include <node_api.h>

// checkAvailability() : une promesse, « notConfiguredForUser » si la session
// n'a pas de mot de passe, « available » sinon. N'ouvre rien. Toute autre
// raison (Touch ID bloqué après trop d'essais…) reste « available » : c'est à
// la demande de réussir ou d'échouer.
static napi_value CheckAvailability(napi_env env, napi_callback_info info) {
  const char* answer = "available";
  @autoreleasepool {
    LAContext* context = [[LAContext alloc] init];
    NSError* error = nil;
    if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:&error] &&
        [error.domain isEqualToString:LAErrorDomain] && error.code == LAErrorPasscodeNotSet) {
      answer = "notConfiguredForUser";
    }
  }
  napi_deferred deferred;
  napi_value promise;
  napi_value text;
  if (napi_create_promise(env, &deferred, &promise) != napi_ok) return NULL;
  napi_create_string_utf8(env, answer, NAPI_AUTO_LENGTH, &text);
  napi_resolve_deferred(env, deferred, text);
  return promise;
}

NAPI_MODULE_INIT() {
  napi_value checkAvailability;
  if (napi_create_function(env, "checkAvailability", NAPI_AUTO_LENGTH, CheckAvailability, NULL,
                           &checkAvailability) != napi_ok) {
    return NULL;
  }
  napi_set_named_property(env, exports, "checkAvailability", checkAvailability);
  return exports;
}
