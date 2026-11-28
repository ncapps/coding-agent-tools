// `/next-issue` entry point: fetch → plan → sync, then print the recommendation,
// the board as text, and the changes the sync made to the board.
// Run from inside the repository: node .claude/skills/next-issue/scripts/board.ts

import { fetchSnapshot, type Board, type Fetched } from "./fetch.ts";
import { COLUMNS, plan, type Card, type Flag, type SyncAction } from "./planner.ts";
import { syncBoard, type SyncResult } from "./sync.ts";

let fetched: Fetched;
try {
  fetched = fetchSnapshot();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
const { cards, recommendation, reason, sync } = plan(fetched.snapshot);
const synced = syncBoard(fetched.board, sync);
const width = Math.max(0, ...cards.map((card) => `#${card.number}`.length));
const indent = " ".repeat(2 + width + 2);

const recommended = cards.find((card) => card.number === recommendation);
const next = recommended
  ? [`Next: #${recommended.number}  ${recommended.title}`, `  ${reason}`, `  ${claudeLine(recommended.command ?? "")}`]
  : ["Next: nothing", `  ${reason}`];

const sections = COLUMNS.map((column) => {
  const inColumn = cards.filter((card) => card.column === column);
  const rows = inColumn.length > 0 ? inColumn.flatMap(cardRows) : ["  (none)"];
  return [`${column} (${inColumn.length})`, ...rows].join("\n");
});

console.log([next.join("\n"), ...sections, syncSection(fetched.board, synced).join("\n")].join("\n\n"));
if (synced.error !== null) {
  console.error(synced.error.message);
  process.exitCode = 1; // Not process.exit(): it can cut off the board when stdout is a pipe.
}

function syncSection(board: Board, { applied, error }: SyncResult): string[] {
  const where = `project #${board.number} ${board.title}`;
  if (applied.length === 0 && error === null) return [`Board sync: ${where} already matches`];
  const count = `${applied.length} ${applied.length === 1 ? "change" : "changes"}`;
  return [`Board sync: ${count} to ${where}${error === null ? "" : ", then stopped"}`, ...applied.map(changeRow)];
}

function changeRow(action: SyncAction): string {
  const number = `#${action.issue}`.padEnd(width);
  if (action.kind === "add") return `  ${number}  added to ${action.to}`;
  return `  ${number}  moved ${action.from ?? "(no Status)"} → ${action.to}`;
}

function cardRows(card: Card): string[] {
  const number = `#${card.number}`.padEnd(width);
  const flags = card.flags.map((flag) => `  [${flagText(flag)}]`).join("");
  const title = `  ${number}  ${card.isSpec ? "[spec] " : ""}${card.title}${flags}`;
  return card.command === null ? [title] : [title, `${indent}${claudeLine(card.command)}`];
}

function flagText(flag: Flag): string {
  switch (flag.kind) {
    case "blocked":
      return `blocked by ${flag.blockers.map((n) => `#${n}`).join(", ")}`;
    case "waiting-on-you":
      return "waiting on you";
  }
}

/** A `claude "<command>"` line, safe to paste into a POSIX shell. */
function claudeLine(command: string): string {
  return `claude "${command.replace(/[\\"$`]/g, (c) => `\\${c}`)}"`;
}
