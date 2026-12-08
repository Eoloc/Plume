// Fabrique le son d'un nouveau mail de Plume Mail (PLU-68) :
// src/renderer/sounds/new-mail.wav, deux notes douces et brèves (moins d'une
// demi-seconde), calculées ici plutôt que prises ailleurs : le son appartient
// au projet, sans droits à payer ni licence à suivre (domaine public, CC0).
// À relancer après chaque retouche des notes :
//
//   node scripts/render-mail-sound.mjs

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUTPUT = join(import.meta.dirname, '..', 'src', 'renderer', 'sounds', 'new-mail.wav')
const SAMPLE_RATE = 22050
const DURATION_S = 0.42
// Deux notes (mi puis la, une quarte plus haut), la seconde un peu après la
// première ; chacune s'éteint vite, sans attaque sèche.
const NOTES = [
  { frequency: 659.25, start: 0, gain: 0.5 },
  { frequency: 880, start: 0.09, gain: 0.42 }
]
const ATTACK_S = 0.008
const DECAY_S = 0.11
// Volume d'ensemble : discret (l'interface le joue en plus à volume réduit).
const MASTER = 0.55

const samples = Math.round(SAMPLE_RATE * DURATION_S)
const data = Buffer.alloc(samples * 2)
for (let index = 0; index < samples; index++) {
  const time = index / SAMPLE_RATE
  let value = 0
  for (const { frequency, start, gain } of NOTES) {
    const local = time - start
    if (local < 0) continue
    const envelope = Math.min(1, local / ATTACK_S) * Math.exp(-local / DECAY_S)
    // Un peu de l'octave au-dessus : un timbre de clochette, plus doux qu'un bip.
    const tone =
      Math.sin(2 * Math.PI * frequency * local) +
      0.18 * Math.sin(2 * Math.PI * 2 * frequency * local)
    value += gain * envelope * tone
  }
  // Fin en fondu sur les 30 dernières millisecondes : pas de clic.
  const fade = Math.min(1, (DURATION_S - time) / 0.03)
  const sample = Math.max(-1, Math.min(1, value * MASTER * fade))
  data.writeInt16LE(Math.round(sample * 32767), index * 2)
}

// En-tête WAV : PCM, mono, 16 bits.
const header = Buffer.alloc(44)
header.write('RIFF', 0)
header.writeUInt32LE(36 + data.length, 4)
header.write('WAVE', 8)
header.write('fmt ', 12)
header.writeUInt32LE(16, 16)
header.writeUInt16LE(1, 20)
header.writeUInt16LE(1, 22)
header.writeUInt32LE(SAMPLE_RATE, 24)
header.writeUInt32LE(SAMPLE_RATE * 2, 28)
header.writeUInt16LE(2, 32)
header.writeUInt16LE(16, 34)
header.write('data', 36)
header.writeUInt32LE(data.length, 40)

writeFileSync(OUTPUT, Buffer.concat([header, data]))
console.log(`Son écrit : ${OUTPUT}`)
