import { defineConfig as defineVitestConfig } from 'vitest/config';
import { createLogger } from 'vite';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { InlineConfig, PluginOption } from 'vite';
import type { Integration } from '../integrations/base.ts';
import { storybookImageServiceConfig } from '../astroImageService.ts';
import { importAstroConfig } from '../importAstroConfig.ts';
import { vitePluginAstroComponentMarker } from '../vitePluginAstroComponentMarker.ts';
import { vitePluginAstroSvgComponentMarker } from '../vitePluginAstroSvgComponentMarker.ts';
import { registerTestingIntegrationsForRoot } from '../testing/integration-config.ts';
import { hasFrameworkVitePlugin, withAstroConfigIntegrations } from '../integrations/astroConfigIntegrations.ts';
import { appendUserVitePlugins, loadUserAstroVitePlugins } from '../loadUserAstroConfig.ts';
import { cjsInteropPlugin } from './vite-plugins.ts';

/**
 * Creates a Vite logger that suppresses known benign warnings in the test context:
 * - "Missing pages directory" — Astro warns when no src/pages exists, but component
 *   tests don't use pages so this is always safe to ignore.
 * - "points to missing source files" — Sourcemap warnings from the `entities` package
 *   which ships without source files. Not actionable.
 */
function createTestLogger() {
  const logger = createLogger();
  const originalWarn = logger.warn.bind(logger);

  logger.warn = (msg, options) => {
    if (
      msg.includes('Missing pages directory') ||
      msg.includes('points to missing source files') ||
      msg.includes('Failed to load source map for')
    ) {
      return;
    }

    originalWarn(msg, options);
  };

  return logger;
}

// Type definition omits 'test' to allow Vitest-specific config options
// Vite 8 type definitions conflict with Vitest config when used in monorepo
 
export type TestingDefineConfig = Omit<InlineConfig, 'plugins' | 'test'> & {
  integrations?: Integration[];
  plugins?: PluginOption[];
  astroConfigFile?: false | string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  test?: any;
};

function normalizeGlobalSetup(globalSetup: string | string[] | undefined, value: string) {
  // Inject our setup without clobbering any user-provided global setup hooks.
  if (!globalSetup) {
    return [value];
  }

  if (Array.isArray(globalSetup)) {
    if (globalSetup.includes(value)) {
      return globalSetup;
    }

    return [...globalSetup, value];
  }

  if (globalSetup === value) {
    return [globalSetup];
  }

  return [globalSetup, value];
}

// The names of the plugins a Vite `plugins` option holds, however nested.
async function vitePluginNames(plugins: PluginOption[]): Promise<Set<string>> {
  const names = new Set<string>();

  for (const option of plugins) {
    const plugin = await option;

    if (Array.isArray(plugin)) {
      for (const name of await vitePluginNames(plugin)) {
        names.add(name);
      }
    } else if (plugin && typeof plugin === 'object' && 'name' in plugin) {
      names.add(plugin.name);
    }
  }

  return names;
}

export function defineConfig(options: TestingDefineConfig) {
  const {
    integrations = [],
    plugins = [],
    root = process.cwd(),
    mode = 'test',
    astroConfigFile = false,
    ...rest
  } = options;

  // In the workspace, import.meta.url points to src/vitest/config.ts so global-setup.ts exists.
  // In a compiled tarball install, import.meta.url points to dist/vitest/config.js so we fall
  // back to global-setup.js which is the tsup-compiled output.
  const globalSetupTsPath = fileURLToPath(new URL('./global-setup.ts', import.meta.url));
  const globalSetupFilePath = existsSync(globalSetupTsPath)
    ? globalSetupTsPath
    : fileURLToPath(new URL('./global-setup.js', import.meta.url));
  const testConfig = {
    // The shared SSR render daemon's cold start can exceed Vitest's 5000ms
    // default on a cold cache; callers can still override this.
    testTimeout: 15000,
    ...rest.test,
    globalSetup: normalizeGlobalSetup(rest.test?.globalSetup, globalSetupFilePath)
  };

  // Cast to any to work around Vite 8 type conflicts in monorepo environments
  // where multiple Vite versions exist in node_modules
   
  const vitestConfig = defineVitestConfig({
    ...rest,
    root,
    mode,
    test: testConfig,
    plugins: [
      cjsInteropPlugin(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      vitePluginAstroComponentMarker() as any,
      vitePluginAstroSvgComponentMarker(),
      ...plugins
    ]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);

  const astroConfigFactoryPromise = Promise.all([
    withAstroConfigIntegrations(integrations, root, astroConfigFile || undefined),
    vitePluginNames(plugins)
  ])
    .then(([allIntegrations, userPluginNames]) => {
      // The render daemon reads them back from the environment (global-setup.ts),
      // which Vitest runs after it has resolved this config.
      registerTestingIntegrationsForRoot(root, allIntegrations);

      // A framework from astro.config needs its renderer registered, but not
      // its Vite plugin loaded a second time: with `astroConfigFile` Astro
      // loads the config's integrations itself, and `plugins` may already
      // compile the framework's files.
      const toLoad = allIntegrations.filter(
        (integration) =>
          !integration.fromAstroConfig ||
          (!astroConfigFile && !hasFrameworkVitePlugin(integration, userPluginNames))
      );

      return Promise.all([
        importAstroConfig(root),
        Promise.all(toLoad.map((integration) => integration.loadIntegration(root)))
      ]);
    })
    .then(([astroConfigModule, resolvedIntegrations]) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      astroConfigModule.getViteConfig(vitestConfig as any, {
        configFile: astroConfigFile,
        integrations: resolvedIntegrations,
        // Render images the way Storybook does (issue #196), not through the
        // project's image service and an /_image endpoint tests can't serve.
        image: { service: storybookImageServiceConfig() }
      })
    );

  const testLogger = createTestLogger();

  return async ({ mode: viteMode, command }: { mode: string; command: 'build' | 'serve' }) => {
    const astroConfigFactory = await astroConfigFactoryPromise;
    const config = await astroConfigFactory({ mode: viteMode, command });

    // Inject the logger — this overrides any logger Astro may have set,
    // which is intentional since we only filter benign test-context noise.
    config.customLogger = testLogger;

    // Component tests compile the same sources Storybook does, so plugins the
    // project declares under `vite.plugins` have to be here too. `getViteConfig`
    // runs with `configFile: false` by default and would otherwise drop them,
    // leaving tests unable to resolve what the browser resolves fine.
    appendUserVitePlugins(config, await loadUserAstroVitePlugins(root));

    return config;
  };
}
