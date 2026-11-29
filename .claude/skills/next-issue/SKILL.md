---
name: next-issue
description: Sync the board to each issue's column, recommend the next issue, then show every open issue under its column, with flags, the command that starts each one, and what the sync changed. The desktop app shows a panel with copy buttons; the terminal CLI shows text.
disable-model-invocation: true
---

# /next-issue

Recommend the next issue with a one-line reason, then show the board: every open issue under its column (Backlog, Ready, In progress, In review, Done), worked out from live GitHub and git data. Each run first makes the board (the GitHub project linked to this repo) match those columns. Cards carry flags (blocked, waiting on you, and "all tickets done: close it" on an In progress spec whose sub-issues are all closed), and each card that can be started has the command that starts the right stage for it.

In the Claude desktop app the board is an inline panel, and each card that can be started has a button that copies its command. In the terminal CLI it is text, with a `claude "<command>"` line per card.

1. Pick the form. If the `mcp__visualize__show_widget` tool is available (loaded or deferred), you are in the desktop app: use the panel. Otherwise use text.

2. From the repository root, run the script. For the panel:

   ```sh
   mise exec -- node .claude/skills/next-issue/scripts/board.ts --panel
   ```

   For text:

   ```sh
   mise exec -- node .claude/skills/next-issue/scripts/board.ts
   ```

   It reads issues and the board with `gh` and branches with `git`, then adds missing issues to the board and moves cards in the wrong column. It writes only the board's items and their Status, never labels, issue state or relationships.

   - Text: done when it exits 0 and prints a `Next:` line, the five column headings, then a `Board sync:` line listing each add and move.
   - Panel: done when it exits 0 and prints one HTML fragment, ending with a `<script>` block.

   If no project or several are linked to the repo, it says so on stderr, exits 1, prints nothing on stdout and changes nothing. If a board change fails, it still prints the board, with the sync line ending ", then stopped", and exits 1 with the error on stderr.

3. Show the result.
   - Nothing on stdout: show the error in a `text` code block, and stop.
   - Text: show its output exactly as printed, in a `text` code block, with no commentary. If it exited 1, show the error in a second `text` code block after it.
   - Panel: load `mcp__visualize__show_widget` if it is deferred, and call it with title `next_issue_board` and the script's whole output, unchanged, as `widget_code`. If the tool asks you to call its `read_me` first, do, but don't change the panel: it is already styled. Write nothing else, before or after, except: if it exited 1, show the error in a `text` code block after the panel.

A copy button copies its card's command: a slash command, or for a `ready-for-human` ticket a prompt. To start that stage, open a new session in its own worktree and paste the command as the first message. Don't start sessions for the cards yourself: a session you start doesn't get the command as a slash command, so the stage's skill wouldn't load.

The column, flag, command, recommendation and sync rules live in `scripts/planner.ts`, and are the only source of truth for them.
