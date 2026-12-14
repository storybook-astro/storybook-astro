import { loadUserAstroIntegrations } from '../loadUserAstroConfig.ts';
import type { Integration } from './base.ts';
import { alpinejs, preact, react, solid, svelte, vue } from './index.ts';

type Framework = {
  /** The name the Astro integration reports. */
  astroName: string;
  /**
   * Names of the Vite plugins the framework's own Vite plugin package adds,
   * so a Vitest config that already passes it doesn't get a second copy.
   */
  vitePlugins: string[];
  createAdapter: () => Integration;
};

// Keyed by our adapter's name, which stories use in `parameters.renderer`.
const FRAMEWORKS: Record<string, Framework> = {
  alpine: { astroName: '@astrojs/alpinejs', vitePlugins: [], createAdapter: () => alpinejs() },
  preact: {
    astroName: '@astrojs/preact',
    vitePlugins: ['preact:config', 'vite:preact-jsx'],
    createAdapter: () => preact()
  },
  react: {
    astroName: '@astrojs/react',
    vitePlugins: ['vite:react-babel', 'vite:react-refresh', 'vite:react-swc'],
    createAdapter: () => react()
  },
  solid: { astroName: '@astrojs/solid-js', vitePlugins: ['solid'], createAdapter: () => solid() },
  svelte: { astroName: '@astrojs/svelte', vitePlugins: ['vite-plugin-svelte'], createAdapter: () => svelte() },
  vue: { astroName: '@astrojs/vue', vitePlugins: ['vite:vue'], createAdapter: () => vue() }
};

/**
 * The integrations Storybook renders with: those in
 * `framework.options.integrations`, plus one for each UI framework
 * integration in `astro.config` that isn't listed there. A project set up
 * with `npm create storybook` lists none, so without these its islands have
 * no renderer in dev (#456). When both list a framework, `main.*` wins, as it
 * does for builds (`withFrameworkIntegrations` in `serverApp/build.ts`).
 * `configFileName` reads a config other than the default `astro.config.*`,
 * as Vitest's `astroConfigFile` names one.
 */
export async function withAstroConfigIntegrations(
  configured: Integration[] = [],
  resolveFrom: string,
  configFileName?: string
): Promise<Integration[]> {
  const names = new Set(configured.map((integration) => integration.name));
  const fromAstroConfig: Integration[] = [];

  for (const astroIntegration of await loadUserAstroIntegrations(resolveFrom, configFileName)) {
    const name = Object.keys(FRAMEWORKS).find((key) => FRAMEWORKS[key].astroName === astroIntegration.name);

    if (name && !names.has(name)) {
      names.add(name);
      fromAstroConfig.push(astroConfigIntegration(name, resolveFrom, configFileName));
    }
  }

  return [...configured, ...fromAstroConfig];
}

/**
 * Whether `pluginNames` already holds the Vite plugin of the framework an
 * integration from `astro.config` is for.
 */
export function hasFrameworkVitePlugin(integration: Integration, pluginNames: Set<string>) {
  return FRAMEWORKS[integration.name].vitePlugins.some((name) => pluginNames.has(name));
}

/**
 * The integration for a UI framework found in `astro.config`. It loads the
 * project's own Astro integration rather than a new one, so `include` and
 * `exclude` apply as they do on the site. A project with React islands may
 * never delegate a story to `@storybook/react`, so the Storybook renderer is
 * optional: `viteStorybookRendererFallbackPlugin` offers it only when Vite
 * resolves it, and otherwise a stub that fails the stories delegated to it.
 */
export function astroConfigIntegration(
  name: string,
  resolveFrom: string,
  configFileName?: string
): Integration {
  const { astroName, createAdapter } = FRAMEWORKS[name];
  const adapter = createAdapter();
  let storybookEntryPreview: string | undefined;
  let storybookRendererError: string | undefined;

  // Solid's adapter looks its entry up in storybook-solidjs-vite and throws
  // when it can't. Here that must only fail a story that delegates to Solid.
  try {
    storybookEntryPreview = adapter.storybookEntryPreview;
  } catch (error) {
    storybookRendererError = error instanceof Error ? error.message : String(error);
  }

  return {
    name: adapter.name,
    factoryName: adapter.factoryName,
    dependencies: adapter.dependencies,
    options: {},
    renderer: adapter.renderer,
    clientOptimizeDeps: adapter.clientOptimizeDeps,
    fromAstroConfig: true,
    astroConfigFileName: configFileName,
    storybookEntryPreview,
    storybookRendererError,
    // The adapter's own method, not a wrapper: `viteAstroContainerRenderersPlugin`
    // copies its source text into a generated module.
    resolveClient: adapter.resolveClient,
    async loadIntegration(from = resolveFrom) {
      const own = (await loadUserAstroIntegrations(from, configFileName)).find(
        (integration) => integration.name === astroName
      );

      return own ?? adapter.loadIntegration(from);
    }
  };
}
