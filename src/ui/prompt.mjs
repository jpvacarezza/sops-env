/**
 * Numbered menus and a typed, echoing value prompt, on `node:readline` and raw stdin.
 *
 * Zero dependencies on purpose. This repo has no prompt library and no argument
 * parser, and adding one costs ADR-0017's three-day publish floor plus a line in
 * the dependency inventory, permanently, to draw a list of numbers.
 *
 * The parsing is separated from the reading so the parts that decide anything can
 * be tested without a terminal. The parts that touch a terminal do nothing but
 * move bytes.
 */
import { createInterface } from 'node:readline';
import { decodeKeys } from './screen.mjs';
/** A numbered list. One-based, because the reader types what they see. */
export function renderMenu(items) {
  const width = String(items.length).length;

  return items.map(
    (label, index) => `  ${String(index + 1).padStart(width)}) ${label}`,
  );
}

/**
 * One choice, as a zero-based index.
 *
 * Refuses anything it cannot read rather than defaulting: the next question this
 * answer feeds is which secret to overwrite.
 */
export function parseChoice(answer, count) {
  const trimmed = String(answer).trim();

  if (trimmed === '') throw new Error('Nothing chosen.');

  // Plain digits only. `Number` also accepts `0x2`, `1e0`, `+2` and `2.0`, and
  // silently mapping those to a menu row is not reading what was typed — it is
  // guessing, on a prompt that decides which secret gets overwritten.
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Expected a number from 1 to ${count}, got "${trimmed}".`);
  }

  const number = Number(trimmed);
  if (number < 1 || number > count) {
    throw new Error(`Expected a number from 1 to ${count}, got "${trimmed}".`);
  }

  return number - 1;
}

/**
 * Several choices: `1,3`, `2 3`, or `all`. Order and duplicates are discarded.
 */
export function parseMultiChoice(answer, count) {
  const trimmed = String(answer).trim();

  if (trimmed === '') throw new Error('Nothing chosen.');
  if (trimmed.toLowerCase() === 'all') {
    return [...Array(count).keys()];
  }

  const parts = trimmed.split(/[,\s]+/).filter(Boolean);
  const chosen = new Set();
  for (const part of parts) chosen.add(parseChoice(part, count));

  return [...chosen].sort((a, b) => a - b);
}

/** Yes only when it is actually yes. Anything else is no. */
export function parseConfirm(answer) {
  return /^(y|yes|s|si|sí)$/i.test(String(answer).trim());
}

/** One line of input, echoed. For choices, never for values. */
export function ask(
  question,
  { input = process.stdin, output = process.stdout } = {},
) {
  const rl = createInterface({ input, output });

  return new Promise((resolve) => {
    let answered = false;

    rl.question(question, (answer) => {
      answered = true;
      rl.close();
      resolve(answer);
    });

    // On EOF readline closes without ever calling the callback, and a promise
    // that never settles lets node exit 0 with nothing done and nothing said.
    // Resolving empty pushes the failure into the parser, which explains itself.
    rl.on('close', () => {
      if (!answered) resolve('');
    });
  });
}

const REVERSE = '\u001B[7m';
const RESET = '\u001B[0m';

/** Whether `value` may be submitted for a numeric input. Empty goes to the caller. */
function numberComplete(value, integer) {
  if (value === '') return true;
  return (integer ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/).test(value);
}

/** Whether `char` may be appended to a partly typed number. */
function numberAccepts(value, char, integer) {
  if (/^\d$/.test(char)) return true;
  if (char === '-') return value === '';
  if (char === '.')
    return !integer && /\d$/.test(value) && !value.includes('.');
  return false;
}

/**
 * A value, shaped by the variable's input kind and echoed as it is typed.
 *
 * `text` echoes what is typed; `number` accepts only what can still become a
 * number; `choice` lists the options, moves with the arrows, and takes a digit
 * key as a shortcut. The interactive prompt echoing its own input is the one
 * place a value is shown (ADR-0002, amended): the operator holds the age key, and
 * a masked prompt only hid typos. Reports, errors and logs still never print one.
 *
 * Raw stdin rather than readline: it uses only documented API, and `decodeKeys`
 * is the same parser the grid navigates with, so arrows and paste markers cannot
 * arrive here as characters.
 */
export function readValue(
  prompt,
  kind,
  { input = process.stdin, output = process.stdout } = {},
) {
  if (!input.isTTY) {
    return Promise.reject(
      new Error(
        'Cannot read a value interactively when stdin is not a terminal. Use ' +
          'the non-interactive form instead: pipe the value into ' +
          '`sops-env set <environment> <scope> <KEY>`.',
      ),
    );
  }

  return new Promise((resolve, reject) => {
    let value = '';
    let selected = 0;
    const wasRaw = input.isRaw;

    const cleanup = () => {
      input.removeListener('data', onData);
      input.setRawMode(Boolean(wasRaw));
      input.pause();
    };
    const finish = (result) => {
      cleanup();
      output.write('\n');
      resolve(result);
    };

    const drawChoice = () =>
      renderMenu(kind.options)
        .map((line, index) =>
          index === selected ? `${REVERSE}${line}${RESET}` : line,
        )
        .join('\n');

    const onData = (chunk) => {
      for (const key of decodeKeys(chunk)) {
        // Raw mode delivers no signal, so cancellation is handled here or the
        // prompt cannot be escaped at all.
        if (key.name === 'cancel') {
          cleanup();
          output.write('\n');
          reject(new Error('Cancelled. Nothing was written.'));
          return;
        }

        if (kind.kind === 'choice') {
          const count = kind.options.length;
          const digit = key.name === 'char' ? Number(key.char) : 0;

          if (key.name === 'enter') {
            finish(kind.options[selected]);
            return;
          }
          if (Number.isInteger(digit) && digit >= 1 && digit <= count) {
            selected = digit - 1;
            finish(kind.options[selected]);
            return;
          }
          if (key.name === 'up' || key.name === 'down') {
            const next = selected + (key.name === 'down' ? 1 : -1);
            selected = Math.min(count - 1, Math.max(0, next));
            // Back to the first option's row, then repaint the whole list.
            output.write(`\u001B[${count - 1}A\r\u001B[J${drawChoice()}`);
          }
          continue;
        }

        if (key.name === 'enter') {
          if (kind.kind === 'number' && !numberComplete(value, kind.integer)) {
            continue;
          }
          finish(value);
          return;
        }

        if (key.name === 'backspace') {
          // By code point, not by UTF-16 unit: `slice(-1)` on an astral
          // character leaves a lone surrogate behind, and the value then differs
          // from what was typed in a way nothing downstream can see.
          const points = Array.from(value);
          if (points.length > 0) {
            value = points.slice(0, -1).join('');
            output.write('\b \b');
          }
          continue;
        }

        // Arrows, Home, Tab and the rest are navigation, and a value has no use
        // for them. `decodeKeys` has already made sure their bytes cannot arrive
        // here as characters.
        if (key.name !== 'char' && key.name !== 'space') continue;
        if (
          kind.kind === 'number' &&
          !numberAccepts(value, key.char, kind.integer)
        ) {
          continue;
        }

        value += key.char;
        output.write(key.char);
      }
    };

    output.write(
      kind.kind === 'choice' ? `${prompt}\n${drawChoice()}` : prompt,
    );
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

/** Ask until the answer parses, or give up after `attempts` tries. */
export async function askUntil(
  question,
  parse,
  { attempts = 3, output = process.stdout, askOnce = ask, ...seams } = {},
) {
  let last;

  for (let attempt = 1; attempt <= Math.max(1, attempts); attempt += 1) {
    const answer = await askOnce(question, { output, ...seams });
    try {
      return parse(answer);
    } catch (error) {
      last = error;
      output.write(`  ${error.message}\n`);
    }
  }

  throw last;
}
