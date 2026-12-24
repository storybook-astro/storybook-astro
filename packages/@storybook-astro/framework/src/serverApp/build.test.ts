import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AstroIntegration } from 'astro';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  browserBuiltUrl,
  buildServerApp,
  buildStoryApp,
  forStoryBuild,
  groupStoriesByFile,
  relativeStylesheetUrls,
  storyAstroImportsFile,
  withFrameworkIntegrations,
  withRelativeStylesheets
} from './build.ts';
import { refuseActionsMiddlewareSource } from './files.ts';
import { PROJECT_ANNOTATIONS_KEY } from './vitePluginStoryAstroImports.ts';

type SetupParams = Parameters<NonNullable<AstroIntegration['hooks']['astro:config:setup']>>[0];

/** Runs an integration's setup hook as Astro would, recording what it asks for. */
async function runSetup(integration: AstroIntegration) {
  const injectRoute = vi.fn();
  const updateConfig = vi.fn();

  await integration.hooks['astro:config:setup']?.({ injectRoute, updateConfig } as unknown as SetupParams);

  return { injectRoute, updateConfig };
}

describe('forStoryBuild', () => {
  test("an integration's renderers and config changes still apply, but its routes and middleware don't", async () => {
    const docs: AstroIntegration = {
      name: 'docs',
      hooks: {
        'astro:config:setup': ({ injectRoute, addMiddleware, updateConfig, addRenderer }) => {
          injectRoute({ pattern: '/docs', entrypoint: './docs.astro' });
          addMiddleware({ entrypoint: './auth.ts', order: 'pre' });
          updateConfig({ vite: { define: { DOCS: 'true' } } });
          addRenderer?.({ name: 'docs-renderer', serverEntrypoint: 'docs/server.js' });
        }
      }
    };
    const addRenderer = vi.fn();
    const addMiddleware = vi.fn();
    const injectRoute = vi.fn();
    const updateConfig = vi.fn();

    await forStoryBuild(docs).hooks['astro:config:setup']?.({
      injectRoute,
      addMiddleware,
      updateConfig,
      addRenderer
    } as unknown as SetupParams);

    expect(injectRoute).not.toHaveBeenCalled();
    expect(addMiddleware).not.toHaveBeenCalled();
    expect(updateConfig).toHaveBeenCalledWith({ vite: { define: { DOCS: 'true' } } });
    expect(addRenderer).toHaveBeenCalledWith({ name: 'docs-renderer', serverEntrypoint: 'docs/server.js' });
  });

  test('an integration can call the hook functions Astro hides, as @astrojs/mdx does (issue #422)', async () => {
    const addPageExtension = vi.fn();
    const mdx: AstroIntegration = {
      name: '@astrojs/mdx',
      hooks: {
        'astro:config:setup': (params) => {
          (params as unknown as { addPageExtension: (extension: string) => void }).addPageExtension('.mdx');
        }
      }
    };
    const params = Object.defineProperty({}, 'addPageExtension', { value: addPageExtension, enumerable: false });

    await forStoryBuild(mdx).hooks['astro:config:setup']?.(params as unknown as SetupParams);

    expect(addPageExtension).toHaveBeenCalledWith('.mdx');
  });

  test("an integration's locales apply without its routing, as Starlight sets them (issue #422)", async () => {
    const starlight: AstroIntegration = {
      name: '@astrojs/starlight',
      hooks: {
        'astro:config:setup': ({ updateConfig }) => {
          updateConfig({
            i18n: {
              defaultLocale: 'en',
              locales: ['en', 'fr'],
              routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false, fallbackType: 'redirect' }
            }
          });
        }
      }
    };

    const { updateConfig } = await runSetup(forStoryBuild(starlight));

    expect(updateConfig).toHaveBeenCalledWith({
      i18n: {
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        routing: { prefixDefaultLocale: false, redirectToDefaultLocale: false }
      }
    });
  });

  test("an integration's page and head-inline scripts stay out of renders, but its other scripts don't", async () => {
    const alpine: AstroIntegration = {
      name: 'alpine',
      hooks: {
        'astro:config:setup': ({ injectScript }) => {
          injectScript('page', 'window.Alpine = Alpine;');
          injectScript('head-inline', 'window.theme = "dark";');
          injectScript('before-hydration', 'setUpIslands();');
        }
      }
    };
    const injectScript = vi.fn();

    await forStoryBuild(alpine).hooks['astro:config:setup']?.({ injectScript } as unknown as SetupParams);

    expect(injectScript.mock.calls).toEqual([['before-hydration', 'setUpIslands();']]);
  });

  test("an integration doesn't post-process Storybook's output", () => {
    const sitemap: AstroIntegration = {
      name: 'sitemap',
      hooks: { 'astro:build:done': vi.fn(), 'astro:config:done': vi.fn() }
    };

    expect(Object.keys(forStoryBuild(sitemap).hooks)).toEqual(['astro:config:done']);
  });

  test('integrations an integration adds get the same treatment', async () => {
    const pagefind: AstroIntegration = {
      name: 'pagefind',
      hooks: { 'astro:config:setup': ({ injectRoute }) => injectRoute({ pattern: '/search', entrypoint: './search.astro' }), 'astro:build:done': vi.fn() }
    };
    const starlight: AstroIntegration = {
      name: 'starlight',
      hooks: { 'astro:config:setup': ({ updateConfig }) => updateConfig({ integrations: [[pagefind], undefined] as never }) }
    };
    const { updateConfig } = await runSetup(forStoryBuild(starlight));
    const [{ integrations }] = updateConfig.mock.calls[0] as [{ integrations: AstroIntegration[] }];

    expect(integrations).toHaveLength(1);
    expect(Object.keys(integrations[0].hooks)).toEqual(['astro:config:setup']);
    expect((await runSetup(integrations[0])).injectRoute).not.toHaveBeenCalled();
  });
});

