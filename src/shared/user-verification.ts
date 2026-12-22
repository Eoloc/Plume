// Vérification de l'identité avant de montrer un mot de passe enregistré
// (PLU-120) : Windows Hello sous Windows, Touch ID ou le mot de passe de la
// session sous macOS. Ici, la logique seule, sans Electron ; la demande au
// système est faite par le main (src/main/user-verification.ts).
//
// Elle protège contre quelqu'un devant l'écran, pas contre un logiciel
// malveillant lancé dans la session : le chiffrement du coffre ne change pas.

// - verified : l'utilisateur s'est identifié ;
// - refused : annulé, trop d'essais, demande déjà ouverte, erreur ; on ne
//   montre rien ;
// - unavailable : rien n'est configuré sur l'ordinateur ; on montre comme
//   avant, pour n'enfermer personne hors de ses propres mots de passe.
export type VerificationResult = 'verified' | 'refused' | 'unavailable'

// Ce que le système demande : il donne son nom au réglage.
export type VerificationMethod = 'windowsHello' | 'touchId' | 'macPassword'

// État affiché dans les paramètres. missing : version installée dont le
// module natif manque, tout est refusé tant que Plume n'est pas réinstallé.
export interface VerificationState {
  // null : système sans vérification (Linux), le réglage n'est pas affiché.
  method: VerificationMethod | null
  status: 'ready' | 'unavailable' | 'missing'
}

// Une vérification réussie vaut ce délai pour afficher, modifier et copier.
export const VERIFICATION_GRACE_MS = 60_000

// Réponses du module natif (native/user-verification) qui disent que rien
// n'est configuré, ou que ce Windows ne sait pas le demander.
const UNAVAILABLE_ANSWERS: readonly string[] = [
  'deviceNotPresent',
  'notConfiguredForUser',
  'disabledByPolicy',
  'unsupported'
]

// Réponse de checkAvailability. Tout ce qui ne dit pas clairement « rien de
// configuré » (occupé, erreur, réponse inconnue) laisse la demande se faire :
// c'est elle qui réussira ou refusera.
export function canBeAsked(answer: unknown): boolean {
  return typeof answer !== 'string' || !UNAVAILABLE_ANSWERS.includes(answer)
}

// Réponse de la demande elle-même. Hello était configuré juste avant : une
// réponse autre que « verified » est un refus, sauf si ce Windows n'a pas la
// fonction.
export function verificationResult(answer: unknown): VerificationResult {
  if (answer === 'verified') return 'verified'
  return answer === 'unsupported' ? 'unavailable' : 'refused'
}

// Le résultat laisse-t-il voir le mot de passe ? Jamais après un refus.
export function allowsAccess(result: VerificationResult): boolean {
  return result === 'verified' || result === 'unavailable'
}

export interface VerificationGate {
  // Demande au système par `ask`, sauf si une vérification réussie date de
  // moins de VERIFICATION_GRACE_MS. isAlwaysAsked : elle ne suffit pas
  // (export, désactivation du réglage).
  request: (
    ask: () => Promise<VerificationResult>,
    isAlwaysAsked?: boolean
  ) => Promise<VerificationResult>
  // Session verrouillée, ordinateur en veille : le délai s'arrête, et une
  // demande encore ouverte ne compte plus.
  reset: () => void
}

// now : horloge en ms qui ne recule jamais (performance.now()).
export function createVerificationGate(now: () => number): VerificationGate {
  let verifiedAt = -Infinity
  let isAsking = false
  let resets = 0
  return {
    request: async (ask, isAlwaysAsked = false) => {
      // Une seule fenêtre système à la fois : un second clic est refusé, sans
      // profiter de la réponse à une autre question (afficher n'est pas exporter).
      if (isAsking) return 'refused'
      if (!isAlwaysAsked && now() - verifiedAt < VERIFICATION_GRACE_MS) return 'verified'
      isAsking = true
      const resetsBefore = resets
      try {
        const result = await ask()
        if (resets !== resetsBefore) return 'refused'
        if (result === 'verified') verifiedAt = now()
        return result
      } catch {
        return 'refused'
      } finally {
        isAsking = false
      }
    },
    reset: () => {
      verifiedAt = -Infinity
      resets++
    }
  }
}
