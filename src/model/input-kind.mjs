/**
 * How the value prompt should take a variable, read from the app's schema keys
 * file.
 *
 * `type` and `enum` shape the input and nothing else. They are never used to
 * judge a value: the app's own validator command stays the only authority
 * (ADR-0005). Pure, so every rule here is provable without a terminal.
 */

const TEXT = Object.freeze({ kind: 'text' });

/**
 * @typedef {{ kind: 'text' }
 *   | { kind: 'number', integer: boolean }
 *   | { kind: 'choice', options: string[] }} InputKind
 */

/** One JSON Schema property to the input it asks for. Anything unreadable is text. */
export function inputKind(property) {
  if (property === null || typeof property !== 'object') return TEXT;

  if (Array.isArray(property.enum)) {
    const options = property.enum
      .filter((member) => member !== null)
      .map((member) => String(member));
    if (options.length > 0) return { kind: 'choice', options };
  }

  if (property.type === 'boolean') {
    return { kind: 'choice', options: ['true', 'false'] };
  }
  if (property.type === 'integer') return { kind: 'number', integer: true };
  if (property.type === 'number') return { kind: 'number', integer: false };

  return TEXT;
}

/** A stable identity for an input, so two apps can be compared. */
function identity(input) {
  if (input.kind === 'choice') {
    return `choice:${JSON.stringify([...input.options].sort())}`;
  }
  if (input.kind === 'number') return `number:${input.integer}`;
  return 'text';
}

/**
 * The one input for `(scope, key)`: every app whose scopes include `scope` and
 * that declares `key` has to agree. `declarations` is `readDeclarations(ctx)`.
 *
 * Returns `{ input }`, or `{ conflict }` listing each declaring app and its
 * input when they disagree. A shared variable has one type; a disagreement is a
 * configuration error, not something to guess around.
 */
export function resolveInput(ctx, declarations, { scope, key }) {
  const declared = ctx.apps
    .filter((app) => ctx.appScopes[app].includes(scope))
    .filter((app) => declarations[app]?.[key] !== undefined)
    .map((app) => ({ app, input: declarations[app][key].input }));

  if (declared.length === 0) return { input: TEXT };

  const distinct = new Set(declared.map(({ input }) => identity(input)));
  if (distinct.size === 1) return { input: declared[0].input };

  return { conflict: declared };
}

/** An input as an operator reads it in a message: `boolean`, `enum[a,b]`, `integer`. */
export function describeInput(input) {
  if (input.kind === 'number') return input.integer ? 'integer' : 'number';
  if (input.kind === 'text') return 'string';
  const sorted = [...input.options].sort();
  return JSON.stringify(sorted) === JSON.stringify(['false', 'true'])
    ? 'boolean'
    : `enum[${input.options.join(',')}]`;
}

/** The apps and the type each declares: `api boolean, web string`. */
export const describeConflict = (conflict) =>
  conflict.map(({ app, input }) => `${app} ${describeInput(input)}`).join(', ');

const conflictMessage = (scope, key, conflict) =>
  `${key} in "${scope}": ${describeConflict(conflict)}. A shared variable has one type; fix the schema keys files.`;

/**
 * The input for `(scope, key)`, or a refusal when the apps disagree on its type.
 * Names the apps and types, never a value.
 */
export function assertTypeConsistent(ctx, declarations, { scope, key }) {
  const resolved = resolveInput(ctx, declarations, { scope, key });

  if (resolved.conflict) {
    throw new Error(
      `${conflictMessage(scope, key, resolved.conflict)} Nothing was written.`,
    );
  }

  return resolved.input;
}

/** One `type-conflict` error per registry key whose apps disagree. For `audit`. */
export function typeConflictFindings(ctx, declarations) {
  return Object.entries(ctx.registry).flatMap(([scope, keys]) =>
    keys.flatMap((key) => {
      const { conflict } = resolveInput(ctx, declarations, { scope, key });

      return conflict
        ? [
            {
              code: 'type-conflict',
              severity: 'error',
              scope,
              key,
              environment: '-',
              message: conflictMessage(scope, key, conflict),
            },
          ]
        : [];
    }),
  );
}

/** Every registry key's resolution, keyed `scope.key`, for the grid to look up. */
export function resolveInputs(ctx, declarations) {
  return Object.fromEntries(
    Object.entries(ctx.registry).flatMap(([scope, keys]) =>
      keys.map((key) => [
        `${scope}.${key}`,
        resolveInput(ctx, declarations, { scope, key }),
      ]),
    ),
  );
}

/** The most digits a number takes; the sign does not count. */
export const MAX_NUMBER_DIGITS = 12;

/**
 * Whether `value` may be submitted for a numeric input: a whole number of at
 * most `MAX_NUMBER_DIGITS` digits. Empty goes to the caller.
 */
export function numberComplete(value) {
  if (value === '') return true;
  return (
    /^-?\d+$/.test(value) && value.replace('-', '').length <= MAX_NUMBER_DIGITS
  );
}

/** Whether `char` may be appended to a partly typed number. */
export function numberAccepts(value, char) {
  if (/^\d$/.test(char)) {
    return value.replace('-', '').length < MAX_NUMBER_DIGITS;
  }
  return char === '-' && value === '';
}
