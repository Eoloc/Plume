// La petite enveloppe au cachet en cœur, dans un cadre de 24 × 18 : celle que
// poste la plume factrice de Plume Mail (mail-loader.ts), et le symbole de Mail
// dans la bulle des applications (app-symbols.ts).

export const ENVELOPE_PATHS = {
  paper:
    'M5 1.5 H 19 A 3.5 3.5 0 0 1 22.5 5 V 13 A 3.5 3.5 0 0 1 19 16.5 H 5 A 3.5 3.5 0 0 1 1.5 13 V 5 A 3.5 3.5 0 0 1 5 1.5 Z',
  flap: 'M3.5 4 Q 12 11.5 20.5 4',
  seal: 'M12 14 C 9.7 12.5 8.8 11.4 8.8 10.2 C 8.8 9.3 9.5 8.6 10.4 8.6 C 11.1 8.6 11.6 9 12 9.5 C 12.4 9 12.9 8.6 13.6 8.6 C 14.5 8.6 15.2 9.3 15.2 10.2 C 15.2 11.4 14.3 12.5 12 14 Z'
} as const
