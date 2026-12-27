# How the work moves

This page is for `monorithm/design`, `monorithm/react`, and `monorithm/flutter`. Their work is on one board: [Monorithm Experience Language](https://github.com/orgs/monorithm/projects/3).

## The three levels

| Level | Issue type | What it is | Story points |
| --- | --- | --- | --- |
| Epic | `Epic` | A large result with two or more stories | No. A comment shows the sum of its stories |
| Story | `Feature`, `Bug`, or `Task` | One result that a person can examine | Yes |
| Sub-task | `Sub-task` | One step of one story | No |

- `Feature`: something new for a user, or for the developer of an app.
- `Bug`: a behavior that is not correct.
- `Task`: work that a user does not see, for example a test, a text, or a decision.

A story is a sub-issue of its epic, and a sub-task is a sub-issue of its story. All three are in the same repository. A small story can also have no epic.

If a story must have a change in a different repository, make a second story there. Then set the first story as "blocked by" the second one.

## Story points

Points tell the size of a story, not its hours. Compare the story with these examples.

| Points | Example |
| ---: | --- |
| 1 | One value or one text, with its test |
| 2 | One clear defect in one component |
| 3 | A small component, for example the meter. Or a defect that must have a different correction for each browser |
| 5 | A component with a popup or with many states, for example the select. Or three to four small components |
| 8 | A large component, for example the data table. Or one base system with its tests |

If a story has more than 8 points, divide it into two or more stories.

Set the points in the field "Story points", in the sidebar of the issue. If you do not see this field, select "Add field".

## Priority

The priority is the field "Priority" of the board. Set it on the board. A member of the organization also sees a field "Priority" on the page of an issue. Do not use that field, because it does not change the board.

- High: the result is not correct for many users, or other work waits for this story.
- Medium: the usual priority.
- Low: a small or rare problem, or an improvement that can wait.

## The lifecycle

```mermaid
stateDiagram-v2
  state "In progress" as Progress
  state "In review" as Review
  state "Not planned" as No
  [*] --> Backlog: new issue
  Backlog --> Todo: select it
  Todo --> Progress: link a draft pull request
  Progress --> Review: mark it as ready
  Review --> Progress: change it back to a draft
  Review --> Done: merge
  Backlog --> No: close it with a cause
  Done --> Backlog: open it again
```

The diagram shows the usual path of a story, from Backlog to Done. The statuses are those of the issues in GitHub, and the board has the same ones.

| Status | Meaning | What moves an issue here |
| --- | --- | --- |
| Backlog | Known work that nobody selected | GitHub, for a new issue, and for an issue that opens again |
| Todo | The next work | A person. GitHub also does it when you assign the issue to a person |
| In progress | Somebody works on it | GitHub, when a draft pull request has `Closes #<number>` for the issue. The bot, when a sub-issue starts |
| In review | The work is ready, and its checks run | GitHub, when you mark the pull request as ready for review. The bot, when each sub-issue is closed |
| Done | The change is on `main` | GitHub, at the merge. A person, for an epic, and for a story with no open pull request |
| Not planned | Closed with no change | A person, with the cause in a comment |
| Duplicate | A different issue has the same work | A person, with a link to that issue |

- To select a story, open the issue and set its status to Todo, below the title. Take the story with the highest priority that nothing blocks.
- If a pull request in review becomes a draft again, or closes with no merge, GitHub moves the issue back to In progress.
- If you stop the work, close the pull request. Then set the issue to Todo or Backlog, because GitHub does not do this.
- Some stories have no pull request, for example a decision or a setting. A person sets each status of such a story. When its list "Done when" is true, write the result in a comment, and close the issue as completed.
- A story has the label `blocked` while a different open issue blocks it. It keeps its status.
- GitHub also has the status Draft. Do not use it: the board does not have it, and the bot counts it as Backlog.

### Before a story goes to Todo

- It has a type and story points.
- It has a list "Done when". A person can answer each line with yes or no.
- Nothing blocks it, or you also select the story that blocks it.

### Before a story closes

- Each line of "Done when" is true.
- If the change is in code, a new test fails without it.
- Each check of the pull request is green.
- Each sub-task is closed, or this pull request closes it.

## What the bots do

GitHub does this work itself:

- It moves the status of an issue with its pull request, as in the table above.
- It adds a sub-issue to the board when its parent is there. An issue form adds a new issue, if you have the permission to change the board.
- It gives a new issue the status Backlog.

The board bot (`.github/actions/board/`) runs after a change of a status, a type, or a field of an issue. It also runs each three hours. It does this work:

- It adds the label `needs triage` to an open issue with no type or with a closed parent. A story with no points and a sub-task with no story also get this label. When you correct the issue, the bot removes the label.
- It adds the label `blocked` to an issue while a different open issue blocks it. When nothing blocks the issue, the bot writes a comment and removes the label.
- It moves a story to In progress when one of its sub-tasks starts. When each sub-task of a story in progress is closed, and one or more of them are done, it moves the story to In review. A person then compares the result with the list "Done when", and closes the story. If the work needs a correction, add a sub-task, and the bot moves the story back. The bot does not do this while an open pull request closes the story, because then GitHub moves it.
- It moves an epic to In progress when one of its stories starts or is done. When each story is closed, it moves the epic to In review.
- It writes the progress of each epic in one comment, in story points.

A check of each pull request, "The pull request has an issue", fails when the pull request closes no issue. If a small correction has no issue, add the label `no issue`.

## A pull request

1. Find the issue, or make one. Make sure that it is ready.
2. Make a branch from `main`. Start the first line of each commit with its type, for example `feat:`, `fix:`, or `docs:`.
3. When the work starts, open the pull request as a draft.
4. In its text, write `Closes #<number>` for the story. If the story has more than one pull request, make a sub-task for each one. Then each pull request closes its sub-task, and only the last one also closes the story.
5. When each line of "Done when" is true, mark the pull request as ready for review. If the pull request closes only a sub-task, do this when the work of that sub-task is complete.
6. When each check is green and the branch is up to date with `main`, select "Rebase and merge".

In `monorithm/react`, a merge with a commit of the type `feat` or `fix` also publishes the next version. GitHub shows this version in the part "Development" of the issue.

If you do not have write access, make the issue with a form. A maintainer adds it to the board, sets its points, and selects it. A maintainer also moves the status of the issue for your pull request.

## Commands

You can also do this work in a terminal, with `gh` 2.94.0 or a newer version. This example makes a story in the epic 80, gives it 3 points, and selects it.

```sh
number=$(gh issue create -R monorithm/react --type Bug --parent 80 --title "..." --body-file story.md | grep -oE '[0-9]+$')
gh api "repos/monorithm/react/issues/$number/issue-field-values" -X POST -F 'issue_field_values[][field_id]=52021093' -F 'issue_field_values[][value]=3'
gh api "repos/monorithm/react/issues/$number" -X PATCH -f status=Todo
```

The number `52021093` is the ID of the field "Story points".

A number such as `#17` is an issue of the same repository. For an issue of a different repository, write its full address:

```sh
gh issue edit 30 -R monorithm/flutter --add-blocked-by https://github.com/monorithm/design/issues/17
```

In the text of a pull request, write `Closes monorithm/design#17`.
