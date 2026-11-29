// Panel renderer: the board as an HTML fragment for the desktop app's inline panel
// (passed as is to the visualize show_widget tool). Pure: no network or disk access.
// Each card that can be started gets a button that copies its command; the maintainer
// pastes it as a new session's first message, so the stage's skill loads for real.

import { COLUMNS, type Card, type Flag, type Plan } from "./planner.ts";

const STYLE = `<style>
.nb-next{background:var(--bg-neutral);border-radius:var(--radius);padding:1rem;margin:0 0 1.25rem}
.nb-label{font-size:13px;color:var(--text-secondary);margin:0}
.nb-title{font-size:16px;font-weight:500;margin:2px 0 4px}
.nb-reason{font-size:14px;color:var(--text-secondary);margin:0 0 12px}
.nb-col{margin:0 0 1rem}
.nb-col h3{font-size:14px;font-weight:500;color:var(--text-secondary);margin:0 0 4px}
.nb-col ul{list-style:none;margin:0;padding:0}
.nb-card{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:0.5px solid var(--border);font-size:14px;line-height:1.4}
.nb-num{color:var(--text-muted);min-width:2.5em;font-variant-numeric:tabular-nums}
.nb-text{flex:1;min-width:0}
.nb-badge{font-size:12px;padding:1px 8px;border-radius:var(--radius);margin-left:6px;white-space:nowrap}
.nb-kind{background:var(--bg-neutral);color:var(--text-secondary)}
.nb-flag{background:var(--bg-warning);color:var(--text-warning)}
.nb-none,.nb-foot{font-size:13px;color:var(--text-muted);margin:0;padding:6px 0;border-top:0.5px solid var(--border)}
.nb-card button{font-size:13px;padding:2px 10px;white-space:nowrap}
</style>`;

const SCRIPT = `<script>
document.querySelectorAll("button[data-command]").forEach(function (button) {
  var label = button.textContent;
  button.addEventListener("click", function () {
    var command = button.getAttribute("data-command");
    function done(ok) {
      if (!ok) {
        var field = document.createElement("input");
        field.readOnly = true;
        field.value = command;
        field.style.cssText = "width:100%;margin-top:6px;font-family:var(--font-mono);font-size:12px";
        button.replaceWith(field);
        field.select();
        return;
      }
      button.textContent = "Copied";
      setTimeout(function () { button.textContent = label; }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(command).then(function () { done(true); }, function () { done(legacyCopy(command)); });
    } else {
      done(legacyCopy(command));
    }
  });
});
function legacyCopy(text) {
  var area = document.createElement("textarea");
  area.value = text;
  document.body.appendChild(area);
  area.select();
  var ok = false;
  try { ok = document.execCommand("copy"); } catch (e) {}
  area.remove();
  return ok;
}
</script>`;

/** The panel's HTML: the recommendation, then the columns in board order, then the sync lines. */
export function renderPanel(plan: Plan, syncLines: string[]): string {
  const open = plan.cards.filter((card) => card.column !== "Done").length;
  const recommended = plan.cards.find((card) => card.number === plan.recommendation);
  const summary = recommended
    ? `Board: next issue #${recommended.number}, ${open} open issues by column.`
    : `Board: nothing to start, ${open} open issues by column.`;
  const columns = COLUMNS.map((column) => {
    const cards = plan.cards.filter((card) => card.column === column);
    const items = cards.length > 0 ? `<ul>${cards.map(cardItem).join("")}</ul>` : `<p class="nb-none">None</p>`;
    return `<section class="nb-col"><h3>${column} (${cards.length})</h3>${items}</section>`;
  });
  const foot = [...syncLines, "Copy a command, then paste it as the first message of a new session in its own worktree."];
  return [
    STYLE,
    `<h2 class="sr-only">${escape(summary)}</h2>`,
    nextBlock(recommended, plan.reason),
    ...columns,
    ...foot.map((line) => `<p class="nb-foot">${escape(line)}</p>`),
    SCRIPT,
  ].join("\n");
}

function nextBlock(card: Card | undefined, reason: string): string {
  const title = card ? `<p class="nb-title">#${card.number} ${escape(card.title)}</p>` : `<p class="nb-title">Nothing to start</p>`;
  const button = card?.command ? copyButton(card.command, "Copy command") : "";
  return `<div class="nb-next"><p class="nb-label">Next</p>${title}<p class="nb-reason">${escape(reason)}</p>${button}</div>`;
}

function cardItem(card: Card): string {
  const badges = [
    ...(card.isSpec ? [`<span class="nb-badge nb-kind">spec</span>`] : []),
    ...card.flags.map((flag) => `<span class="nb-badge nb-flag">${escape(flagText(flag))}</span>`),
  ].join("");
  const button = card.command === null ? "" : copyButton(card.command, "Copy");
  return `<li data-issue="${card.number}" class="nb-card"><span class="nb-num">#${card.number}</span><span class="nb-text">${escape(card.title)}${badges}</span>${button}</li>`;
}

/** A flag as the board shows it, in the panel and in the text. */
export function flagText(flag: Flag): string {
  switch (flag.kind) {
    case "blocked":
      return `blocked by ${flag.blockers.map((n) => `#${n}`).join(", ")}`;
    case "waiting-on-you":
      return "waiting on you";
    case "ready-to-close":
      return "all tickets done: close it";
  }
}

function copyButton(command: string, label: string): string {
  return `<button type="button" data-command="${escape(command)}" title="${escape(command)}">${label}</button>`;
}

/** Escapes text for HTML content and double- or single-quoted attributes. */
function escape(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
