// Board syncer: applies the planner's sync actions to the board with GraphQL
// mutations through `gh api`. It writes only the board's items and their Status:
// never labels, issue state or relationships.
//
// Not `gh project item-add` or `item-edit`: those refuse a token without the
// `read:org` and `read:discussion` scopes, and the board's token has only `project`.

import { execFileSync } from "node:child_process";
import type { Board } from "./fetch.ts";
import type { SyncAction } from "./planner.ts";

const ADD_ITEM = `
mutation($projectId: ID!, $contentId: ID!) {
  addProjectV2ItemById(input: {projectId: $projectId, contentId: $contentId}) { item { id } }
}`;

const SET_STATUS = `
mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
  updateProjectV2ItemFieldValue(
    input: {projectId: $projectId, itemId: $itemId, fieldId: $fieldId, value: {singleSelectOptionId: $optionId}}
  ) { projectV2Item { id } }
}`;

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
  const contentId = board.issueIds.get(issue);
  if (contentId === undefined) throw new Error(`#${issue} is not one of the repo's open issues.`);
  const output = graphql(ADD_ITEM, { projectId: board.id, contentId }, cwd);
  return (JSON.parse(output) as { data: { addProjectV2ItemById: { item: { id: string } } } }).data.addProjectV2ItemById.item.id;
}

function setStatus(board: Board, itemId: string, status: string, cwd: string): void {
  const optionId = board.statusOptions.get(status)!;
  graphql(SET_STATUS, { projectId: board.id, itemId, fieldId: board.statusFieldId, optionId }, cwd);
}

/** Runs a GraphQL mutation with `gh api`. Variables are passed as strings. */
function graphql(query: string, variables: Record<string, string>, cwd: string): string {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [key, value] of Object.entries(variables)) args.push("-f", `${key}=${value}`);
  return execFileSync("gh", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
