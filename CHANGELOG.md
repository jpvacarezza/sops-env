# Changelog

## Unreleased

## v0.4.0 — 2026-12-07

- **Clear value and Copy value close the cell modal without a message.** Clear
  drops what is in the editor and empties the stored value if there is one,
  also on a cell that is not set yet. Copy puts what is in the editor, typed or
  loaded, on the clipboard; with an empty editor it copies nothing. Neither
  prints "Cleared." or "Copied.".
- **A choice cannot be copied, and numbers are whole.** The cell modal of an
  `enum` or boolean variable offers only **Clear value**. An `integer` or
  `number` variable takes whole numbers of at most 12 digits, in the grid and in
  the value prompt; a decimal point is no longer accepted.
- **The grid redraws from the top after a sync.** Once `s` finishes and the
  reader presses ⏎, the sync's output is wiped and the grid is drawn again from
  the first line, instead of painting over the sync's output.
- **The value prompt follows the schema.** A variable declared `"type": "boolean"`
  or with an `enum` in an app's `keys` file is picked from a list (arrows and
  Enter, or the option's number); `integer` and `number` accept digits only.
  The prompt now **echoes what is typed** instead of masking it (ADR-0002,
  amended).
- The grid's detail pane shows each variable's `type` under `schema` (`boolean`,
  `integer`, `enum[...]`, `string`, or `conflict` naming the apps).
- The header's error and warning counts are no longer cut off when the pane is
  open; they move to the line below when they do not fit beside the title.
- **The grid edits in place.** ⏎ on a variable jumps into the pane at its first
  environment; ⏎ on an environment opens a modal with the current value ready to
  edit (text, list for an enum or boolean, digits for a number). ⏎ saves it if it
  changed, Esc closes without writing, and below the editor only **Clear value**
  and **Copy value** remain — `Set value` is gone. Tab (or the arrows past an
  end) moves between the editor and those two.
- The grid can write again over its own earlier writes: it remembers the store's
  git status after each write and only refuses when something else changed it.
  A refusal is a red modal over the cell modal, naming the dirty files.
- `pnpm try` works on a throwaway copy of the fixture project, so editing in the
  grid no longer dirties the repository; the fixture's provider variables are
  `EXAMPLE_*`, so a real platform token in the shell cannot reach one.
- `pnpm try` never reaches Vercel or Railway: its throwaway copy points every
  destination at a fake provider (`scripts/try/provider.mjs`), so `sync` runs
  end to end and prints `fake/<app>` labels, with no token needed.
- Quitting the grid clears the screen, as opening it already did, so the last
  frame no longer stays above the shell prompt.
- A shared variable declared with different types by the apps that use it is a
  configuration error: `set` refuses it, naming the apps and types, and `audit`
  reports a `type-conflict`.
- The fixture gains `FEATURE_BETA` (boolean), `WORKER_COUNT` (integer) and
  `TRACE_SAMPLE_RATE` (number) in `api`; `LOG_LEVEL` is the enum example.

## v0.3.0 — 2026-10-17

- **Breaking:** the schema pass of `audit` no longer imports a Zod module. An
  app's `schema` is now `{ keys?, command?, cwd? }`: `command` is the app's own
  validator, an argv run without a shell in any language (exit `0` valid, `78`
  could not run, anything else invalid), and `keys` is a JSON Schema file read
  only for variable names, `required` and `default`. See [ADR-0005](docs/adr/0005-schema-validation-by-command.md)
  and the README's Schema validation section for the contract and recipes.
  - Removed: `schema.file`, `schema.exportName`, `schemaRunner` (`runner`,
    `conditions`, `cwd`), `readSchemaKeys`/`readSchemaDeclarations` reading Zod
    source, `schemaFile` (now `schemaKeysFile`), and the `tsx` and `zod` peer
    dependencies. The config loader names the replacement for each old key.
  - Renamed: `exemptions.unparsedBySchema` is now `exemptions.undeclared`.
  - The validator's output is redacted of every projected value and capped at
    500 characters before it reaches an `audit` finding.
  - The child's environment gains `SOPS_ENVIRONMENT=<environment>`, for apps
    that have no use for `NODE_ENV`.
  - A command that does not exist is `schema-missing` (error). Status `78`, a
    spawn failure, a timeout or a signal is `schema-unchecked` (warn).
  - `list --json` reports a default as its value (`info`), no longer as source
    text (`'info'`).
  - Migrating a Zod app: generate `keys` with `z.toJSONSchema()`, and set
    `command` to a small script that imports your parser, exits `78` when it
    cannot load it and `1` on a validation error.