describe('integrations spliced into the config, as Starlight adds its sitemap', () => {
  const sitemap: AstroIntegration = {
    name: 'sitemap',
    hooks: { 'astro:config:setup': ({ injectRoute }) => injectRoute({ pattern: '/s', entrypoint: './s.js' }), 'astro:build:done': vi.fn() }
  };

  test('are wrapped when setup ends, and the ones already in the list stay as they are', async () => {
    const own: AstroIntegration = { name: 'own', hooks: { 'astro:build:done': vi.fn() } };
    const starlight = forStoryBuild({
      name: 'starlight',
      hooks: { 'astro:config:setup': ({ config }) => void config.integrations.splice(1, 0, sitemap) }
    } satisfies AstroIntegration);
    const integrations = [starlight, own];

    await starlight.hooks['astro:config:setup']?.({ config: { integrations } } as unknown as SetupParams);

    expect(integrations.map(({ name }) => name)).toEqual(['starlight', 'sitemap', 'own']);
    expect(integrations[0]).toBe(starlight);
    expect(integrations[2]).toBe(own);
    expect(Object.keys(integrations[1].hooks)).toEqual(['astro:config:setup']);
    expect((await runSetup(integrations[1])).injectRoute).not.toHaveBeenCalled();
  });

  test('are wrapped before updateConfig, when Astro copies the list', async () => {
    const integrations: AstroIntegration[] = [];
    let copied: AstroIntegration[] = [];
    const starlight = forStoryBuild({
      name: 'starlight',
      hooks: {
        'astro:config:setup': ({ config, updateConfig }) => {
          config.integrations.push(sitemap);
          updateConfig({ vite: {} });
        }
      }
    } satisfies AstroIntegration);

    await starlight.hooks['astro:config:setup']?.({
      config: { integrations },
      updateConfig: () => {
        copied = [...integrations];
      }
    } as unknown as SetupParams);

    expect(Object.keys(copied[0].hooks)).toEqual(['astro:config:setup']);
  });
});

