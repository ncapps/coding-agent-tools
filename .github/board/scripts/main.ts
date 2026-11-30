// Board sync entry point: fetch → plan → sync, then print what changed.
// Run from the repository root: node .github/board/scripts/main.ts
// Exits 1, with the error on stderr, when the fetch fails or a board change fails.

import { fetchSnapshot, type Fetched } from "./fetch.ts";
import { plan, type SyncAction } from "./planner.ts";
import { syncBoard } from "./sync.ts";

let fetched: Fetched;
try {
  fetched = fetchSnapshot();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
const { board, snapshot } = fetched;
const { applied, error } = syncBoard(board, plan(snapshot).sync);
const titles = new Map(snapshot.issues.map((issue) => [issue.number, issue.title]));
const width = Math.max(0, ...applied.map((action) => `#${action.issue}`.length));

const where = `project #${board.number} ${board.title}`;
if (applied.length === 0 && error === null) {
  console.log(`Board sync: ${where} already matches`);
} else {
  const count = `${applied.length} ${applied.length === 1 ? "change" : "changes"}`;
  console.log([`Board sync: ${count} to ${where}${error === null ? "" : ", then stopped"}`, ...applied.map(changeRow)].join("\n"));
}
if (error !== null) {
  console.error(error.message);
  process.exitCode = 1; // Not process.exit(): it can cut off the output when stdout is a pipe.
}

function changeRow(action: SyncAction): string {
  const number = `#${action.issue}`.padEnd(width);
  const change = action.kind === "add" ? `added to ${action.to}` : `moved ${action.from ?? "(no Status)"} → ${action.to}`;
  return `  ${number}  ${change}  ${titles.get(action.issue) ?? ""}`.trimEnd();
}
