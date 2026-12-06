/**
 * The navigation state machine: rows, selection, and `reduce`. Pure; effects
 * are data. See `shell.mjs` for the contract.
 */
import { numberAccepts, numberComplete } from '../model/input-kind.mjs';
import { columnWidths, split } from './shell-layout.mjs';

export const SEVERITY_RANK = { error: 2, warn: 1 };

/** What the cell modal can offer below the value editor, in the order drawn. */
export const CELL_ACTIONS = [
  { id: 'clear', label: 'Clear value' },
  { id: 'copy', label: 'Copy value' },
];

const TEXT = { kind: 'text' };

/** How the focused cell is described inside the menu. */
export const CELL_STATUS = {
  set: 'Set in the environment',
  unset: 'Not set in the environment',
};

/** What the modal reports about the cell, never under the grid. */
export const CELL_NOTICE = {
  badNumber: 'Not a complete number yet; nothing written.',
  typeConflict: 'Its apps declare different types; see audit. Nothing written.',
  unreadable: 'No key for this environment, so the value cannot be read.',
  notAnOption: 'The current value is not one of the options.',
  empty: 'Empty value; nothing written.',
};

/** Whether the modal has a value editor: not when the type conflicts or no key reads it. */
export function hasEditor(menu) {
  return typeof menu?.draft === 'string';
}

/**
 * The modal over the focused cell, its editor filled with the current value.
 *
 * `current` is the decrypted value (or undefined). `original` is what the editor
 * started from, so Enter can tell a change from a keystroke that changed nothing.
 * Focus starts in the editor; without one it starts on the actions.
 */
export function cellMenu(state, current, notice = null) {
  const row = selectedRow(state);
  const environment = state.environments[state.cursor];
  const present = Boolean(row.cells[environment]?.present);
  const resolved = inputOf(state);
  const base = {
    focus: 'actions',
    selected: 0,
    notice,
    draft: null,
    original: null,
  };

  if (resolved.conflict) return { ...base, notice: CELL_NOTICE.typeConflict };
  if (present && current == null) {
    return { ...base, notice: notice ?? CELL_NOTICE.unreadable };
  }

  const { input } = resolved;
  const original = present ? String(current) : null;
  if (input.kind === 'choice') {
    const found = input.options.indexOf(original);
    const pick = Math.max(0, found);
    return {
      ...base,
      focus: 'editor',
      draft: input.options[pick],
      pick,
      original,
      notice:
        notice ??
        (original !== null && found < 0 ? CELL_NOTICE.notAnOption : null),
    };
  }
  return { ...base, focus: 'editor', draft: original ?? '', original };
}

/**
 * Set everywhere, encrypted everywhere, and flagged nowhere.
 *
 * "Correct" as far as this can see, which is not the same as correct: the
 * platform is outside what it reads, and a value can satisfy every check here
 * and still be the wrong value.
 */
export function isComplete(row, environments) {
  return (
    row.declared &&
    row.severity === null &&
    environments.every((environment) => {
      const cell = row.cells[environment];
      return cell?.present && cell.encrypted !== false;
    })
  );
}

/** `"api.DATABASE_URL"` — how a row is named in state and in a finding. */
export const rowId = (row) => `${row.scope}.${row.key}`;

/**
 * Flatten the matrix into navigable rows, each carrying its own findings.
 *
 * Scope headers are a rendering concern, not a row: a cursor that can land on one
 * has a state where Enter means nothing.
 */
export function buildRows(matrix) {
  const byKey = new Map();
  for (const finding of matrix.findings) {
    const id = `${finding.scope}.${finding.key}`;
    if (!byKey.has(id)) byKey.set(id, []);
    byKey.get(id).push(finding);
  }

  // `buildMatrix` hangs the receiving apps off the scope group, not the row, and
  // the detail panel wants them per row.
  const apps = new Map(
    matrix.scopes.map((group) => [group.scope, group.receivingApps]),
  );

  return matrix.rows.map((row) => {
    const findings = byKey.get(rowId(row)) ?? [];
    const severity = findings.reduce(
      (worst, finding) =>
        (SEVERITY_RANK[finding.severity] ?? 0) > (SEVERITY_RANK[worst] ?? 0)
          ? finding.severity
          : worst,
      null,
    );

    return {
      ...row,
      findings,
      severity,
      receivingApps: apps.get(row.scope) ?? [row.scope],
    };
  });
}

