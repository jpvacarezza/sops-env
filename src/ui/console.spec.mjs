import { EventEmitter } from 'node:events';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { FIXTURE_AGE_KEY_FILE, fixtureCtx } from '../../test/helpers/ctx.mjs';
import { run } from './console.mjs';

const CLEAR = '\u001B[2J';

/** A terminal that types `keys` once the grid is listening, and records its output. */
function fakeTerminal(keys) {
  const input = new EventEmitter();
  Object.assign(input, {
    isTTY: true,
    isRaw: false,
    setEncoding: () => input,
    setRawMode: () => input,
    resume: () => {
      queueMicrotask(() => {
        for (const chunk of keys) input.emit('data', chunk);
      });
      return input;
    },
    pause: () => input,
  });
  let written = '';

  return {
    input,
    output: {
      isTTY: true,
      columns: 120,
      rows: 40,
      write: (chunk) => {
        written += String(chunk);
        return true;
      },
    },
    get written() {
      return written;
    },
  };
}

describe('run', () => {
  afterEach(() => vi.unstubAllEnvs());

  // The grid wipes the terminal when it opens, so it leaves the same way: a
  // quit that left the last frame behind put the grid's keys and findings above
  // the shell prompt.
  it('clears the screen after the grid when the reader quits', async () => {
    vi.stubEnv('SOPS_AGE_KEY_FILE', FIXTURE_AGE_KEY_FILE);
    const terminal = fakeTerminal(['q']);

    const code = await run(fixtureCtx(), {
      environments: ['local'],
      input: terminal.input,
      output: terminal.output,
    });

    const clears = terminal.written.split(CLEAR).length - 1;
    expect(code).toBe(0);
    expect(clears).toBe(2);
    // The second one is the last thing drawn, so nothing of the grid survives it.
    expect(terminal.written.endsWith(`${CLEAR}\u001B[1;1H`)).toBe(true);
  });
});
