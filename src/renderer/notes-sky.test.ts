import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Moment, NotePalette } from './notes-sky.ts'

// Ce que le navigateur fournit au chargement des modules.
Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } })
const { momentAt, seedOf } = await import('./notes-sky.ts')

const color = (value: number) => ({ rgb: `${String(value)},0,0`, alpha: 1 })
const tint = (value: number) => ({ light: color(value), body: color(value), shade: color(value) })
const moment = (value: number, stars: number): Moment => ({
  sky: [color(value), color(value), color(value)],
  near: tint(value),
  far: tint(value),
  stars
})
const palette: NotePalette = {
  isNight: true,
  moments: {
    night: moment(0, 1),
    morning: moment(100, 0),
    day: moment(200, 0),
    evening: moment(50, 0.5)
  },
  paper: color(0),
  star: color(0),
  windDay: color(0),
  windNight: color(0),
  sun: [color(0), color(0)],
  sunHalo: color(0),
  moon: [color(0), color(0)],
  moonHalo: color(0),
  moonCrater: color(0)
}

describe('momentAt', () => {
  it('donne la teinte pleine au cœur de chaque moment', () => {
    assert.equal(momentAt(palette, 0), palette.moments.night)
    assert.equal(momentAt(palette, 23), palette.moments.night)
    assert.equal(momentAt(palette, 14), palette.moments.day)
    assert.equal(momentAt(palette, 18.5).sky[0].rgb, '50,0,0')
  })

  it('mêle deux moments entre les deux', () => {
    const between = momentAt(palette, 6.25)
    assert.equal(between.near.body.rgb, '50,0,0')
    assert.equal(between.stars, 0.5)
  })

  it('passe minuit sans saut', () => {
    assert.deepEqual(momentAt(palette, 24), momentAt(palette, 0))
  })
})

describe('seedOf', () => {
  it('donne toujours la même graine à une note, une autre à sa voisine', () => {
    assert.equal(seedOf('lisbonne'), seedOf('lisbonne'))
    assert.notEqual(seedOf('lisbonne'), seedOf('belem'))
  })
})
