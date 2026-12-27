// The board bot. It has no dependency: Node 24 of the runner is sufficient.
//   issues         reads each issue of the repository, then makes the changes that rules.js finds
//   pull-request   stops with an error if the pull request closes no issue and does not have the label "no issue"
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { NO_ISSUE_LABEL, PROGRESS_MARK, STATUS, STATUS_NAMES, findChanges, needsPullRequests } from './rules.js'

const token = process.env.INPUT_TOKEN
const dryRun = process.env['INPUT_DRY-RUN'] === 'true'
const repository = process.env.GITHUB_REPOSITORY
const [owner, name] = repository.split('/')
const api = process.env.GITHUB_API_URL ?? 'https://api.github.com'
// A test makes a second shorter.
const second = Number(process.env.BOARD_BOT_SECOND ?? 1000)
const wait = seconds => sleep(seconds * second)

/** GitHub gives a token a number of requests in one hour. A run at this limit is not a failure, because the next run does the work. */
class LimitError extends Error {}

async function request(method, path, body) {
  // GitHub can keep a comment and then answer with an error. A second try would write the comment two times.
  const onlyOnce = method === 'POST' && path.endsWith('/comments')
  for (let attempt = 1; ; attempt += 1) {
    const last = attempt === 4
    let response
    try {
      response = await fetch(`${api}${path}`, {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'user-agent': 'monorithm-board-bot',
          'x-github-api-version': '2026-03-10',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (error) {
      if (last || onlyOnce) {
        throw new Error(`${method} ${path}: ${error.message}, ${error.cause?.message ?? 'with no cause'}`)
      }
      await wait(2 ** attempt)
      continue
    }
    if (response.ok) return response.status === 204 ? null : response.json()
    const pause = Number(response.headers.get('retry-after') ?? 2 ** attempt)
    const tooFast = response.status === 429 || (response.status === 403 && response.headers.has('retry-after'))
    if (response.status === 403 || response.status === 429) {
      if (response.headers.get('x-ratelimit-remaining') === '0' || pause > 60) throw new LimitError()
    }
    if (!last && (tooFast || (response.status >= 500 && !onlyOnce))) {
      await wait(pause)
      continue
    }
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  }
}

async function graphql(query, variables) {
  const result = await request('POST', '/graphql', { query, variables })
  // GitHub uses the two words for its limit.
  if (result.errors?.some(error => ['RATE_LIMIT', 'RATE_LIMITED'].includes(error.type))) throw new LimitError()
  if (result.errors) throw new Error(JSON.stringify(result.errors))
  return result.data
}

const VALUES = `
  issueFieldValues(first: 20) {
    nodes { ... on IssueFieldNumberValue { value field { ... on IssueFieldNumber { name } } } }
  }`
const PARENT = 'parent { number state repository { nameWithOwner } } subIssuesSummary { total completed }'

// A closed issue needs less data, thus its query has a lower cost. The limit of the token is 1,000 points in one hour.
const FIELDS = {
  OPEN: `id number state stateReason issueType { name } status { id } labels(first: 30) { nodes { name } }
    ${PARENT} issueDependenciesSummary { blockedBy } ${VALUES}`,
  CLOSED: `id number state stateReason issueType { name } ${PARENT} ${VALUES}`,
}

function toIssue(node) {
  const values = node.issueFieldValues?.nodes ?? []
  const here = node.parent?.repository.nameWithOwner === repository
  const { total, completed } = node.subIssuesSummary
  return {
    id: node.id,
    number: node.number,
    open: node.state === 'OPEN',
    completed: node.state === 'CLOSED' && node.stateReason === 'COMPLETED',
    type: node.issueType?.name ?? null,
    status: node.status?.id ?? null,
    points: values.find(value => value.field?.name === 'Story points')?.value ?? null,
    labels: node.labels?.nodes.map(label => label.name) ?? [],
    parent: here ? node.parent.number : null,
    hasParent: Boolean(node.parent),
    parentClosed: node.parent?.state === 'CLOSED',
    blockers: node.issueDependenciesSummary?.blockedBy ?? 0,
    subIssues: total,
    // GitHub counts each closed sub-issue as completed, also one that is not planned.
    openSubIssues: total - completed,
  }
}

async function readIssues(state) {
  const issues = []
  for (let cursor = null; ; ) {
    const data = await graphql(
      `query($owner: String!, $name: String!, $cursor: String) {
        repository(owner: $owner, name: $name) {
          issues(first: 100, after: $cursor, states: ${state}) {
            pageInfo { hasNextPage endCursor }
            nodes { ${FIELDS[state]} }
          }
        }
      }`,
      { owner, name, cursor },
    )
    const page = data.repository.issues
    issues.push(...page.nodes.map(toIssue))
    if (!page.pageInfo.hasNextPage) return issues
    cursor = page.pageInfo.endCursor
  }
}

/** Adds the number of open pull requests to the few stories that need it. For all issues, it would cost too much. */
async function readPullRequests(issues) {
  const stories = issues.filter(needsPullRequests)
  if (stories.length === 0) return
  // GitHub also gives the merged pull requests here.
  const pullRequests = 'closedByPullRequestsReferences(first: 50) { nodes { state } }'
  const { repository: found } = await graphql(
    `query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) {
        ${stories.map(({ number }) => `story${number}: issue(number: ${number}) { ${pullRequests} }`).join('\n')}
      }
    }`,
    { owner, name },
  )
  for (const story of stories) {
    const { nodes } = found[`story${story.number}`].closedByPullRequestsReferences
    story.pullRequests = nodes.filter(one => one.state === 'OPEN').length
  }
}

/** The progress comment of each epic that has one. One query reads all epics, thus a run with no change is cheap. */
async function readProgressComments(numbers) {
  const found = new Map()
  if (numbers.length === 0) return found
  const comments = 'comments(first: 20) { totalCount nodes { id: fullDatabaseId body author { __typename } } }'
  const { repository: epics } = await graphql(
    `query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) {
        ${numbers.map(number => `epic${number}: issue(number: ${number}) { number ${comments} }`).join('\n')}
      }
    }`,
    { owner, name },
  )
  for (const { number, comments: first } of Object.values(epics)) {
    let comment = first.nodes.find(one => one.author?.__typename === 'Bot' && one.body.startsWith(PROGRESS_MARK))
    // The comment of the bot is an early one. If it is not, the search goes through all pages.
    for (let page = 1; !comment && first.totalCount > 20 && (page - 1) * 100 < first.totalCount; page += 1) {
      const path = `/repos/${repository}/issues/${number}/comments?per_page=100&page=${page}`
      comment = (await request('GET', path)).find(one => one.user?.type === 'Bot' && one.body.startsWith(PROGRESS_MARK))
    }
    if (comment) found.set(number, comment)
  }
  return found
}

async function setStatus(issue, status) {
  // A person can close or move the issue while the bot works. Then an open status would open it again.
  const { node: now } = await graphql(
    'query($issue: ID!) { node(id: $issue) { ... on Issue { state status { id } } } }',
    { issue: issue.id },
  )
  if (now.state !== 'OPEN' || (now.status?.id ?? null) !== issue.status) return false
  return graphql(
    `mutation($issue: ID!, $status: ID!) {
      setIssueStatus(input: { issueId: $issue, statusId: $status }) { clientMutationId }
    }`,
    { issue: issue.id, status },
  )
}

/**
 * The merge of one pull request can close many sub-tasks, and each one starts a run. This question costs 1 point, and the full
 * work up to 7. A closed sub-task gives work only if it blocked a different issue, or if it was the last open one of its story.
 */
async function hasWork() {
  if (process.env.GITHUB_EVENT_NAME !== 'issues') return true
  const { issue } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
  if (issue.state === 'open' || issue.type?.name !== 'Sub-task') return true
  if (issue.issue_dependencies_summary?.total_blocking > 0) return true
  const data = await graphql(
    `query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        issue(number: $number) { parent { status { id } subIssuesSummary { total completed } } }
      }
    }`,
    { owner, name, number: issue.number },
  )
  const { parent } = data.repository.issue
  if (parent?.status?.id !== STATUS.inProgress) return false
  return parent.subIssuesSummary.completed === parent.subIssuesSummary.total
}

async function followRules() {
  if (!(await hasWork())) {
    console.log('The close of this sub-task moves no other issue.')
    return
  }
  const issues = [...(await readIssues('OPEN')), ...(await readIssues('CLOSED'))]
  await readPullRequests(issues)
  const before = new Map(issues.map(issue => [issue.number, issue]))
  const { statuses, labels, progress } = findChanges(issues)
  const errors = []
  // One change with an error does not stop the other changes. A change that gives false was not necessary.
  const make = async (text, change) => {
    try {
      if (dryRun) console.log(`Not made: ${text}`)
      else if ((await change()) !== false) console.log(text)
    } catch (error) {
      if (error instanceof LimitError) throw error
      errors.push(`${text}: ${error.message}`)
    }
  }
  const writeComment = (number, body) => request('POST', `/repos/${repository}/issues/${number}/comments`, { body })

  for (const { number, status } of statuses) {
    await make(`Issue ${number}: set the status "${STATUS_NAMES[status]}"`, () => setStatus(before.get(number), status))
  }
  for (const { number, label, add, comment } of labels) {
    const path = `/repos/${repository}/issues/${number}/labels`
    await make(`Issue ${number}: ${add ? 'add' : 'remove'} the label "${label}"`, async () => {
      if (add) return request('POST', path, { labels: [label] })
      // The comment comes first. After an error, a person can get it two times, but the comment is never lost.
      if (comment !== null) await writeComment(number, comment)
      return request('DELETE', `${path}/${encodeURIComponent(label)}`)
    })
  }
  try {
    const old = await readProgressComments(progress.map(one => one.number))
    for (const { number, text, create } of progress) {
      const comment = old.get(number)
      if (comment ? comment.body === text : !create) continue
      await make(`Issue ${number}: write the progress`, () =>
        comment
          ? request('PATCH', `/repos/${repository}/issues/comments/${comment.id}`, { body: text })
          : writeComment(number, text),
      )
    }
  } catch (error) {
    if (error instanceof LimitError) throw error
    errors.push(`The progress comments: ${error.message}`)
  }
  console.log(`${issues.length} issues read.`)
  if (errors.length > 0) throw new Error(errors.join('\n'))
}

async function checkPullRequest() {
  const { number } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).pull_request
  // GitHub finds the closed issues some seconds after a change of the text.
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const data = await graphql(
      `query($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) {
            closingIssuesReferences(first: 10) { totalCount }
            labels(first: 50) { nodes { name } }
          }
        }
      }`,
      { owner, name, number },
    )
    const { closingIssuesReferences, labels } = data.repository.pullRequest
    if (closingIssuesReferences.totalCount > 0) {
      console.log(`This pull request closes ${closingIssuesReferences.totalCount} issue(s).`)
      return
    }
    if (labels.nodes.some(label => label.name === NO_ISSUE_LABEL)) {
      console.log(`This pull request has the label "${NO_ISSUE_LABEL}".`)
      return
    }
    if (attempt < 4) await wait(5)
  }
  throw new Error(
    `This pull request closes no issue. Write "Closes #<number>" in its text, or add the label "${NO_ISSUE_LABEL}".`,
  )
}

const tasks = { issues: followRules, 'pull-request': checkPullRequest }
try {
  const task = tasks[process.env.INPUT_TASK]
  if (!task) throw new Error(`Unknown task: ${process.env.INPUT_TASK}`)
  await task()
} catch (error) {
  const atLimit = error instanceof LimitError
  const text = atLimit ? 'GitHub permits no more requests now. Try again in one hour.' : error.message
  const canWait = atLimit && process.env.INPUT_TASK === 'issues'
  console.log(`::${canWait ? 'warning' : 'error'}::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`)
  if (!canWait) process.exitCode = 1
}
