# Git workflow

How changes reach `main`. [ADR 0002](adr/0002-git-workflow.md) records why.

There's one maintainer. Claude Code sessions do most of the commits. Claude commits and opens PRs; the maintainer merges.

## Rules

- **Trunk-based.** `main` is protected and always green. Every change goes through a PR, docs included.
- **One issue per PR.** The PR body says `Closes #N`. Keep PRs under about 400 changed lines where practical.
- **Squash merge only.** The PR title becomes the commit on `main`, so it must follow [Conventional Commits](https://www.conventionalcommits.org/).
- **ADRs ship with their decision**, in the same PR.
- **Signed commits** (SSH). Claude Code's `Co-Authored-By` trailer stays in commits.
- **One branch per Claude Code session.** Use git worktrees for parallel sessions.
- **CI is the gate.** Local hooks run fast checks only.
- **Generated code** (CRDs, RBAC, deepcopy) is committed. A CI drift check is added once code exists.
- **Releases** (release-please, `v0.x` tags) start in Phase 1.

## Branch names

`<type>/<issue>-<slug>`, for example `docs/14-phase-0-results`.

| Type | Use for |
|---|---|
| `feat` | New behaviour |
| `fix` | Bug fix |
| `docs` | Docs only |
| `chore` | Tooling, config, housekeeping |
| `refactor` | Code change with no behaviour change |
| `test` | Tests only |
| `ci` | CI workflows |

A ticket's branch takes its type from its parent spec instead (see [Start a ticket](#start-a-ticket)).

The same types are the only ones allowed in PR titles. The `factory/` prefix is reserved for branches the operator creates.

## One-time setup

Install the pinned tools and the git hooks:

```sh
brew install mise
mise install          # tools pinned in .mise.toml
lefthook install      # pre-commit hooks from lefthook.yml
```

Sign commits with your SSH key and register it with GitHub as a signing key:

```sh
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519.pub
git config --global commit.gpgsign true
gh auth refresh -h github.com -s admin:ssh_signing_key
gh ssh-key add ~/.ssh/id_ed25519.pub --type signing --title "<machine> signing"
```

Optional: let `git log --show-signature` verify your own commits locally.

```sh
echo "$(git config user.email) $(cat ~/.ssh/id_ed25519.pub)" >> ~/.ssh/allowed_signers
git config --global gpg.ssh.allowedSignersFile ~/.ssh/allowed_signers
```

## Start a ticket

Work on a ticket starts by creating its branch on GitHub, linked to the issue, before any code is written. The board shows the ticket In progress once GitHub has that branch ([ADR 0004](adr/0004-in-progress-means-a-linked-issue-branch.md)).

```sh
gh issue develop 12 --name feat/12-stage-run-status --checkout
```

- **Type:** from the ticket's parent spec's issue type. Feature → `feat`, Bug → `fix`. No parent spec → `feat`.
- **Slug:** the ticket's title, kebab-cased, first five words.
- If the branch is already on GitHub, `gh issue develop` checks it out.

In a Claude Code session, the project hook `.claude/hooks/start-ticket.sh` does this for you. A prompt starting `/mattpocock-skills:implement #N` creates and checks out the branch before the skill runs. If the hook can't, it blocks the prompt and says why. Other prompts are untouched. The hook needs `gh` and `jq` on the `PATH`.

## Day to day

```sh
git switch main && git pull --ff-only
gh issue develop 12 --name feat/12-stage-run-status --checkout

# work, then commit (hooks run markdownlint and gitleaks on staged files)
git commit -m "feat: add StageRun status conditions"

git push -u origin HEAD
```

Open the PR with a body that follows `.github/pull_request_template.md` and includes `Closes #N`:

```sh
gh pr create --title "feat: add StageRun status conditions" --body "$(cat <<'EOF'
## Summary
...
## Linked issue
Closes #12
EOF
)"
```

Branch commits can be messy; only the PR title lands on `main`. Rebase on `main` rather than merging it in:

```sh
git fetch origin && git rebase origin/main && git push --force-with-lease
```

## Parallel sessions with worktrees

Each Claude Code session gets its own worktree and branch, so sessions never share a working tree.

```sh
gh issue develop 12 --name feat/12-stage-run-status
git fetch origin && git worktree add ../coding-agent-tools-12 feat/12-stage-run-status
cd ../coding-agent-tools-12 && mise install && lefthook install && claude

git worktree list
git worktree remove ../coding-agent-tools-12   # after the PR merges
```

## Merging

The maintainer merges. Wait for all checks to pass, then:

```sh
gh pr merge 12 --squash --delete-branch
```

The repo only allows squash merges. The commit title is the PR title. The body is the branch's commit messages, which keeps the `Co-Authored-By` trailers. GitHub writes them as `Co-authored-by:`. GitHub signs the squash commit, so it shows as Verified.

## CI checks

`.github/workflows/pr.yml` runs on every PR. All five jobs are required checks on `main`.

| Check | Tool | Run it locally |
|---|---|---|
| `pr-title` | amannn/action-semantic-pull-request | — |
| `markdownlint` | markdownlint-cli2 with `.markdownlint.yaml` | `markdownlint-cli2 "**/*.md"` |
| `links` | lychee, offline (relative links and anchors) | `lychee --offline --include-fragments --hidden './**/*.md'` |
| `gitleaks` | gitleaks over the PR's commits | `gitleaks git --redact .` |
| `board` | Typecheck and `node:test` for the board sync's planner | `npm run typecheck && npm test` in `.github/board` |

Actions are pinned to full commit SHAs. Tool versions in `pr.yml` and `board.yml` match `.mise.toml`; change them together. A required check matches by job name, so renaming a job means updating the ruleset in the same change.

## Board sync

`.github/workflows/board.yml` keeps the board up to date. It runs the board sync (`.github/board`), which recomputes every card's column from GitHub data and writes it to the board. It runs when an issue, pull request or branch changes, every 15 minutes, and by hand from the Actions tab. The workflow file lists the exact events.

- **Needs** the repo secret `BOARD_TOKEN`: a classic personal access token with only the `project` scope. `GITHUB_TOKEN` can't reach a user-owned project, so the workflow's own token only reads the repo.
- **Not for forks.** Pull requests from forks don't run the sync, so the secret never runs beside outside code. The schedule picks up their changes.
- **One run at a time.** Runs share the concurrency group `board`. A newer pending run replaces an older one.
- **Main's scripts.** The sync checks out `main`, whatever triggered it. The workflow file itself comes from the triggering ref.
- **Failures** email whoever triggered the run. Scheduled runs belong to whoever last changed the cron line, the maintainer, so a broken sync reaches them. **(verify)**
- **The schedule stops** after 60 days with no activity in a public repo. Re-enable it from the Actions tab. **(verify)**

Run it locally with `gh` signed in to an account that can write to the board:

```sh
node .github/board/scripts/main.ts
```

## Repository settings

Applied by the maintainer with `gh api`, not by agents.

| Setting | Value |
|---|---|
| `main` ruleset | PR required, 0 approvals, the five checks above, linear history, signed commits, no force pushes or deletion, no bypass |
| Merge methods | Squash only; title from PR title, body from commit messages |
| Head branches | Deleted after merge |
| Secret scanning | On, with push protection |
| `BOARD_TOKEN` secret | Classic PAT, `project` scope only, expires after one year |
