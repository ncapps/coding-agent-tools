# 0003. The factory picks up only Task-type issues labelled `ready-for-agent`

- **Status:** accepted
- **Date:** 2026-11-29

## Context

Upstream `to-spec` puts the `ready-for-agent` label on the spec issue, the same label `to-tickets` puts on each ticket. The factory was going to pick up every open issue labelled `ready-for-agent` (brief §4, Phase 1 spec), so it would treat a spec as a ticket and try to implement it whole (#26).

Nothing on an issue recorded its role. The board and `/next-issue` guessed: an issue with sub-issues or a `Spec:` title was a spec. A spec with no tickets yet and no such title looked like a ticket.

GitHub issue types (Task, Bug, Feature by default) now record each issue's role in this repo. The tracker doc (`docs/agents/issue-tracker.md`, "Issue types") sets the rules: every ticket is a Task, a spec is a Feature or a Bug, and an untyped issue isn't planned yet.

The upstream skills are vendored, not forked, so the fix should not depend on changing how `to-spec` labels a spec.

## Decision

The factory picks up an issue only if all three hold:

1. It is open.
2. Its issue type is **Task**.
3. It carries `ready-for-agent`, applied by a trusted collaborator.

A Feature or Bug issue labelled `ready-for-agent` is a spec, and the factory ignores it. An untyped issue is not planned yet, and the factory ignores it too.

This is part of the factory's contract with every consumer project: the consumer repo must have a Task issue type, and its tickets must use it.

Specs keep the `ready-for-agent` label. `to-spec` needs no override.

## Alternatives considered

| Option | Why not |
|---|---|
| Tell `to-spec` not to label specs | Forks or overrides an upstream skill, and a spec labelled by hand would still be picked up |
| Skip issues that have sub-issues or a `Spec:` title | A guess. A spec with no tickets yet and an ordinary title slips through, and a title is easy to get wrong |
| A separate label for specs | Adds a label outside the triage vocabulary that every skill and human must remember. The issue type already exists and shows in GitHub's UI and filters |
| A custom issue type for specs | Custom types are per organisation. The default Task, Bug and Feature types are enough |

## Consequences

- A spec can never be implemented whole by mistake, whatever its labels.
- The issue type is the one source of truth for role. `/next-issue` will read it instead of sub-issues and titles (#41).
- A ticket created without `--type Task` is silently skipped by the factory. Once `/next-issue` reads types, its board shows such a ticket in Backlog rather than Ready, which is where the maintainer notices.
- Every consumer project needs the Task type. **(verify)** It is unclear whether an organisation can rename or remove the default Task type. If it can, the factory must report a clear error for a project without one. Check current GitHub docs before the factory's pickup is built.
- Settles #26.
