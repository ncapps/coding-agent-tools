import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan, type Card, type Column, type Snapshot, type SnapshotIssue } from "../scripts/planner.ts";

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

test("an issue with a matching local branch and no open pull request is In progress", () => {
  assert.equal(columnOf(fixture("column-rules"), 4), "In progress");
});

test("an issue with a matching origin branch only is In progress", () => {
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

test("an open Bug issue with sub-issues is a spec", () => {
  assert.equal(cardOf(fixture("specs"), 24).isSpec, true);
});

test("an open Feature issue is a spec, even labelled ready-for-agent and without sub-issues", () => {
  assert.equal(cardOf(fixture("specs"), 23).isSpec, true);
});

test("tickets and ideas are not specs", () => {
  const specs = fixture("specs");
  assert.deepEqual(
    [21, 22, 25, 26].map((n) => cardOf(specs, n).isSpec),
    [false, false, false, false],
  );
});

test("a spec with tickets is In progress", () => {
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

test("spec #7 with tickets #11-#22: the spec is In progress, its tickets Ready, the idea in Backlog", () => {
  const board = plan(fixture("spec-7")).cards.map(({ number, column, isSpec }) => [number, column, isSpec]);
  assert.deepEqual(board, [
    [7, "In progress", true],
    [9, "Backlog", false],
    [11, "Ready", false],
    [12, "Ready", false],
    [13, "Ready", false],
    [14, "Ready", false],
    [15, "Ready", false],
    [16, "Ready", false],
    [17, "Ready", false],
    [18, "Ready", false],
    [19, "Ready", false],
    [20, "Ready", false],
    [21, "Ready", false],
    [22, "Ready", false],
  ]);
});

// Flags, click commands and the recommendation (#28). Small inline snapshots keep
// each case's GitHub truth next to its assertion.

function issue(number: number, fields: Partial<SnapshotIssue> = {}): SnapshotIssue {
  return {
    number,
    title: `Issue ${number}`,
    state: "OPEN",
    labels: [],
    issueType: null,
    parent: null,
    subIssues: [],
    openSubIssues: [],
    openBlockers: [],
    pullRequests: [],
    boardItem: null,
    ...fields,
  };
}

function snapshotOf(...issues: SnapshotIssue[]): Snapshot {
  return { issues, branches: ["main", "origin/main"] };
}

test("a ticket with an open blocker is Ready, flagged blocked with its blockers, has no click and is never recommended", () => {
  const snapshot = snapshotOf(issue(40, { issueType: "Task", labels: ["ready-for-agent"], openBlockers: [38, 39] }), issue(49, { title: "Idea" }));
  const card = cardOf(snapshot, 40);
  assert.equal(card.column, "Ready");
  assert.deepEqual(card.flags, [{ kind: "blocked", blockers: [38, 39] }]);
  assert.equal(card.command, null);
  assert.equal(plan(snapshot).recommendation, 49);
});

test("a needs-info issue is in Backlog, flagged waiting on you, has no click and is never recommended", () => {
  const snapshot = snapshotOf(issue(41, { labels: ["needs-info"] }), issue(49, { title: "Idea" }));
  const card = cardOf(snapshot, 41);
  assert.equal(card.column, "Backlog");
  assert.deepEqual(card.flags, [{ kind: "waiting-on-you" }]);
  assert.equal(card.command, null);
  assert.equal(plan(snapshot).recommendation, 49);
});

test("a spec with tickets is In progress, has no click and is never recommended", () => {
  const snapshot = snapshotOf(
    issue(42, { issueType: "Feature", title: "Spec: with tickets", subIssues: [43] }),
    issue(43, { state: "CLOSED", parent: 42 }),
    issue(49, { title: "Idea" }),
  );
  const card = cardOf(snapshot, 42);
  assert.equal(card.column, "In progress");
  assert.equal(card.command, null);
  assert.equal(plan(snapshot).recommendation, 49);
});

test("a spec whose tickets are all closed stays In progress, flagged ready to close, with no click", () => {
  // Like spec #24: every sub-issue closed, the spec still open. Closing it is the maintainer's call.
  const snapshot = snapshotOf(
    issue(24, { issueType: "Feature", title: "Spec: board", subIssues: [27, 28, 29], openSubIssues: [], boardItem: { status: "In progress" } }),
    issue(49, { title: "Idea", boardItem: { status: "Backlog" } }),
  );
  const card = cardOf(snapshot, 24);
  assert.equal(card.column, "In progress");
  assert.deepEqual(card.flags, [{ kind: "ready-to-close" }]);
  assert.equal(card.command, null);
  assert.equal(plan(snapshot).recommendation, 49);
  assert.deepEqual(plan(snapshot).sync, [], "the flag doesn't move the card");
});

test("a spec with an open ticket is not flagged ready to close", () => {
  const snapshot = snapshotOf(issue(30, { issueType: "Feature", title: "Spec: half done", subIssues: [31, 32], openSubIssues: [32] }));
  assert.deepEqual(cardOf(snapshot, 30).flags, []);
});

test("an In review spec whose tickets are all closed is not flagged: merging its pull request closes it", () => {
  const snapshot = snapshotOf(
    issue(33, { issueType: "Feature", title: "Spec: last step", subIssues: [34], pullRequests: [{ number: 500, state: "OPEN" }] }),
  );
  const card = cardOf(snapshot, 33);
  assert.equal(card.column, "In review");
  assert.deepEqual(card.flags, []);
  assert.notEqual(card.command, null);
});

test("an issue without sub-issues is never flagged ready to close", () => {
  assert.deepEqual(cardOf(snapshotOf(issue(35, { issueType: "Feature", title: "Spec: no tickets yet" })), 35).flags, []);
});

test("a spec without tickets has the to-tickets command", () => {
  const snapshot = snapshotOf(issue(44, { issueType: "Feature", title: "Spec: no tickets yet", labels: ["ready-for-agent"] }));
  assert.equal(cardOf(snapshot, 44).command, "/mattpocock-skills:to-tickets #44");
});

test("a ready-for-agent ticket starts implement", () => {
  const snapshot = snapshotOf(issue(45, { issueType: "Task", labels: ["ready-for-agent"] }));
  assert.equal(cardOf(snapshot, 45).command, "/mattpocock-skills:implement #45");
});

test("a ready-for-human ticket starts a session that loads it and leaves the maintainer in charge", () => {
  const snapshot = snapshotOf(issue(46, { issueType: "Task", labels: ["ready-for-human"] }));
  assert.equal(
    cardOf(snapshot, 46).command,
    "Read ticket #46 (gh issue view 46 --comments) and summarise it. It is ready-for-human: wait for my instructions and do not start the work yourself.",
  );
});

test("an In review card's command reviews its open pull request", () => {
  const snapshot = snapshotOf(
    issue(47, {
      issueType: "Task",
      labels: ["ready-for-agent"],
      pullRequests: [
        { number: 101, state: "CLOSED" },
        { number: 102, state: "OPEN" },
      ],
    }),
  );
  assert.equal(
    cardOf(snapshot, 47).command,
    "/mattpocock-skills:code-review origin/main, on pull request #102 for #47. First run gh pr checkout 102, so HEAD is the pull request.",
  );
});

test("a Backlog idea starts grilling that ends with to-spec and closes the idea with a link to the spec", () => {
  const snapshot = snapshotOf(issue(48, { labels: ["needs-triage"] }));
  assert.equal(
    cardOf(snapshot, 48).command,
    "/mattpocock-skills:grill-with-docs #48. When the grilling is done, run /mattpocock-skills:to-spec in this session, then close #48 with a comment linking the spec it produced.",
  );
});

/** Recommendations in the order they come: plan, take the recommended issue off the board, repeat. */
function recommendations(snapshot: Snapshot): [number, string][] {
  const found: [number, string][] = [];
  let issues = snapshot.issues;
  for (;;) {
    const { recommendation, reason } = plan({ ...snapshot, issues });
    if (recommendation === null) return found;
    found.push([recommendation, reason]);
    issues = issues.filter((i) => i.number !== recommendation);
  }
}

function recommendationOrder(snapshot: Snapshot): number[] {
  return recommendations(snapshot).map(([number]) => number);
}

test("recommendations: In review (oldest pull request first), then Ready, then Backlog specs, then ideas (oldest first)", () => {
  const snapshot = snapshotOf(
    issue(50, { title: "Idea" }),
    issue(51, { issueType: "Feature", title: "Spec: no tickets" }),
    issue(52, { issueType: "Task", labels: ["ready-for-agent"] }),
    issue(53, { issueType: "Task", labels: ["ready-for-agent"], pullRequests: [{ number: 205, state: "OPEN" }] }),
    issue(54, { issueType: "Task", labels: ["ready-for-agent"], pullRequests: [{ number: 204, state: "OPEN" }] }),
    issue(55, { title: "Idea" }),
    issue(56, { issueType: "Feature", title: "Spec: no tickets" }),
  );
  assert.deepEqual(recommendationOrder(snapshot), [54, 53, 52, 51, 56, 50, 55]);
});

test("Ready recommendations: the oldest spec's tickets in sub-issue order, then the next spec's, then tickets without a spec by number", () => {
  const ticket = (number: number, parent: number | null) => issue(number, { issueType: "Task", labels: ["ready-for-agent"], parent });
  const snapshot = snapshotOf(
    ticket(57, 1), // Its spec is closed, so not on the board: it counts as a ticket without a spec.
    ticket(58, null),
    issue(60, { issueType: "Feature", title: "Spec: older", subIssues: [64, 62, 63], openSubIssues: [64, 62, 63] }),
    issue(61, { issueType: "Feature", title: "Spec: newer", subIssues: [66, 65], openSubIssues: [66, 65] }),
    ticket(62, 60),
    ticket(63, 60),
    ticket(64, 60),
    ticket(65, 61),
    ticket(66, 61),
    ticket(67, null),
  );
  assert.deepEqual(recommendationOrder(snapshot), [64, 62, 63, 66, 65, 57, 58, 67]);
});

test("with no clickable card there is no recommendation, and the reason says why", () => {
  const nothingToStart = plan({
    issues: [
      issue(70, { issueType: "Task", labels: ["ready-for-agent"], openBlockers: [71] }),
      issue(71, { labels: ["needs-info"] }),
      issue(72, { issueType: "Task", labels: ["ready-for-agent"] }),
      issue(73, { issueType: "Feature", title: "Spec: with tickets", subIssues: [72], openSubIssues: [72] }),
      issue(74, { issueType: "Feature", title: "Spec: all tickets closed", subIssues: [75] }),
    ],
    branches: ["feat/72-started"],
  });
  assert.equal(nothingToStart.recommendation, null);
  // The ready-to-close spec #74 counts once, as in progress, not also as flagged.
  assert.equal(nothingToStart.reason, "Nothing to start: 2 flagged, 3 in progress.");

  const empty = plan({ issues: [], branches: [] });
  assert.equal(empty.recommendation, null);
  assert.equal(empty.reason, "Nothing to start: there are no open issues.");
});

test("each recommendation comes with a one-line reason", () => {
  const snapshot = snapshotOf(
    issue(80, { title: "Idea" }),
    issue(81, { issueType: "Feature", title: "Spec: no tickets" }),
    issue(82, { issueType: "Feature", title: "Spec: with tickets", subIssues: [83], openSubIssues: [83] }),
    issue(83, { issueType: "Task", labels: ["ready-for-agent"], parent: 82 }),
    issue(84, { issueType: "Task", labels: ["ready-for-human"] }),
    issue(85, { issueType: "Task", labels: ["ready-for-agent"], pullRequests: [{ number: 300, state: "OPEN" }] }),
  );
  assert.deepEqual(recommendations(snapshot), [
    [85, "Pull request #300 for #85 is the oldest waiting for review; reviews come first."],
    [83, "#83 is the next ready ticket of #82, the oldest spec with a ready ticket."],
    [84, "#84 is the lowest-numbered ready ticket outside a spec, and no spec has one that can be started."],
    [81, "Spec #81 is the oldest with no tickets yet, and no ticket can be started."],
    [80, "#80 is the oldest idea, and no review, ticket or spec can be started."],
  ]);
});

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
      issue(95, { issueType: "Task", labels: ["ready-for-agent"], parent: 97, boardItem: { status: "Ready" } }),
      issue(96, { issueType: "Task", labels: ["ready-for-agent"], parent: 97, boardItem: { status: "In progress" } }),
      issue(97, { issueType: "Feature", title: "Spec: with tickets", subIssues: [95, 96], openSubIssues: [95, 96], boardItem: { status: "In progress" } }),
      issue(98, { issueType: "Task", labels: ["ready-for-agent"], pullRequests: [{ number: 401, state: "OPEN" }], boardItem: { status: "In review" } }),
    ],
    branches: ["feat/96-started"],
  });
  assert.deepEqual(matching.sync, []);
});

