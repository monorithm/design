import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BLOCKED_LABEL,
  PROGRESS_MARK,
  STATUS,
  TRIAGE_LABEL,
  findChanges,
  needsPullRequests,
  needsTriage,
  progressText,
  statusFromSubIssues,
} from './rules.js'

const issue = (number, more = {}) => ({
  number,
  open: true,
  completed: false,
  type: 'Feature',
  status: STATUS.backlog,
  points: 3,
  labels: [],
  parent: null,
  hasParent: Boolean(more.parent),
  parentClosed: false,
  blockers: 0,
  subIssues: 0,
  openSubIssues: 0,
  ...more,
})
const epic = (number, subIssues, openSubIssues, more) =>
  issue(number, { type: 'Epic', points: null, subIssues, openSubIssues, ...more })
const done = { open: false, completed: true, status: null }
const notPlanned = { open: false, completed: false, status: null }
const draft = 'IS_kgAA'

test('a story needs triage until it has a type and points', () => {
  assert.equal(needsTriage(issue(1, { type: null })), true)
  for (const type of ['Feature', 'Bug', 'Task']) {
    assert.equal(needsTriage(issue(1, { type, points: null })), true)
    assert.equal(needsTriage(issue(1, { type, points: 1 })), false)
  }
})

test('an epic and a sub-task need no points, but a sub-task needs a story', () => {
  assert.equal(needsTriage(issue(1, { type: 'Epic', points: null })), false)
  assert.equal(needsTriage(issue(2, { type: 'Sub-task', points: null, parent: 1 })), false)
  assert.equal(needsTriage(issue(2, { type: 'Sub-task', points: null })), true)
  assert.equal(needsTriage(issue(2, { type: 'Sub-task', points: null, hasParent: true })), false, 'it is elsewhere')
})

test('an open issue with a closed parent needs triage', () => {
  assert.equal(needsTriage(issue(2, { type: 'Sub-task', parent: 1, parentClosed: true })), true)
  assert.equal(needsTriage(issue(2, { parent: 1, parentClosed: true })), true)
})

test('the triage label comes and goes with no comment, and a closed issue keeps its labels', () => {
  const { labels } = findChanges([
    issue(1, { points: null }),
    issue(2, { labels: [TRIAGE_LABEL] }),
    issue(3, { points: null, labels: [TRIAGE_LABEL] }),
    issue(4, { ...done, points: null }),
    issue(5),
  ])
  assert.deepEqual(labels, [
    { number: 1, label: TRIAGE_LABEL, add: true, comment: null },
    { number: 2, label: TRIAGE_LABEL, add: false, comment: null },
  ])
})

test('the end of the last blocker removes the label with a comment', () => {
  const { labels } = findChanges([
    issue(1, { blockers: 2 }),
    issue(2, { blockers: 1, labels: [BLOCKED_LABEL] }),
    issue(3, { blockers: 0, labels: [BLOCKED_LABEL] }),
  ])
  assert.deepEqual(labels, [
    { number: 1, label: BLOCKED_LABEL, add: true, comment: null },
    { number: 3, label: BLOCKED_LABEL, add: false, comment: 'Nothing blocks this issue now.' },
  ])
})

test('a started sub-task starts its story, and the story starts its epic', () => {
  for (const status of [STATUS.inProgress, STATUS.inReview]) {
    const { statuses } = findChanges([
      epic(1, 1, 1),
      issue(2, { parent: 1, status: STATUS.todo, subIssues: 1, openSubIssues: 1 }),
      issue(3, { parent: 2, type: 'Sub-task', points: null, status }),
    ])
    assert.deepEqual(statuses, [
      { number: 2, status: STATUS.inProgress },
      { number: 1, status: STATUS.inProgress },
    ])
  }
})