export function visibleRows(state) {
  if (state.filter !== 'errors') return state.rows;

  const flagged = state.rows.filter((row) => row.severity !== null);
  // An empty result would leave nothing to select and no way back except the
  // key that got you here, so a filter that matches nothing does not apply.
  return flagged.length > 0 ? flagged : state.rows;
}

export function selectedIndex(state) {
  const visible = visibleRows(state);
  const index = visible.findIndex((row) => rowId(row) === state.selected);
  if (index !== -1) return index;

  // The selection was filtered out. Land on the row nearest to where it sat in
  // the full list rather than jumping to the top.
  const previous = state.rows.findIndex((row) => rowId(row) === state.selected);
  if (previous === -1) return 0;

  let best = 0;
  let distance = Infinity;
  visible.forEach((row, candidate) => {
    const at = state.rows.findIndex((entry) => rowId(entry) === rowId(row));
    const gap = Math.abs(at - previous);
    if (gap < distance) {
      distance = gap;
      best = candidate;
    }
  });

  return best;
}

export function selectedRow(state) {
  return visibleRows(state)[selectedIndex(state)] ?? null;
}

/**
 * Opening state: the cursor starts on the first error.
 *
 * Five errors among thirty-four rows means starting at the top is starting with a
 * search. The whole point of the grid is that the thing to fix is the thing you
 * are looking at.
 */
export const VALUE_MODES = ['none', 'fingerprint', 'value'];

export function initialState({
  matrix,
  environments,
  values = 'none',
  destinations = {},
  inputs = {},
}) {
  const rows = buildRows(matrix);
  const firstError = rows.find((row) => row.severity === 'error');

  return {
    rows,
    environments,
    destinations,
    // `scope.key` -> `{ input }` or `{ conflict }`: how the value prompt takes it.
    inputs,
    selected: rowId(firstError ?? rows[0] ?? { scope: '', key: '' }),
    filter: 'all',
    values,
    detail: false,
    // No flag for the pane: it is open whenever it can be, so there is nothing to
    // remember. `pane` is which side the arrows drive; `cursor` is an index into
    // `environments`, so it stays valid as the grid selection moves.
    pane: 'grid',
    cursor: 0,
    menu: null,
    // A refusal drawn over the modal, `{ title, lines }`; any key closes it.
    alert: null,
    revealed: null,
    message: null,
  };
}

function move(state, delta) {
  const visible = visibleRows(state);
  if (visible.length === 0) return state;

  // Wraps at both ends: past the last row is the first, before the first is the
  // last. A page or Home/End still clamps, because those mean "as far as that
  // way" and landing at the opposite end of the list would be a different verb.
  const from = selectedIndex(state);
  const next = Number.isFinite(delta)
    ? (((from + delta) % visible.length) + visible.length) % visible.length
    : Math.min(Math.max(0, from + delta), visible.length - 1);

  return {
    ...state,
    selected: rowId(visible[next]),
    revealed: null,
    message: null,
  };
}

/** The detail pane's own cursor, over the environments. Wraps, like `move`. */
function moveCursor(state, delta) {
  const count = state.environments.length;
  if (count === 0) return state;

  return {
    ...state,
    cursor: (((state.cursor + delta) % count) + count) % count,
    revealed: null,
  };
}

/** Like `move`, but stopping at the ends: a page means "as far as that way". */
function page(state, delta) {
  const visible = visibleRows(state);
  if (visible.length === 0) return state;

  const next = Math.min(
    Math.max(0, selectedIndex(state) + delta),
    visible.length - 1,
  );

  return {
    ...state,
    selected: rowId(visible[next]),
    revealed: null,
    message: null,
  };
}

const PAGE = 10;

/**
 * One keystroke. Returns `{ state, effect }`; `effect` is null when the keystroke
 * only moved something.
 *
 * Clearing a cell is only reachable from the cell menu. A grid key for it would
 * put "remove this variable from an environment" one keystroke away from the
 * arrow keys.
 */
