// Retour haptique du pavé tactile sous macOS (PLU-100) : le petit « clic »
// qu'on sent sous le doigt quand un onglet glissé change de place.
//
// Electron n'a pas d'API pour ça : ce module natif, chargé par le main
// (src/main/haptics.ts), appelle directement NSHapticFeedbackManager
// d'AppKit. Il n'utilise que Node-API (node_api.h), l'interface stable de
// Node : compilé une fois, il se charge dans n'importe quelle version
// d'Electron, sans recompilation. Compilé par scripts/build-haptics.mjs,
// pour les deux processeurs des Mac (arm64 et x86_64) dans un même fichier.
//
// Le retour ne se sent que sur un pavé tactile Force Touch, doigt posé, et
// macOS le coupe si « Retour haptique » est désactivé dans ses réglages.
//
// Il signale aussi quand les doigts se posent sur le pavé tactile pour
// défiler (PLU-101) : les événements wheel du DOM ne le disent pas, ni ne
// distinguent les doigts de l'inertie ; les NSEvent, si (phase).

#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>

// perform(pattern) : « alignment » (un élément s'aligne sur un repère),
// « levelChange » (on passe un cran) ; tout autre texte : « generic ».
// Le main vérifie le motif et la cadence avant d'appeler.
static napi_value Perform(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok) return NULL;

  char name[16] = "";
  size_t length = 0;
  if (argc > 0) napi_get_value_string_utf8(env, argv[0], name, sizeof(name), &length);

  NSHapticFeedbackPattern pattern = NSHapticFeedbackPatternGeneric;
  if (strcmp(name, "alignment") == 0) pattern = NSHapticFeedbackPatternAlignment;
  else if (strcmp(name, "levelChange") == 0) pattern = NSHapticFeedbackPatternLevelChange;

  // Le main d'Electron tourne sur le fil principal de l'application, celui
  // qu'exige AppKit.
  [[NSHapticFeedbackManager defaultPerformer] performFeedbackPattern:pattern
                                                     performanceTime:NSHapticFeedbackPerformanceTimeNow];
  return NULL;
}

// Fonction JavaScript à prévenir quand les doigts se posent, et l'écoute des
// événements de défilement de l'application (une seule, pour toute sa durée).
static napi_threadsafe_function scrollBegan = NULL;
static id scrollMonitor = nil;

static void CallScrollBegan(napi_env env, napi_value callback, void* context, void* data) {
  if (env == NULL || callback == NULL) return;
  napi_value undefined;
  napi_get_undefined(env, &undefined);
  napi_call_function(env, undefined, callback, 0, NULL, NULL);
}

// onScrollBegan(listener) : listener() à chaque fois que les doigts se posent
// sur le pavé tactile pour défiler (phase « may begin » ou « began »), dans
// une fenêtre de Plume. Ni la molette d'une souris, ni l'inertie (momentum
// phase) ne le déclenchent. Un seul abonnement : les appels suivants ne font rien.
static napi_value OnScrollBegan(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc < 1) return NULL;
  napi_valuetype type;
  if (napi_typeof(env, argv[0], &type) != napi_ok || type != napi_function) return NULL;
  if (scrollBegan != NULL) return NULL;

  napi_value name;
  napi_create_string_utf8(env, "plumeScrollBegan", NAPI_AUTO_LENGTH, &name);
  if (napi_create_threadsafe_function(env, argv[0], NULL, name, 0, 1, NULL, NULL, NULL,
                                      CallScrollBegan, &scrollBegan) != napi_ok) {
    scrollBegan = NULL;
    return NULL;
  }
  // L'écoute ne doit pas empêcher Plume de se fermer.
  napi_unref_threadsafe_function(env, scrollBegan);

  // Moniteur local : il voit les événements de l'application avant ses
  // fenêtres, et les leur rend tels quels. L'appel à JavaScript passe par la
  // file de Node (napi_call_threadsafe_function), jamais pendant l'événement.
  scrollMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel
                                                        handler:^NSEvent*(NSEvent* event) {
    if (event.phase & (NSEventPhaseMayBegin | NSEventPhaseBegan)) {
      napi_call_threadsafe_function(scrollBegan, NULL, napi_tsfn_nonblocking);
    }
    return event;
  }];
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_value perform;
  if (napi_create_function(env, "perform", NAPI_AUTO_LENGTH, Perform, NULL, &perform) != napi_ok) {
    return NULL;
  }
  napi_set_named_property(env, exports, "perform", perform);

  napi_value onScrollBegan;
  if (napi_create_function(env, "onScrollBegan", NAPI_AUTO_LENGTH, OnScrollBegan, NULL,
                           &onScrollBegan) == napi_ok) {
    napi_set_named_property(env, exports, "onScrollBegan", onScrollBegan);
  }
  return exports;
}