test('a person can put a story back when none of its open sub-tasks is in work', () => {
  const tasks = [issue(2, { ...done, type: 'Sub-task' }), issue(3, { type: 'Sub-task' })]
  for (const status of [STATUS.backlog, STATUS.todo]) {
    assert.equal(statusFromSubIssues(issue(1, { subIssues: 2, openSubIssues: 1, status }), tasks), null)
  }
})

const story = (openSubIssues, status, pullRequests) =>
  issue(1, { subIssues: 2, openSubIssues, status, ...(pullRequests === undefined ? {} : { pullRequests }) })

test('a story in progress goes to review when each of its sub-tasks is closed', () => {
  const { inProgress, inReview } = STATUS
  const next = (openSubIssues, tasks) => findChanges([story(openSubIssues, inProgress, 0), ...tasks]).statuses
  const task = (number, more) => issue(number, { type: 'Sub-task', points: null, parent: 1, ...more })
  assert.deepEqual(next(0, [task(2, done), task(3, notPlanned)]), [{ number: 1, status: inReview }])
  assert.deepEqual(next(1, [task(2, done), task(3)]), [], 'an open one is there')
  assert.deepEqual(next(1, [task(2, done)]), [], 'an open one is elsewhere')
  assert.deepEqual(next(0, [task(2, notPlanned), task(3, notPlanned)]), [], 'none is done')
})

test('a story that a person opens again or puts back stays there, also with only closed sub-tasks', () => {
  for (const status of [STATUS.backlog, STATUS.todo]) {
    assert.equal(statusFromSubIssues(story(0, status, 0), [issue(2, done), issue(3, done)]), null)
  }
})

test('a story in review goes back when it gets an open sub-task', () => {
  const tasks = [issue(2, done), issue(3)]
  assert.equal(statusFromSubIssues(story(1, STATUS.inReview, 0), tasks), STATUS.inProgress)
})

test('an open pull request, and not the sub-tasks, moves a story to review and back', () => {
  assert.equal(statusFromSubIssues(story(0, STATUS.inProgress, 1), [issue(2, done), issue(3, done)]), null)
  assert.equal(statusFromSubIssues(story(1, STATUS.inReview, 1), [issue(2, done), issue(3)]), null)
})

test('the bot reads the pull requests only of a story that can go to review or back', () => {
  assert.equal(needsPullRequests(story(0, STATUS.inProgress)), true)
  assert.equal(needsPullRequests(story(1, STATUS.inReview)), true)
  assert.equal(needsPullRequests(story(0, STATUS.inReview)), false)
  assert.equal(needsPullRequests(story(1, STATUS.inProgress)), false)
  assert.equal(needsPullRequests(story(0, STATUS.todo)), false)
  assert.equal(needsPullRequests(issue(1, { status: STATUS.inProgress })), false, 'it has no sub-task')
  assert.equal(needsPullRequests({ ...story(0, STATUS.inProgress), open: false }), false)
  assert.equal(needsPullRequests(epic(1, 2, 0, { status: STATUS.inProgress })), false)
})

test('a story that is done starts its epic, but a story that is not planned does not', () => {
  assert.equal(statusFromSubIssues(epic(1, 2, 1), [issue(2, done), issue(3)]), STATUS.inProgress)
  assert.equal(statusFromSubIssues(epic(1, 2, 1), [issue(2, notPlanned), issue(3)]), null)
})

test('an epic is in review when each of its stories is closed', () => {
  const work = { status: STATUS.inProgress }
  assert.equal(statusFromSubIssues(epic(1, 2, 0, work), [issue(2, done), issue(3, notPlanned)]), STATUS.inReview)
  assert.equal(statusFromSubIssues(epic(1, 2, 0), [issue(2, done), issue(3, notPlanned)]), STATUS.inReview)
  assert.equal(statusFromSubIssues(epic(1, 1, 0, work), [issue(2, notPlanned)]), STATUS.inReview)
  assert.equal(statusFromSubIssues(epic(1, 1, 0), [issue(2, notPlanned)]), null, 'the epic did not start')
  assert.equal(statusFromSubIssues(epic(1, 2, 1, work), [issue(2, done)]), null, 'an open one is elsewhere')
  assert.equal(statusFromSubIssues(epic(1, 2, 0, work), [issue(2, done)]), STATUS.inReview, 'a closed one is elsewhere')
})

