import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { build, type Plugin, type Rollup } from 'vite';
import { vitePluginNoPrefetch } from './vitePluginNoPrefetch.ts';

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'storybook-astro-no-prefetch-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test('a component that imports astro:prefetch builds with prefetch off, and its calls do nothing', async () => {
  await writeFile(join(root, 'entry.js'), "import { prefetch } from 'astro:prefetch';\nexport const result = prefetch('/about');");
  // As Astro's own plugin does when the config has no `prefetch`.
  const astroPrefetch: Plugin = {
    name: 'astro:prefetch',
    resolveId(id) {
      if (id === 'astro:prefetch') {
        throw new Error('You need to enable the `prefetch` Astro config to import `astro:prefetch`');
      }
    }
  };
  const [{ output }] = (await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [astroPrefetch, vitePluginNoPrefetch()],
    build: { write: false, minify: false, lib: { entry: join(root, 'entry.js'), formats: ['es'] } }
  })) as Rollup.RollupOutput[];
  const built = await import(`data:text/javascript,${encodeURIComponent(output[0].code)}`);

  expect(built.result).toBeUndefined();
});
