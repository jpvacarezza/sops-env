// Runs the local CLI against a throwaway copy of test/fixtures/project:
// `pnpm try [command] [args]`; no command opens the grid.
//
// A copy, not the fixture itself: the grid refuses to write into a dirty store, and
// every edit would otherwise leave the repository's ciphertext modified. The copy is
// a fresh git repository with one commit, so the store starts clean, and it is
// deleted when the CLI exits. The fixture's provider variables have generic
// `EXAMPLE_*` names, so no token in your shell can reach a real platform from here.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/sops-env.mjs', import.meta.url));
const fixtures = new URL('../test/fixtures/', import.meta.url);

const work = mkdtempSync(join(tmpdir(), 'sops-env-try-'));
const project = join(work, 'project');

const git = (...args) =>
  spawnSync(
    'git',
    [
      '-c',
      'user.name=sops-env try',
      '-c',
      'user.email=try@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: project, stdio: 'ignore' },
  );

let status;
try {
  cpSync(fileURLToPath(new URL('project/', fixtures)), project, {
    recursive: true,
  });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');

  ({ status } = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], {
    cwd: project,
    env: {
      ...process.env,
      SOPS_AGE_KEY_FILE: fileURLToPath(new URL('age-key.txt', fixtures)),
    },
    stdio: 'inherit',
  }));
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(status ?? 1);
