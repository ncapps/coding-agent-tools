import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan, type Snapshot } from "../scripts/planner.ts";
import { renderPanel } from "../scripts/panel.ts";

function fixture(name: string): Snapshot {
  const url = new URL(`./fixtures/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Snapshot;
}

/** The HTML of issue N's card in the panel's columns. */
function cardHtml(html: string, issue: number): string {
  const match = new RegExp(`<li data-issue="${issue}"[^>]*>[\\s\\S]*?</li>`).exec(html);
  assert.ok(match, `no card for #${issue}`);
  return match[0];
}

/** The commands carried by copy buttons in a piece of panel HTML, unescaped. */
function copiedCommands(html: string): string[] {
  return [...html.matchAll(/<button[^>]*data-command="([^"]*)"/g)].map(([, command]) => unescape(command ?? ""));
}

function unescape(text: string): string {
  return text
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

test("a clickable card has one copy button carrying its exact command", () => {
  const html = renderPanel(plan(fixture("spec-7")), []);
  assert.deepEqual(copiedCommands(cardHtml(html, 11)), ["/mattpocock-skills:implement #11"]);
});

test("flagged, In progress and Done cards have no copy button", () => {
  const spec7 = renderPanel(plan(fixture("spec-7")), []);
  assert.deepEqual(copiedCommands(cardHtml(spec7, 12)), [], "blocked #12");
  assert.deepEqual(copiedCommands(cardHtml(spec7, 7)), [], "spec #7 in progress");
  const rules = renderPanel(plan(fixture("column-rules")), []);
  assert.deepEqual(copiedCommands(cardHtml(rules, 1)), [], "closed #1");
});

test("titles and commands are HTML-escaped, and the copied command is exact", () => {
  const command = `Read "#5" & say <hi> 'now'`;
  const html = renderPanel(
    {
      cards: [{ number: 5, title: `<script>alert("x")</script> & co`, column: "Ready", isSpec: false, flags: [], command }],
      recommendation: 5,
      reason: "Because <b>reasons</b> & more.",
      sync: [],
    },
    ["Board sync: <none>"],
  );
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co"), "title not escaped");
  assert.ok(html.includes("Because &lt;b&gt;reasons&lt;/b&gt; &amp; more."), "reason not escaped");
  assert.ok(html.includes("Board sync: &lt;none&gt;"), "sync line not escaped");
  assert.deepEqual(copiedCommands(cardHtml(html, 5)), [command]);
});

/** The panel's HTML before its first column. */
function topHtml(html: string): string {
  const end = html.indexOf("<section");
  assert.notEqual(end, -1, "no columns");
  return html.slice(0, end);
}

test("the recommendation comes first, with its title, reason and copy button", () => {
  const planned = plan(fixture("spec-7"));
  const top = topHtml(renderPanel(planned, []));
  assert.ok(top.includes("#11"), "no number");
  assert.ok(top.includes("Validate a decision graph file"), "no title");
  assert.ok(top.includes(planned.reason), "no reason");
  assert.deepEqual(copiedCommands(top), ["/mattpocock-skills:implement #11"]);
});

test("with no recommendation, the top says why and has no copy button", () => {
  const html = renderPanel(
    { cards: [], recommendation: null, reason: "Nothing to start: there are no open issues.", sync: [] },
    [],
  );
  const top = topHtml(html);
  assert.ok(top.includes("Nothing to start: there are no open issues."));
  assert.deepEqual(copiedCommands(top), []);
});

test("the five columns appear in board order, each with its card count", () => {
  const html = renderPanel(plan(fixture("column-rules")), []);
  const headings = [...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map(([, text]) => text);
  assert.deepEqual(headings, ["Backlog (0)", "Ready (2)", "In progress (2)", "In review (2)", "Done (2)"]);
});

test("cards show their flags and mark specs", () => {
  const html = renderPanel(plan(fixture("spec-7")), []);
  assert.match(cardHtml(html, 12), /blocked by #11/);
  assert.match(cardHtml(html, 7), /spec/);
  assert.doesNotMatch(cardHtml(html, 11), /blocked|spec/);
});

test("a spec whose tickets are all closed shows the ready-to-close flag", () => {
  const html = renderPanel(
    plan({
      issues: [
        {
          number: 24,
          title: "Spec: board",
          state: "OPEN",
          labels: [],
          issueType: "Feature",
          parent: null,
          subIssues: [27, 28],
          openSubIssues: [],
          openBlockers: [],
          pullRequests: [],
          boardItem: { status: "In progress" },
        },
      ],
      branches: [],
    }),
    [],
  );
  assert.match(cardHtml(html, 24), /all tickets done: close it/);
  assert.deepEqual(copiedCommands(cardHtml(html, 24)), []);
});
