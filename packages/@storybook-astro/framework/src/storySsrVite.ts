import { createRequire } from 'node:module';
import { createServer, mergeConfig, type Plugin } from 'vite';
import { storybookImageServiceConfig } from './astroImageService.ts';
import { importAstroConfig } from './importAstroConfig.ts';
import type { Integration } from './integrations/index.ts';
import {
  appendUserVitePlugins,
  loadUserAstroCompileOptions,
  loadUserAstroIntegrations,
  loadUserAstroVitePlugins
} from './loadUserAstroConfig.ts';
import type { FrameworkOptions } from './types.ts';
import { vitePluginAstroFonts } from './vitePluginAstroFonts.ts';
import { vitePluginAstroIntegrationOptsFallback } from './vitePluginAstroIntegrationOptsFallback.ts';
import { vitePluginAstroRoutesFallback } from './vitePluginAstroRoutesFallback.ts';
import { vitePluginAstroVueFallback } from './vitePluginAstroVueFallback.ts';
import { vitePluginNoClientDepOptimizer } from './vitePluginNoClientDepOptimizer.ts';
import { vitePluginStoryModuleMocks } from './vitePluginStoryModuleMocks.ts';
import { vitePluginServerIslandsInPlace } from './vite/vitePluginServerIslandsInPlace.ts';
import { vitePluginCompiledStylesheets } from './lib/compiledStylesheets.ts';
import { projectFrameworkRuntimePackages } from './lib/frameworkRuntimePackages.ts';

export async function createStorySsrViteServer(options: {
  integrations: Integration[];
  resolveFrom: string;
  fonts?: FrameworkOptions['fonts'];
}) {
  const { getViteConfig } = await importAstroConfig(options.resolveFrom);
  const frameworkIntegrations = await Promise.all(
    options.integrations.map((integration) => integration.loadIntegration(options.resolveFrom))
  );

  // The project's own integrations too, as dev's server loads them, so one
  // that adds Vite or PostCSS config (`@astrojs/tailwind`, `astro-icon`)
  // renders the same in a build as in dev (issue #226).
  const frameworkNames = new Set(frameworkIntegrations.map((integration) => integration.name));
  const userIntegrations = (await loadUserAstroIntegrations(options.resolveFrom)).filter(
    (integration) => !frameworkNames.has(integration.name)
  );

  const compileOptions = await loadUserAstroCompileOptions(options.resolveFrom);

  // Astro creates a new naming function for every config it resolves, so
  // recognize its own by comparing source with the one it sets when no
  // integration runs. A string pattern is never Astro's.
  const isAstroDevClassNaming = async (generateScopedName: unknown) => {
    if (typeof generateScopedName !== 'function') {
      return false;
    }

    const astroOnly = await getViteConfig(
      { root: options.resolveFrom },
      { configFile: false, integrations: [] }
    )({ mode: 'production', command: 'serve' });
    const astroNaming = astroOnly.css?.modules?.generateScopedName;

    return typeof astroNaming === 'function' && astroNaming.toString() === generateScopedName.toString();
  };

  const startServer = async (integrations: typeof frameworkIntegrations) => {
    const astroConfig = await getViteConfig(
      { root: options.resolveFrom },
      {
        configFile: false,
        ...compileOptions,
        integrations,
        image: { service: storybookImageServiceConfig() }
      }
    )({
      mode: 'production',
      command: 'serve'
    });

    // Astro 7.4+ gives `serve` configs a path-based CSS module naming scheme so
    // dev HMR keeps class names stable. This server renders production output,
    // and the island build that emits the matching stylesheets runs as a
    // `build`, which keeps Vite's default naming. Drop Astro's so the rendered
    // HTML references the class names the built CSS defines (issue #199). Keep
    // one a project integration set: the island build keeps it too (#258).
    const cssModules = astroConfig.css?.modules;

    if (cssModules && (await isAstroDevClassNaming(cssModules.generateScopedName))) {
      delete cssModules.generateScopedName;
    }

    // mergeConfig appends the second config's plugins after the first's, so
    // the fallbacks and story module mocks go in the first config to run ahead
    // of Astro's plugins, matching dev's createViteServer. Several of Astro's
    // plugins are `enforce: 'pre'` too (its astro:content resolver, for one),
    // and array order decides which resolveId answers first — after Astro's, a
    // storyRules mock of `astro:content` was never consulted (issue #194).
    const config = mergeConfig(
      {
        plugins: [
          createProjectAstroResolutionPlugin(options.resolveFrom),
          // Static builds put every family's font CSS in the iframe head
          // (preset.ts), and the prerender runs in the same process, so <Font>
          // drops its copy of those families.
          vitePluginAstroFonts({ fonts: options.fonts, root: options.resolveFrom, fontCssInHead: true }),
          vitePluginAstroIntegrationOptsFallback(),
          vitePluginAstroVueFallback(),
          vitePluginAstroRoutesFallback(),
          vitePluginStoryModuleMocks(),
          vitePluginServerIslandsInPlace()
        ]
      },
      mergeConfig(astroConfig, {
        appType: 'custom',
        server: {
          middlewareMode: true
        },
        resolve: {
          // As in dev and the preview build: stories in another workspace
          // package can reach a second copy of a UI framework.
          dedupe: projectFrameworkRuntimePackages(astroConfig.root ?? options.resolveFrom)
        },
        ssr: {
          // Keep Astro runtime classes in the Vite SSR graph so containers and
          // components share SlotString/HTMLString instances during prerendering.
          noExternal: /^astro(\/.+)?$/
        },
        // Only stubs for what Astro's plugins can't answer, so they stay after them.
        plugins: [
          createStorybookBrowserStubPlugin(),
          vitePluginNoClientDepOptimizer()
        ]
      })
    );

    // The main Storybook build auto-loads `vite.plugins` from the user's
    // astro.config (see preset.ts). The prerender SSR server must receive the
    // same plugins, or components relying on one of them (e.g. vite-svg-loader's
    // `.svg?component` imports) resolve differently in the static output.
    appendUserVitePlugins(config, await loadUserAstroVitePlugins(options.resolveFrom));
    // The last normal-order plugin, so it records each stylesheet's CSS after
    // integrations and PostCSS, and before `vite:css-post` turns it into JS.
    config.plugins = [...(config.plugins ?? []), vitePluginCompiledStylesheets()];

    const viteServer = await createServer(config);

    try {
      await viteServer.pluginContainer.buildStart({});
    } catch (error) {
      await viteServer.close();
      throw error;
    }

    return viteServer;
  };

  return await startServer([...frameworkIntegrations, ...userIntegrations]);
}

