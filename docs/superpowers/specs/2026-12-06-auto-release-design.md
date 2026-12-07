# Release by one manual workflow run

- Status: approved
- Date: 2026-12-06

## Intent

Cutting a release is manual today: bump `package.json`, rename `## Unreleased`
in the CHANGELOG, commit, annotated tag, push the tag. `release.yml` then
verifies the tag and publishes the GitHub release. The owner wants those steps
done by one click, when they decide, so that several merged PRs ship together
as one release.

## Goals

- One manual run of a workflow ("Release") does the whole release: checks,
  version bump, CHANGELOG rewrite, release commit, annotated tag, publish.
- The version bump is derived from the Conventional Commits since the last
  tag. There is no input to override it.
- The tag stays annotated, the release notes stay the CHANGELOG section, and
  `release.yml` keeps every check it has today.
- Tests, lint and format pass before anything is tagged.
- A dry run prints the version and the notes and pushes nothing.
- With nothing under `## Unreleased`, the run fails with a clear message.

## Non-goals / anti-goals

- No release on push to `main`: merging a PR never releases (considered and
  dropped: the owner wants to batch several PRs into one release).
- No npm publish (ADR-0003), no PAT or GitHub App secret: the release uses
  `GITHUB_TOKEN` only.
- The CHANGELOG is not generated from commits. It stays hand-written (the
  rule in `AGENTS.md`).
- No weaker tag verification in `release.yml`. A lightweight tag or a release
  with empty notes is a failure, not a fallback.
- No `bump` input (considered, rejected: the commits decide).

## Constraints

- Tags pushed with `GITHUB_TOKEN` do not trigger other workflows, but
  `workflow_dispatch` does. That is why the new workflow starts `release.yml`
  explicitly.
- `main` has no branch protection today. The bot pushes to it directly; if
  protection is added later the bot needs a bypass.
- CHANGELOG headings are `## vX.Y.Z — YYYY-MM-DD`; the `awk` in `release.yml`
  matches `^## vX.Y.Z `. The new heading must keep that shape.
- Generated `package.json` and `CHANGELOG.md` must pass `prettier --check`.
- Zero runtime dependencies (ADR-0001): the release logic uses `node:` only
  and is not shipped (`files` already excludes `scripts/`).

## Approaches

1. **release-please.** Release PR plus generated changelog. Rejected: it
   overwrites the curated CHANGELOG, changes the heading format, and creates
   lightweight tags that `release.yml` refuses.
2. **Own workflow, manual trigger (chosen).** One `workflow_dispatch` run;
   `release.yml` stays the single publisher.
3. **Own workflow on every push to `main`, gated on Unreleased.** Fully
   automatic, but one release per merged PR and no way to batch. Rejected by
   the owner.
4. **semantic-release / changesets.** Heavy, replaces the CHANGELOG flow.
   Rejected.

## Design

**`scripts/release.mjs`** (Node, `node:` only). Pure functions, each covered
by a spec, plus a thin `main` that does the git and file work:

- `hasUnreleased(changelog)`: true if the `## Unreleased` section has any
  non-blank line.
- `decideBump(commits, currentVersion)`: from commit subjects and bodies
  since the last tag. A `!` after the type or a `BREAKING CHANGE` footer is
  breaking; `feat` is minor; anything else is patch. While the version is
  `0.x`, breaking is a minor bump; from `1.0.0` it is major. Merge commits are
  ignored (`git log --no-merges`), so merge and squash both work.
- `rewriteChangelog(changelog, version, date)`: an empty `## Unreleased` on
  top, then `## vX.Y.Z — date` holding the previous Unreleased body.
- `bumpPackageVersion(packageJson, version)`: sets `version`, keeps the
  file's formatting.

**`.github/workflows/release-auto.yml`** (title "Cut release")

- Trigger: `workflow_dispatch` only, with one input, `dry_run` (boolean,
  default `true`, so a stray click previews instead of publishing).
- `concurrency` group `release-auto`, `cancel-in-progress: false`.
- `permissions: contents: write, actions: write`.
- Steps:
  1. Checkout `main` with full history and tags; fail if the run is not on
     `main`.
  2. Fail with "nothing to release" if `hasUnreleased` is false.
  3. Compute the version (`decideBump`) and the notes. With `dry_run`, print
     both and stop; the dry run does not run the checks.
  4. Run the checks by calling `ci.yml` as a reusable workflow (it gains a
     `workflow_call` trigger), so there is one definition of "green".
  5. `bumpPackageVersion` and `rewriteChangelog`.
  6. Commit `chore(release): vX.Y.Z` as `github-actions[bot]`, create the
     annotated tag, and push branch and tag together with `--atomic`. A
     non-fast-forward `main` fails the push with no tag; run it again.
  7. `gh workflow run release.yml --ref vX.Y.Z`.

**`release.yml`**: add the `workflow_dispatch` trigger. Its checks run
unchanged, since `GITHUB_REF_NAME` is the tag when dispatched with
`--ref vX.Y.Z`.

**Owner flow**: merge PRs with their Unreleased entries as today. When a
release is wanted: Actions, "Cut release", Run workflow on `main`, `dry_run` on to
preview, then off to publish. From a terminal:
`gh workflow run release-auto.yml -f dry_run=false`.

**Failure modes**

- Checks fail: nothing is tagged; fix on `main` and run again.
- The dispatch in step 7 fails after the tag is pushed: re-run it by hand
  with `gh workflow run release.yml --ref vX.Y.Z`.

**Docs**: a new ADR (0006) records the one-click release and amends the last
bullet of ADR-0003 ("a tag workflow publishes the notes") to say a workflow
now creates the tag.

## First run

Merging this change releases nothing. The first run, when the owner wants it,
will bump minor from `v0.3.0` (there are `feat` commits since). Run the dry
run first.

## Left to the builder

- Exact git commands and the `workflow_call` wiring in `ci.yml`.
- Adding `scripts/**/*.spec.mjs` to the vitest `include`.
- Wording of the ADR.
