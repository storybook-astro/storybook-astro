import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Plugin } from 'vite';
import { mergeWithAstroConfig } from './vitePluginAstro.ts';

let projectDir: string;

beforeEach(async () => {
  // Inside the package, so the project resolves `astro/config` as a real one does.
  projectDir = await mkdtemp(join(fileURLToPath(new URL('..', import.meta.url)), '.vitest-preview-fixture-'));
  await writeFile(join(projectDir, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module', private: true }));
  // Astro looks for the project's actions from the working directory here, as `storybook` runs in it.
  vi.spyOn(process, 'cwd').mockReturnValue(projectDir);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(projectDir, { recursive: true, force: true });
});

async function previewPlugins() {
  const config = await mergeWithAstroConfig({ plugins: [{ name: 'storybook:mdx-plugin' }] }, [], projectDir);

  return config.plugins as Plugin[];
}

/** An integration that changes the Astro config, as Starlight does in its setup hook. */
async function writeIntegrationThatUpdates(update: string) {
  await writeFile(
    join(projectDir, 'astro.config.mjs'),
    `export default {
      integrations: [{
        name: 'test-integration',
        hooks: { 'astro:config:setup': ({ config, updateConfig }) => { updateConfig(${update}); } }
      }]
    };`
  );
}

describe("the preview's Vite config", () => {
  test('resolves for a project with Astro actions (issue #437)', async () => {
    await mkdir(join(projectDir, 'src', 'actions'), { recursive: true });
    await writeFile(join(projectDir, 'src', 'actions', 'index.ts'), 'export const server = {};');

    await expect(previewPlugins()).resolves.not.toHaveLength(0);
  }, 60_000);

  test("leaves .mdx files to Storybook's docs, not @astrojs/mdx (issue #422)", async () => {
    await writeIntegrationThatUpdates(`{
      vite: {
        plugins: [
          { name: '@mdx-js/rolldown' },
          { name: '@mdx-js/rollup' },
          { name: '@astrojs/mdx-postprocess' },
          { name: 'another-integration-plugin' }
        ]
      }
    }`);

    const names = (await previewPlugins()).map((plugin) => plugin.name);

    expect(names).toContain('storybook:mdx-plugin');
    expect(names).toContain('another-integration-plugin');
    expect(names.filter((name) => name.includes('mdx'))).toEqual(['storybook:mdx-plugin']);
  }, 60_000);

  test("doesn't run Astro's prefetch script in stories when Starlight turns it on (issue #422)", async () => {
    // How Starlight sets it.
    await writeIntegrationThatUpdates('{ prefetch: config.prefetch ?? { prefetchAll: true } }');

    const scripts = (await previewPlugins()).find((plugin) => plugin.name === 'astro:scripts');
    const load = scripts?.load as { handler: (id: string) => { code: string } };

    expect(load.handler('astro:scripts/page.js').code).not.toContain('prefetch');
  }, 60_000);
});
