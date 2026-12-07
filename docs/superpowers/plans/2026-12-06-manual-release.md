# Manual release workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One manual GitHub Actions run ("Release") bumps the version, rewrites the CHANGELOG, tags, and publishes, with no step done by hand.

**Architecture:** `scripts/release.mjs` holds pure functions (gate, bump, CHANGELOG and `package.json` rewrite) plus `release({ cwd, dryRun, date })`, which does the local git work (commit and annotated tag, no push). `release-auto.yml` runs it, calls `ci.yml` as a reusable workflow, pushes branch and tag atomically, and dispatches the existing `release.yml`, which stays the only publisher.

**Tech Stack:** Node >= 24 ESM, `node:` only, vitest, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-06-auto-release-design.md`

## Global Constraints

- Zero runtime dependencies; the script imports only `node:` modules (ADR-0001). `scripts/` is not in `package.json` `files`, so it is not shipped.
- Git through `execFileSync` with an argv array. Never a shell string (`.semgrep.yml` rules `sops-env.shell-exec`, `sops-env.spawn-shell-true`, `sops-env.exec-template-string`).
- CHANGELOG heading is exactly `## vX.Y.Z — YYYY-MM-DD` (em dash); `release.yml` matches `^## vX.Y.Z `.
- Tag is annotated, named `vX.Y.Z`; release commit is `chore(release): vX.Y.Z`.
- No PAT or app secret: `GITHUB_TOKEN` only. Workflow permissions `contents: write`, `actions: write`.
- Generated `package.json` and `CHANGELOG.md` pass `prettier --check`.
- Git and GitHub text in English, Conventional Commits. Do not push or tag unless asked.
- No CHANGELOG entry: release tooling is not user-visible to consumers of the CLI.

## Review Focus

1. `## Unreleased` holding only blank lines is "nothing to release", not a release with empty notes.
2. A squash-merge subject (`feat(ui): x (#31)`) counts as `feat`; `feature: x` and a `feat` word in a body do not.
3. Breaking is a minor bump on `0.x` and a major bump from `1.0.0`.
4. Unreleased with entries but no commits since the last tag is a patch bump, not a crash.
5. A nested `"version"` key in `package.json` is untouched, and an Unreleased body with `###` subheadings is carried over byte for byte.

---

### Task 1: Pure release functions

**Files:**

- Create: `scripts/release.mjs`
- Create: `scripts/release.spec.mjs`
- Modify: `vitest.config.mts` (add `'scripts/**/*.spec.mjs'` to `test.include`)

**Interfaces:**

- Produces (all exported from `scripts/release.mjs`):
  - `unreleasedBody(changelog: string): string` — text between `## Unreleased` and the next `## ` heading, trimmed; throws `Error('CHANGELOG has no "## Unreleased" heading')` if the heading is missing.
  - `hasUnreleased(changelog: string): boolean` — true if `unreleasedBody` is non-empty.
  - `decideBump(commits: {subject: string, body: string}[], currentVersion: string): 'major' | 'minor' | 'patch'`
  - `applyBump(version: string, level: 'major' | 'minor' | 'patch'): string`
  - `rewriteChangelog(changelog: string, version: string, date: string): string` — throws `Error('nothing to release')` when `hasUnreleased` is false.
  - `bumpPackageVersion(packageJson: string, version: string): string`

- [ ] **Step 1: Branch and failing specs**

`git switch -c feat/manual-release-workflow`. In `scripts/release.spec.mjs` (vitest globals, as the other specs), write specs with these names and assertions:

- `hasUnreleased is false for blank lines only`: `'# Changelog\n\n## Unreleased\n\n   \n\n## v0.3.0 — 2026-10-17\n\n- a\n'` → `false`; with `- entry` under Unreleased → `true`.
- `decideBump: feat is minor, fix and unknown subjects are patch`: `[{subject:'feat(ui): x (#31)',body:''}]` on `'0.3.0'` → `'minor'`; `[{subject:'fix: y',body:''}]` → `'patch'`; `[{subject:'feature: z',body:'feat: w'}]` → `'patch'`.
- `decideBump: breaking is minor on 0.x and major from 1.0.0`: `fix!: a` and a body line `BREAKING CHANGE: b` each → `'minor'` on `'0.3.0'`, `'major'` on `'1.2.0'`.
- `decideBump: no commits is patch`: `[]` → `'patch'`.
- `applyBump`: `('0.3.0','minor')` → `'0.4.0'`; `('0.3.4','patch')` → `'0.3.5'`; `('1.2.3','major')` → `'2.0.0'`.
- `rewriteChangelog moves Unreleased under the new heading`: result starts `# Changelog\n\n## Unreleased\n\n## v0.4.0 — 2026-12-06\n\n`, contains the old body (including a `### Sub` line) unchanged, and keeps `## v0.3.0 — 2026-10-17` and everything after it identical.
- `rewriteChangelog refuses an empty Unreleased`: throws `nothing to release`.
- `bumpPackageVersion changes only the top-level version`: input with a top-level `"version": "0.3.0"` and a nested `"version": "9.9.9"` under another key → only the top-level one changes; every other byte identical.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test scripts/release`
Expected: FAIL (module `scripts/release.mjs` does not exist).

- [ ] **Step 3: Implement the six functions in `scripts/release.mjs`**

Breaking = subject matches `/^\w+(\([^)]*\))?!:/` or body matches `/^BREAKING[ -]CHANGE:/m`; feat = subject matches `/^feat(\([^)]*\))?!?:/`. Level is the highest found. The `0.x` rule is applied inside `decideBump` (a `major` level on `0.x` becomes `minor`). `bumpPackageVersion` replaces the first line matching `/^  "version": "[^"]*"/m`, throws if none.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test scripts/release && pnpm lint && pnpm format:check`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/release.mjs scripts/release.spec.mjs vitest.config.mts
git commit -m "feat(release): pure functions to bump the version and rewrite the changelog"
```

### Task 2: `release()` and the CLI entry

**Files:**

- Modify: `scripts/release.mjs`
- Modify: `scripts/release.spec.mjs`

**Interfaces:**

- Consumes: the six functions of Task 1.
- Produces: `release(opts: { cwd: string, dryRun: boolean, date?: string }): { version: string, notes: string }`. `date` defaults to today in UTC (`YYYY-MM-DD`). With `dryRun` it only reads. Without it, it writes `package.json` and `CHANGELOG.md`, runs `git add` on those two files, `git commit -m "chore(release): vX.Y.Z"` and `git tag -a vX.Y.Z -m vX.Y.Z`, and never pushes. Throws `nothing to release` before touching anything.
- CLI: `node scripts/release.mjs [--dry-run]` runs `release({ cwd: process.cwd(), dryRun })` only when the file is the entry point (`import.meta.url === pathToFileURL(process.argv[1]).href`), prints `vX.Y.Z` then the notes to stdout, and exits 1 with the error message on stderr on failure.

- [ ] **Step 1: Failing integration specs** (temp git repo built in `mkdtempSync(join(tmpdir(), 'release-'))`, with `git init`, local `user.name`/`user.email`, a `package.json` at `0.3.0`, a CHANGELOG with one Unreleased entry and a `## v0.3.0` section, a commit, annotated tag `v0.3.0`, then `feat: a` and `fix: b` commits):
  - `dry run returns the next version and notes and changes nothing`: `release({cwd, dryRun:true, date:'2026-12-06'})` → `{version:'0.4.0', notes}` where `notes` equals the Unreleased body; `git status --porcelain` empty; no new tag.
  - `real run commits and creates an annotated tag`: after `release({cwd, dryRun:false, date:'2026-12-06'})`, `git cat-file -t v0.4.0` is `tag`, `git log -1 --format=%s` is `chore(release): v0.4.0`, `package.json` version is `0.4.0`, CHANGELOG starts with an empty `## Unreleased` followed by `## v0.4.0 — 2026-12-06`, and the tag points at `HEAD`.
  - `nothing to release leaves the repo untouched`: Unreleased empty → rejects with `nothing to release`; no new commit, no new tag.
  - `only commits since the last tag decide the bump`: with a `feat` commit before `v0.3.0` and only a `fix` after it → `0.3.1`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test scripts/release`
Expected: the four new specs FAIL (`release` is not exported).

- [ ] **Step 3: Implement `release` and the entry guard**

Last tag from `git describe --tags --abbrev=0 --match "v*"` (if it fails, use all commits). Commits from `git log --no-merges --format=%s%x1f%b%x1e <tag>..HEAD`, split on `\x1e` then `\x1f` into `{subject, body}`. Current version from `package.json`. Use `execFileSync('git', [...], { cwd })`.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test scripts/release && pnpm lint && pnpm format:check`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/release.mjs scripts/release.spec.mjs
git commit -m "feat(release): release() commits and tags locally, with a dry run"
```

### Task 3: Workflows

**Files:**

- Create: `.github/workflows/release-auto.yml`
- Modify: `.github/workflows/ci.yml` (add `workflow_call:` under `on:`, no inputs)
- Modify: `.github/workflows/release.yml` (add `workflow_dispatch:` under `on:`)

**Interfaces:**

- Consumes: `node scripts/release.mjs [--dry-run]` from Task 2 (stdout `vX.Y.Z` then notes; exit 1 when there is nothing to release).
- Produces: workflow named `Release`, trigger `workflow_dispatch` with input `dry_run` (boolean, default `true`); file `release-auto.yml`.

- [ ] **Step 1: Write `release-auto.yml`**

Workflow-level: `permissions: { contents: write, actions: write }`, `concurrency: { group: release-auto, cancel-in-progress: false }`. Jobs:

- `preflight`: `actions/checkout@v7` with `fetch-depth: 0`; fail unless `github.ref == 'refs/heads/main'`; `actions/setup-node@v7` node 24; run `node scripts/release.mjs --dry-run`, tee the output to `$GITHUB_STEP_SUMMARY` (this is the dry run and also the "nothing to release" gate).
- `checks`: `needs: preflight`, `if: ${{ !inputs.dry_run }}`, `uses: ./.github/workflows/ci.yml`.
- `release`: `needs: checks`; checkout with `fetch-depth: 0`; `./.github/actions/setup-pnpm`; set the commit identity to `github-actions[bot]` (`41898282+github-actions[bot]@users.noreply.github.com`); `node scripts/release.mjs`; `pnpm exec prettier --check package.json CHANGELOG.md` (abort before any push); `version=$(node -p "require('./package.json').version")`; `git push --atomic origin main "v${version}"`; `gh workflow run release.yml --ref "v${version}"` with `GH_TOKEN: ${{ github.token }}`.
- Pass nothing from `github.event` into shell strings; only `inputs.dry_run` in `if:` conditions.

- [ ] **Step 2: Wire the triggers**

Add `workflow_call:` to `ci.yml` and `workflow_dispatch:` to `release.yml`; leave every other line of both files as is.

- [ ] **Step 3: Verify the files**

Run: `pnpm format:check` — Expected: PASS. Run `actionlint .github/workflows/*.yml` if installed — Expected: no findings (skip if not installed and say so).

- [ ] **Step 4: Dry-run the script against a throwaway clone with the real CHANGELOG**

Commit first (Step 5), then: `git clone . "$TMPDIR/clone"` (use the scratchpad dir), copy `node_modules` is not needed; in the clone run `git config user.name t && git config user.email t@t && node scripts/release.mjs`, then in the clone `node ../../<repo>/node_modules/prettier/bin/prettier.cjs --check package.json CHANGELOG.md` using the repo's prettier with the clone as cwd.
Expected: version `0.4.0`, tag `v0.4.0` annotated in the clone, prettier PASS. Delete the clone.

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/release-auto.yml .github/workflows/ci.yml .github/workflows/release.yml
git commit -m "feat(release): manual Cut release workflow that tags and dispatches release.yml"
```

### Task 4: ADR-0006 and docs

**Files:**

- Create: `docs/adr/0006-manual-release-workflow.md`
- Modify: `docs/adr/README.md` (index line `0006 — Releases cut by one manual workflow run`)
- Modify: `docs/adr/0003-distribution-by-git-tag.md` (append `**Amended 2026-12-06.** ...`: a workflow now creates the tag, see ADR-0006; the rest stands)
- Modify: `docs/superpowers/specs/2026-12-06-auto-release-design.md` (`Status: approved`)

**Interfaces:** none.

- [ ] **Step 1: Write ADR-0006** in the format of `docs/adr/README.md` (Status accepted, Date 2026-12-06). Context: manual six-step release. Decision: `Release` workflow, manual only, dry run by default, bump from Conventional Commits (breaking is minor on 0.x), `GITHUB_TOKEN` only, `release.yml` stays the publisher and is started by `workflow_dispatch` because token-pushed tags trigger nothing. Consequences: the bot pushes to `main` (a future branch protection needs a bypass); merging never releases; a failed dispatch is recovered with `gh workflow run release.yml --ref vX.Y.Z`. Include the owner flow: Actions, "Cut release", Run workflow on `main`, `dry_run` on to preview and off to publish, or `gh workflow run release-auto.yml -f dry_run=false`.

- [ ] **Step 2: Apply the other three edits.**

- [ ] **Step 3: Verify**

Run: `pnpm format:check` — Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add docs
git commit -m "docs(adr): ADR-0006 manual release workflow, amend ADR-0003"
```

### Task 5: Verify on GitHub (after the owner merges)

**Files:** none.

- [ ] **Step 1: Full local gate before the PR**

Run: `pnpm test && pnpm lint && pnpm format:check`
Expected: all PASS. PR title: `feat(release): manual Cut release workflow`. The PR body lists the commands run (Task 3 Step 4 included). Do not push or open the PR unless asked.

- [ ] **Step 2: After the merge, dry run**

Run: `gh workflow run release-auto.yml -f dry_run=true`, then `gh run watch`.
Expected: `preflight` succeeds, the summary shows `v0.4.0` and the Unreleased notes, `checks` and `release` are skipped, and no tag exists (`git ls-remote origin 'refs/tags/v0.4.0'` is empty).

- [ ] **Step 3: Real run only when the owner says so**

Run: `gh workflow run release-auto.yml -f dry_run=false`.
Expected: `chore(release): v0.4.0` on `main`, annotated tag `v0.4.0`, `release.yml` run green, GitHub release with the CHANGELOG notes.