export function reduce(
  state,
  key,
  { columns = Infinity, read = () => undefined } = {},
) {
  if (state.alert) {
    return key.name === 'cancel'
      ? { state, effect: { kind: 'quit' } }
      : { state: { ...state, alert: null }, effect: null };
  }
  if (state.menu) return reduceMenu(state, key);

  const cleared = { ...state, message: null };
  // What `⏎` and `→` mean depends on whether the pane is actually drawn, and that
  // is a question about the terminal. Defaulting to Infinity means "assume there
  // is room", which is the right assumption for a caller that has no width.
  const pane = paneVisible(cleared, columns);
  const inDetail = cleared.pane === 'detail' && pane;

  switch (key.name) {
    case 'up':
      return {
        state: inDetail ? moveCursor(cleared, -1) : move(cleared, -1),
        effect: null,
      };
    case 'down':
      return {
        state: inDetail ? moveCursor(cleared, 1) : move(cleared, 1),
        effect: null,
      };
    case 'pageup':
      return { state: inDetail ? cleared : page(cleared, -PAGE), effect: null };
    case 'pagedown':
      return { state: inDetail ? cleared : page(cleared, PAGE), effect: null };
    case 'home':
      return {
        state: inDetail ? cleared : move(cleared, -Infinity),
        effect: null,
      };
    case 'end':
      return {
        state: inDetail ? cleared : move(cleared, Infinity),
        effect: null,
      };

    // Only into a pane that is actually on screen. A cursor in a pane nobody can
    // see would swallow the arrow keys with nothing to show for it.
    case 'right':
      return {
        state: pane ? { ...cleared, pane: 'detail' } : cleared,
        effect: null,
      };
    case 'left':
      return { state: { ...cleared, pane: 'grid' }, effect: null };

    // `⏎` on a variable jumps into the pane at its first environment; `⏎` on an
    // environment opens the modal with its value ready to edit. In the panel
    // below there is no focused environment, so `⏎` still writes the row and the
    // prompt asks.
    case 'enter':
      if (inDetail) {
        const environment = cleared.environments[cleared.cursor];
        return {
          state: {
            ...cleared,
            menu: cellMenu(cleared, read(selectedRow(cleared), environment)),
          },
          effect: null,
        };
      }
      if (cleared.detail) {
        return {
          state: cleared,
          effect: { kind: 'write', row: selectedRow(cleared) },
        };
      }
      if (pane) {
        return {
          state: { ...cleared, pane: 'detail', cursor: 0, revealed: null },
          effect: null,
        };
      }
      // No pane: value mode, or a terminal too narrow for one. This is the only
      // way left to reach the detail, so `⏎` opens it below.
      return { state: { ...cleared, detail: true }, effect: null };

    // Back one step at a time: out of the pane, then out of the panel below and
    // whatever was revealed. There is nothing that closes the pane: it is open
    // whenever it can be.
    case 'escape':
      if (cleared.pane === 'detail') {
        return { state: { ...cleared, pane: 'grid' }, effect: null };
      }
      return {
        state: { ...cleared, detail: false, revealed: null },
        effect: null,
      };

    case 'cancel':
      return { state: cleared, effect: { kind: 'quit' } };

    case 'char':
      return reduceChar(cleared, key.char.toLowerCase(), columns);

    default:
      return { state: cleared, effect: null };
  }
}

/**
 * The cell modal is its own mode: the keys drive the editor and the actions, not
 * the grid or the pane. Focus is the editor or one of the actions; Tab, and the
 * arrows past an end, move between them. Escape closes without writing, so an
 * edit is only ever kept by ⏎ on the editor.
 */