test("sync: a card on the board with no Status is moved from none to the planner's column", () => {
  const snapshot = snapshotOf(issue(99, { title: "Idea", boardItem: { status: null } }));
  assert.deepEqual(plan(snapshot).sync, [{ kind: "move", issue: 99, from: null, to: "Backlog" }]);
});

// Issue types (#41): the type alone decides whether an issue is a spec or a ticket.

test("an untyped issue with a ready label is in Backlog, not Ready", () => {
  assert.equal(columnOf(snapshotOf(issue(101, { labels: ["ready-for-agent"] })), 101), "Backlog");
});

test("an untyped issue with sub-issues is not a spec: it is in Backlog with the grilling command, never flagged ready to close", () => {
  const card = cardOf(snapshotOf(issue(102, { subIssues: [103], openSubIssues: [] })), 102);
  assert.deepEqual([card.isSpec, card.column, card.flags], [false, "Backlog", []]);
  assert.match(card.command ?? "", /^\/mattpocock-skills:grill-with-docs #102\./);
});

test("an untyped issue In progress on its branch is not flagged ready to close, even with all its sub-issues closed", () => {
  const snapshot = { issues: [issue(104, { subIssues: [105], openSubIssues: [] })], branches: ["feat/104-started"] };
  const card = cardOf(snapshot, 104);
  assert.deepEqual([card.column, card.flags], ["In progress", []]);
});

test("Feature and Bug specs: without tickets in Backlog with to-tickets, with tickets In progress with no click", () => {
  const snapshot = snapshotOf(
    issue(110, { issueType: "Feature" }),
    issue(111, { issueType: "Bug" }),
    issue(112, { issueType: "Feature", subIssues: [114], openSubIssues: [114] }),
    issue(113, { issueType: "Bug", subIssues: [115], openSubIssues: [115] }),
  );
  const board = [110, 111, 112, 113].map((n) => {
    const { isSpec, column, command } = cardOf(snapshot, n);
    return [n, isSpec, column, command];
  });
  assert.deepEqual(board, [
    [110, true, "Backlog", "/mattpocock-skills:to-tickets #110"],
    [111, true, "Backlog", "/mattpocock-skills:to-tickets #111"],
    [112, true, "In progress", null],
    [113, true, "In progress", null],
  ]);
});

test("Tasks: with ready-for-agent or ready-for-human they are Ready tickets; with no ready label they are in Backlog", () => {
  const snapshot = snapshotOf(
    issue(120, { issueType: "Task", labels: ["ready-for-agent"] }),
    issue(121, { issueType: "Task", labels: ["ready-for-human"] }),
    issue(122, { issueType: "Task", labels: ["needs-triage"] }),
  );
  const board = [120, 121, 122].map((n) => {
    const { isSpec, column } = cardOf(snapshot, n);
    return [n, isSpec, column];
  });
  assert.deepEqual(board, [
    [120, false, "Ready"],
    [121, false, "Ready"],
    [122, false, "Backlog"],
  ]);
});

test("an untyped issue titled Spec: is not a spec: it is an idea in Backlog with the grilling command", () => {
  const card = cardOf(snapshotOf(issue(130, { title: "Spec: not typed yet" })), 130);
  assert.deepEqual([card.isSpec, card.column], [false, "Backlog"]);
  assert.match(card.command ?? "", /^\/mattpocock-skills:grill-with-docs #130\./);
});

test("a Feature spec labelled ready-for-agent is still a spec and never Ready", () => {
  const card = cardOf(snapshotOf(issue(131, { issueType: "Feature", labels: ["ready-for-agent"] })), 131);
  assert.deepEqual([card.isSpec, card.column, card.command], [true, "Backlog", "/mattpocock-skills:to-tickets #131"]);
});
