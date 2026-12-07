import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyBump,
  bumpPackageVersion,
  decideBump,
  hasUnreleased,
  release,
  rewriteChangelog,
} from './release.mjs';

const OLD = '## v0.3.0 — 2026-10-17\n\n- older entry\n';
const withUnreleased = (body) =>
  `# Changelog\n\n## Unreleased\n\n${body}\n${OLD}`;

describe('hasUnreleased', () => {
  it('is false for blank lines only', () => {
    expect(hasUnreleased(withUnreleased('   \n\n'))).toBe(false);
  });

  it('is true when Unreleased has an entry', () => {
    expect(hasUnreleased(withUnreleased('- entry\n'))).toBe(true);
  });
});

describe('decideBump', () => {
  const c = (subject, body = '') => ({ subject, body });

  it('feat is minor, fix and unknown subjects are patch', () => {
    expect(decideBump([c('feat(ui): x (#31)')], '0.3.0')).toBe('minor');
    expect(decideBump([c('fix: y')], '0.3.0')).toBe('patch');
    expect(decideBump([c('feature: z', 'feat: w')], '0.3.0')).toBe('patch');
  });

  it('breaking is minor on 0.x and major from 1.0.0', () => {
    for (const commit of [c('fix!: a'), c('fix: a', 'BREAKING CHANGE: b')]) {
      expect(decideBump([commit], '0.3.0')).toBe('minor');
      expect(decideBump([commit], '1.2.0')).toBe('major');
    }
  });

  it('no commits is patch', () => {
    expect(decideBump([], '0.3.0')).toBe('patch');
  });
});

describe('applyBump', () => {
  it('applies each level', () => {
    expect(applyBump('0.3.0', 'minor')).toBe('0.4.0');
    expect(applyBump('0.3.4', 'patch')).toBe('0.3.5');
    expect(applyBump('1.2.3', 'major')).toBe('2.0.0');
  });
});

describe('rewriteChangelog', () => {
  it('moves Unreleased under the new heading', () => {
    const body = '### Sub\n\n- entry one\n- entry two\n';
    const out = rewriteChangelog(withUnreleased(body), '0.4.0', '2026-12-06');
    expect(
      out.startsWith(
        '# Changelog\n\n## Unreleased\n\n## v0.4.0 — 2026-12-06\n\n',
      ),
    ).toBe(true);
    expect(out).toContain(body.trim());
    expect(out.endsWith(`\n${OLD}`)).toBe(true);
  });

  it('refuses an empty Unreleased', () => {
    expect(() =>
      rewriteChangelog(withUnreleased('\n'), '0.4.0', '2026-12-06'),
    ).toThrow('nothing to release');
  });
});

describe('bumpPackageVersion', () => {
  it('changes only the top-level version', () => {
    const input =
      '{\n  "name": "x",\n  "version": "0.3.0",\n  "other": {\n    "version": "9.9.9"\n  }\n}\n';
    expect(bumpPackageVersion(input, '0.4.0')).toBe(
      input.replace('"version": "0.3.0"', '"version": "0.4.0"'),
    );
  });
});

const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

// A repo whose tag v0.3.0 sits on a commit with one Unreleased entry; `before`
// commits precede the tag, `after` commits follow it.
function makeRepo({ unreleased = '- entry\n', before = [], after = [] } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'release-'));
  git(cwd, 'init', '-q', '-b', 'main');
  git(cwd, 'config', 'user.name', 'test');
  git(cwd, 'config', 'user.email', 'test@example.com');
  git(cwd, 'config', 'commit.gpgsign', 'false');
  git(cwd, 'config', 'tag.gpgsign', 'false');
  for (const subject of before) {
    git(cwd, 'commit', '-q', '--allow-empty', '-m', subject);
  }
  writeFileSync(
    join(cwd, 'package.json'),
    '{\n  "name": "x",\n  "version": "0.3.0"\n}\n',
  );
  writeFileSync(join(cwd, 'CHANGELOG.md'), withUnreleased(unreleased));
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'chore: init');
  git(cwd, 'tag', '-a', 'v0.3.0', '-m', 'v0.3.0');
  for (const subject of after) {
    git(cwd, 'commit', '-q', '--allow-empty', '-m', subject);
  }
  return cwd;
}

describe('release', () => {
  const date = '2026-12-06';

  it('dry run returns the next version and notes and changes nothing', () => {
    const cwd = makeRepo({ after: ['feat: a', 'fix: b'] });
    expect(release({ cwd, dryRun: true, date })).toEqual({
      version: '0.4.0',
      notes: '- entry',
    });
    expect(git(cwd, 'status', '--porcelain')).toBe('');
    expect(git(cwd, 'tag', '--list')).toBe('v0.3.0');
  });

  it('real run commits and creates an annotated tag', () => {
    const cwd = makeRepo({ after: ['feat: a'] });
    release({ cwd, dryRun: false, date });
    expect(git(cwd, 'cat-file', '-t', 'v0.4.0')).toBe('tag');
    expect(git(cwd, 'log', '-1', '--format=%s')).toBe('chore(release): v0.4.0');
    expect(git(cwd, 'rev-parse', 'v0.4.0^{}')).toBe(
      git(cwd, 'rev-parse', 'HEAD'),
    );
    const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
    expect(pkg.version).toBe('0.4.0');
    expect(
      readFileSync(join(cwd, 'CHANGELOG.md'), 'utf8').startsWith(
        '# Changelog\n\n## Unreleased\n\n## v0.4.0 — 2026-12-06\n\n- entry\n',
      ),
    ).toBe(true);
    expect(git(cwd, 'status', '--porcelain')).toBe('');
  });

  it('nothing to release leaves the repo untouched', () => {
    const cwd = makeRepo({ unreleased: '\n', after: ['feat: a'] });
    const head = git(cwd, 'rev-parse', 'HEAD');
    expect(() => release({ cwd, dryRun: false, date })).toThrow(
      'nothing to release',
    );
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(cwd, 'tag', '--list')).toBe('v0.3.0');
  });

  it('only commits since the last tag decide the bump', () => {
    const cwd = makeRepo({ before: ['feat: early'], after: ['fix: late'] });
    expect(release({ cwd, dryRun: true, date }).version).toBe('0.3.1');
  });
});
