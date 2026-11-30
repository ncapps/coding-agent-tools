# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

These labels are also the operator's contract (`docs/brief.md` §5–6). The operator picks up only Task-type issues labelled `ready-for-agent` ([ADR 0003](../adr/0003-factory-picks-up-task-issues.md)), and applies `needs-info` and `ready-for-human`. A spec also carries `ready-for-agent`, but it is typed Feature or Bug, so the operator ignores it. See "Issue types" in [issue-tracker.md](issue-tracker.md). Renaming a label needs an ADR.
