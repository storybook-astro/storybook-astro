/**
 * Prints the npm dist-tag publish.yml publishes a version under, or fails if
 * the version shouldn't be published.
 *
 * Usage: node scripts/release-dist-tag.mjs <version> <version `latest` points to>
 */
import { fileURLToPath } from 'node:url';
import { compareVersions } from './higher-version.mjs';

export function releaseDistTag(version, latest) {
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

  if (label) {
    return label;
  }

  if (compareVersions(version, latest) <= 0) {
    throw new Error(
      `${version} isn't newer than latest (${latest}); publish it by hand with its own dist-tag`
    );
  }

  return 'latest';
}

function majorOf(version) {
  return Number(version.split('.')[0]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, latest] = process.argv.slice(2);

  if (!version || !latest) {
    throw new Error('Usage: node scripts/release-dist-tag.mjs <version> <latest>');
  }

  process.stdout.write(releaseDistTag(version, latest));
}
