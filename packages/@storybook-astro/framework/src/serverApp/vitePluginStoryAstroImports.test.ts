import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { PROJECT_ANNOTATIONS_KEY, vitePluginStoryAstroImports } from './vitePluginStoryAstroImports.ts';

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
    getModuleInfo: (id: string) => (id in graph ? { importedIds: graph[id], dynamicallyImportedIds: [] } : null)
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

test('a story file importing through a barrel cycle gets every component in the cycle', async () => {
  // index.js and Card.js import each other; whichever is walked first, the
  // story file still reaches both components.
  const imports = await recordImports({
    '/p/src/components/Card.js': ['/p/src/components/index.js', '/p/src/components/Card.astro'],
    '/p/src/components/index.js': ['/p/src/components/Card.js', '/p/src/components/Badge.astro'],
    '/p/src/Card.stories.js': ['/p/src/components/Card.js']
  });

  expect(imports['/p/src/Card.stories.js']?.sort()).toEqual([
    '/p/src/components/Badge.astro',
    '/p/src/components/Card.astro'
  ]);
});

test("decorators from every preview annotation are recorded together, an addon's preview file included", async () => {
  const imports = await recordImports({
    '\0virtual:/@storybook/builder-vite/project-annotations.js': [
      '/p/node_modules/theme-addon/preview.js',
      '/p/.storybook/decorators.js',
      '/p/.storybook/preview.js'
    ],
    '/p/node_modules/theme-addon/preview.js': ['/p/node_modules/theme-addon/Theme.astro'],
    '/p/.storybook/decorators.js': ['/p/src/Layout.astro'],
    '/p/.storybook/preview.js': []
  });

  expect(imports[PROJECT_ANNOTATIONS_KEY]?.sort()).toEqual([
    '/p/node_modules/theme-addon/Theme.astro',
    '/p/src/Layout.astro'
  ]);
});

test("with Storybook's stories module, only story files are walked from", async () => {
  const imports = await recordImports({
    '\0virtual:/@storybook/builder-vite/storybook-stories.js': ['/p/src/Card.stories.js'],
    '/p/src/Card.stories.js': ['/p/src/helpers.js'],
    '/p/src/helpers.js': ['/p/src/Card.astro']
  });

  expect(imports).toEqual({ '/p/src/Card.stories.js': ['/p/src/Card.astro'] });
});

test("a component imported as a string (?raw, ?url) isn't recorded, and a story file in a package is walked", async () => {
  const imports = await recordImports({
    '\0virtual:/@storybook/builder-vite/storybook-stories.js': ['/p/node_modules/ui-kit/Card.stories.js'],
    '/p/node_modules/ui-kit/Card.stories.js': [
      '/p/node_modules/ui-kit/Card.astro',
      '/p/node_modules/ui-kit/Card.astro?raw',
      '/p/node_modules/ui-kit/Source.astro?raw'
    ]
  });

  expect(imports).toEqual({ '/p/node_modules/ui-kit/Card.stories.js': ['/p/node_modules/ui-kit/Card.astro'] });
});