function createProjectAstroResolutionPlugin(resolveFrom: string): Plugin {
  const require = createRequire(import.meta.url);

  return {
    name: 'storybook-astro:resolve-project-astro-shared',
    enforce: 'pre',
    resolveId(id: string) {
      if (id !== 'astro' && !id.startsWith('astro/')) {
        return null;
      }

      try {
        return require.resolve(id, {
          paths: [resolveFrom]
        });
      } catch {
        return null;
      }
    }
  } satisfies Plugin;
}

// Stubs Storybook's browser-only modules so a project's preview config doesn't
// crash the SSR prerender.
//
// CSF4 stories import `@storybook/preview` and build their meta with
// `preview.meta(...).story(...)`. The real `@storybook/preview` re-exports the
// project's `.storybook/preview.ts`, which registers addons (docs, a11y, themes,
// …) whose UI kit reads `document` at module load and throws
// `document is not defined` under Node. Those addons pull `storybook/internal/...`
// in as externalized native imports, so a per-package stub can't reliably catch
// every DOM-touching module they reach.
//
// A CSF4 story only needs its component and args from the prerender: its
// preview-level decorators aren't applied (CSF3 stories do get the preview's
// decorators, through the decorator-composition load in
// productionRenderRuntime.ts). So we replace
// `@storybook/preview` with a minimal CSF4 factory: `meta(input)` returns
// `{ input }` and `meta.story(input)` returns the `{ _tag: 'Story', input, meta }`
// shape `resolveStoryAnnotations` reads. For stories that import
// `@storybook/preview`, this sidesteps the project preview and its entire addon
// graph.
//
// The docs-package stubs cover the paths that load `.storybook/preview.ts`
// itself: the decorator-composition load in productionRenderRuntime.ts, and a
// story that imports the preview by relative path or a `#` subpath import, as
// `storybook init`'s CSF-factories stories do (issue #410).
// Every subpath of those packages is stubbed too (`/blocks`, `/preview`, …):
// the prerender never renders docs blocks or MDX, and addon-docs' preset is
// loaded by Storybook core, not this Vite server.
// `@storybook/addon-docs`'s default export is called as a function in preview
// config, so it stubs to a callable no-op; `blocks` are the docs block
// components (used only inside MDX, never prerendered) and `@storybook/blocks`
// is the pre-Storybook-10 path for those same blocks.
//
// Vite never asks a plugin to resolve an SSR import it externalizes (a bare
// package import outside `ssr.noExternal`): Node imports the real package
// directly. So the docs packages go in `ssr.noExternal`, or `resolveId` below
// never sees them and addon-docs reads `document` at load.
export function createStorybookBrowserStubPlugin(): Plugin {
  const STUBBED_PACKAGES = ['@storybook/addon-docs', '@storybook/blocks'];
  const STUB_ID = '\0storybook-astro-browser-stub';
  const PREVIEW_SPECIFIER = '@storybook/preview';
  const PREVIEW_STUB_ID = '\0storybook-astro-preview-stub';
  const PREVIEW_STUB_SOURCE = [
    'const preview = {',
    '  meta(input = {}) {',
    '    const meta = { input };',
    "    meta.story = (storyInput = {}) => ({ _tag: 'Story', input: storyInput, meta });",
    '    return meta;',
    '  }',
    '};',
    'export default preview;'
  ].join('\n');

  return {
    name: 'storybook-astro:storybook-browser-stubs',
    // `enforce: 'pre'` runs this before Vite's own resolver, which would
    // otherwise resolve these bare specifiers to their real browser-only files.
    // It still runs after any earlier `enforce: 'pre'` plugin, Astro's included:
    // createStorySsrViteServer lists it after them.
    enforce: 'pre',
    config() {
      return { ssr: { noExternal: STUBBED_PACKAGES } };
    },
    resolveId(id: string) {
      if (id === PREVIEW_SPECIFIER) {
        return PREVIEW_STUB_ID;
      }

      if (STUBBED_PACKAGES.some((pkg) => id === pkg || id.startsWith(`${pkg}/`))) {
        return STUB_ID;
      }

      return null;
    },
    load(id: string) {
      if (id === PREVIEW_STUB_ID) {
        return PREVIEW_STUB_SOURCE;
      }

      if (id === STUB_ID) {
        return 'export default () => ({});';
      }

      return null;
    }
  } satisfies Plugin;
}
