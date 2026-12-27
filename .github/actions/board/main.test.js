// These tests start main.js with a small copy of the GitHub API on this computer.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { BLOCKED_LABEL, PROGRESS_MARK, STATUS, TRIAGE_LABEL } from './rules.js'

const MAIN = fileURLToPath(new URL('main.js', import.meta.url))

/** @param {object[]} list The issues of the repository "o/r". `before` can answer a request before the copy does. */
async function github(t, list, { before = () => {}, pullRequest = null } = {}) {
  const issues = new Map(
    list.map(one => [
      one.number,
      {
        type: 'Feature',
        status: STATUS.backlog,
        points: 3,
        parent: null,
        state: 'OPEN',
        blockers: 0,
        pullRequests: [],
        labels: [],
        comments: [],
        ...one,
      },
    ]),
  )
  const log = []
  let nextId = 1000
  const node = one => {
    const parent = issues.get(one.parent)
    const children = [...issues.values()].filter(child => child.parent === one.number)
    return {
      id: `I_${one.number}`,
      number: one.number,
      state: one.state,
      stateReason: one.state === 'CLOSED' ? 'COMPLETED' : null,
      issueType: { name: one.type },
      status: { id: one.status },
      labels: { nodes: one.labels.map(name => ({ name })) },
      parent: parent ? { number: parent.number, state: parent.state, repository: { nameWithOwner: 'o/r' } } : null,
      subIssuesSummary: { total: children.length, completed: children.filter(child => child.state === 'CLOSED').length },
      issueDependenciesSummary: { blockedBy: one.blockers },
      issueFieldValues: { nodes: one.points === null ? [] : [{ value: one.points, field: { name: 'Story points' } }] },
    }
  }
  const answers = {
    graphql({ query, variables }) {
      if (query.includes('mutation')) {
        const one = issues.get(Number(variables.issue.slice(2)))
        Object.assign(one, { status: variables.status, state: 'OPEN' })
        log.push(`status ${one.number}`)
        return { setIssueStatus: { clientMutationId: null } }
      }
      if (query.includes('pullRequest(')) return { repository: { pullRequest } }
      if (query.includes('$number: Int!')) {
        log.push('parent')
        const parent = issues.get(issues.get(variables.number).parent)
        return { repository: { issue: { parent: parent ? node(parent) : null } } }
      }
      if (query.includes('node(id')) return { node: node(issues.get(Number(variables.issue.slice(2)))) }
      if (query.includes('fullDatabaseId')) {
        const numbers = [...query.matchAll(/issue\(number: (\d+)\)/g)].map(match => Number(match[1]))
        const comments = ({ comments: all }) => ({
          totalCount: all.length,
          nodes: all.slice(0, 20).map(({ id, body, bot }) => ({ id, body, author: { __typename: bot ? 'Bot' : 'User' } })),
        })
        return {
          repository: Object.fromEntries(numbers.map(number => [`epic${number}`, { number, comments: comments(issues.get(number)) }])),
        }
      }
      if (query.includes('closedByPullRequestsReferences')) {
        const numbers = [...query.matchAll(/issue\(number: (\d+)\)/g)].map(match => Number(match[1]))
        log.push(`pull requests of ${numbers}`)
        const read = number => ({ closedByPullRequestsReferences: { nodes: issues.get(number).pullRequests.map(state => ({ state })) } })
        return { repository: Object.fromEntries(numbers.map(number => [`story${number}`, read(number)])) }
      }
      const state = /states: (\w+)/.exec(query)[1]
      const nodes = [...issues.values()].filter(one => one.state === state).map(node)
      return { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } }
    },
    rest(method, url, body) {
      const [, number, part, id] = /^\/repos\/o\/r\/issues\/(\d+)?\/?(comments|labels)\/?(.*)$/.exec(url.pathname) ?? []
      const one = issues.get(Number(number))
      if (method === 'GET') {
        const page = Number(url.searchParams.get('page'))
        return one.comments.slice((page - 1) * 100, page * 100).map(({ bot, ...rest }) => ({ ...rest, user: { type: bot ? 'Bot' : 'User' } }))
      }
      if (part === 'comments' && method === 'POST') {
        one.comments.push({ id: (nextId += 1), body: body.body, bot: true })
        log.push(`comment ${number}`)
      } else if (part === 'comments') {
        const comment = [...issues.values()].flatMap(({ comments }) => comments).find(old => old.id === Number(id))
        comment.body = body.body
        log.push('changed comment')
      } else if (method === 'POST') {
        one.labels.push(...body.labels)
        log.push(`label ${number}`)
      } else {
        one.labels = one.labels.filter(label => label !== decodeURIComponent(id))
        log.push(`no label ${number}`)
      }
      return {}
    },
  }
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const part of request) text += part
    const body = text ? JSON.parse(text) : undefined
    const url = new URL(request.url, 'http://localhost')
    const early = before({ method: request.method, path: url.pathname, body, issues, request })
    if (request.socket.destroyed) return
    const { status = 200, headers = {}, data = {} } = typeof early === 'object' ? early : early ? { status: early } : {}
    const answer = () => (url.pathname === '/graphql' ? { data: answers.graphql(body) } : answers.rest(request.method, url, body))
    response.writeHead(status, { 'content-type': 'application/json', ...headers })
    response.end(JSON.stringify(early ? data : answer()))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const event = join(mkdtempSync(join(tmpdir(), 'board-')), 'event.json')
  // `closed` is the number of an issue: its close is then the event that starts the run.
  const run = (task = 'issues', closed = null) =>
    new Promise(resolve => {
      const { type, blocking = 0 } = issues.get(closed) ?? {}
      const issue = { number: closed, state: 'closed', type: { name: type }, issue_dependencies_summary: { total_blocking: blocking } }
      writeFileSync(event, JSON.stringify(closed === null ? { pull_request: { number: 7 } } : { issue }))
      const child = spawn(process.execPath, [MAIN], {
        env: {
          ...process.env,
          INPUT_TASK: task,
          INPUT_TOKEN: 'none',
          BOARD_BOT_SECOND: '1',
          GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
          GITHUB_EVENT_NAME: closed === null ? 'workflow_dispatch' : 'issues',
          GITHUB_EVENT_PATH: event,
          GITHUB_REPOSITORY: 'o/r',
        },
      })
      let output = ''
      child.stdout.on('data', part => (output += part))
      child.stderr.on('data', part => (output += part))
      child.on('close', code => resolve({ code, output, log: log.splice(0) }))
    })
  return { issues, run }
}
const epic = { type: 'Epic', points: null }
const subTask = { type: 'Sub-task', points: null }

