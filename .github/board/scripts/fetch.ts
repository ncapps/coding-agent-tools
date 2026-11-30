// Snapshot fetcher: gathers the board planner's input from live GitHub data with
// `gh`, and finds the board the syncer writes to. It only reads, runs no `git`,
// and holds no column logic: that is the planner's.

import { execFileSync } from "node:child_process";
import type { IssueState, IssueType, PullRequestState, Snapshot, SnapshotIssue } from "./planner.ts";

const BOARD_QUERY = `
query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    url
    projectsV2(first: 10) {
      totalCount
      nodes {
        id
        number
        title
        owner { ... on User { login } ... on Organization { login } }
        field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } }
      }
    }
  }
}`;

const ITEMS_QUERY = `
query($id: ID!, $endCursor: String) {
  node(id: $id) {
    ... on ProjectV2 {
      items(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          content { ... on Issue { number repository { nameWithOwner } } }
          fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } }
      }
    }
  }
}`;

const ISSUES_QUERY = `
query($owner: String!, $name: String!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 50, after: $endCursor, states: OPEN, orderBy: {field: CREATED_AT, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        title
        state
        labels(first: 100) { nodes { name } }
        issueType { name }
        subIssues(first: 100) { nodes { number } }
        blockedBy(first: 100) { nodes { number state } }
        closedByPullRequestsReferences(first: 100, includeClosedPrs: true) { nodes { number state } }
      }
    }
  }
}`;

/** The GitHub project linked to the repo, with what the board syncer needs to write to it. */
export interface Board {
  /** Project node ID. */
  id: string;
  number: number;
  title: string;
  /** Login of the user or organization that owns the project. */
  owner: string;
  /** The repo's URL; an issue's URL is `<repositoryUrl>/issues/<N>`. */
  repositoryUrl: string;
  statusFieldId: string;
  /** Status option IDs by option name, e.g. `Ready`. */
  statusOptions: Map<string, string>;
  /** Board item IDs by issue number, for this repo's issues on the board. */
  itemIds: Map<number, string>;
}

interface Repo {
  owner: string;
  name: string;
}

/** What the fetcher gathers: the planner's input, and the board the syncer writes to. */
export interface Fetched {
  snapshot: Snapshot;
  board: Board;
}

interface BoardPage {
  data: {
    repository: {
      url: string;
      projectsV2: {
        totalCount: number;
        nodes: {
          id: string;
          number: number;
          title: string;
          owner: { login: string };
          field: { id: string; options: { id: string; name: string }[] } | Record<string, never> | null;
        }[];
      };
    };
  };
}

interface ItemsPage {
  data: {
    node: {
      items: {
        nodes: {
          id: string;
          content: { number?: number; repository?: { nameWithOwner: string } } | null;
          fieldValueByName: { name?: string } | null;
        }[];
      };
    };
  };
}

interface IssueNode {
  number: number;
  title: string;
  state: IssueState;
  labels: { nodes: { name: string }[] };
  issueType: { name: string } | null;
  subIssues: { nodes: { number: number }[] };
  blockedBy: { nodes: { number: number; state: IssueState }[] };
  closedByPullRequestsReferences: { nodes: { number: number; state: PullRequestState }[] };
}

interface IssuesPage {
  data: { repository: { issues: { nodes: IssueNode[] } } };
}

/** Item ID and Status of one of this repo's issues on the board. */
interface BoardItem {
  id: string;
  status: string | null;
}

/**
 * Fetches the snapshot and the board for the repo named by `GITHUB_REPOSITORY`
 * (`owner/name`, set in GitHub Actions), or else the repo checked out in `cwd`.
 * Throws, before reading anything else, when no project or several are linked to the repo.
 */
export function fetchSnapshot(cwd: string = process.cwd()): Fetched {
  const repo = currentRepo(cwd);
  const { board, items } = fetchBoard(repo, cwd);
  const issues = fetchOpenIssues(repo, cwd).map((node) => toSnapshotIssue(node, items.get(node.number)));
  return { snapshot: { issues, branches: fetchBranches(repo, cwd) }, board };
}

function currentRepo(cwd: string): Repo {
  const [owner, name] = process.env.GITHUB_REPOSITORY?.split("/") ?? [];
  if (owner && name) return { owner, name };
  // Hand runs only: `gh` reads the checkout's git remotes to find the repo.
  const view = JSON.parse(run("gh", ["repo", "view", "--json", "owner,name"], cwd)) as { owner: { login: string }; name: string };
  return { owner: view.owner.login, name: view.name };
}

