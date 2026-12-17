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

NAPI_MODULE_INIT() {
  napi_value perform;
  if (napi_create_function(env, "perform", NAPI_AUTO_LENGTH, Perform, NULL, &perform) != napi_ok) {
    return NULL;
  }
  napi_set_named_property(env, exports, "perform", perform);
  return exports;
}