test('a run makes each change, and a second run makes none', { timeout: 20_000 }, async t => {
  const { issues, run } = await github(t, [
    { number: 1, ...epic },
    { number: 2, parent: 1 },
    { number: 3, parent: 2, ...subTask, status: STATUS.inProgress },
    { number: 4, parent: 1, points: null, blockers: 1 },
  ])
  const first = await run()
  assert.equal(first.code, 0, first.output)
  assert.deepEqual(first.log, ['status 2', 'status 1', 'label 4', 'label 4', 'comment 1'])
  assert.equal(issues.get(1).status, STATUS.inProgress)
  assert.deepEqual(issues.get(4).labels, [TRIAGE_LABEL, BLOCKED_LABEL])
  assert.match(issues.get(1).comments[0].body, /Progress: 0 of 3 points/)
  assert.deepEqual((await run()).log, [])
  for (const number of [2, 3]) issues.get(number).state = 'CLOSED'
  assert.deepEqual((await run()).log, ['changed comment'])
  assert.match(issues.get(1).comments[0].body, /Progress: 3 of 3 points/)
})

test('the last closed sub-task moves its story to review, but not a story with an open pull request', async t => {
  const closed = { ...subTask, state: 'CLOSED' }
  const { issues, run } = await github(t, [
    { number: 1, status: STATUS.inProgress, pullRequests: ['MERGED'] },
    { number: 2, parent: 1, ...closed },
    { number: 3, status: STATUS.inProgress, pullRequests: ['MERGED', 'OPEN'] },
    { number: 4, parent: 3, ...closed },
    { number: 5, status: STATUS.inProgress },
    { number: 6, parent: 5, ...subTask },
  ])
  assert.deepEqual((await run()).log, ['pull requests of 1,3', 'status 1'])
  assert.equal(issues.get(1).status, STATUS.inReview)
  assert.deepEqual((await run()).log, ['pull requests of 3'])
})

test('the close of a sub-task starts the full work only if it can move an issue', async t => {
  const closed = { ...subTask, state: 'CLOSED' }
  const { issues, run } = await github(t, [
    { number: 1, status: STATUS.inProgress },
    { number: 2, parent: 1, ...closed },
    { number: 3, parent: 1, ...subTask },
    { number: 4, parent: 1, ...closed, blocking: 1 },
    { number: 5, ...closed },
    { number: 6, state: 'CLOSED', points: null },
    { number: 7, labels: [BLOCKED_LABEL] },
  ])
  assert.deepEqual((await run('issues', 2)).log, ['parent'], 'the story has an open sub-task')
  assert.deepEqual((await run('issues', 5)).log, ['parent'], 'there is no story')
  assert.deepEqual((await run('issues', 4)).log, ['comment 7', 'no label 7'], 'it blocked an issue')
  issues.get(7).labels = [BLOCKED_LABEL]
  assert.deepEqual((await run('issues', 6)).log, ['comment 7', 'no label 7'], 'it is a story')
  issues.get(3).state = 'CLOSED'
  assert.deepEqual((await run('issues', 3)).log, ['parent', 'pull requests of 1', 'status 1'], 'it was the last one')
  assert.match((await run('issues', 2)).output, /^The close of this sub-task moves no other issue\.$/m, 'the story is in review')
})

