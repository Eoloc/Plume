// Tests des règles de Tâches : ce qui suit jusqu'à aujourd'hui, ce qui reste à
// faire. Lancés par npm test (PLU-135).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { weekdayName } from './tasks-days.ts'
import {
  goalProgress,
  goalsForTask,
  isNewGoal,
  isTaskPatch,
  leftToday,
  nextTask,
  shownDay,
  sinceLabel,
  tasksOfDay,
  type Goal,
  type Project,
  type Task
} from './tasks.ts'

const TODAY = '2026-12-25'

function task(id: string, day: string | null, change: Partial<Task> = {}): Task {
  return { id, text: id, isDone: false, day, projectId: '', goalId: null, ...change }
}

function project(id: string, isFinished = false): Project {
  return { id, name: id, phrase: '', color: 0, isFinished, lock: null }
}

const goal = (id: string, day: string, isDone = false): Goal => ({
  id,
  text: id,
  isDone,
  scope: 'week',
  day
})

describe('le passage au lendemain', () => {
  test('une tâche pas faite suit, une tâche faite reste à son jour', () => {
    assert.equal(shownDay(task('a', '2026-12-24'), TODAY), TODAY)
    assert.equal(shownDay(task('a', '2026-12-24', { isDone: true }), TODAY), '2026-12-24')
    assert.equal(shownDay(task('a', '2026-12-27'), TODAY), '2026-12-27')
    assert.equal(shownDay(task('a', null), TODAY), null)
  })

  test('dit doucement depuis quand, sans compter les jours', () => {
    const since = (day: string | null, isDone = false): string =>
      sinceLabel(task('a', day, { isDone }), TODAY, weekdayName)
    assert.equal(since('2026-12-24'), 'depuis hier')
    assert.equal(since('2026-12-22'), 'depuis mardi')
    assert.equal(since('2026-11-02'), 'depuis un moment')
    assert.equal(since('2026-12-24', true), '')
    assert.equal(since(TODAY), '')
    assert.equal(since(null), '')
  })

  test('à minuit, le nombre du jour suit', () => {
    const state = {
      projects: [],
      tasks: [task('a', TODAY), task('b', TODAY, { isDone: true }), task('c', '2026-12-26')]
    }
    assert.equal(leftToday({ ...state, today: TODAY }), 1)
    assert.equal(leftToday({ ...state, today: '2026-12-26' }), 2)
    assert.deepEqual(
      tasksOfDay({ ...state, today: '2026-12-26' }, '2026-12-26').map(({ id }) => id),
      ['a', 'c']
    )
  })
})

test('les tâches d’un projet terminé ne sont plus à faire', () => {
  const state = {
    today: TODAY,
    projects: [project('fini', true)],
    tasks: [
      task('a', TODAY, { projectId: 'fini' }),
      task('b', TODAY, { projectId: 'fini', isDone: true })
    ]
  }
  assert.equal(leftToday(state), 0)
  assert.deepEqual(
    tasksOfDay(state, TODAY).map(({ id }) => id),
    ['b']
  )
})

test('la prochaine tâche d’un projet : la plus proche, puis celles sans date', () => {
  const tasks = [
    task('sans', null, { projectId: 'p' }),
    task('faite', '2026-12-20', { projectId: 'p', isDone: true }),
    task('loin', '2027-01-20', { projectId: 'p' }),
    task('proche', '2026-12-26', { projectId: 'p' }),
    task('ailleurs', TODAY)
  ]
  assert.equal(nextTask(tasks, 'p')?.id, 'proche')
  assert.equal(nextTask(tasks.slice(0, 2), 'p')?.id, 'sans')
  assert.equal(nextTask([], 'p'), null)
})

describe('les objectifs de la semaine', () => {
  test('avancent avec leurs tâches', () => {
    const tasks = [
      task('a', TODAY, { goalId: 'g', isDone: true }),
      task('b', TODAY, { goalId: 'g' }),
      task('c', TODAY)
    ]
    assert.deepEqual(goalProgress(goal('g', '2026-12-21'), tasks), { done: 1, total: 2 })
    assert.deepEqual(goalProgress(goal('h', '2026-12-21', true), tasks), { done: 1, total: 0 })
  })

  test('une tâche se range dans ceux de sa semaine', () => {
    const goals = [goal('cette', '2026-12-21'), goal('suivante', '2026-12-28')]
    const names = (day: string | null): string[] =>
      goalsForTask(goals, task('a', day), TODAY).map(({ id }) => id)
    assert.deepEqual(names(null), ['cette'])
    assert.deepEqual(names('2026-12-20'), ['cette'])
    assert.deepEqual(names('2026-12-29'), ['suivante'])
  })
})

test('les demandes de la page sont vérifiées', () => {
  assert.ok(isTaskPatch({ isDone: true, day: null }))
  assert.ok(isTaskPatch({ text: { value: 'a', base: 'b' } }))
  assert.equal(isTaskPatch({ day: '2026-02-30' }), false)
  assert.equal(isTaskPatch({ text: 'a' }), false)
  assert.equal(isTaskPatch({ projectId: '../secret' }), false)
  assert.ok(isNewGoal({ text: 'a', scope: 'week', day: '2026-12-21' }))
  assert.equal(isNewGoal({ text: 'a', scope: 'week', day: TODAY }), false)
})