## v0.2.2 — 2026-10-16

- The grid's side pane is no longer cut at the grid's height: when it is taller
  than the rows beside it, the footer moves down to make room, as far as the
  terminal has rows. The "more than this terminal has room for" line now only
  shows when the terminal itself is out of rows.

## v0.2.1 — 2026-10-16

- `v0.2.0` was tagged without an annotation, so `git ls-remote … refs/tags/v0.2.0^{}`
  returns nothing and a consumer cannot verify its lockfile SHA against the tag.
  Pin `v0.2.1`, which is annotated.
- materialize accepts `.env.local` files written by a predecessor tool (first
  line ``# Generated by `<anything>materialize` — do not edit.``) instead of
  refusing them.
- Install gate: `minimumReleaseAge` (3 days) and `trustPolicy: no-downgrade` in
  `pnpm-workspace.yaml`. Lockfile regenerated; vitest 4.1.12 became 4.1.11,
  which clears the floor.
- CI: a `security` job (`pnpm audit`, semgrep with in-repo rules pinned to
  1.179.0), a weekly `Dependency updates` issue, Dependabot for GitHub Actions
  only, a composite `setup-pnpm` action, `.nvmrc`, and cancellation of
  superseded PR runs. Release now checks that the tag is annotated, matches
  `package.json` and resolves to the checked-out commit.
- Commit hygiene: husky + lint-staged pre-commit, commitlint on commits and PR
  titles. Hooks install with `pnpm hooks:install`; there is no `prepare`
  script, because pnpm runs it for git dependencies.
- Docs: ADRs 0001-0004, `docs/superpowers/` spec and plan convention,
  `AGENTS.md`/`CLAUDE.md`, and `docs/verification.md` for before/after checks
  on behavior-changing PRs.

## v0.2.0 — 2026-10-16

- **Breaking:** requires `sops` >= 3.11.0. `set` now passes the value to
  `sops set --value-stdin`, so it is no longer on the child's argv (the v0.1.0
  known limitation is closed). CI pins sops 3.11.0.
- Specs for `run`, `edit` and `unset`, which had none.
- Coverage floors raised to lines 75 / functions 80 / branches 76 /
  statements 75 (measured 77.9 / 82.8 / 78.5 / 77.3).
- CI: Windows job (sops pinned by checksum), tarball contents check, and a tag
  workflow that publishes the CHANGELOG section as the GitHub release notes.
- `src/ui/shell.mjs` (1871 lines) is split into `shell-layout.mjs`,
  `shell-state.mjs` and `shell-render.mjs`; `shell.mjs` re-exports the same
  public names. No behaviour change.

## v0.1.0 — 2026-10-16

First release.

- Configuration moves to `secrets.config.mjs`: scopes with per-key notes, apps
  with scopes, dotenv/example/schema/destination, environments, pairs,
  exemptions, placeholder pattern, provider env-var names, contract roots.
- `loadConfig()` runs once in the bin; every command takes the frozen `ctx`.
- Destinations are providers (`vercel`, `railway` built in; inline or by path).
- Schema validation is optional: `schema-unchecked` when `tsx` or `schema` is
  absent; `runner: 'node'` for JS-only schemas. A configured `schema.file`
  that does not exist is `schema-missing`, an error.
- The names-only guard covers provider name fields, destination
  `project`/`service.*`, pair `name`/`why` and exemption reasons; a rejected
  string is never echoed. Platform error bodies are redacted and capped.
- `materialize` refuses a target git does not ignore, a file it did not
  generate, and a `dotenv` outside the config root.
- The `sync: false` environment is the laptop one, whatever its name.
- `import('sops-env').SecretsConfig` resolves through the `types` export.
- `list --json` rows carry `note`; the grid pane shows it.
- `declaresEncryptedKey(text, key)` exported for key-less CI gates.
- Vercel targets come from `providers.vercel.targets` (the
  `VERCEL_SYNC_TARGETS_*` environment override is gone).
- Command hints say `sops-env <cmd>`; messages name `secrets.config.mjs`.
- An unknown subcommand exits 2; a missing config exits 1.
- Coverage floors: lines 68 / functions 75 / branches 71 / statements 68
  (measured 74.58 / 81.51 / 76.91 / 74.15; the floors are unchanged).

### Known limitations

- `set` passes the value to the `sops set` child on its argv, visible to
  same-user processes for the child's lifetime: sops 3.9 has no stdin mode.
  It is never an argument to `sops-env` itself.