test('at the limit of the token, a run ends with a warning, but the check of a pull request fails', async t => {
  const limits = {
    graphql: { data: { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] } },
    graphqlNew: { data: { errors: [{ type: 'RATE_LIMIT', code: 'graphql_rate_limit' }] } },
    rest: { status: 403, headers: { 'x-ratelimit-remaining': '0' } },
    pause: { status: 429, headers: { 'retry-after': '3000' } },
  }
  const list = [{ number: 1, blockers: 1 }]
  for (const [name, limit] of Object.entries(limits)) {
    const { run } = await github(t, list, { before: ({ path }) => ((path === '/graphql') === name.startsWith('graphql') ? limit : 0) })
    const { code, output, log } = await run()
    assert.deepEqual([code, log], [0, []], output)
    assert.match(output, /^::warning::GitHub permits no more requests now/m)
  }
  const { run } = await github(t, [], { before: () => limits.graphql })
  const { code, output } = await run('pull-request')
  assert.equal(code, 1)
  assert.match(output, /^::error::GitHub permits no more requests now/m)
})

test('an issue that a person closes during the run stays closed', async t => {
  const { issues, run } = await github(t, [{ number: 1, ...epic }, { number: 2, parent: 1, status: STATUS.inProgress }], {
    before({ body, issues: all }) {
      if (body?.query?.includes('states: CLOSED')) all.get(1).state = 'CLOSED'
    },
  })
  const { code, log } = await run()
  assert.equal(code, 0)
  assert.equal(issues.get(1).state, 'CLOSED')
  assert.equal(log.includes('status 1'), false)
})

test('the bot finds its progress comment behind 150 other comments', async t => {
  const others = Array.from({ length: 150 }, (_, id) => ({ id, body: 'A word of a person', bot: false }))
  const { issues, run } = await github(t, [
    { number: 1, ...epic, comments: [...others, { id: 900, body: `${PROGRESS_MARK}\nold`, bot: true }] },
    { number: 2, parent: 1 },
  ])
  assert.deepEqual((await run()).log, ['changed comment'])
  assert.equal(issues.get(1).comments.length, 151)
})

test('the comment about the last blocker comes before the label goes, thus an error loses nothing', async t => {
  let broken = true
  const { issues, run } = await github(t, [{ number: 1, labels: [BLOCKED_LABEL] }], {
    before: ({ method, path }) => (broken && method === 'POST' && path.endsWith('/comments') ? 502 : 0),
  })
  const first = await run()
  assert.equal(first.code, 1)
  assert.match(first.output, /::error::Issue 1: remove the label "blocked"/)
  assert.deepEqual(issues.get(1).labels, [BLOCKED_LABEL])
  broken = false
  assert.deepEqual((await run()).log, ['comment 1', 'no label 1'])
})

test('a broken connection gets a second try, but not for a comment', async t => {
  const breaks = { read: 1, comment: 1 }
  const { issues, run } = await github(t, [{ number: 1, ...epic }, { number: 2, parent: 1 }], {
    before({ method, path, body, request }) {
      if (body?.query?.includes('states: OPEN') && breaks.read-- > 0) request.socket.destroy()
      if (method === 'POST' && path.endsWith('/comments') && breaks.comment-- > 0) request.socket.destroy()
    },
  })
  const { code, output } = await run()
  assert.equal(code, 1)
  assert.match(output, /Issue 1: write the progress: POST \/repos\/o\/r\/issues\/1\/comments: fetch failed/)
  assert.equal(issues.get(1).comments.length, 0)
  assert.deepEqual((await run()).log, ['comment 1'])
})

test('a pull request needs an issue or the label', async t => {
  const check = async (totalCount, names) => {
    const pullRequest = { closingIssuesReferences: { totalCount }, labels: { nodes: names.map(name => ({ name })) } }
    return (await (await github(t, [], { pullRequest })).run('pull-request')).code
  }
  assert.equal(await check(1, []), 0)
  assert.equal(await check(0, ['no issue']), 0)
  assert.equal(await check(0, ['documentation']), 1)
})