test('an epic in review goes back when it gets an open story', () => {
  const stories = [issue(2, done), issue(3)]
  assert.equal(statusFromSubIssues(epic(1, 2, 1, { status: STATUS.inReview }), stories), STATUS.inProgress)
})

test('a closed parent keeps its status', () => {
  const { statuses } = findChanges([
    epic(1, 1, 1, done),
    issue(2, { parent: 1, parentClosed: true, status: STATUS.inProgress }),
  ])
  assert.deepEqual(statuses, [])
})

test('the progress comment counts points, and not the stories that are not planned', () => {
  const text = progressText(epic(1, 6, 4), [
    issue(2, { ...done, points: 5 }),
    issue(3, { points: 3, status: STATUS.inReview }),
    issue(4, { points: 5, status: null }),
    issue(5, { ...notPlanned, points: 8 }),
    issue(6, { points: null }),
    issue(7, { points: 2, status: draft }),
  ])
  assert.equal(
    text,
    [
      PROGRESS_MARK,
      '**Progress: 5 of 15 points (33 %)**',
      '',
      '| Status | Stories | Points |',
      '| --- | ---: | ---: |',
      '| Done | 1 | 5 |',
      '| In review | 1 | 3 |',
      '| In progress | 0 | 0 |',
      '| Todo | 0 | 0 |',
      '| Backlog | 3 | 7 |',
      '',
      '1 open story has no points.',
    ].join('\n'),
  )
})

test('the progress comment tells the next step when each story is closed', () => {
  assert.match(progressText(epic(1, 1, 0), [issue(2, done)]), /3 of 3 points \(100 %\)[^]*Each story is closed\. Compare/)
  assert.match(progressText(epic(1, 1, 0), [issue(2, notPlanned)]), /Each story is closed\. None is done\./)
  assert.doesNotMatch(progressText(epic(1, 1, 1), [issue(2)]), /Each story is closed/)
})

test('the progress comment names the stories of a different repository', () => {
  const text = progressText(epic(1, 2, 1), [issue(2, done)])
  assert.match(text, /1 story is in a different repository/)
  assert.doesNotMatch(text, /Each story is closed/)
})

test('only an open epic gets a progress comment, and an epic with no story keeps a correct one', () => {
  const { progress } = findChanges([
    epic(1, 1, 1),
    issue(2, { parent: 1, subIssues: 1, openSubIssues: 1 }),
    issue(3, { parent: 2, type: 'Sub-task', points: null }),
    epic(4, 1, 1, done),
    issue(5, { parent: 4, parentClosed: true }),
    epic(6, 0, 0),
  ])
  assert.deepEqual(
    progress.map(({ number, create }) => ({ number, create })),
    [
      { number: 1, create: true },
      { number: 6, create: false },
    ],
  )
  assert.match(progress[1].text, /This epic has no story now\./)
})

test('a second run after the changes finds no new status and no new label', () => {
  const issues = [
    epic(1, 2, 2),
    issue(2, { parent: 1, points: null, blockers: 1 }),
    issue(3, { parent: 1, subIssues: 1, openSubIssues: 1 }),
    issue(4, { parent: 3, type: 'Sub-task', points: null, status: STATUS.inReview }),
  ]
  const { statuses, labels } = findChanges(issues)
  assert.equal(statuses.length, 2)
  assert.equal(labels.length, 2)
  const next = issues.map(one => ({
    ...one,
    status: statuses.find(change => change.number === one.number)?.status ?? one.status,
    labels: labels.filter(change => change.number === one.number).map(change => change.label),
  }))
  const second = findChanges(next)
  assert.deepEqual(second.statuses, [])
  assert.deepEqual(second.labels, [])
})
