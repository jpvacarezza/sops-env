# ADR-0006: Releases are cut by one manual workflow run

- Status: accepted
- Date: 2026-12-06

## Context

A release took six manual steps: bump `package.json`, rename `## Unreleased`
in the CHANGELOG, commit, create an annotated tag, push it. `release.yml`
then verified the tag and published the GitHub release. The owner wants one
click, taken when they decide, so that several merged PRs ship as one release.
Releasing on every push to `main` was considered and dropped for that reason.

## Decision

- A workflow, "Cut release" (`release-auto.yml`), runs only on
  `workflow_dispatch`, on `main`. Merging a PR never releases.
- Its `dry_run` input defaults to `true`: it prints the version and the notes
  and stops. With `dry_run` off it runs `ci.yml` as a reusable workflow, then
  `scripts/release.mjs` bumps `package.json`, moves `## Unreleased` under
  `## vX.Y.Z — date`, commits `chore(release): vX.Y.Z` and creates the
  annotated tag; the workflow pushes branch and tag together (`--atomic`).
- The bump comes from the Conventional Commits since the last tag: `feat` is
  minor, anything else patch, a breaking change is minor while the version is
  `0.x` and major from `1.0.0`. There is no override input.
- With nothing under `## Unreleased` the run fails with "nothing to release".
- `release.yml` stays the only publisher and keeps all its checks. A tag
  pushed with `GITHUB_TOKEN` triggers no workflow, so "Cut release" starts it
  with `workflow_dispatch` on the tag. No PAT or app secret is added.

Owner flow: Actions, "Cut release", Run workflow on `main`, `dry_run` on to
preview and off to publish; or `gh workflow run release-auto.yml -f
dry_run=false`.

## Consequences

- A bot commit lands on `main`. If branch protection is added, the bot needs a
  bypass.
- If the dispatch fails after the tag is pushed, start the publisher by hand:
  `gh workflow run release.yml --ref vX.Y.Z`.
- The CHANGELOG stays hand-written; only the heading and the empty Unreleased
  section are generated.
- Amends ADR-0003: the tag is now created by a workflow, not by hand.

**Amended 2026-12-07.** `main` is protected by the `protect-main` ruleset (pull
request and the `test`, `test-windows`, `security` and `commitlint` checks
required, no bypass). `GITHUB_TOKEN` cannot be a bypass actor, so the first
real run was rejected at the push. The release commit and the tag are now
pushed with a short-lived token of a GitHub App (repository variable
`RELEASE_APP_ID`, secret `RELEASE_APP_PRIVATE_KEY`), minted in the job with
`actions/create-github-app-token`, scoped to this repository and to
`Contents: write`, and listed as a bypass actor of `protect-main`. This
replaces "no PAT or app secret" above. A tag pushed with an App token triggers
`release.yml` by itself, so the explicit `workflow_dispatch` step is gone; the
trigger stays for a manual re-run. The workflow's own `GITHUB_TOKEN` is
read-only.
