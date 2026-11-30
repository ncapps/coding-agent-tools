// Board planner: works out each issue's column from a snapshot of GitHub data, and
// the sync actions that make the board match.
// Pure: no network or disk access. The Snapshot and Plan types are the contract
// between the fetcher, the planner and the syncer; keep them small and stable.

/** GitHub truth, as gathered by the snapshot fetcher. */
export interface Snapshot {
  issues: SnapshotIssue[];
  /** Branch names on GitHub, e.g. `feat/27-board`. */
  branches: string[];
}

export interface SnapshotIssue {
  number: number;
  title: string;
  state: IssueState;
  labels: string[];
  /** The issue's type, which records its role: Feature or Bug for a spec, Task for a ticket (once it has a ready label), null when not planned yet. */
  issueType: IssueType;
  /** Sub-issue numbers, in order. */
  subIssues: number[];
  /** Issues that block this one, open or closed. */
  blockers: { number: number; state: IssueState }[];
  /** Pull requests that close this issue. */
  pullRequests: { number: number; state: PullRequestState }[];
  /** The issue's item on the board, or null when the issue isn't on it. */
  boardItem: { status: string | null } | null;
}

export type IssueState = "OPEN" | "CLOSED";

export type IssueType = "Task" | "Feature" | "Bug" | null;

export type PullRequestState = "OPEN" | "CLOSED" | "MERGED";

export type Column = "Backlog" | "Blocked" | "Ready" | "In progress" | "In review" | "Done";

/** The board's columns, in board order. */
export const COLUMNS: readonly Column[] = ["Backlog", "Blocked", "Ready", "In progress", "In review", "Done"];

export interface Plan {
  /** One card per snapshot issue, in snapshot order. */
  cards: Card[];
  /** What the board needs to match the cards' columns, in snapshot order. Empty when it already matches. */
  sync: SyncAction[];
}

export interface Card {
  number: number;
  column: Column;
}

/** A change to the board: add an issue in a column, or move its card from its current Status (null: none). */
export type SyncAction =
  | { kind: "add"; issue: number; to: Column }
  | { kind: "move"; issue: number; from: string | null; to: Column };

const READY_LABELS = ["ready-for-agent", "ready-for-human"];

/** An issue branch, `<type>/<N>-<slug>` (docs/git-workflow.md). Captures N. */
const ISSUE_BRANCH = /^[a-z]+\/(\d+)-[^/]+$/;

export function plan(snapshot: Snapshot): Plan {
  const issuesWithBranch = issueNumbersInBranches(snapshot.branches);
  const planned = snapshot.issues.map((issue) => ({
    issue,
    card: { number: issue.number, column: columnOf(issue, issuesWithBranch.has(issue.number)) },
  }));
  return {
    cards: planned.map(({ card }) => card),
    sync: planned.flatMap(({ issue, card }) => syncActionsOf(issue, card)),
  };
}

/** The column rules, in order: first match wins. */
function columnOf(issue: SnapshotIssue, hasBranch: boolean): Column {
  if (issue.state === "CLOSED") return "Done";
  if (issue.pullRequests.some((pr) => pr.state === "OPEN")) return "In review";
  if (issue.labels.includes("needs-info")) return "Blocked";
  if (isTicket(issue) && hasBranch) return "In progress";
  if (isSpec(issue) && issue.subIssues.length > 0) return "In progress";
  if (isTicket(issue) && issue.blockers.some((blocker) => blocker.state === "OPEN")) return "Blocked";
  if (isTicket(issue)) return "Ready";
  return "Backlog";
}

/** The truth wins: an issue missing from the board is added, and a card whose Status differs from its column is moved. */
function syncActionsOf(issue: SnapshotIssue, card: Card): SyncAction[] {
  if (issue.boardItem === null) return [{ kind: "add", issue: issue.number, to: card.column }];
  if (issue.boardItem.status === card.column) return [];
  return [{ kind: "move", issue: issue.number, from: issue.boardItem.status, to: card.column }];
}

function issueNumbersInBranches(branches: string[]): Set<number> {
  const numbers = new Set<number>();
  for (const branch of branches) {
    const match = ISSUE_BRANCH.exec(branch);
    if (match?.[1]) numbers.add(Number(match[1]));
  }
  return numbers;
}

/** A spec is an open issue typed Feature or Bug. Its title and sub-issues don't count. */
function isSpec(issue: SnapshotIssue): boolean {
  return issue.state === "OPEN" && (issue.issueType === "Feature" || issue.issueType === "Bug");
}

/** A ticket is an open issue typed Task that carries a ready label. */
function isTicket(issue: SnapshotIssue): boolean {
  if (issue.state !== "OPEN" || issue.issueType !== "Task") return false;
  return issue.labels.some((label) => READY_LABELS.includes(label));
}