describe('withFrameworkIntegrations', () => {
  test('as in dev, an integration both list runs with the framework options, and astro.config adds the rest', async () => {
    const configSolid: AstroIntegration = { name: '@astrojs/solid-js', hooks: {} };
    const configMdx: AstroIntegration = { name: '@astrojs/mdx', hooks: {} };
    const frameworkSolid: AstroIntegration = { name: '@astrojs/solid-js', hooks: { 'astro:config:done': vi.fn() } };
    const frameworkVue: AstroIntegration = { name: '@astrojs/vue', hooks: {} };
    const frameworkOption = (integration: AstroIntegration) => ({ loadIntegration: async () => integration });

    const integrations = await withFrameworkIntegrations(
      [configSolid, [configMdx, undefined]],
      { renderMode: 'server', server: {}, integrations: [frameworkOption(frameworkSolid), frameworkOption(frameworkVue)] } as never,
      '/project'
    );

    expect(integrations).toEqual([frameworkSolid, frameworkVue, configMdx]);
  });

  test("a framework Storybook took from astro.config keeps its place in astro.config's list", async () => {
    const configTailwind: AstroIntegration = { name: 'tailwind', hooks: {} };
    const configReact: AstroIntegration = { name: '@astrojs/react', hooks: {} };
    const devReact: AstroIntegration = { name: '@astrojs/react', hooks: { 'astro:config:done': vi.fn() } };
    const fromAstroConfig = { fromAstroConfig: true, loadIntegration: async () => devReact };

    const integrations = await withFrameworkIntegrations(
      [configTailwind, configReact],
      { renderMode: 'static', integrations: [fromAstroConfig] } as never,
      '/project'
    );

    expect(integrations).toEqual([configTailwind, configReact]);
  });
});

describe('groupStoriesByFile', () => {
  let projectDir: string;

  beforeEach(async () => {
    projectDir = await realpath(await mkdtemp(join(tmpdir(), 'storybook-astro-groups-')));
  });

  afterEach(async () => {
    await rm(projectDir, { recursive: true, force: true });
  });

  /** A built Storybook: its story index, and the `.astro` components each module reaches. */
  async function writeBuild(entries: Record<string, unknown>, astroImports: Record<string, string[]>) {
    const staticDir = join(projectDir, 'storybook-static');

    await mkdir(join(projectDir, 'src'), { recursive: true });
    await mkdir(join(projectDir, '.storybook'), { recursive: true });
    await mkdir(staticDir, { recursive: true });

    for (const file of ['src/Card.stories.js', 'src/Card.astro', 'src/Button.stories.jsx', 'src/Wrapper.astro']) {
      await writeFile(join(projectDir, file), '');
    }

    await writeFile(join(staticDir, 'index.json'), JSON.stringify({ entries }));
    await mkdir(join(projectDir, '.astro', 'storybook-server'), { recursive: true });
    await writeFile(storyAstroImportsFile(projectDir), JSON.stringify(astroImports));

    return { resolveFrom: projectDir, configDir: join(projectDir, '.storybook'), staticDir, workingDir: projectDir };
  }

  test('one group per story file, with every Astro component the file and the preview reach', async () => {
    const options = await writeBuild(
      {
        'card--default': { type: 'story', id: 'card--default', importPath: './src/Card.stories.js', componentPath: './src/Card.astro' },
        'card--wide': { type: 'story', id: 'card--wide', importPath: './src/Card.stories.js', componentPath: './src/Card.astro' },
        'card--docs': { type: 'docs', id: 'card--docs', importPath: './src/Card.stories.js' }
      },
      {
        [join(projectDir, '.storybook', 'preview.js')]: [join(projectDir, 'src', 'Wrapper.astro')]
      }
    );

    expect(await groupStoriesByFile(options)).toEqual([
      {
        storyIds: ['card--default', 'card--wide'],
        components: [join(projectDir, 'src', 'Wrapper.astro'), join(projectDir, 'src', 'Card.astro')]
      }
    ]);
  });

  test("a decorator from a previewAnnotations entry or an addon's preview file is in every render page", async () => {
    const options = await writeBuild(
      { 'card--default': { type: 'story', id: 'card--default', importPath: './src/Card.stories.js', componentPath: './src/Card.astro' } },
      { [PROJECT_ANNOTATIONS_KEY]: [join(projectDir, 'src', 'Wrapper.astro')] }
    );

    expect(await groupStoriesByFile(options)).toEqual([
      {
        storyIds: ['card--default'],
        components: [join(projectDir, 'src', 'Wrapper.astro'), join(projectDir, 'src', 'Card.astro')]
      }
    ]);
  });

  test('a story file that reaches no Astro component gets no render page', async () => {
    const options = await writeBuild(
      { 'button--primary': { type: 'story', id: 'button--primary', importPath: './src/Button.stories.jsx', componentPath: './src/Button.jsx' } },
      {}
    );

    expect(await groupStoriesByFile(options)).toEqual([]);
  });

  test("a component path the indexer couldn't resolve doesn't fail the build", async () => {
    const options = await writeBuild(
      {
        'card--default': {
          type: 'story',
          id: 'card--default',
          importPath: './src/Card.stories.js',
          componentPath: '@ui/Card.astro'
        }
      },
      { [join(projectDir, 'src', 'Card.stories.js')]: [join(projectDir, 'src', 'Card.astro')] }
    );

    expect(await groupStoriesByFile(options)).toEqual([
      { storyIds: ['card--default'], components: [join(projectDir, 'src', 'Card.astro')] }
    ]);
  });

  test("the index's paths resolve from where storybook build runs, such as a monorepo root", async () => {
    // `storybook build -c site/.storybook` run from the project's parent.
    const root = join(projectDir, '..');
    const site = projectDir.slice(root.length + 1);
    const options = await writeBuild(
      {
        'card--default': {
          type: 'story',
          id: 'card--default',
          importPath: `./${site}/src/Card.stories.js`,
          componentPath: `./${site}/src/Card.astro`
        }
      },
      {}
    );

    expect(await groupStoriesByFile({ ...options, workingDir: root })).toEqual([
      { storyIds: ['card--default'], components: [join(projectDir, 'src', 'Card.astro')] }
    ]);
  });
});

