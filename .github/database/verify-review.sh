#!/usr/bin/env bash
# Compare bytes only. Never execute a file supplied by a PR workflow.
set -euo pipefail
repo="repos/$GITHUB_REPOSITORY"
pr=$(gh api "$repo/commits/$GITHUB_SHA/pulls" | jq -er --arg sha "$GITHUB_SHA" '
  [.[] | select(.merged_at and .merge_commit_sha == $sha and .base.ref == "main")]
  | if length == 1 then .[0] else error("Expected one merged PR into main") end')
number=$(jq -r .number <<< "$pr")
head=$(jq -r .head.sha <<< "$pr")
# Correlation in workflow_runs[].pull_requests can be empty after a branch is
# deleted or when a PR comes from a fork. Also bind the artifact to the PR below.
run=$(gh api "$repo/actions/workflows/database.yml/runs?event=pull_request&head_sha=$head&per_page=100" |
  jq -er --arg head "$head" --argjson number "$number" '
    [.workflow_runs[] | select(.head_sha == $head and
      ((.pull_requests | length) == 0 or any(.pull_requests[]; .number == $number)))]
    | max_by(.id) | if .conclusion == "success" then .id else error("No successful PR check for this revision") end')
id=$(gh api "$repo/actions/runs/$run/artifacts" |
  jq -er --arg name "preview-$number-$head" '
    [.artifacts[] | select(.name == $name and (.expired | not))]
    | if length == 1 then .[0].id else error("Missing or expired PR preview") end')
gh api "$repo/actions/artifacts/$id/zip" > "$RUNNER_TEMP/review.zip"
for file in plan.json migration.sql; do
  unzip -p "$RUNNER_TEMP/review.zip" "$file" | cmp - "$RUNNER_TEMP/preview/$file" || {
    echo "::error::Merged change differs from the reviewed $file. Stop and review a new preview."
    exit 1
  }
done
echo "Verified PR #$number at $head against Actions run $run." >> "$GITHUB_STEP_SUMMARY"
