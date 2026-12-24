/**
 * Prints the npm dist-tag publish.yml publishes a version under, or fails if
 * the version shouldn't be published.
 *
 * Usage: node scripts/release-dist-tag.mjs <version> <the package's dist-tags as JSON>
 */
import { fileURLToPath } from 'node:url';
import { compareVersions } from './higher-version.mjs';

export function releaseDistTag(version, distTags) {
  if (!distTags.latest) {
    throw new Error('npm returned no latest version');
  }

  const distTag = chooseDistTag(version, distTags.latest);
  const current = distTags[distTag];

  // Holds for every tag, not only `latest`: rerunning a failed canary.1 after
  // canary.2 shipped would move `canary` back.
  if (current && compareVersions(version, current) <= 0) {
    throw new Error(
      `${version} isn't newer than ${current}, which ${distTag} points to; publish it by hand with its own dist-tag`
    );
  }

  return distTag;
}

function chooseDistTag(version, latest) {
  const prerelease = version.split('-').slice(1).join('-');
  const label = prerelease.match(/^[a-zA-Z]+/)?.[0];

  // Without a label it would count as a stable release and move `latest`.
  if (prerelease && !label) {
    throw new Error(`${version} needs a pre-release label, such as canary or beta`);
  }

  const major = majorOf(version);

  // An older major's release (a 1.x hotfix once 2.x is out) never moves
  // `latest`, `beta` or another tag the current major uses.
  if (major < majorOf(latest)) {
    return `${label ?? 'latest'}-${major}`;
  }

  return label ?? 'latest';
}

function majorOf(version) {
  return Number(version.split('.')[0]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, distTags] = process.argv.slice(2);

  if (!version || !distTags) {
    throw new Error('Usage: node scripts/release-dist-tag.mjs <version> <dist-tags JSON>');
  }

  // `npm view … --json` prints the object itself up to npm 11, and an array
  // holding it from npm 12.
  const [tags] = [JSON.parse(distTags)].flat();

  process.stdout.write(releaseDistTag(version, tags));
}
