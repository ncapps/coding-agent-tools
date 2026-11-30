import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COLUMNS, plan, type Card, type Column, type Snapshot, type SnapshotIssue } from "../scripts/planner.ts";

function fixture(name: string): Snapshot {
  const url = new URL(`./fixtures/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Snapshot;
}

function cardOf(snapshot: Snapshot, issue: number): Card {
  const card = plan(snapshot).cards.find((c) => c.number === issue);
  assert.ok(card, `no card for #${issue}`);
  return card;
}

function columnOf(snapshot: Snapshot, issue: number): Column {
  return cardOf(snapshot, issue).column;
}

test("a closed issue is Done", () => {
  assert.equal(columnOf(fixture("column-rules"), 1), "Done");
});

test("an issue with an open pull request that closes it is In review", () => {
  assert.equal(columnOf(fixture("column-rules"), 2), "In review");
});

test("a closed pull request does not put an issue In review", () => {
  assert.equal(columnOf(fixture("column-rules"), 3), "Ready");
});

test("a ticket with its issue branch on GitHub and no open pull request is In progress", () => {
  assert.equal(columnOf(fixture("column-rules"), 4), "In progress");
});

test("an issue branch of any type counts", () => {
  assert.equal(columnOf(fixture("column-rules"), 5), "In progress");
});

test("first match wins: a closed issue with a branch is Done", () => {
  assert.equal(columnOf(fixture("column-rules"), 6), "Done");
});

test("first match wins: an issue with an open pull request and a branch is In review", () => {
  assert.equal(columnOf(fixture("column-rules"), 7), "In review");
});

test("a branch matches only the issue number it names", () => {
  assert.equal(columnOf(fixture("column-rules"), 8), "Ready");
});

test("a branch name matches only as <type>/<N>-<slug>: a remote-tracking name is not an issue branch", () => {
  assert.equal(columnOf(fixture("column-rules"), 16), "Ready");
});

test("only a ticket goes In progress on its branch: an untyped issue with an issue branch is in Backlog", () => {
  assert.equal(columnOf(fixture("column-rules"), 15), "Backlog");
});

test("a ticket with an open blocker is Blocked", () => {
  assert.equal(columnOf(fixture("column-rules"), 9), "Blocked");
});

test("a ticket whose blockers are all closed is Ready", () => {
  assert.equal(columnOf(fixture("column-rules"), 10), "Ready");
});

test("needs-info is Blocked, even with a branch", () => {
  assert.equal(columnOf(fixture("column-rules"), 11), "Blocked");
});

test("first match wins: needs-info with an open pull request is In review", () => {
  assert.equal(columnOf(fixture("column-rules"), 12), "In review");
});

test("an untyped issue is in Backlog, even with a ready label and sub-issues", () => {
  assert.equal(columnOf(fixture("column-rules"), 13), "Backlog");
});

test("a Task without a ready label is in Backlog", () => {
  assert.equal(columnOf(fixture("column-rules"), 14), "Backlog");
});

test("every column is one of the six, in board order", () => {
  assert.deepEqual(COLUMNS, ["Backlog", "Blocked", "Ready", "In progress", "In review", "Done"]);
  for (const name of ["column-rules", "specs", "spec-7"]) {
    for (const card of plan(fixture(name)).cards) assert.ok(COLUMNS.includes(card.column), `#${card.number} in ${card.column}`);
  }
});

test("a Feature or Bug spec with tickets is In progress", () => {
  const specs = fixture("specs");
  assert.equal(columnOf(specs, 20), "In progress");
  assert.equal(columnOf(specs, 24), "In progress");
});

test("a spec without tickets is in Backlog, even labelled ready-for-agent", () => {
  assert.equal(columnOf(fixture("specs"), 23), "Backlog");
});

test("tickets labelled ready-for-agent or ready-for-human are Ready", () => {
  const specs = fixture("specs");
  assert.deepEqual(
    [21, 22, 25].map((n) => columnOf(specs, n)),
    ["Ready", "Ready", "Ready"],
  );
});

test("anything else is in Backlog", () => {
  assert.equal(columnOf(fixture("specs"), 26), "Backlog");
});

test("plan returns only cards and sync actions", () => {
  const planned = plan(fixture("spec-7"));
  assert.deepEqual(Object.keys(planned).sort(), ["cards", "sync"]);
  assert.deepEqual(Object.keys(planned.cards[0]!).sort(), ["column", "number"]);
});

test("spec #7 with tickets #11-#22: the spec is In progress, the unblocked ticket Ready, the rest Blocked, the idea in Backlog", () => {
  const board = plan(fixture("spec-7")).cards.map(({ number, column }) => [number, column]);
  assert.deepEqual(board, [
    [7, "In progress"],
    [9, "Backlog"],
    [11, "Ready"],
    [12, "Blocked"],
    [13, "Blocked"],
    [14, "Blocked"],
    [15, "Blocked"],
    [16, "Blocked"],
    [17, "Blocked"],
    [18, "Blocked"],
    [19, "Blocked"],
    [20, "Blocked"],
    [21, "Blocked"],
    [22, "Blocked"],
  ]);
});

// Small inline snapshots keep each case's GitHub truth next to its assertion.

function issue(number: number, fields: Partial<SnapshotIssue> = {}): SnapshotIssue {
  return {
    number,
    title: `Issue ${number}`,
    state: "OPEN",
    labels: [],
    issueType: null,
    subIssues: [],
    blockers: [],
    pullRequests: [],
    boardItem: null,
    ...fields,
  };
}

function snapshotOf(...issues: SnapshotIssue[]): Snapshot {
  return { issues, branches: ["main"] };
}

// Board sync (#29): the truth wins, so each card whose Status differs from its
// planned column is moved, and each issue missing from the board is added.

test("sync: a card in the wrong column produces exactly one move, from its current Status to the planner's column", () => {
  const snapshot = snapshotOf(
    issue(90, { issueType: "Task", labels: ["ready-for-agent"], boardItem: { status: "Backlog" } }),
    issue(91, { title: "Idea", boardItem: { status: "Backlog" } }),
  );
  assert.deepEqual(plan(snapshot).sync, [{ kind: "move", issue: 90, from: "Backlog", to: "Ready" }]);
});

test("sync: an open issue missing from the board produces exactly one add, with the planner's column", () => {
  const snapshot = snapshotOf(
    issue(92, { issueType: "Task", labels: ["ready-for-agent"], pullRequests: [{ number: 400, state: "OPEN" }] }),
    issue(93, { title: "Idea", boardItem: { status: "Backlog" } }),
  );
  assert.deepEqual(plan(snapshot).sync, [{ kind: "add", issue: 92, to: "In review" }]);
});

test("sync: a board that already matches produces no actions", () => {
  const matching = plan({
    issues: [
      issue(94, { title: "Idea", boardItem: { status: "Backlog" } }),
      issue(95, { issueType: "Task", labels: ["ready-for-agent"], boardItem: { status: "Ready" } }),
      issue(96, { issueType: "Task", labels: ["ready-for-agent"], boardItem: { status: "In progress" } }),
      issue(97, { issueType: "Feature", title: "Spec: with tickets", subIssues: [95, 96], boardItem: { status: "In progress" } }),
      issue(98, { issueType: "Task", labels: ["ready-for-agent"], pullRequests: [{ number: 401, state: "OPEN" }], boardItem: { status: "In review" } }),
    ],
    branches: ["feat/96-started"],
  });
  assert.deepEqual(matching.sync, []);
});

test("sync: a Blocked card on the board in another column gets a move to Blocked", () => {
  const snapshot = snapshotOf(
    issue(100, { issueType: "Task", labels: ["ready-for-agent"], blockers: [{ number: 101, state: "OPEN" }], boardItem: { status: "Ready" } }),
    issue(101, { issueType: "Task", labels: ["ready-for-agent"], boardItem: { status: "Ready" } }),
  );
  assert.deepEqual(plan(snapshot).sync, [{ kind: "move", issue: 100, from: "Ready", to: "Blocked" }]);
});

test("sync: a card on the board with no Status is moved from none to the planner's column", () => {
  const snapshot = snapshotOf(issue(99, { title: "Idea", boardItem: { status: null } }));
  assert.deepEqual(plan(snapshot).sync, [{ kind: "move", issue: 99, from: null, to: "Backlog" }]);
});

