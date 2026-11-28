---
name: next-issue
description: Sync the board to each issue's column, recommend the next issue, then show every open issue under its column, with flags, the command that starts each one, and what the sync changed.
disable-model-invocation: true
---

# /next-issue

Recommend the next issue with a one-line reason, then show the board: every open issue under its column (Backlog, Ready, In progress, In review, Done), worked out from live GitHub and git data. Each run first makes the board (the GitHub project linked to this repo) match those columns. Cards carry flags (blocked, waiting on you), and each card that can be started has a `claude "<command>"` line that starts the right stage for it.

1. From the repository root, run:

   ```sh
   mise exec -- node .claude/skills/next-issue/scripts/board.ts
   ```

   It reads issues and the board with `gh` and branches with `git`, then adds missing issues to the board and moves cards in the wrong column. It writes only the board's items and their Status, never labels, issue state or relationships. Done when it exits 0 and prints a `Next:` line, the five column headings, then a `Board sync:` line listing each add and move.

   If no project or several are linked to the repo, it says so on stderr, exits 1 and changes nothing.

2. Show its output to the user exactly as printed, in a `text` code block, with no commentary. If the command fails, show its error instead, along with any output it printed, and stop.

The column, flag, command, recommendation and sync rules live in `scripts/planner.ts`, and are the only source of truth for them.
