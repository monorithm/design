// The rules of the board bot. This file does not use the network: it reads a list of issues and returns the changes.
// CONTRIBUTING.md tells the same rules to people. Change the two together.

// The IDs of the issue statuses of GitHub. A name can change, thus the code compares the ID only.
export const STATUS = {
  backlog: 'IS_kgAC',
  todo: 'IS_kgAD',
  inProgress: 'IS_kgAE',
  inReview: 'IS_kgAI',
}
export const STATUS_NAMES = {
  [STATUS.backlog]: 'Backlog',
  [STATUS.todo]: 'Todo',
  [STATUS.inProgress]: 'In progress',
  [STATUS.inReview]: 'In review',
}
const isStarted = status => status === STATUS.inProgress || status === STATUS.inReview

const STORY_TYPES = ['Feature', 'Bug', 'Task']

export const TRIAGE_LABEL = 'needs triage'
export const BLOCKED_LABEL = 'blocked'
export const NO_ISSUE_LABEL = 'no issue'

// The first line of the comment that the bot writes again. It is not visible on the page.
export const PROGRESS_MARK = '<!-- board bot: progress -->'

/**
 * @typedef {object} Issue
 * @property {number} number
 * @property {boolean} open
 * @property {boolean} completed Closed as completed, and not as "not planned" or as a duplicate
 * @property {string | null} type The name of the issue type
 * @property {string | null} status The ID of the issue status
 * @property {number | null} points The story points
 * @property {string[]} labels
 * @property {number | null} parent The number of the parent, if the parent is in the same repository
 * @property {boolean} hasParent Also true for a parent in a different repository
 * @property {boolean} parentClosed
 * @property {number} blockers The number of open issues that block this one
 * @property {number} subIssues The number of all sub-issues, also of those in a different repository
 * @property {number} openSubIssues The number of the open ones
 * @property {number} [pullRequests] The number of open pull requests that close the issue, if needsPullRequests asks for it
 */

/** An issue needs triage if it has no type or a closed parent, if it is a story with no points, or a sub-task with no story. */
export function needsTriage(issue) {
  if (!issue.type || issue.parentClosed) return true
  if (issue.type === 'Sub-task') return !issue.hasParent
  return STORY_TYPES.includes(issue.type) && issue.points === null
}

/** True for a story that its sub-tasks move to review or back, if no pull request does it. */
export function needsPullRequests(issue) {
  if (!issue.open || issue.type === 'Epic' || issue.subIssues === 0) return false
  return issue.status === (issue.openSubIssues === 0 ? STATUS.inProgress : STATUS.inReview)
}

/** The status that the sub-issues give to their parent, or null for no change. */
export function statusFromSubIssues(parent, children) {
  // GitHub moves a story with its open pull request. If the story has none, only its sub-tasks tell where it is.
  if (parent.pullRequests > 0) return null
  const started = children.some(child => child.open && isStarted(child.status))
  const finished = children.some(child => child.completed)
  if (parent.type === 'Epic') {
    if (parent.openSubIssues === 0) return finished || isStarted(parent.status) ? STATUS.inReview : null
    if (parent.status === STATUS.inReview) return STATUS.inProgress
    return (started || finished) && !isStarted(parent.status) ? STATUS.inProgress : null
  }
  // A person can open a story again, or put it back. Thus only a sub-task in work takes a story out of Backlog or Todo.
  if (!isStarted(parent.status)) return started ? STATUS.inProgress : null
  if (parent.openSubIssues > 0) return STATUS.inProgress
  return finished ? STATUS.inReview : null
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`

/** The text of the progress comment of an epic. */
export function progressText(epic, children) {
  if (epic.subIssues === 0) return `${PROGRESS_MARK}\nThis epic has no story now.`
  const rows = [
    ['Done', child => child.completed],
    ['In review', child => child.open && child.status === STATUS.inReview],
    ['In progress', child => child.open && child.status === STATUS.inProgress],
    ['Todo', child => child.open && child.status === STATUS.todo],
    ['Backlog', child => child.open && !isStarted(child.status) && child.status !== STATUS.todo],
  ].map(([name, belongs]) => {
    const stories = children.filter(belongs)
    return { name, stories: stories.length, points: stories.reduce((sum, child) => sum + (child.points ?? 0), 0) }
  })
  const total = rows.reduce((sum, row) => ({ stories: sum.stories + row.stories, points: sum.points + row.points }), {
    stories: 0,
    points: 0,
  })
  const [done] = rows
  const lines = [PROGRESS_MARK]
  if (total.points > 0) {
    const percent = Math.floor((done.points / total.points) * 100)
    lines.push(`**Progress: ${done.points} of ${plural(total.points, 'point', 'points')} (${percent} %)**`)
  } else {
    lines.push(`**Progress: ${done.stories} of ${plural(total.stories, 'story', 'stories')}**`)
  }
  lines.push('', '| Status | Stories | Points |', '| --- | ---: | ---: |')
  for (const row of rows) lines.push(`| ${row.name} | ${row.stories} | ${row.points} |`)
  const noPoints = children.filter(child => child.open && child.points === null).length
  const away = epic.subIssues - children.length
  if (noPoints > 0) lines.push('', `${plural(noPoints, 'open story has', 'open stories have')} no points.`)
  if (away > 0) {
    lines.push('', `${plural(away, 'story is', 'stories are')} in a different repository, and not in this table.`)
  }
  if (epic.openSubIssues === 0) {
    const next =
      done.stories > 0
        ? 'Compare the result with the list "Done when", then close this epic.'
        : 'None is done. Close this epic as not planned, or add a story.'
    lines.push('', `Each story is closed. ${next}`)
  }
  return lines.join('\n')
}

/**
 * The changes that bring the issues in agreement with the rules.
 * A second call with the result of the first one gives no status and no label.
 *
 * @param {Issue[]} issues Each issue of the repository, open and closed
 */
export function findChanges(issues) {
  const known = new Map(issues.map(issue => [issue.number, { ...issue }]))
  const childrenOf = new Map()
  for (const issue of known.values()) {
    if (issue.parent !== null && known.has(issue.parent)) {
      childrenOf.set(issue.parent, [...(childrenOf.get(issue.parent) ?? []), issue])
    }
  }

  // A sub-task can start its story, and the story can then start its epic. Thus the search continues until nothing changes.
  const statuses = new Map()
  for (let again = true; again; ) {
    again = false
    for (const [number, children] of childrenOf) {
      const parent = known.get(number)
      const status = parent.open ? statusFromSubIssues(parent, children) : null
      if (status !== null && status !== parent.status) {
        parent.status = status
        statuses.set(number, status)
        again = true
      }
    }
  }

  const labels = []
  const progress = []
  for (const issue of known.values()) {
    if (!issue.open) continue
    const { number } = issue
    for (const [label, wanted, lastWords] of [
      [TRIAGE_LABEL, needsTriage(issue), null],
      [BLOCKED_LABEL, issue.blockers > 0, 'Nothing blocks this issue now.'],
    ]) {
      if (issue.labels.includes(label) === wanted) continue
      labels.push({ number, label, add: wanted, comment: wanted ? null : lastWords })
    }
    if (issue.type === 'Epic') {
      const children = childrenOf.get(number) ?? []
      // An epic with no story gets no comment. But if the comment is there, its text must be correct.
      progress.push({ number, text: progressText(issue, children), create: children.length > 0 })
    }
  }
  return { statuses: [...statuses].map(([number, status]) => ({ number, status })), labels, progress }
}
