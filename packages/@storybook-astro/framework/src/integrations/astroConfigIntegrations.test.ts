import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { loadRenderIntegrations } from '../loadUserAstroConfig.ts';
import { viteStorybookRendererFallbackPlugin } from '../viteStorybookRendererFallbackPlugin.ts';
import {
  registerTestingIntegrationsForRoot,
  resolveTestingIntegrationsForRoot
} from '../testing/integration-config.ts';
import { withAstroConfigIntegrations } from './astroConfigIntegrations.ts';
import { react, vue } from './index.ts';
import { SolidIntegration } from './solid.ts';

let projectDir: string;

beforeEach(async () => {
  projectDir = await mkdtemp(join(tmpdir(), 'storybook-astro-config-integrations-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(projectDir, { recursive: true, force: true });
});

// An astro.config whose integrations are plain objects with the names the
// real ones report, so the test needs none of them installed.
async function writeAstroConfig(names: string[], fileName = 'astro.config.mjs') {
  const integrations = names.map((name) => `{ name: '${name}', hooks: {}, fromProject: true }`);

  await writeFile(join(projectDir, fileName), `export default { integrations: [${integrations.join(', ')}] };`);
}

// Loads the fallback module with a Vite that resolves only `resolvable`, and
// throws for `unexported` as it does for a subpath a package doesn't export.
async function loadFallbackModule(
  integrations: Parameters<typeof viteStorybookRendererFallbackPlugin>[0],
  resolvable: string[] = [],
  unexported: string[] = []
) {
  const plugin = viteStorybookRendererFallbackPlugin(integrations);
  const load = plugin.load as (this: unknown, id: string) => Promise<string>;
  const vite = {
    resolve: async (id: string) => {
      if (unexported.includes(id)) {
        throw new Error(`Missing "./entry-preview" specifier in "${id.split('/entry-preview')[0]}" package`);
      }

      return resolvable.includes(id) ? { id } : null;
    }
  };

  return load.call(vite, '\0virtual:storybook-renderer-fallback');
}

async function importModule(source: string) {
  return import(`data:text/javascript,${encodeURIComponent(source)}`);
}

describe('withAstroConfigIntegrations', () => {
  test('a project that lists no integrations in main.* gets one for each UI framework in astro.config', async () => {
    await writeAstroConfig(['@astrojs/react', '@astrojs/vue', '@astrojs/mdx']);

    const integrations = await withAstroConfigIntegrations(undefined, projectDir);

    expect(integrations.map((integration) => integration.name)).toEqual(['react', 'vue']);
    expect(integrations.every((integration) => integration.fromAstroConfig)).toBe(true);
    expect(integrations[0].renderer.server?.entrypoint).toBe('@astrojs/react/server.js');
  });

  test('resolveClient is the adapter’s own method, since its source is copied into the container renderers module', async () => {
    await writeAstroConfig(['@astrojs/react']);

    const [integration] = await withAstroConfigIntegrations([], projectDir);

    expect(integration.resolveClient.toString()).toMatch(/^resolveClient\(/);
    expect(integration.resolveClient('@astrojs/react/client.js')).toBe('/@id/@astrojs/react/client.js');
  });

  test('loads the project’s own Astro integration, so its include and exclude apply', async () => {
    await writeAstroConfig(['@astrojs/react']);

    const [integration] = await withAstroConfigIntegrations([], projectDir);
    const loaded = await integration.loadIntegration(projectDir);

    expect(loaded).toMatchObject({ name: '@astrojs/react', fromProject: true });
  });

  test('an integration listed in main.* wins over the same framework in astro.config', async () => {
    await writeAstroConfig(['@astrojs/react', '@astrojs/svelte']);
    const configured = react({ include: ['**/react/**'] });

    const integrations = await withAstroConfigIntegrations([configured], projectDir);

    expect(integrations.map((integration) => integration.name)).toEqual(['react', 'svelte']);
    expect(integrations[0]).toBe(configured);
    expect(integrations[1].fromAstroConfig).toBe(true);
  });

  test('a project without astro.config keeps the integrations from main.*', async () => {
    const configured = react();

    expect(await withAstroConfigIntegrations([configured], projectDir)).toEqual([configured]);
  });

  test('render pipelines run them at their astro.config position, as server builds do', async () => {
    await writeAstroConfig(['tailwind', '@astrojs/react', '@astrojs/mdx', '@astrojs/vue']);
    const listedVue = { ...vue(), loadIntegration: async () => ({ name: '@astrojs/vue', hooks: {} }) };

    const integrations = await withAstroConfigIntegrations([listedVue], projectDir);
    const loaded = await loadRenderIntegrations(integrations, projectDir);

    expect(loaded.map((integration) => integration.name)).toEqual([
      '@astrojs/vue',
      'tailwind',
      '@astrojs/react',
      '@astrojs/mdx'
    ]);
    expect(loaded[2]).toMatchObject({ fromProject: true });
  });

  test('a named config file is read in place of the default astro.config', async () => {
    await writeAstroConfig(['@astrojs/vue']);
    await writeAstroConfig(['@astrojs/react'], 'astro.config.test.mjs');

    const integrations = await withAstroConfigIntegrations([], projectDir, './astro.config.test.mjs');

    expect(integrations.map((integration) => integration.name)).toEqual(['react']);
  });

  test('the component test daemon loads the integration from the named config file too', async () => {
    await writeAstroConfig(['@astrojs/vue']);
    await writeAstroConfig(['@astrojs/react'], 'astro.config.test.mjs');

    registerTestingIntegrationsForRoot(
      projectDir,
      await withAstroConfigIntegrations([], projectDir, './astro.config.test.mjs')
    );
    const [integration] = resolveTestingIntegrationsForRoot(projectDir);

    expect(await integration.loadIntegration(projectDir)).toMatchObject({ name: '@astrojs/react', fromProject: true });
  });
});

describe('Storybook renderers for frameworks found in astro.config', () => {
  test('a Storybook renderer Vite resolves loads when a story first delegates to it', async () => {
    const entryFile = join(projectDir, 'entry-preview.mjs');
    const entry = pathToFileURL(entryFile).href;

    await writeFile(
      entryFile,
      `globalThis.rendererLoaded = true;
       export const render = (args) => ({ rendered: args });
       export const renderToCanvas = async (context) => context.storyFn();`
    );
    const integration = { ...react(), storybookEntryPreview: entry, fromAstroConfig: true };

    const { react: lazy } = await importModule(await loadFallbackModule([integration], [entry]));

    expect(globalThis).not.toHaveProperty('rendererLoaded');
    expect(await lazy.renderToCanvas({ storyFn: () => lazy.render({ label: 'Hi' }) })).toEqual({
      rendered: { label: 'Hi' }
    });
    expect(globalThis).toHaveProperty('rendererLoaded', true);
  });

  test('a story the user leaves while its Storybook renderer loads never mounts', async () => {
    const entryFile = join(projectDir, 'slow-entry-preview.mjs');
    const entry = pathToFileURL(entryFile).href;
    const mounted = vi.fn();

    await writeFile(entryFile, 'export const renderToCanvas = (context) => context.mount();');
    const integration = { ...vue(), storybookEntryPreview: entry, fromAstroConfig: true };

    const { vue: lazy } = await importModule(await loadFallbackModule([integration], [entry]));
    const navigation = new AbortController();
    const rendering = lazy.renderToCanvas({ storyContext: { abortSignal: navigation.signal }, mount: mounted }, {});

    // The user opens another story before the renderer has loaded.
    navigation.abort();

    await expect(rendering).resolves.toBeUndefined();
    expect(mounted).not.toHaveBeenCalled();
  });

  test('a Storybook renderer that fails to load fails only the stories delegated to it', async () => {
    const entryFile = join(projectDir, 'entry-preview.mjs');
    const entry = pathToFileURL(entryFile).href;

    await writeFile(entryFile, "throw new Error('needs react-dom 20');");
    const integration = { ...react(), storybookEntryPreview: entry, fromAstroConfig: true };

    const { react: lazy } = await importModule(await loadFallbackModule([integration], [entry]));

    await expect(lazy.renderToCanvas({}, {})).rejects.toThrow(
      `Story uses parameters.renderer: 'react', but ${entry} failed to load: needs react-dom 20`
    );
  });

  test('a missing Storybook renderer fails only the story that delegates to it, naming the package', async () => {
    await writeAstroConfig(['@astrojs/react']);

    const integrations = await withAstroConfigIntegrations([], projectDir);
    const { react: stub } = await importModule(await loadFallbackModule(integrations));

    expect(() => stub.render()).toThrow(
      "Story uses parameters.renderer: 'react', but @storybook/react isn't installed. Install it to render this story."
    );
    expect(() => stub.renderToCanvas()).toThrow('@storybook/react');
  });

  test('a renderer without the entry Vite asks for fails only the stories delegated to it', async () => {
    await writeAstroConfig(['@astrojs/react']);

    const integrations = await withAstroConfigIntegrations([], projectDir);
    const fallbackModule = await loadFallbackModule(integrations, [], ['@storybook/react/entry-preview']);
    const { react: stub } = await importModule(fallbackModule);

    expect(() => stub.render()).toThrow(
      "Story uses parameters.renderer: 'react', but @storybook/react/entry-preview can't be loaded: Missing"
    );
  });

  test('a Solid renderer the adapter can’t use fails only the stories delegated to Solid', async () => {
    vi.spyOn(SolidIntegration.prototype, 'storybookEntryPreview', 'get').mockImplementation(() => {
      throw new Error('storybook-solidjs-vite 10.3.0 has no Solid preview entry');
    });
    await writeAstroConfig(['@astrojs/solid-js']);

    const integrations = await withAstroConfigIntegrations([], projectDir);
    const { solid: stub } = await importModule(await loadFallbackModule(integrations));

    expect(integrations[0].storybookEntryPreview).toBeUndefined();
    expect(() => stub.render()).toThrow('storybook-solidjs-vite 10.3.0 has no Solid preview entry');
  });

  test('a renderer listed in main.* is exported without asking Vite, as before', async () => {
    expect(await loadFallbackModule([react()])).toBe("export * as react from '@storybook/react/entry-preview';");
  });

  test('Alpine has no Storybook renderer, so it adds nothing to the fallback module', async () => {
    await writeAstroConfig(['@astrojs/alpinejs']);

    const integrations = await withAstroConfigIntegrations([], projectDir);

    expect(integrations.map((integration) => integration.name)).toEqual(['alpine']);
    expect(await loadFallbackModule(integrations)).toBe('');
  });
});
