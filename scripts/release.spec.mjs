import {
  applyBump,
  bumpPackageVersion,
  decideBump,
  hasUnreleased,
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
