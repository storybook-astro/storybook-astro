import assert from 'node:assert/strict';
import { test } from 'node:test';
import { higherVersion } from './higher-version.mjs';

// The scheduled Storybook next job pins each package to its newest version, and
// storybook-solidjs-vite's `next` can lag behind its stable release.
test('the Storybook next job never pins a prerelease below the stable release', () => {
  assert.equal(higherVersion('11.0.0-next-20261201212654', '11.0.1'), '11.0.1');
  assert.equal(higherVersion('11.1.0-next.3', '11.0.1'), '11.1.0-next.3');
  assert.equal(higherVersion('11.0.1', '11.0.1'), '11.0.1');
  assert.equal(higherVersion('11.0.1-next.9', '11.0.1'), '11.0.1');
  assert.equal(higherVersion('10.9.0', '11.0.0-next.1'), '11.0.0-next.1');
});

test('prerelease identifiers compare as semver does, not as text', () => {
  assert.equal(higherVersion('11.1.0-alpha.9', '11.1.0-alpha.10'), '11.1.0-alpha.10');
  assert.equal(higherVersion('11.1.0-alpha.10', '11.1.0-alpha.9'), '11.1.0-alpha.10');
  assert.equal(higherVersion('11.1.0-alpha.1', '11.1.0-alpha.1.1'), '11.1.0-alpha.1.1');
  assert.equal(higherVersion('11.1.0-1', '11.1.0-alpha'), '11.1.0-alpha');
});

test('text identifiers compare in ASCII order, as semver does', () => {
  // Uppercase sorts before lowercase in ASCII; a locale-aware compare puts it after.
  assert.equal(higherVersion('11.1.0-Beta', '11.1.0-alpha'), '11.1.0-alpha');
});