test("an emitted stylesheet's /_astro/ URLs become relative to it", async () => {
  const assetsDir = await mkdtemp(join(tmpdir(), 'storybook-astro-css-'));

  try {
    await mkdir(join(assetsDir, 'fonts'));
    await writeFile(join(assetsDir, 'page.css'), '.a{background:url(/_astro/bg.png)}.b{src:url("/_astro/fonts/a.woff2")}');
    await writeFile(join(assetsDir, 'fonts', 'faces.css'), '@font-face{src:url(/_astro/fonts/a.woff2)}');
    await writeFile(join(assetsDir, 'cdn.css'), '.c{background:url(https://cdn.example/_astro/x.png)}');

    await relativeStylesheetUrls(assetsDir);

    expect(await readFile(join(assetsDir, 'page.css'), 'utf-8')).toBe(
      '.a{background:url(./bg.png)}.b{src:url("./fonts/a.woff2")}'
    );
    expect(await readFile(join(assetsDir, 'fonts', 'faces.css'), 'utf-8')).toBe('@font-face{src:url(../fonts/a.woff2)}');
    expect(await readFile(join(assetsDir, 'cdn.css'), 'utf-8')).toBe('.c{background:url(https://cdn.example/_astro/x.png)}');
  } finally {
    await rm(assetsDir, { recursive: true, force: true });
  }
});

describe('a built file loaded from a browser script', () => {
  // Evaluates the URL expression as a script would, with the given globals
  // (these tests run without a DOM, so a worker has no `document`).
  const run = (globals: Record<string, unknown>) =>
    new Function(...Object.keys(globals), `return ${browserBuiltUrl('_astro/x.png')}`)(...Object.values(globals)) as string;

  test('on a page, comes from the folder iframe.html is in', () => {
    expect(run({ document: { baseURI: 'https://example.com/sb/iframe.html?id=a' } })).toBe(
      'https://example.com/sb/_astro/x.png'
    );
  });

  test("in an inline Web Worker, which has no folder, comes from the host's root", () => {
    expect(run({ self: { location: { href: 'blob:https://example.com/0b1c' } } })).toBe('/_astro/x.png');
  });

  test('in a Web Worker, whose script is in _astro/, comes from the same folder', () => {
    expect(run({ self: { location: { href: 'https://example.com/sb/_astro/worker.js' } } })).toBe(
      'https://example.com/sb/_astro/x.png'
    );
  });
});

test("the adapter's build:done hook finds the stylesheets already relative, as @astrojs/vercel copies them there", async () => {
  const clientDir = await mkdtemp(join(tmpdir(), 'storybook-astro-client-'));

  try {
    await mkdir(join(clientDir, '_astro'));
    await writeFile(join(clientDir, '_astro', 'page.css'), '.a{background:url(/_astro/bg.png)}');

    let copied = '';
    const adapter = withRelativeStylesheets({
      name: 'copying-adapter',
      hooks: {
        'astro:build:done': async () => {
          copied = await readFile(join(clientDir, '_astro', 'page.css'), 'utf-8');
        }
      }
    });

    await adapter.hooks['astro:build:done']!({ dir: pathToFileURL(`${clientDir}/`) } as never);

    expect(copied).toBe('.a{background:url(./bg.png)}');
  } finally {
    await rm(clientDir, { recursive: true, force: true });
  }
});

