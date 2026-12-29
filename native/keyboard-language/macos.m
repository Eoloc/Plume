// Langue du clavier actif sous macOS, et langue du correcteur (PLU-144).
//
// Chromium se sert du correcteur de macOS, qui devine seul la langue du texte ;
// Electron ne permet pas de la choisir (setSpellCheckerLanguages n'y fait
// rien). Ce module lit donc la langue du clavier (Text Input Sources), prévient
// quand il change, et règle le correcteur partagé de l'application
// ([NSSpellChecker sharedSpellChecker]), celui qu'utilise Chromium.
//
// Avec Node-API seulement, compilé par scripts/build-keyboard-language.mjs pour
// les deux processeurs des Mac. Le main d'Electron tourne sur le fil principal,
// celui qu'exigent Text Input Sources et AppKit.

#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#include <node_api.h>

static napi_value TextOrNull(napi_env env, NSString* text) {
  napi_value answer;
  if (text == nil) napi_get_null(env, &answer);
  else napi_create_string_utf8(env, text.UTF8String, NAPI_AUTO_LENGTH, &answer);
  return answer;
}

// keyboardLanguage() : « fr », « en »… ; null si le clavier n'en a pas. La
// première langue de la liste est celle pour laquelle il est fait.
static napi_value KeyboardLanguage(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    NSString* language = nil;
    TISInputSourceRef source = TISCopyCurrentKeyboardInputSource();
    if (source != NULL) {
      NSArray* languages =
          (__bridge NSArray*)TISGetInputSourceProperty(source, kTISPropertyInputSourceLanguages);
      language = [languages.firstObject copy];
      CFRelease(source);
    }
    return TextOrNull(env, language);
  }
}

// spellingLanguages() : langues du correcteur (« fr », « en_GB »…).
static napi_value SpellingLanguages(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    NSArray<NSString*>* languages = [NSSpellChecker sharedSpellChecker].availableLanguages;
    napi_value list;
    napi_create_array_with_length(env, languages.count, &list);
    for (NSUInteger i = 0; i < languages.count; i++) {
      napi_set_element(env, list, (uint32_t)i, TextOrNull(env, languages[i]));
    }
    return list;
  }
}

// useSpellingLanguage(language) : le correcteur n'utilise plus que cette
// langue, une de spellingLanguages(). Faux s'il la refuse.
static napi_value UseSpellingLanguage(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  char name[64] = "";
  size_t length = 0;
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc < 1 ||
      napi_get_value_string_utf8(env, argv[0], name, sizeof(name), &length) != napi_ok) {
    napi_throw_type_error(env, NULL, "useSpellingLanguage(language)");
    return NULL;
  }
  BOOL isSet = NO;
  @autoreleasepool {
    NSSpellChecker* checker = [NSSpellChecker sharedSpellChecker];
    isSet = [checker setLanguage:@(name)];
    if (isSet) checker.automaticallyIdentifiesLanguages = NO;
  }
  napi_value answer;
  napi_get_boolean(env, isSet, &answer);
  return answer;
}

// Fonction JavaScript à prévenir quand le clavier change (une seule).
static napi_threadsafe_function keyboardChanged = NULL;

static void CallKeyboardChanged(napi_env env, napi_value callback, void* context, void* data) {
  if (env == NULL || callback == NULL) return;
  napi_value undefined;
  napi_get_undefined(env, &undefined);
  napi_call_function(env, undefined, callback, 0, NULL, NULL);
}

static void OnNotification(CFNotificationCenterRef center, void* observer, CFNotificationName name,
                           const void* object, CFDictionaryRef userInfo) {
  napi_call_threadsafe_function(keyboardChanged, NULL, napi_tsfn_nonblocking);
}

// onKeyboardChange(listener) : listener() à chaque changement de clavier. Un
// seul abonnement : les appels suivants ne font rien.
static napi_value OnKeyboardChange(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc < 1) return NULL;
  napi_valuetype type;
  if (napi_typeof(env, argv[0], &type) != napi_ok || type != napi_function) return NULL;
  if (keyboardChanged != NULL) return NULL;
  napi_value name;
  napi_create_string_utf8(env, "plumeKeyboardChanged", NAPI_AUTO_LENGTH, &name);
  if (napi_create_threadsafe_function(env, argv[0], NULL, name, 0, 1, NULL, NULL, NULL,
                                      CallKeyboardChanged, &keyboardChanged) != napi_ok) {
    keyboardChanged = NULL;
    return NULL;
  }
  // L'écoute ne doit pas empêcher Plume de se fermer.
  napi_unref_threadsafe_function(env, keyboardChanged);
  CFNotificationCenterAddObserver(CFNotificationCenterGetDistributedCenter(), NULL, OnNotification,
                                  kTISNotifySelectedKeyboardInputSourceChanged, NULL,
                                  CFNotificationSuspensionBehaviorDeliverImmediately);
  return NULL;
}

NAPI_MODULE_INIT() {
  const napi_property_descriptor functions[] = {
      {"keyboardLanguage", NULL, KeyboardLanguage, NULL, NULL, NULL, napi_enumerable, NULL},
      {"spellingLanguages", NULL, SpellingLanguages, NULL, NULL, NULL, napi_enumerable, NULL},
      {"useSpellingLanguage", NULL, UseSpellingLanguage, NULL, NULL, NULL, napi_enumerable, NULL},
      {"onKeyboardChange", NULL, OnKeyboardChange, NULL, NULL, NULL, napi_enumerable, NULL}};
  napi_define_properties(env, exports, 4, functions);
  return exports;
}
