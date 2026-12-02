import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { vitePluginStoryAstroImports } from './vitePluginStoryAstroImports.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'storybook-astro-imports-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Runs the plugin over a preview build's module graph: each module and what it imports. */
async function recordImports(graph: Record<string, string[]>) {
  const outFile = join(dir, 'imports.json');
  const plugin = vitePluginStoryAstroImports(outFile);
  const context = {
    getModuleIds: () => Object.keys(graph)[Symbol.iterator](),
    getModuleInfo: (id: string) => ({ importedIds: graph[id] ?? [], dynamicallyImportedIds: [] })
  };

  await (plugin.generateBundle as unknown as (this: typeof context) => Promise<void>).call(context);

  return JSON.parse(await readFile(outFile, 'utf-8')) as Record<string, string[]>;
}

test("a story file's Astro components and SVGs are recorded, through the modules it imports", async () => {
  const imports = await recordImports({
    '/p/src/Card.stories.js': ['/p/src/Card.astro', '/p/src/helpers.js'],
    '/p/src/helpers.js': ['/p/src/logo.svg', '/p/src/Wrapper.astro?astro&type=script']
  });

  expect(imports['/p/src/Card.stories.js']).toEqual(['/p/src/Card.astro', '/p/src/logo.svg', '/p/src/Wrapper.astro']);
});

test("an Astro component a UI package re-exports from its JS entry is recorded, but not the package's own SVGs", async () => {
  const imports = await recordImports({
    '/p/src/Button.stories.js': ['/p/node_modules/ui-kit/index.js'],
    '/p/node_modules/ui-kit/index.js': ['/p/node_modules/ui-kit/Button.astro', '/p/node_modules/ui-kit/icon.svg']
  });

  expect(imports['/p/src/Button.stories.js']).toEqual(['/p/node_modules/ui-kit/Button.astro']);
});
