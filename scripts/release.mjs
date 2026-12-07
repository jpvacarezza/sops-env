// Release helpers: decide the next version from Conventional Commits, move the
// CHANGELOG's Unreleased section under it and bump package.json. `node:` only
// (ADR-0001); not shipped, `files` in package.json does not list scripts/.

const UNRELEASED = /^## Unreleased[ \t]*$/m;
const BREAKING_SUBJECT = /^\w+(\([^)]*\))?!:/;
const BREAKING_BODY = /^BREAKING[ -]CHANGE:/m;
const FEAT_SUBJECT = /^feat(\([^)]*\))?!?:/;

/** Text between `## Unreleased` and the next `## ` heading, trimmed. */
export function unreleasedBody(changelog) {
  const heading = UNRELEASED.exec(changelog);
  if (!heading) throw new Error('CHANGELOG has no "## Unreleased" heading');
  const rest = changelog.slice(heading.index + heading[0].length);
  const next = rest.search(/^## /m);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}

export function hasUnreleased(changelog) {
  return unreleasedBody(changelog) !== '';
}

/** `commits` are the non-merge commits since the last tag. */
export function decideBump(commits, currentVersion) {
  let level = 'patch';
  for (const { subject, body } of commits) {
    if (BREAKING_SUBJECT.test(subject) || BREAKING_BODY.test(body)) {
      level = 'major';
      break;
    }
    if (FEAT_SUBJECT.test(subject)) level = 'minor';
  }
  const preOne = currentVersion.split('.')[0] === '0';
  return level === 'major' && preOne ? 'minor' : level;
}

export function applyBump(version, level) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function rewriteChangelog(changelog, version, date) {
  const body = unreleasedBody(changelog);
  if (body === '') throw new Error('nothing to release');
  const heading = UNRELEASED.exec(changelog);
  const head = changelog.slice(0, heading.index);
  const after = changelog.slice(heading.index + heading[0].length);
  const next = after.search(/^## /m);
  const tail = next === -1 ? '' : `\n${after.slice(next)}`;
  return `${head}## Unreleased\n\n## v${version} — ${date}\n\n${body}\n${tail}`;
}

export function bumpPackageVersion(packageJson, version) {
  const field = /^ {2}"version": "[^"]*"/m;
  if (!field.test(packageJson)) {
    throw new Error('package.json has no top-level "version"');
  }
  return packageJson.replace(field, `  "version": "${version}"`);
}
