import { describe, expect, it } from 'vitest';

import { fixtureCtx } from '../../test/helpers/ctx.mjs';
import { readDeclarations } from '../commands/list.mjs';
import {
  assertTypeConsistent,
  inputKind,
  numberAccepts,
  numberComplete,
  resolveInput,
  resolveInputs,
  typeConflictFindings,
} from './input-kind.mjs';

const TEXT = { kind: 'text' };
const BOOLEAN = { kind: 'choice', options: ['true', 'false'] };

describe('inputKind', () => {
  it('turns a boolean into a true / false choice', () => {
    expect(inputKind({ type: 'boolean' })).toEqual(BOOLEAN);
  });

  it('turns an enum into a choice of its values', () => {
    expect(inputKind({ type: 'string', enum: ['debug', 'info'] })).toEqual({
      kind: 'choice',
      options: ['debug', 'info'],
    });
  });

  it('stringifies enum members and drops null', () => {
    expect(inputKind({ enum: [1, 2, null] })).toEqual({
      kind: 'choice',
      options: ['1', '2'],
    });
  });

  it('lets an enum win over its type', () => {
    expect(inputKind({ type: 'boolean', enum: ['yes', 'no'] })).toEqual({
      kind: 'choice',
      options: ['yes', 'no'],
    });
  });

  it('reads integer and number as numeric input', () => {
    expect(inputKind({ type: 'integer' })).toEqual({
      kind: 'number',
      integer: true,
    });
    expect(inputKind({ type: 'number' })).toEqual({
      kind: 'number',
      integer: false,
    });
  });

  it.each([
    ['a plain string', { type: 'string' }],
    ['no type at all', {}],
    ['a boolean schema', true],
    ['null', null],
    ['a type list', { type: ['string', 'null'] }],
    ['an empty enum', { enum: [] }],
  ])('falls back to text for %s', (_name, property) => {
    expect(inputKind(property)).toEqual(TEXT);
  });
});

const ctx = {
  apps: ['api', 'web'],
  appScopes: { api: ['shared', 'api'], web: ['shared', 'web'] },
};

describe('resolveInput', () => {
  it('uses the one app that includes the scope', () => {
    const declarations = { api: { FLAG: { input: BOOLEAN } } };

    expect(
      resolveInput(ctx, declarations, { scope: 'api', key: 'FLAG' }),
    ).toEqual({ input: BOOLEAN });
  });

  it('uses the type of the only app that declares a shared key', () => {
    const declarations = { api: { FLAG: { input: BOOLEAN } }, web: {} };

    expect(
      resolveInput(ctx, declarations, { scope: 'shared', key: 'FLAG' }),
    ).toEqual({ input: BOOLEAN });
  });

  it('agrees when every declaring app has the same input', () => {
    const declarations = {
      api: { FLAG: { input: BOOLEAN } },
      web: { FLAG: { input: BOOLEAN } },
    };

    expect(
      resolveInput(ctx, declarations, { scope: 'shared', key: 'FLAG' }),
    ).toEqual({ input: BOOLEAN });
  });

  it('is text when no app declares the key', () => {
    expect(
      resolveInput(ctx, { api: {}, web: {} }, { scope: 'shared', key: 'X' }),
    ).toEqual({ input: TEXT });
  });

  it('ignores the order of enum options', () => {
    const declarations = {
      api: { L: { input: { kind: 'choice', options: ['a', 'b'] } } },
      web: { L: { input: { kind: 'choice', options: ['b', 'a'] } } },
    };

    expect(
      resolveInput(ctx, declarations, { scope: 'shared', key: 'L' }),
    ).toHaveProperty('input');
  });

  it('treats boolean and enum [true, false] as the same input', () => {
    const declarations = {
      api: { F: { input: BOOLEAN } },
      web: { F: { input: { kind: 'choice', options: ['false', 'true'] } } },
    };

    expect(
      resolveInput(ctx, declarations, { scope: 'shared', key: 'F' }),
    ).toHaveProperty('input');
  });

  it('reports every declaring app when they disagree', () => {
    const declarations = {
      api: { F: { input: BOOLEAN } },
      web: { F: { input: TEXT } },
    };

    expect(
      resolveInput(ctx, declarations, { scope: 'shared', key: 'F' }),
    ).toEqual({
      conflict: [
        { app: 'api', input: BOOLEAN },
        { app: 'web', input: TEXT },
      ],
    });
  });

  it('does not mix numeric kinds that differ on integer', () => {
    const declarations = {
      api: { N: { input: { kind: 'number', integer: true } } },
      web: { N: { input: { kind: 'number', integer: false } } },
    };

    expect(
      resolveInput(ctx, declarations, { scope: 'shared', key: 'N' }),
    ).toHaveProperty('conflict');
  });
});

