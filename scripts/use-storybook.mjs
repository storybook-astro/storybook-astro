// Points every Storybook package the workspace depends on at another
// Storybook: the newer of its `next` and `latest` releases, for the scheduled
// Storybook next job (issue #213), or the Storybook 10 versions pinned in
// storybook-10-versions.json, for the storybook-10 job in build.yml (#442).
//
// Writes root `resolutions` rather than upgrading one app: the framework and
// renderer import `storybook/internal/*` from wherever they resolve it, so a
// single downgraded app would still run against the hoisted Storybook 11. Run
// `yarn install` afterwards.
//
// Usage:
//   node scripts/use-storybook.mjs next  # newest `next` or `latest` of each package
//   node scripts/use-storybook.mjs 10    # the versions in storybook-10-versions.json
//
// The Storybook 10 versions are pinned so the PR job can't turn red when
// Storybook publishes a 10.x patch. Bump them in a PR, whose storybook-10 job
// then checks astro6, astro7 and their -server variants (astro6-server,
// astro7-server) against them.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { higherVersion } from './higher-version.mjs';

// storybook-solidjs-vite is community-maintained but publishes its prereleases
// under `next` too (issue #208).
const STORYBOOK_PACKAGE = /^(storybook|@storybook\/.+|storybook-solidjs-vite)$/;
const PIN_FILE = 'scripts/storybook-10-versions.json';

const target = process.argv[2];

if (target !== 'next' && target !== '10') {
  throw new Error('Usage: node scripts/use-storybook.mjs <next|10>');
}

const root = fileURLToPath(new URL('..', import.meta.url));
const rootManifestPath = join(root, 'package.json');
const rootManifest = JSON.parse(readFileSync(rootManifestPath, 'utf-8'));
const pinned =
  target === '10' ? JSON.parse(readFileSync(join(root, PIN_FILE), 'utf-8')) : undefined;

// Workspace patterns here are plain directories or `dir/*`.
const workspaceDirs = rootManifest.workspaces.flatMap((pattern) =>
  pattern.endsWith('/*')
    ? readdirSync(join(root, pattern.slice(0, -2))).map((name) => join(pattern.slice(0, -2), name))
    : [pattern]
);
const manifestPaths = workspaceDirs
  .map((dir) => join(dir, 'package.json'))
  .filter((manifestPath) => existsSync(join(root, manifestPath)));

// storybook-solidjs-vite pulls `@storybook/builder-vite` in as a dependency,
// and no workspace lists it, so without this entry the storybook-10 job would
// take the newest 10.x builder instead of the pinned one.
const packageNames = new Set(['@storybook/builder-vite']);

for (const manifestPath of manifestPaths) {
  const manifest = JSON.parse(readFileSync(join(root, manifestPath), 'utf-8'));

  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (STORYBOOK_PACKAGE.test(name)) {
        packageNames.add(name);
      }
    }
  }
}

const resolutions = { ...rootManifest.resolutions };

for (const name of [...packageNames].sort()) {
  const version = pinned ? pinnedVersion(name) : newestNext(name);

  resolutions[name] = version;
  console.warn(`${name} → ${version}`);
}

writeFileSync(rootManifestPath, `${JSON.stringify({ ...rootManifest, resolutions }, null, 2)}\n`);

// The newer of `next` and `latest`: once a major is stable, `next` can lag
// behind it (storybook-solidjs-vite's `next` stayed on an 11.0.0 prerelease
// after 11.0.1 shipped), and the run would downgrade below the peer range.
function newestNext(name) {
  return higherVersion(npmVersion(`${name}@next`), npmVersion(`${name}@latest`));
}

function npmVersion(spec) {
  return execFileSync('npm', ['view', spec, 'version'], { encoding: 'utf-8' })
    .trim()
    .split('\n')
    .at(-1);
}

// `storybook` in the pin file covers every `@storybook/*` package too, since
// core publishes them all at one version.
function pinnedVersion(name) {
  const key = name.startsWith('@storybook/') ? 'storybook' : name;

  if (!pinned[key]) {
    throw new Error(`${PIN_FILE} has no version for ${key}`);
  }

  return pinned[key];
}
