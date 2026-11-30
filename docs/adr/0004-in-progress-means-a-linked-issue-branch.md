# 0004. A ticket is in progress while GitHub has its issue branch

- **Status:** accepted
- **Date:** 2026-11-29

## Context

The board moves to a GitHub Action that keeps every card in the right column from GitHub data alone. The `/next-issue` skill, which synced the board from a local checkout, is removed. The Action needs a signal on GitHub that says a ticket is being worked on, and the same signal must work for the maintainer today and for the factory later.

What the skill used doesn't carry over:

- It counted local branches. An Action can't see them.
- `/ship` pushes the branch when it opens the pull request, so a pushed branch alone would skip In progress and go straight to In review.

GitHub's own model splits ownership from progress. The assignee says who owns an issue. The issue's Development section (a linked branch, then a pull request) shows how far the work has got.

## Decision

A ticket is **in progress** while it is open, GitHub has a branch named `<type>/<N>-<slug>` for it (the naming rule in `docs/git-workflow.md`), and no pull request for it is open. An open pull request moves it to In review, as before.

Work on a ticket starts by creating that branch on GitHub, linked to the issue, before any code is written:

```sh
gh issue develop <N> --name <type>/<N>-<slug> --checkout
```

- **Maintainer:** a Claude Code hook runs this when a session starts `/mattpocock-skills:implement #N`. The upstream skill is not changed.
- **Factory:** the writer creates the linked branch when a StageRun starts, not only when it delivers the draft pull request.

The board reads the branch name. The link is there so the issue itself shows the work has started.

## Alternatives considered

| Option | Why not |
|---|---|
| Assignee | Says who owns the issue, not how far the work has got. The factory's writer is a GitHub App, and an App can't be assigned to an issue |
| Draft pull request means in progress | The factory delivers draft pull requests for review, so its finished work would look unstarted |
| An `in-progress` label | Adds state outside the triage vocabulary that every skill and human must remember to set and clear. A branch already exists for every piece of work |
| Local branches, as `/next-issue` did | Invisible to an Action, and to anyone looking at GitHub |

## Consequences

- The board, the issue page and the factory all agree on what "in progress" means, from GitHub data alone.
- Starting work now pushes an empty branch first. A branch that only exists locally no longer counts.
- Abandoned work stays In progress until its branch is deleted. Deleting the branch puts the ticket back in Ready or Blocked.
- The factory's writer creates a branch at StageRun start. That is within the push permission it already holds, but it happens earlier than before. The Phase 1 spec must include it.
- **(verify)** that a `UserPromptSubmit` hook receives the slash command's text, so it can spot `/mattpocock-skills:implement #N`. If it doesn't, the hook needs a different trigger.