function reduceMenu(state, key) {
  const { menu } = state;
  const editing = menu.focus === 'editor' && hasEditor(menu);
  // The slots focus can sit on, in order: the editor (if any), then the actions.
  const actions = actionsOf(state);
  const slots = (hasEditor(menu) ? 1 : 0) + actions.length;
  const offset = hasEditor(menu) ? 1 : 0;
  const slot = editing ? 0 : menu.selected + offset;
  const focusSlot = (next) => {
    const at = ((next % slots) + slots) % slots;
    return {
      state: {
        ...state,
        menu:
          hasEditor(menu) && at === 0
            ? { ...menu, focus: 'editor' }
            : { ...menu, focus: 'actions', selected: at - offset },
      },
      effect: null,
    };
  };

  // Arrows walk the editor and the actions as one list and stop at its ends;
  // Tab, below, cycles. Coming back up into a list lands on its last option.
  const step = (delta) => {
    const moved = focusSlot(Math.min(slots - 1, Math.max(0, slot + delta)));
    const { menu: next } = moved.state;
    const options = optionsOf(state);
    if (next.focus === 'editor' && options.length > 0 && delta < 0) {
      const last = options.length - 1;
      return {
        ...moved,
        state: {
          ...state,
          menu: { ...next, pick: last, draft: options[last] },
        },
      };
    }
    return moved;
  };

  if (key.name === 'escape')
    return { state: { ...state, menu: null }, effect: null };
  if (key.name === 'cancel') return { state, effect: { kind: 'quit' } };
  if (key.name === 'tab') return focusSlot(slot + 1);

  if (editing) return reduceEditor(state, key, step);

  switch (key.name) {
    case 'up':
      return step(-1);
    case 'down':
      return step(1);
    case 'enter': {
      const action = actions[menu.selected];
      const row = selectedRow(state);
      const environment = state.environments[state.cursor];
      const closed = { ...state, menu: null };

      // Copy takes what is in the editor, typed or loaded, so it works before
      // anything is stored. An empty editor has nothing to copy.
      if (action.id === 'copy') {
        return {
          state: closed,
          effect: menu.draft ? { kind: 'copy', value: menu.draft } : null,
        };
      }
      // Clear drops what is being typed with the modal, and also the stored
      // value when there is one.
      if (!row.cells[environment]?.present)
        return { state: closed, effect: null };

      return {
        state: { ...state, menu: { ...menu, notice: null } },
        effect: { kind: 'unset', row, environment },
      };
    }
    case 'char':
      return key.char.toLowerCase() === 'q'
        ? { state, effect: { kind: 'quit' } }
        : { state, effect: null };
    default:
      return { state, effect: null };
  }
}

/** How the value prompt takes the selected row: `{ input }`, or `{ conflict }`. */
/** The options of the choice being edited, or none for text and numbers. */
function optionsOf(state) {
  const { input } = inputOf(state);
  return input.kind === 'choice' ? input.options : [];
}

/** The actions this cell's modal shows: a choice cannot be copied, only cleared. */
export function actionsOf(state) {
  return inputOf(state).input?.kind === 'choice'
    ? CELL_ACTIONS.filter((action) => action.id !== 'copy')
    : CELL_ACTIONS;
}

function inputOf(state) {
  const row = selectedRow(state);
  return state.inputs?.[`${row?.scope}.${row?.key}`] ?? { input: TEXT };
}

/**
 * The value editor. What can be typed follows the variable's input kind: any
 * text, digits only for a number, or a pick from a list. ⏎ writes the value if
 * it differs from what the editor opened with.
 */
function reduceEditor(state, key, step) {
  const { menu } = state;
  const { draft } = menu;
  const { input } = inputOf(state);
  const edit = (patch) => ({
    state: { ...state, menu: { ...menu, notice: null, ...patch } },
    effect: null,
  });
  const refuse = (notice) => ({
    state: { ...state, menu: { ...menu, notice } },
    effect: null,
  });
  const commit = (value) =>
    value === menu.original
      ? { state: { ...state, menu: null }, effect: null }
      : {
          state,
          effect: {
            kind: 'write',
            row: selectedRow(state),
            environment: state.environments[state.cursor],
            value,
          },
        };

  if (input.kind === 'choice') {
    const { options } = input;
    const pick = menu.pick ?? 0;
    const picked = (to) => edit({ pick: to, draft: options[to] });
    const digit = key.name === 'char' ? Number(key.char) : 0;

    if (key.name === 'enter') return commit(options[pick]);
    // Down past the last option leaves the list for the actions; up stops at the first.
    if (key.name === 'down') {
      return pick === options.length - 1 ? step(1) : picked(pick + 1);
    }
    if (key.name === 'up') return picked(Math.max(0, pick - 1));
    if (Number.isInteger(digit) && digit >= 1 && digit <= options.length) {
      return picked(digit - 1);
    }
    return { state, effect: null };
  }

  switch (key.name) {
    case 'down':
      return step(1);
    case 'enter':
      if (draft === '') return refuse(CELL_NOTICE.empty);
      if (input.kind === 'number' && !numberComplete(draft)) {
        return refuse(CELL_NOTICE.badNumber);
      }
      return commit(draft);
    case 'backspace': {
      const points = Array.from(draft);
      if (points.length === 0) return { state, effect: null };
      return edit({ draft: points.slice(0, -1).join('') });
    }
    case 'space':
      if (input.kind === 'number') return { state, effect: null };
      return edit({ draft: `${draft} ` });
    case 'char':
      if (input.kind === 'number' && !numberAccepts(draft, key.char)) {
        return { state, effect: null };
      }
      return edit({ draft: `${draft}${key.char}` });
    default:
      return { state, effect: null };
  }
}

