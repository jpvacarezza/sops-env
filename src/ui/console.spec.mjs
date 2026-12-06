import { EventEmitter } from 'node:events';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { FIXTURE_AGE_KEY_FILE, fixtureCtx } from '../../test/helpers/ctx.mjs';
import { run } from './console.mjs';
import { ask } from './prompt.mjs';

vi.mock('./prompt.mjs', async (importOriginal) => ({
  ...(await importOriginal()),
  ask: vi.fn(async () => ''),
}));

const CLEAR = '\u001B[2J';

/**
 * A terminal that types what is in `pending` each time the grid listens, and records
 * its output. Keys typed while nobody listens wait for the next listener.
 */
function fakeTerminal(keys) {
  const pending = [...keys];
  const input = new EventEmitter();
  Object.assign(input, {
    isTTY: true,
    isRaw: false,
    setEncoding: () => input,
    setRawMode: () => input,
    resume: () => {
      queueMicrotask(() => {
        for (const chunk of pending.splice(0)) input.emit('data', chunk);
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
    pending,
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

  // A sync prints below the grid, so the grid must come back from the top of the
  // screen: a clear after the sync, before the grid is drawn again.
  it('wipes the screen and draws the grid again from the top after a sync', async () => {
    vi.stubEnv('SOPS_AGE_KEY_FILE', FIXTURE_AGE_KEY_FILE);
    const terminal = fakeTerminal(['s']);
    // The sync's `⏎ to go back` prompt is where the reader types the next key.
    vi.mocked(ask).mockImplementationOnce(async () => {
      terminal.pending.push('q');
      return '';
    });

    const code = await run(fixtureCtx(), {
      environments: ['local'],
      input: terminal.input,
      output: terminal.output,
    });

    expect(code).toBe(0);
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('to go back'));
    const clears = terminal.written.split(CLEAR).length - 1;
    // Opening, after the sync, and leaving.
    expect(clears).toBe(3);
    const afterSync = terminal.written.split(CLEAR)[2];
    expect(afterSync.startsWith('[1;1H')).toBe(true);
    expect(afterSync).toContain('local');
  });
});
