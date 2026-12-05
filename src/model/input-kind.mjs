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