type BuiltConfig = { session?: unknown };
type SessionSeen = Record<string, unknown>;

/**
 * An integration that records the session driver it finds when its setup hook
 * runs, and with `changeSession` then tries to set its own.
 */
function sessionSpy(name: string, changeSession = false): AstroIntegration {
  return {
    name,
    hooks: {
      'astro:config:setup': ({ config, updateConfig }) => {
        const seen = ((globalThis as { sessionSeen?: SessionSeen }).sessionSeen ??= {});

        seen[name] = (config.session as { driver?: unknown } | undefined)?.driver;
        if (changeSession) {
          updateConfig({ session: { driver: { entrypoint: 'integration-driver' } } } as never);
        }
      }
    }
  };
}

/** Integrations for the project's astro.config, which reads them from `globalThis.testIntegrations`. */
function useIntegrations(integrations: AstroIntegration[]) {
  (globalThis as { testIntegrations?: AstroIntegration[] }).testIntegrations = integrations;
}

describe('buildStoryApp', () => {
  let projectDir: string;

  /** A project with a stand-in `astro` that records the config it is asked to build. */
  async function writeProject(astroConfig: string) {
    const astroDir = join(projectDir, 'node_modules', 'astro');

    await mkdir(astroDir, { recursive: true });
    await writeFile(
      join(astroDir, 'package.json'),
      JSON.stringify({ name: 'astro', type: 'module', exports: { '.': './index.js', './config': './config.js' } })
    );
    await writeFile(
      join(astroDir, 'index.js'),
      `// Runs the adapter's and integrations' setup hooks as Astro does, adapter first.
export async function build(config) {
  const working = { ...config };
  for (const integration of [config.adapter, ...(config.integrations ?? [])].filter(Boolean)) {
    await integration.hooks['astro:config:setup']?.({
      config: working,
      updateConfig: (update) => Object.assign(working, update),
      injectRoute() {}, addMiddleware() {}, injectScript() {}
    });
  }
  globalThis.builtConfig = working;
}
`
    );
    await writeFile(
      join(astroDir, 'config.js'),
      `export const sessionDrivers = { memory: () => ({ entrypoint: 'memory-driver' }) };
const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
export function mergeConfig(base, overrides) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    merged[key] = isObject(merged[key]) && isObject(value) ? mergeConfig(merged[key], value) : value;
  }
  return merged;
}
`
    );
    await writeFile(join(projectDir, 'package.json'), '{ "name": "project", "type": "module" }');
    await writeFile(join(projectDir, 'astro.config.mjs'), astroConfig);
    await mkdir(join(projectDir, 'generated-src'));
  }

  async function builtConfig(output: 'server' | 'static', adapter?: AstroIntegration, server = {}) {
    await buildStoryApp({
      projectDir,
      srcDir: join(projectDir, 'generated-src'),
      frameworkOptions: { renderMode: output, ...(output === 'server' && { server }) } as never,
      overrides: { output, ...(adapter && { adapter }) }
    });

    return (globalThis as { builtConfig?: BuiltConfig }).builtConfig;
  }

  beforeEach(async () => {
    delete (globalThis as { builtConfig?: BuiltConfig }).builtConfig;
    delete (globalThis as { sessionSeen?: SessionSeen }).sessionSeen;
    delete (globalThis as { testIntegrations?: AstroIntegration[] }).testIntegrations;
    projectDir = await realpath(await mkdtemp(join(tmpdir(), 'storybook-astro-session-')));
  });

  afterEach(async () => {
    delete (globalThis as { builtConfig?: BuiltConfig }).builtConfig;
    delete (globalThis as { sessionSeen?: SessionSeen }).sessionSeen;
    delete (globalThis as { testIntegrations?: AstroIntegration[] }).testIntegrations;
    await rm(projectDir, { recursive: true, force: true });
  });

  test("a server build gets a memory session driver, whatever session the project's astro.config sets", async () => {
    await writeProject(
      "export default { session: { driver: { entrypoint: 'redis-driver', config: { url: 'redis://secret' } }, ttl: 60 } };"
    );

    expect((await builtConfig('server'))?.session).toEqual({ driver: { entrypoint: 'memory-driver' } });
  });

  test("a server build keeps a project's `session: false`", async () => {
    await writeProject('export default { session: false };');

    expect((await builtConfig('server'))?.session).toBe(false);
  });

  test("a static build leaves the project's session setting alone", async () => {
    await writeProject("export default { session: { ttl: 60 } };");

    expect((await builtConfig('static'))?.session).toEqual({ ttl: 60 });
  });

  test("an integration's session change still applies in a static build", async () => {
    useIntegrations([sessionSpy('changer', true)]);
    await writeProject('export default { integrations: globalThis.testIntegrations };');

    expect((await builtConfig('static'))?.session).toEqual({ driver: { entrypoint: 'integration-driver' } });
  });

  test('the adapter and integrations find the memory driver already set, and an integration cannot change it', async () => {
    useIntegrations([sessionSpy('reader'), sessionSpy('changer', true), sessionSpy('later-reader')]);
    await writeProject(`export default {
      session: { driver: { entrypoint: 'redis-driver' } },
      integrations: globalThis.testIntegrations
    };`);
    const memory = { entrypoint: 'memory-driver' };
    const config = await builtConfig('server', sessionSpy('adapter'));

    expect((globalThis as { sessionSeen?: SessionSeen }).sessionSeen).toEqual({
      adapter: memory,
      reader: memory,
      changer: memory,
      'later-reader': memory
    });
    expect(config?.session).toEqual({ driver: memory });
  });

  test("neither the project's nor an integration's prefetch setting reaches the stories", async () => {
    useIntegrations([
      { name: 'starlight', hooks: { 'astro:config:setup': ({ updateConfig }) => void updateConfig({ prefetch: { prefetchAll: true } }) } }
    ]);
    await writeProject('export default { prefetch: true, integrations: globalThis.testIntegrations };');

    expect(await builtConfig('static')).toMatchObject({ prefetch: false });
  });

  test("the server app answers the action URLs the preview calls, whatever the site's `build.format`", async () => {
    await writeProject("export default { build: { format: 'file' } };");
    const staticDir = join(projectDir, 'storybook-static');

    await mkdir(staticDir);
    await writeFile(join(staticDir, 'index.json'), JSON.stringify({ entries: {} }));
    await mkdir(dirname(storyAstroImportsFile(projectDir)), { recursive: true });
    await writeFile(storyAstroImportsFile(projectDir), '{}');

    await buildServerApp({
      projectDir,
      configDir: projectDir,
      staticDir,
      frameworkOptions: { renderMode: 'server', server: { adapter: { name: 'adapter', hooks: {} } } }
    });

    expect((globalThis as { builtConfig?: BuiltConfig }).builtConfig).toMatchObject({ build: { format: 'directory' } });
  });

  describe('in a project with actions', () => {
    const generated = (file: string) => readFile(join(projectDir, 'generated-src', file), 'utf-8').catch(() => undefined);

    beforeEach(async () => {
      await writeProject('export default {};');
      await mkdir(join(projectDir, 'src', 'actions'), { recursive: true });
      await writeFile(join(projectDir, 'src', 'actions', 'index.ts'), 'export const server = {};');
    });

    test('a server build has them for components, by the name Astro looks for, and refuses requests that call one', async () => {
      await builtConfig('server');

      expect(await generated('actions/index.ts')).toMatch(/^export \{ server \} from /);
      expect(await generated('middleware.js')).toBe(refuseActionsMiddlewareSource());
    });

    test('`server.actions` lets requests call them', async () => {
      await builtConfig('server', undefined, { actions: true });

      expect(await generated('actions/index.ts')).toBeDefined();
      expect(await generated('middleware.js')).toBeUndefined();
    });

    test('a static build has neither', async () => {
      await builtConfig('static');

      expect(await generated('actions/index.ts')).toBeUndefined();
      expect(await generated('middleware.js')).toBeUndefined();
    });
  });
});
