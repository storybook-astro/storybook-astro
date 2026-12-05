import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// Storybook 11 is stable, so a project on one of its prereleases should hear
// about it from its package manager (#442). storybook-solidjs-vite also
// excludes 10.1–10.5, which have no Solid 1 entry.
test('the framework asks for stable Storybook 10 or 11, not an 11 prerelease', () => {
  expect(manifest.peerDependencies).toMatchObject({
    storybook: '^10.0.0 || ^11.0.0',
    '@storybook/preact': '^10.0.0 || ^11.0.0',
    '@storybook/react': '^10.0.0 || ^11.0.0',
    '@storybook/svelte': '^10.0.0 || ^11.0.0',
    '@storybook/vue3': '^10.0.0 || ^11.0.0',
    'storybook-solidjs-vite': '>=10.0.0 <10.1.0 || ^10.6.0 || ^11.0.0'
  });
});
