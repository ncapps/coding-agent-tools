// Board syncer: applies the planner's sync actions to the board with `gh project`
// commands. It writes only the board's items and their Status: never labels,
// issue state or relationships.

import { execFileSync } from "node:child_process";
import type { Board } from "./fetch.ts";
import type { SyncAction } from "./planner.ts";

export interface SyncResult {
  /** The actions applied, in order. */
  applied: SyncAction[];
  /** Why syncing stopped early, if it did. Actions after the failing one were not applied. */
  error: Error | null;
}

/** Applies `actions` to `board`, in order, stopping at the first failure. */
export function syncBoard(board: Board, actions: SyncAction[], cwd: string = process.cwd()): SyncResult {
  const missing = [...new Set(actions.map((action) => action.to))].filter((column) => !board.statusOptions.has(column));
  if (missing.length > 0) {
    const error = new Error(`The board (project #${board.number}) has no Status option ${missing.map((c) => `"${c}"`).join(", ")}, so nothing was synced.`);
    return { applied: [], error };
  }
  const applied: SyncAction[] = [];
  for (const action of actions) {
    try {
      const itemId = action.kind === "add" ? addItem(board, action.issue, cwd) : board.itemIds.get(action.issue);
      if (itemId === undefined) throw new Error(`#${action.issue} has no item on the board (project #${board.number}).`);
      setStatus(board, itemId, action.to, cwd);
      applied.push(action);
    } catch (cause) {
      return { applied, error: new Error(`Syncing #${action.issue} failed: ${(cause as Error).message}`, { cause }) };
    }
  }
  return { applied, error: null };
}

function addItem(board: Board, issue: number, cwd: string): string {
  const url = `${board.repositoryUrl}/issues/${issue}`;
  const output = gh(["project", "item-add", String(board.number), "--owner", board.owner, "--url", url, "--format", "json"], cwd);
  return (JSON.parse(output) as { id: string }).id;
}

function setStatus(board: Board, itemId: string, status: string, cwd: string): void {
  gh(
    [
      "project", "item-edit",
      "--id", itemId,
      "--project-id", board.id,
      "--field-id", board.statusFieldId,
      "--single-select-option-id", board.statusOptions.get(status)!,
    ],
    cwd,
  );
}

function gh(args: string[], cwd: string): string {
  return execFileSync("gh", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