/**
 * Whether changing the mode needs the store read again.
 *
 * Only the fingerprints depend on the mode. The values are read on every load, so
 * `none ↔ value` reuses what is already in hand; comparing is the one mode that
 * needs something the others do not, and it needs a read in both directions —
 * entering, to have the hex to draw, and leaving, so the cells stop drawing it.
 *
 * This was `wasReading !== isReading`, written when both modes worked off the same
 * decrypted documents and the fingerprints came along with them. Once `collect`
 * split `withValues` from `withFingerprints`, `v` and then `c` left the matrix
 * without the fingerprints it was being asked for, and every cell went blank.
 */
export function needsReload(from, to) {
  return (from === 'fingerprint') !== (to === 'fingerprint');
}

/**
 * Whether the pane is on screen.
 *
 * Derived, never stored. It is open by default and closes for exactly two
 * reasons: value mode, where the cells take every column the terminal has and a
 * pane beside them would leave neither room to read; and a terminal too narrow for
 * `split` to give it any columns. Both are conditions, not choices, so a flag would
 * only ever be a second copy of them that could disagree.
 */
export function paneVisible(state, columns) {
  if (state.values === 'value') return false;

  const widths = columnWidths(state.rows, { values: state.values });

  return (
    split({
      columns,
      environments: state.environments,
      values: state.values,
      ...widths,
    }).side > 0
  );
}

function reduceChar(state, char, columns) {
  switch (char) {
    case 'q':
      return { state, effect: { kind: 'quit' } };

    // `v` is values. It used to cycle through fingerprints on the way, which put
    // the mode nobody asked for in front of the one they did — three times.
    // Comparing keeps its own key, so each of the two does one thing.
    case 'v':
      return {
        state,
        effect: {
          kind: 'values',
          mode: state.values === 'value' ? 'none' : 'value',
        },
      };

    case 'c':
      return {
        state,
        effect: {
          kind: 'values',
          mode: state.values === 'fingerprint' ? 'none' : 'fingerprint',
        },
      };

    // `e` for errors. It was `f` for filter, which described the mechanism rather
    // than what you were looking for.
    case 'e':
      return {
        state: {
          ...state,
          filter: state.filter === 'errors' ? 'all' : 'errors',
        },
        effect: null,
      };

    case 's':
      return { state, effect: { kind: 'sync' } };

    // The pane prints the values already, so `r` has nothing left to do there. It
    // survives for the panel below, which is all a narrow terminal gets.
    // Clearing a cell is the menu's Clear value, not a key.
    case 'r':
      if (!state.detail) {
        return {
          state: {
            ...state,
            message: paneVisible(state, columns)
              ? 'The pane already shows the values — c hides them.'
              : 'Open the variable first (⏎) to reveal.',
          },
          effect: null,
        };
      }
      return { state, effect: { kind: 'reveal', row: selectedRow(state) } };

    case '?':
      return { state: { ...state, message: HELP }, effect: null };

    default:
      return { state, effect: null };
  }
}

export const HELP =
  '↑↓ move (wraps) · ←→ grid/pane · ⏎ cell menu, from the pane · ' +
  'r reveal one value · ' +
  'the pane prints the values it can read · v every value, in the grid · ' +
  'c compare by hex fingerprint, showing none · ' +
  'e only flagged rows · s sync · esc back · q quit';

/** `railway/api`, `vercel/web` — the labels the loop read from the providers; `app` when it has none. */
export function destinations(state, apps) {
  return apps.map((app) => state.destinations[app] ?? app).join(', ');
}