function fetchBoard(repo: Repo, cwd: string): { board: Board; items: Map<number, BoardItem> } {
  const page = JSON.parse(graphql(BOARD_QUERY, { ...repo }, cwd)) as BoardPage;
  const { url: repositoryUrl, projectsV2 } = page.data.repository;
  const slug = `${repo.owner}/${repo.name}`;
  if (projectsV2.totalCount === 0) {
    throw new Error(`No GitHub project is linked to ${slug}, so there is no board to sync. Link the board to the repo, then run the board sync again.`);
  }
  if (projectsV2.totalCount > 1) {
    const projects = projectsV2.nodes.map((p) => `#${p.number} ${p.title}`).join(", ");
    throw new Error(`${projectsV2.totalCount} GitHub projects are linked to ${slug} (${projects}), so the board is ambiguous. Unlink all but the board, then run the board sync again.`);
  }
  const project = projectsV2.nodes[0]!;
  if (project.field === null || !("options" in project.field)) {
    throw new Error(`The project linked to ${slug}, #${project.number} ${project.title}, has no single-select Status field, so it can't be the board.`);
  }
  const items = fetchBoardItems(project.id, slug, cwd);
  const board: Board = {
    id: project.id,
    number: project.number,
    title: project.title,
    owner: project.owner.login,
    repositoryUrl,
    statusFieldId: project.field.id,
    statusOptions: new Map(project.field.options.map((option) => [option.name, option.id])),
    itemIds: new Map([...items].map(([number, item]) => [number, item.id])),
  };
  return { board, items };
}

/** The board's items for this repo's issues, by issue number. Draft issues and other repos' issues are left out. */
function fetchBoardItems(projectId: string, slug: string, cwd: string): Map<number, BoardItem> {
  const pages = JSON.parse(graphql(ITEMS_QUERY, { id: projectId }, cwd, true)) as ItemsPage[];
  const items = new Map<number, BoardItem>();
  for (const node of pages.flatMap((page) => page.data.node.items.nodes)) {
    const number = node.content?.number;
    if (number === undefined || node.content?.repository?.nameWithOwner !== slug) continue;
    items.set(number, { id: node.id, status: node.fieldValueByName?.name ?? null });
  }
  return items;
}

function fetchOpenIssues(repo: Repo, cwd: string): IssueNode[] {
  const pages = JSON.parse(graphql(ISSUES_QUERY, { ...repo }, cwd, true)) as IssuesPage[];
  return pages.flatMap((page) => page.data.repository.issues.nodes);
}

function toSnapshotIssue(node: IssueNode, boardItem: BoardItem | undefined): SnapshotIssue {
  return {
    number: node.number,
    title: node.title,
    state: node.state,
    labels: node.labels.nodes.map((label) => label.name),
    issueType: toIssueType(node.issueType),
    subIssues: node.subIssues.nodes.map((sub) => sub.number),
    blockers: node.blockedBy.nodes.map((blocker) => ({ number: blocker.number, state: blocker.state })),
    pullRequests: node.closedByPullRequestsReferences.nodes.map((pr) => ({ number: pr.number, state: pr.state })),
    boardItem: boardItem === undefined ? null : { status: boardItem.status },
  };
}

/** The issue's type, or null when it has none. Any type other than Task, Feature or Bug plays no role, so it counts as none. */
function toIssueType(type: { name: string } | null): IssueType {
  const name = type?.name;
  return name === "Task" || name === "Feature" || name === "Bug" ? name : null;
}

/** The repo's branch names on GitHub, read through the API. */
function fetchBranches(repo: Repo, cwd: string): string[] {
  const output = run("gh", ["api", "--paginate", `repos/${repo.owner}/${repo.name}/branches?per_page=100`, "--jq", ".[].name"], cwd);
  return output.split("\n").filter((line) => line.length > 0);
}

/** Runs a GraphQL query with `gh api`. Paginated queries return every page, as a JSON array. */
function graphql(query: string, variables: Record<string, string>, cwd: string, paginate = false): string {
  const args = ["api", "graphql", ...(paginate ? ["--paginate", "--slurp"] : [])];
  for (const [key, value] of Object.entries(variables)) args.push("-F", `${key}=${value}`);
  return run("gh", [...args, "-f", `query=${query}`], cwd);
}

function run(command: string, args: string[], cwd: string): string {
  return execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}
