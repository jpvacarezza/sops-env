import { describe, expect, it } from 'vitest';

import { inputKind, resolveInput } from './input-kind.mjs';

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
