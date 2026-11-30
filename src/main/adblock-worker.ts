// Préparation des moteurs du bloqueur de publicités, dans un thread à part
// (worker) : lire les centaines de milliers de règles des listes prend près
// d'une seconde, qui figerait toute l'interface si le process principal s'en
// chargeait. Le thread reçoit le texte des listes, construit le moteur de
// chaque niveau, puis renvoie ces moteurs sous forme binaire (serialize) :
// le main les recharge en quelques millisecondes (src/main/adblock-lists.ts).

import { parentPort, workerData } from 'node:worker_threads'
import { FiltersEngine, parseFilters } from '@ghostery/adblocker'
import type { AdblockCategory, BlockingLevel, FilterListId } from '../shared/adblock'
import { ENGINE_CONFIG, ENGINE_ENV, type WorkerInput, type WorkerOutput } from './adblock-engine'

const input = workerData as WorkerInput

type ParsedList = ReturnType<typeof parseFilters>

// Chaque liste n'est lue qu'une fois, même si les deux niveaux l'utilisent.
const parsed = new Map<FilterListId, ParsedList>()
for (const list of input.lists) parsed.set(list.id, parseFilters(list.text, ENGINE_CONFIG))

// Catégorie de chaque règle de blocage, d'après la première liste qui la
// contient (les listes arrivent dans l'ordre : publicités, traqueurs,
// nuisances). Seules les règles de traqueurs et de nuisances sont retenues :
// les autres sont des publicités.
const categories = new Map<number, AdblockCategory>()
for (const list of input.lists) {
  for (const filter of parsed.get(list.id)?.networkFilters ?? []) {
    const id = filter.getId() >>> 0
    if (!categories.has(id)) categories.set(id, list.category)
  }
}
const idsOf = (category: AdblockCategory): Uint32Array =>
  Uint32Array.from([...categories].filter(([, other]) => other === category).map(([id]) => id))

// Moteur d'un niveau : les règles de ses listes cochées, et les ressources de
// uBlock Origin (scripts de remplacement des publicités et des traqueurs).
// null si aucune de ses listes n'est disponible.
function buildEngine(level: BlockingLevel): Uint8Array | null {
  const lists = input.levels[level].flatMap((id) => parsed.get(id) ?? [])
  if (lists.length === 0) return null
  const engine = new FiltersEngine({
    networkFilters: lists.flatMap((list) => list.networkFilters),
    cosmeticFilters: lists.flatMap((list) => list.cosmeticFilters),
    preprocessors: lists.flatMap((list) => list.preprocessors),
    config: ENGINE_CONFIG
  })
  // Écarte les règles des blocs « !#if » qui ne concernent pas Plume ; le
  // résultat est enregistré avec le moteur. Le moteur attend un Env, simple
  // Map qu'il n'exporte pas : une Map ordinaire fait le même travail.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  engine.updateEnv(new Map(ENGINE_ENV))
  if (input.resources !== null) engine.updateResources(input.resources, input.resourcesChecksum)
  return engine.serialize()
}

const output: WorkerOutput = {
  engines: { standard: buildEngine('standard'), strict: buildEngine('strict') },
  trackers: idsOf('trackers'),
  annoyances: idsOf('annoyances')
}
// Les moteurs (une dizaine de Mo chacun) sont copiés vers le main : une fois
// par jour au plus, c'est l'affaire de quelques millisecondes.
parentPort?.postMessage(output)
