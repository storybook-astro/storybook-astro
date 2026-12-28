import { loadConfigFromFile, type Plugin, type PluginOption } from 'vite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AstroIntegration } from 'astro';
import type { Integration } from './integrations/base.ts';
import type { StorybookFontFamily } from './vitePluginAstroFonts.ts';

// The order Astro searches in (`configPaths` in astro/dist/core/config/config.js),
// so a project with two config files is read from the one Astro uses (#257).
export const CONFIG_FILENAMES = ['astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'astro.config.mts'];

/**
 * The `astro.config.*` options that change how Astro compiles a component, so
 * Storybook's SSR servers must use them to render what the site renders
 * (issue #226).
 */
export type UserAstroCompileOptions = {
  scopedStyleStrategy?: 'where' | 'class' | 'attribute';
  compressHTML?: boolean;
};

interface UserAstroConfigData {
  integrations: AstroIntegration[];
  fonts: StorybookFontFamily[];
  vitePlugins: Plugin[];
  compileOptions: UserAstroCompileOptions;
  hasAdapter: boolean;
}

const EMPTY: UserAstroConfigData = {
  integrations: [],
  fonts: [],
  vitePlugins: [],
  compileOptions: {},
  hasAdapter: false
};

// Cache by resolveFrom — config rarely changes during a Storybook session and
// several call sites read the same data.  Each entry stores the in-flight
// promise so concurrent callers share the same load.
const configCache = new Map<string, Promise<UserAstroConfigData>>();

// Config files that already produced a load failure warning.
const warnedConfigFiles = new Set<string>();

async function loadUserAstroConfigData(
  resolveFrom: string,
  configFileName?: string
): Promise<UserAstroConfigData> {
  const cacheKey = configFileName ? resolve(resolveFrom, configFileName) : resolveFrom;
  let cached = configCache.get(cacheKey);

  if (!cached) {
    cached = readUserAstroConfig(resolveFrom, configFileName);
    configCache.set(cacheKey, cached);
  }

  return cached;
}

/**
 * Reads `configFileName` when given (relative to `resolveFrom`, as Astro
 * resolves `configFile`), otherwise the `astro.config.*` Astro would find.
 */
async function readUserAstroConfig(
  resolveFrom: string,
  configFileName?: string
): Promise<UserAstroConfigData> {
  // Vite's loadConfigFromFile resolves a relative configFile against
  // process.cwd(), not the configRoot argument, so we always hand it an
  // absolute path to make the lookup deterministic regardless of where
  // Storybook is invoked from.
  const configFile = (configFileName ? [configFileName] : CONFIG_FILENAMES)
    .map((name) => resolve(resolveFrom, name))
    .find((path) => existsSync(path));

  if (!configFile) {
    return EMPTY;
  }

  try {
    const result = await loadConfigFromFile(
      { command: 'serve', mode: 'development' },
      configFile,
      resolveFrom
    );

    if (!result?.config) {
      return EMPTY;
    }

    const config = result.config as {
      integrations?: unknown;
      fonts?: unknown;
      vite?: { plugins?: unknown };
      scopedStyleStrategy?: unknown;
      compressHTML?: unknown;
      adapter?: unknown;
    };

    return {
      integrations: extractIntegrations(config.integrations),
      fonts: extractFonts(config.fonts),
      vitePlugins: extractVitePlugins(config.vite?.plugins),
      compileOptions: extractCompileOptions(config),
      hasAdapter: Boolean(config.adapter)
    };
  } catch (err) {
    // Vite plugins are read once per render pipeline (see
    // loadUserAstroVitePlugins), so a broken config would otherwise repeat
    // the same warning several times per session.
    if (!warnedConfigFiles.has(configFile)) {
      warnedConfigFiles.add(configFile);
      console.warn(
        '[storybook-astro] Could not load astro.config to discover integrations / fonts / vite plugins / scopedStyleStrategy / compressHTML:',
        err instanceof Error ? err.message : String(err)
      );
    }

    return EMPTY;
  }
}

function extractIntegrations(raw: unknown): AstroIntegration[] {
  if (!raw) {
    return [];
  }

  // Astro allows nested arrays from conditional spreads (e.g. ...whenX(() => mdx()))
  const flat = (Array.isArray(raw) ? raw : [raw]).flat(Infinity);

  return flat.filter(
    (i): i is AstroIntegration =>
      Boolean(i) && typeof i === 'object' && 'name' in i && 'hooks' in i
  );
}

function extractFonts(raw: unknown): StorybookFontFamily[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.filter(
    (f): f is StorybookFontFamily =>
      Boolean(f) &&
      typeof f === 'object' &&
      typeof (f as { name?: unknown }).name === 'string' &&
      typeof (f as { cssVariable?: unknown }).cssVariable === 'string' &&
      typeof (f as { provider?: unknown }).provider === 'object'
  );
}

function extractCompileOptions(config: {
  scopedStyleStrategy?: unknown;
  compressHTML?: unknown;
}): UserAstroCompileOptions {
  const options: UserAstroCompileOptions = {};

  if (
    config.scopedStyleStrategy === 'where' ||
    config.scopedStyleStrategy === 'class' ||
    config.scopedStyleStrategy === 'attribute'
  ) {
    options.scopedStyleStrategy = config.scopedStyleStrategy;
  }
  if (typeof config.compressHTML === 'boolean') {
    options.compressHTML = config.compressHTML;
  }

  return options;
}

function extractVitePlugins(raw: unknown): Plugin[] {
  if (!raw) {
    return [];
  }

  // vite.plugins accepts Plugin | Plugin[] | (Plugin | false | null | undefined)[][] etc.
  const flat = (Array.isArray(raw) ? raw : [raw]).flat(Infinity);

  return flat.filter(
    (p): p is Plugin =>
      Boolean(p) && typeof p === 'object' && 'name' in p && typeof (p as Plugin).name === 'string'
  );
}

/**
 * Loads integrations declared in the user's astro.config.* so that any Vite
 * plugins they register (e.g. astro-icon's virtual:astro-icon resolver) are
 * present in both the main Storybook Vite server and the internal Astro SSR
 * server.  Returns an empty array on any failure so the calling code can
 * continue with only the framework-level integrations.
 */
export async function loadUserAstroIntegrations(
  resolveFrom: string,
  configFileName?: string
): Promise<AstroIntegration[]> {
  return (await loadUserAstroConfigData(resolveFrom, configFileName)).integrations;
}

/**
 * The Astro integrations a render pipeline runs, in the order a server build
 * runs them (`withFrameworkIntegrations` in `serverApp/build.ts`): those
 * `framework.options.integrations` lists first, then the project's
 * `astro.config` integrations in its order, less the frameworks listed. A
 * framework Storybook took from `astro.config` loads the project's own
 * instance, so it keeps its place there, after an integration it may depend
 * on.
 */
export async function loadRenderIntegrations(
  integrations: Integration[],
  resolveFrom: string
): Promise<AstroIntegration[]> {
  const loaded = await Promise.all(integrations.map((integration) => integration.loadIntegration(resolveFrom)));
  const userIntegrations = await loadUserAstroIntegrations(resolveFrom);
  const listed = loaded.filter((integration) => !userIntegrations.includes(integration));
  const listedNames = new Set(listed.map((integration) => integration.name));

  return [...listed, ...userIntegrations.filter((integration) => !listedNames.has(integration.name))];
}

/**
 * Loads the `fonts:` array from the user's astro.config.* so the Astro 6
 * Font Provider API works in Storybook without duplicating the array into
 * `framework.options.fonts`.  Returns [] if the project has no fonts
 * configured or the config can't be read.
 */
export async function loadUserAstroFonts(resolveFrom: string): Promise<StorybookFontFamily[]> {
  return (await loadUserAstroConfigData(resolveFrom)).fonts;
}

/**
 * Loads the `astro.config.*` options that change compiled output, such as
 * `scopedStyleStrategy`, for the Astro config each render pipeline builds.
 * Those pipelines pass `configFile: false`, so without these a component
 * would compile differently in Storybook than on the site.
 */
export async function loadUserAstroCompileOptions(
  resolveFrom: string
): Promise<UserAstroCompileOptions> {
  return (await loadUserAstroConfigData(resolveFrom)).compileOptions;
}

/** Whether the project's `astro.config.*`, or the named config file, sets an adapter. */
export async function userAstroConfigHasAdapter(resolveFrom: string, configFileName?: string): Promise<boolean> {
  return (await loadUserAstroConfigData(resolveFrom, configFileName)).hasAdapter;
}

/**
 * Loads raw Vite plugins declared at `vite.plugins` in the user's
 * astro.config.* (e.g. `@tailwindcss/vite`, `unocss/vite`).  These are not
 * registered through Astro's integration API so `loadUserAstroIntegrations`
 * does not pick them up; this loader fills the gap so CSS frameworks added
 * as raw Vite plugins work in Storybook without `viteFinal`.
 *
 * Deliberately skips the config cache: a Vite plugin is a stateful object
 * (it captures the resolved config in `configResolved`, caches in
 * `buildStart`) and every caller registers the result with a different Vite
 * instance — in dev the Storybook server and the internal SSR server are even
 * live at the same time.  Re-reading the config runs the config module again
 * and hands each pipeline its own instances.  Integrations and fonts are
 * plain data and keep using the cache.
 */
export async function loadUserAstroVitePlugins(resolveFrom: string): Promise<Plugin[]> {
  return (await readUserAstroConfig(resolveFrom)).vitePlugins;
}

/**
 * Appends user Vite plugins (from `loadUserAstroVitePlugins`) to a Vite
 * config, skipping any plugin whose name is already registered.  Every render
 * pipeline — the main Storybook build, the static prerender's SSR server, the
 * hydrated-island asset build and the dev-mode internal SSR server — must
 * receive these plugins, otherwise components that rely on one of them (e.g.
 * `vite-svg-loader`'s `.svg?component` imports) resolve differently between
 * pipelines.  Returns the plugins that were actually appended so callers can
 * log them.
 */
export function appendUserVitePlugins(
  config: { plugins?: PluginOption[] },
  userVitePlugins: Plugin[]
): Plugin[] {
  if (userVitePlugins.length === 0) {
    return [];
  }

  const existingNames = new Set<string>();

  for (const plugin of ((config.plugins ?? []) as unknown[]).flat(Infinity) as Array<{
    name?: string;
  }>) {
    if (plugin && typeof plugin === 'object' && typeof plugin.name === 'string') {
      existingNames.add(plugin.name);
    }
  }

  const newPlugins = userVitePlugins.filter((plugin) => !existingNames.has(plugin.name));

  if (newPlugins.length > 0) {
    config.plugins = [...(config.plugins ?? []), ...newPlugins];
  }

  return newPlugins;
}
