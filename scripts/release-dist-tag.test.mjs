import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseDistTag } from './release-dist-tag.mjs';

test('a stable release newer than latest becomes latest', () => {
  assert.equal(releaseDistTag('2.2.0', '2.1.0'), 'latest');
  assert.equal(releaseDistTag('2.1.10', '2.1.9'), 'latest');
  assert.equal(releaseDistTag('3.0.0', '2.9.0'), 'latest');
});

test('a pre-release goes to its label and never to latest', () => {
  assert.equal(releaseDistTag('2.2.0-canary.1', '2.1.0'), 'canary');
  assert.equal(releaseDistTag('2.2.0-beta.1', '2.1.0'), 'beta');
  assert.equal(releaseDistTag('2.2.0-beta', '2.1.0'), 'beta');
  assert.equal(releaseDistTag('3.0.0-rc.1', '2.1.0'), 'rc');
});

test('a release of an older major stays off the tags the current major uses', () => {
  assert.equal(releaseDistTag('1.19.3', '2.1.0'), 'latest-1');
  assert.equal(releaseDistTag('1.19.3-beta.1', '2.1.0'), 'beta-1');
});

test('a stable release that is not newer than latest fails', () => {
  assert.throws(() => releaseDistTag('2.1.0', '2.1.0'), /isn't newer than latest/);
  assert.throws(() => releaseDistTag('2.0.1', '2.1.0'), /isn't newer than latest/);
});

test('a pre-release without a label fails instead of counting as stable', () => {
  assert.throws(() => releaseDistTag('2.2.0-1', '2.1.0'), /needs a pre-release label/);
});
