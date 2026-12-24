import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseDistTag } from './release-dist-tag.mjs';

const published = {
  latest: '2.1.0',
  beta: '2.1.0',
  canary: '2.2.0-canary.2',
  'latest-1': '1.19.2'
};

test('a stable release newer than latest becomes latest', () => {
  assert.equal(releaseDistTag('2.2.0', published), 'latest');
  assert.equal(releaseDistTag('2.1.10', { latest: '2.1.9' }), 'latest');
  assert.equal(releaseDistTag('3.0.0', published), 'latest');
});

test('a pre-release goes to its label and never to latest', () => {
  assert.equal(releaseDistTag('2.2.0-canary.3', published), 'canary');
  assert.equal(releaseDistTag('2.2.0-beta.1', published), 'beta');
  assert.equal(releaseDistTag('2.2.0-beta', published), 'beta');
  assert.equal(releaseDistTag('3.0.0-rc.1', published), 'rc');
});

test('a release of an older major stays off the tags the current major uses', () => {
  assert.equal(releaseDistTag('1.19.3', published), 'latest-1');
  assert.equal(releaseDistTag('1.19.3-beta.1', published), 'beta-1');
});

test('no release moves a dist-tag back or republishes the version it points to', () => {
  assert.throws(() => releaseDistTag('2.1.0', published), /isn't newer than 2\.1\.0/);
  assert.throws(() => releaseDistTag('2.0.1', published), /isn't newer than 2\.1\.0/);
  assert.throws(() => releaseDistTag('2.2.0-canary.1', published), /isn't newer than 2\.2\.0-canary\.2/);
  assert.throws(() => releaseDistTag('1.19.1', published), /isn't newer than 1\.19\.2/);
});

test('a pre-release without a label fails instead of counting as stable', () => {
  assert.throws(() => releaseDistTag('2.2.0-1', published), /needs a pre-release label/);
});

test('a missing latest version fails instead of guessing', () => {
  assert.throws(() => releaseDistTag('2.2.0', {}), /no latest version/);
});
