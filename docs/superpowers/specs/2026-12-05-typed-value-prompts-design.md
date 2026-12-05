# Typed value prompts, visible input

- Status: approved
- Date: 2026-12-05

## Intent

Typing a value in the grid showed `*` per character, so a boolean typo
(`ture`) was invisible. The schema already names each variable; its `type`
should shape the prompt, and what is typed should be readable.

## Goals

- `type: "boolean"` in the app's `keys` JSON Schema: the prompt is a
  `true / false` choice, nothing to type.
- `type: "integer"` / `"number"`: the prompt accepts only digits (plus `-`
  and `.` for `number`, `-` for `integer`).
- `enum`: the prompt is a choice among the listed values.
- Free text echoes what is typed.
- Fixture gets one boolean, one number and an existing enum (`LOG_LEVEL`),
  plus specs.

## Non-goals / anti-goals

- The tool still does not validate values; the app's validator command stays
  the only authority (ADR-0005). Types only shape input.
- No value reaches stdout reports, errors, logs, argv or providers. Only the
  interactive prompt shows what is being typed (ADR-0002, amended).
- No mask toggle (considered, rejected: single user).

## Approaches

- **A. Everything echoed (chosen).** Simplest; scrollback keeps long keys,
  accepted because the operator already holds the age key.
- B. Echo with a mask toggle. More prompt code, only helps screen sharing.
- C. Echo only typed variables. Contradicts "values must be visible".

## Design

- `schemaProperties` already returns each property; add a pure
  `inputKind(property)` in `src/model/env-contract.mjs` returning
  `{ kind: 'choice', options }` (boolean -> `['true','false']`, enum ->
  its values, stringified), `{ kind: 'number', integer }`, or
  `{ kind: 'text' }`. Unknown or missing type is `text`.
- `readHidden` in `src/ui/prompt.mjs` becomes a value reader that takes the
  kind: text echoes characters (backspace by code point as today); number
  drops non-matching keys; choice reuses `renderMenu` / `parseChoice`.
  The rename (`readValue`) keeps one reader, not two.
- `src/ui/console.mjs:133` resolves the kind for the chosen scope/key and
  passes it. The resolver looks at every app whose `scopes` include the
  scope and reads that key from each app's keys file. Same `type` and
  `enum` across the apps that declare it: that type. Declared by none:
  `text`. Declared differently: a conflict.
- A conflict is a configuration error (a shared variable has one type).
  `assertWritable` in `set-plan.mjs` refuses it, so grid and stdin `set`
  both stop, with a message naming the apps and types
  (`LOG_LEVEL: api enum[debug,info,warn,error], web string`). `audit`
  reports it as a finding. An app that does not declare the key is not a
  conflict. Conflict specs use a temporary schema; the main fixture stays
  conflict-free.
- The non-interactive `set` (stdin) is unchanged.
- ADR-0002 gets an amendment: the interactive prompt echoes input; nothing
  else prints values. `.claude/rules/secrets-handling.md` and the prompt.mjs
  header comment are updated to match.
- CHANGELOG entry under Unreleased.

## Open for the builder

- Exact number charset; how the choice prompt is drawn in raw mode.
- Fixture key names and the schema/ciphertext regeneration with `sops` and
  the fixture key (ciphertext is never hand-edited).
