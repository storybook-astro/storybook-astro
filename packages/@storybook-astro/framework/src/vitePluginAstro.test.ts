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

async function previewPlugins({ addonDocsCompilesMdx = true } = {}) {
  const config = await mergeWithAstroConfig(
    { plugins: [] },
    [],
    projectDir,
    'development',
    'serve',
    addonDocsCompilesMdx
  );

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

  test('serves astro:actions to UI framework components and scripts (issue #437)', async () => {
    const actions = (await previewPlugins()).find((plugin) => plugin.name === 'astro:actions');

    expect(actions).toHaveProperty('resolveId');
    // It would restart Storybook's server when an actions file is added.
    expect(actions?.configureServer).toBeUndefined();
  }, 60_000);

  test('answers an import of astro:prefetch before Astro, which throws on it with prefetch off', async () => {
    const plugins = await previewPlugins();
    const names = plugins.map((plugin) => plugin.name);
    const noPrefetch = plugins.find((plugin) => plugin.name === 'storybook-astro:no-prefetch');

    expect(noPrefetch?.enforce).toBe('pre');
    expect(names.indexOf('storybook-astro:no-prefetch')).toBeLessThan(names.indexOf('astro:prefetch'));
  }, 60_000);

  describe('with @astrojs/mdx in astro.config (issue #422)', () => {
    const mdxPlugins = ['@mdx-js/rolldown', '@mdx-js/rollup', '@astrojs/mdx-postprocess'];

    beforeEach(async () => {
      const plugins = [...mdxPlugins, 'another-integration-plugin'].map((name) => ({ name }));

      await writeIntegrationThatUpdates(`{ vite: { plugins: ${JSON.stringify(plugins)} } }`);
    });

    test('leaves .mdx files to addon-docs', async () => {
      const names = (await previewPlugins()).map((plugin) => plugin.name);

      expect(names).toContain('another-integration-plugin');
      expect(names.filter((name) => mdxPlugins.includes(name))).toEqual([]);
    }, 60_000);

    test('compiles the .mdx files stories import when addon-docs is not installed', async () => {
      const names = (await previewPlugins({ addonDocsCompilesMdx: false })).map((plugin) => plugin.name);

      expect(names).toEqual(expect.arrayContaining(mdxPlugins));
    }, 60_000);
  });

  test("doesn't run Astro's prefetch script in stories when Starlight turns it on (issue #422)", async () => {
    // How Starlight sets it.
    await writeIntegrationThatUpdates('{ prefetch: config.prefetch ?? { prefetchAll: true } }');

    const scripts = (await previewPlugins()).find((plugin) => plugin.name === 'astro:scripts');
    const load = scripts?.load as { handler: (id: string) => { code: string } };

    expect(load.handler('astro:scripts/page.js').code).not.toContain('prefetch');
  }, 60_000);
});
