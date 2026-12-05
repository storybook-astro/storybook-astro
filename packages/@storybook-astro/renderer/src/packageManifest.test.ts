import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// Only the renderer's build needs @types/node. Every consumer installs the
// renderer's dependencies, so listing it there can put a second @types/node
// major next to the project's own (#333).
test('the renderer does not install @types/node into consumer projects', () => {
  expect(manifest.dependencies?.['@types/node']).toBeUndefined();
});

// Storybook 11 is stable, so a project on one of its prereleases should hear
// about it from its package manager (#442).
test('the renderer asks for stable Storybook 10 or 11, not an 11 prerelease', () => {
  expect(manifest.peerDependencies.storybook).toBe('^10.0.0 || ^11.0.0');
  expect(manifest.peerDependencies['@storybook/react']).toBe('^10.0.0 || ^11.0.0');
});