const conflictCtx = {
  ...ctx,
  registry: { shared: ['LOG_LEVEL', 'FLAG'], api: [], web: [] },
};
const ENUM = { kind: 'choice', options: ['debug', 'info'] };
const conflicting = {
  api: { LOG_LEVEL: { input: ENUM }, FLAG: { input: BOOLEAN } },
  web: { LOG_LEVEL: { input: TEXT }, FLAG: { input: BOOLEAN } },
};

describe('assertTypeConsistent', () => {
  it('returns the resolved input when the apps agree', () => {
    expect(
      assertTypeConsistent(conflictCtx, conflicting, {
        scope: 'shared',
        key: 'FLAG',
      }),
    ).toEqual(BOOLEAN);
  });

  it('names the key, the scope, each app and its type on a conflict', () => {
    expect(() =>
      assertTypeConsistent(conflictCtx, conflicting, {
        scope: 'shared',
        key: 'LOG_LEVEL',
      }),
    ).toThrow(
      /LOG_LEVEL in "shared": api enum\[debug,info\], web string.*Nothing was written/s,
    );
  });
});

describe('typeConflictFindings', () => {
  it('reports one error per conflicting key and none for agreeing ones', () => {
    const findings = typeConflictFindings(conflictCtx, conflicting);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'type-conflict',
      severity: 'error',
      scope: 'shared',
      key: 'LOG_LEVEL',
    });
    expect(findings[0].message).toMatch(/api enum\[debug,info\], web string/);
  });

  it('is empty when nothing conflicts', () => {
    expect(typeConflictFindings(conflictCtx, { api: {}, web: {} })).toEqual([]);
  });
});

describe('the fixture project', () => {
  const fixture = fixtureCtx();
  const declarations = readDeclarations(fixture);
  const input = (scope, key) =>
    resolveInput(fixture, declarations, { scope, key }).input;

  it('offers true / false for a boolean', () => {
    expect(input('api', 'FEATURE_BETA')).toEqual(BOOLEAN);
  });

  it('takes digits only for an integer', () => {
    expect(input('api', 'WORKER_COUNT')).toEqual({
      kind: 'number',
      integer: true,
    });
  });

  it('takes a decimal for a number', () => {
    expect(input('api', 'TRACE_SAMPLE_RATE')).toEqual({
      kind: 'number',
      integer: false,
    });
  });

  // `pnpm try` is how these prompts get tried by hand, so every kind of input has
  // to be reachable in it.
  it('has an example of every kind of input', () => {
    const kinds = new Set(
      Object.values(resolveInputs(fixture, declarations)).map(({ input }) =>
        input.kind === 'number'
          ? `number:${input.integer}`
          : input.kind === 'choice' && input.options.join() === 'true,false'
            ? 'boolean'
            : input.kind,
      ),
    );

    expect([...kinds].sort()).toEqual([
      'boolean',
      'choice',
      'number:false',
      'number:true',
      'text',
    ]);
  });

  it('offers the enum values for a variable both apps share', () => {
    expect(input('shared', 'LOG_LEVEL')).toEqual({
      kind: 'choice',
      options: ['debug', 'info', 'warn', 'error'],
    });
  });

  it('keeps a string that merely looks like a boolean as text', () => {
    expect(input('api', 'PROXY_HOPS')).toEqual(TEXT);
  });

  it('has no type conflict', () => {
    expect(typeConflictFindings(fixture, declarations)).toEqual([]);
  });
});

describe('resolveInputs', () => {
  it('maps every registry key to its resolution', () => {
    const resolved = resolveInputs(conflictCtx, conflicting);

    expect(resolved['shared.FLAG']).toEqual({ input: BOOLEAN });
    expect(resolved['shared.LOG_LEVEL']).toHaveProperty('conflict');
  });
});

describe('numberAccepts and numberComplete', () => {
  it('accepts digits and a leading minus, never a decimal point', () => {
    expect(numberAccepts('', '5')).toBe(true);
    expect(numberAccepts('', '-')).toBe(true);
    expect(numberAccepts('5', '-')).toBe(false);
    expect(numberAccepts('', '.')).toBe(false);
    expect(numberAccepts('1', '.')).toBe(false);
    expect(numberAccepts('1', 'a')).toBe(false);
  });

  it('stops at 12 digits, not counting the sign', () => {
    expect(numberAccepts('12345678901', '2')).toBe(true);
    expect(numberAccepts('123456789012', '3')).toBe(false);
    expect(numberAccepts('-12345678901', '2')).toBe(true);
    expect(numberAccepts('-123456789012', '3')).toBe(false);
  });

  it('completes on empty and whole numbers of up to 12 digits only', () => {
    expect(numberComplete('')).toBe(true);
    expect(numberComplete('-')).toBe(false);
    expect(numberComplete('-7')).toBe(true);
    expect(numberComplete('123456789012')).toBe(true);
    expect(numberComplete('1234567890123')).toBe(false);
    expect(numberComplete('1.')).toBe(false);
    expect(numberComplete('1.5')).toBe(false);
  });
});
