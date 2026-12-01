#!/usr/bin/env bash
# UserPromptSubmit hook: a prompt starting `/mattpocock-skills:implement #N`
# creates the ticket's branch on GitHub, linked to issue N, and checks it out
# (ADR 0004). The naming rules are in docs/git-workflow.md, "Start a ticket".
#
# Other prompts pass through untouched. Once a prompt matches, any failure
# blocks it (exit 2), so no work lands on the wrong branch.

set -euo pipefail

input=$(cat)
prompt=$(jq -r '.prompt // ""' <<<"$input")

if [[ ! $prompt =~ ^[[:space:]]*/mattpocock-skills:implement[[:space:]]+#([0-9]+)([[:space:]]|$) ]]; then
  exit 0
fi
number=${BASH_REMATCH[1]}

fail() {
  echo "start-ticket hook: $*" >&2
  exit 2
}
trap 'fail "unexpected error on line $LINENO"' ERR

cwd=$(jq -r '.cwd // empty' <<<"$input")
if [[ -n $cwd ]]; then cd "$cwd" || fail "can't cd to $cwd"; fi

ticket=$(gh issue view "$number" --json title,parent) || fail "can't read issue #$number"
title=$(jq -r '.title' <<<"$ticket")
parent=$(jq -r '.parent.number // empty' <<<"$ticket")

type=feat
if [[ -n $parent ]]; then
  parent_type=$(gh issue view "$parent" --json issueType --jq '.issueType.name // ""') ||
    fail "can't read parent spec #$parent of issue #$number"
  if [[ $parent_type == Bug ]]; then type=fix; fi
fi

slug=$(printf '%s' "$title" |
  LC_ALL=C tr '[:upper:]' '[:lower:]' |
  LC_ALL=C sed -E "s/'//g; s/[^a-z0-9]+/-/g; s/^-+//; s/-+$//" |
  cut -d- -f1-5)
[[ -n $slug ]] || fail "can't make a branch slug from the title of issue #$number"

branch="$type/$number-$slug"

on_github=false
if git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then on_github=true; fi

# gh issue develop also checks out a branch that is already on GitHub.
if develop_output=$(gh issue develop "$number" --name "$branch" --checkout 2>&1); then
  :
elif $on_github; then
  # It can still fail for an existing branch, e.g. a local branch of that name that
  # tracks nothing. Check out the one on GitHub directly.
  git fetch --quiet origin "$branch" || fail "can't fetch $branch"
  git switch --quiet "$branch" >&2 || fail "branch $branch is on GitHub but can't be checked out"
else
  fail "gh issue develop $number --name $branch --checkout failed: $develop_output"
fi

if $on_github; then
  echo "Resumed issue #$number: branch $branch was already on GitHub and is checked out."
else
  echo "Started issue #$number: created branch $branch on GitHub, linked to the issue, and checked it out."
fi
