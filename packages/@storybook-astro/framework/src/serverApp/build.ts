import { mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import type { AstroInlineConfig, AstroIntegration, build as astroBuild } from 'astro';
import { loadConfigFromFile, normalizePath } from 'vite';
import { projectFrameworkRuntimePackages } from '../lib/frameworkRuntimePackages.ts';
import { resolveRulesConfigFilePath } from '../rules-options.ts';
import type { FrameworkOptions, ServerFrameworkOptions } from '../types.ts';
import { CONFIG_FILENAMES } from '../loadUserAstroConfig.ts';
import { vitePluginModuleMockSwitches } from '../vite/vitePluginModuleMockSwitches.ts';
import { vitePluginNoPrefetch } from '../vite/vitePluginNoPrefetch.ts';
import { vitePluginPostcssBrowserField } from '../vite/vitePluginPostcssBrowserField.ts';
import { sanitizeConfigPlugin } from '../vite/sanitizeConfigPlugin.ts';
import { serverAuthPlugin } from '../vite/serverAuthPlugin.ts';
import { storyRulesPlugin } from '../vite/storyRulesPlugin.ts';
import { apiRouteSource, refuseActionsMiddlewareSource, renderPageSource, storyNodeSource } from './files.ts';
import type { RenderPages } from './renderRequest.ts';
import { PROJECT_ANNOTATIONS_KEY, type StoryAstroImports } from './vitePluginStoryAstroImports.ts';

/**
 * Where the Storybook build leaves the story → component map and where the
 * render app's sources are generated. `.astro/` is Astro's own generated
 * directory, which Astro projects already ignore in git.
 */
export function serverAppDir(projectDir: string) {
  return resolve(projectDir, '.astro', 'storybook-server');
}

export function storyAstroImportsFile(projectDir: string) {
  return resolve(serverAppDir(projectDir), 'story-astro-imports.json');
}

/**
 * Builds server mode's render app: a small Astro app with one render page per
 * story file and the `/api` routes, built by `astro build` with the Astro
 * adapter from `framework.options.server.adapter`. The Storybook UI is its
 * public directory, so the host serves both from one deployment.
 */
export async function buildServerApp(options: {
  /** `framework.options.resolveFrom`: where the project's Astro and astro.config are. */
  projectDir: string;
  configDir: string;
  staticDir: string;
  frameworkOptions: ServerFrameworkOptions;
}) {
  const { projectDir, frameworkOptions } = options;
  const appDir = serverAppDir(projectDir);
  const srcDir = resolve(appDir, 'src');
  const renderPagesDir = resolve(srcDir, 'pages', 'storybook-astro', 'render');
  const groups = await groupStoriesByFile({ ...options, resolveFrom: projectDir });
  const renderPages: RenderPages = { stories: {}, components: {} };

  await rm(srcDir, { recursive: true, force: true });
  await mkdir(renderPagesDir, { recursive: true });
  await mkdir(resolve(srcDir, 'pages', 'api'), { recursive: true });
  await writeFile(resolve(srcDir, 'StoryNode.astro'), storyNodeSource());

  for (const [index, group] of groups.entries()) {
    const pagePath = `/storybook-astro/render/${index}`;
    const pageFile = resolve(renderPagesDir, `${index}.astro`);
    const components = Object.fromEntries(
      group.components.map((moduleId) => [moduleId, importSpecifier(pageFile, moduleId)])
    );

    await writeFile(
      pageFile,
      renderPageSource({
        components,
        storyNodeImport: importSpecifier(pageFile, resolve(srcDir, 'StoryNode.astro'))
      })
    );

    for (const storyId of group.storyIds) {
      renderPages.stories[storyId] = pagePath;
    }

    for (const moduleId of group.components) {
      renderPages.components[moduleId] ??= pagePath;
    }
  }

  await writeFile(resolve(srcDir, 'pages', 'api', '[...path].js'), apiRouteSource(renderPages));

  // Where the adapter put the app's public files, which Storybook's output
  // was copied into: `storybook-server/client/` for @astrojs/node.
  let clientDir: string | undefined;

  await buildStoryApp({
    projectDir,
    srcDir,
    frameworkOptions,
    overrides: {
      publicDir: options.staticDir,
      outDir: resolve(projectDir, 'storybook-server'),
      output: 'server',
      // The preview is built without the site's `build.format`, and so calls
      // actions with the trailing slash of Astro's default. Astro only accepts
      // that slash in an app that has the default too.
      build: { format: 'directory' },
      adapter: withRelativeStylesheets(frameworkOptions.server.adapter)
    },
    integrations: [
      {
        name: 'storybook-astro:client-dir',
        hooks: {
          'astro:build:done': ({ dir }) => {
            clientDir = fileURLToPath(dir);
          }
        }
      }
    ]
  });

  return { clientDir };
}

/**
 * The adapter, with the app's stylesheets made relative before its own
 * `astro:build:done` hook runs. Astro runs the adapter's hooks ahead of every
 * other integration's, and one like `@astrojs/vercel` copies the client files
 * into its deployment there.
 */
export function withRelativeStylesheets(adapter: AstroIntegration): AstroIntegration {
  const buildDone = adapter.hooks['astro:build:done'];

  return {
    ...adapter,
    hooks: {
      ...adapter.hooks,
      'astro:build:done': async (options) => {
        await relativeStylesheetUrls(resolve(fileURLToPath(options.dir), '_astro'));
        await buildDone?.(options);
      }
    }
  };
}

/**
 * The expression a browser script evaluates for the URL of a built file
 * (`_astro/x.png`): from the Storybook folder, which holds `iframe.html` and
 * `_astro/`. A Web Worker has no document; its script is in `_astro/`, one
 * folder down. An inline worker's `blob:` or `data:` location has no folder,
 * so it gets the root-relative URL Vite would have used.
 */
export function browserBuiltUrl(filename: string) {
  const name = JSON.stringify(filename);

  return `(() => { try { return new URL(${name}, typeof document < "u" ? document.baseURI : new URL("../", self.location.href)).href } catch { return "/" + ${name} } })()`;
}

/**
 * Makes the `/_astro/` URLs in Astro's emitted stylesheets relative to each
 * stylesheet (`url(/_astro/font.woff2)` in `_astro/page.css` becomes
 * `url(./font.woff2)`), so a stylesheet loaded from a Storybook under a
 * subpath finds its files.
 */
export async function relativeStylesheetUrls(assetsDir: string) {
  // A build that emitted no `_astro/` folder has no stylesheets to rewrite.
  const entries = await readdir(assetsDir, { recursive: true, withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return [];
      }

      throw error;
    }
  );

  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.css')) {
      const file = resolve(entry.parentPath, entry.name);
      const css = await readFile(file, 'utf-8');
      const toAssets = relative(dirname(file), assetsDir).replace(/\\/g, '/') || '.';
      const rewritten = css.replace(/(?<![\w.\-/])\/_astro\//g, `${toAssets}/`);

      if (rewritten !== css) {
        await writeFile(file, rewritten);
      }
    }
  }
}

/**
 * Builds a generated story app (server mode's render app, or static mode's
 * prerender app) with `astro build` and the project's own astro.config.
 */
export async function buildStoryApp(options: {
  projectDir: string;
  /** The generated app's `src/`, with its pages already written. */
  srcDir: string;
  frameworkOptions: FrameworkOptions;
  /** Where and how this app is built: `outDir`, `output`, `adapter`, `publicDir` and so on. */
  overrides: AstroInlineConfig;
  /** Integrations of the build's own, added after the project's. */
  integrations?: AstroIntegration[];
}) {
  const { projectDir, srcDir, frameworkOptions } = options;
  const astro = await importProjectAstro(projectDir);
  // The project's own astro.config, loaded whole, so its integrations,
  // aliases, Vite plugins and other settings apply as they do in the user's
  // site. Only where and how the app is built is overridden below; srcDir
  // keeps the user's src/pages out of the build. The site's routing would add
  // or move routes, so redirects are left out, and i18n keeps only its
  // locales, which `astro:i18n` needs. Its default routing leaves the app's
  // unprefixed paths alone; `fallback` and `domains` would add routes or
  // answer other hosts. (Manual routing would need the site's middleware,
  // which the app doesn't run.)
  const { redirects: _redirects, ...userConfig } = await loadProjectAstroConfig(projectDir);

  // Where the site's own build puts and serves its files: the site's CDN
  // (`assetsPrefix`) doesn't have the app's `_astro` files, and the adapter
  // expects its default client and server folders.
  if (userConfig.build) {
    const { assetsPrefix: _assetsPrefix, client: _client, server: _server, serverEntry: _serverEntry, ...build } =
      userConfig.build as Record<string, unknown>;

    userConfig.build = build;
  }

  if (userConfig.i18n) {
    userConfig.i18n = localesOnly(userConfig.i18n);
  }

  const { hasActions } = await linkSrcDirConfigs({
    projectDir,
    userSrcDir: userConfig.srcDir,
    srcDir,
    // Astro builds actions only with a server: a static build fails on them.
    actions: options.overrides.output === 'server'
  });

  // Astro runs an action on any URL of the app, before a page or the render
  // API's token check, so a public Storybook would run them for anyone.
  if (hasActions && !(frameworkOptions.renderMode === 'server' && frameworkOptions.server.actions)) {
    await writeFile(resolve(srcDir, 'middleware.js'), refuseActionsMiddlewareSource());
  }

  const overrides: AstroInlineConfig = {
    root: projectDir,
    srcDir,
    // The render API and pages live at fixed paths the preview calls.
    base: '/',
    trailingSlash: 'ignore',
    devToolbar: { enabled: false },
    // As in dev: links in a story lead nowhere in Storybook.
    prefetch: false,
    // Story args carry images as the Storybook build emitted them; render
    // them as they are, like dev builds do, instead of through an `/_image`
    // endpoint that would look for them in the app's sources.
    image: { service: { entrypoint: '@storybook-astro/framework/image-service' } },
    ...options.overrides,
    // The story HTML and the renderer expect Astro's files in `_astro/`; a
    // site's own folder name could also collide with Storybook's `assets/`.
    build: { ...options.overrides.build, assets: '_astro' },
    vite: {
      plugins: [
        sanitizeConfigPlugin(frameworkOptions.sanitization),
        serverAuthPlugin(frameworkOptions.renderMode === 'server' ? frameworkOptions.server : {}),
        storyRulesPlugin(frameworkOptions.storyRules, projectDir),
        vitePluginNoPrefetch(),
        vitePluginPostcssBrowserField(),
        vitePluginModuleMockSwitches({
          rulesConfigFilePath: resolveRulesConfigFilePath(frameworkOptions.storyRules, projectDir),
          registryModule: '@storybook-astro/framework/server-app'
        })
      ],
      resolve: {
        // Stories in another workspace package can reach a second copy of a
        // UI framework; islands only work with one (hooks break otherwise).
        dedupe: projectFrameworkRuntimePackages(projectDir)
      },
      // The runtime imports the virtual modules above, so Vite must bundle it.
      ssr: { noExternal: ['@storybook-astro/framework'] },
      experimental: {
        // A browser script loads the files it needs (an imported asset, a
        // dynamic import's preloads) from next to `iframe.html` rather than
        // from `/_astro/`, so a Storybook served under a subpath finds them.
        // Relative to the document, not to the script: Astro inlines small
        // scripts into the page. Stylesheets keep `/_astro/` URLs, which
        // `relativeStylesheetUrls` rewrites after the build.
        renderBuiltUrl: (filename: string, { hostType, ssr }: { hostType: string; ssr: boolean }) =>
          hostType === 'js' && !ssr ? { runtime: browserBuiltUrl(filename) } : undefined
      }
    } as AstroInlineConfig['vite']
  };
  const config = {
    ...astro.mergeConfig(userConfig as Record<string, unknown>, overrides as Record<string, unknown>),
    // The user's adapter targets their site; the app has its own, or none.
    adapter: overrides.adapter,
    // Stories never use sessions, but an adapter that finds no session driver
    // adds its own store: `@astrojs/cloudflare` binds a KV namespace named
    // `SESSION`, which a deploy then has to provision. Set after the merge, so
    // none of the project's session settings (a Redis driver and its
    // credentials, cookie, ttl) reach the render app. A project's
    // `session: false` (Astro 7 only) stays, as it also leaves the session
    // runtime out of the bundle; Astro 6's config schema rejects it, so only
    // the memory driver is set for everyone else.
    ...(overrides.output === 'server' &&
      (userConfig.session as unknown) !== false && { session: { driver: astro.sessionDrivers.memory() } }),
    integrations: [
      ...(await withFrameworkIntegrations(userConfig.integrations ?? [], frameworkOptions, projectDir)).map(
        (integration) => forStoryBuild(integration, { dropSession: overrides.output === 'server' })
      ),
      ...(options.integrations ?? [])
    ],
    // Like dev builds, `framework.options.fonts` replaces the astro.config's
    // fonts when it's set.
    ...(frameworkOptions.fonts !== undefined && { fonts: frameworkOptions.fonts }),
    configFile: false
  } as AstroInlineConfig;

  await astro.build(config);
}

/**
 * Astro looks for some project files in `srcDir`, which the render app moves,
 * so the generated `src/` re-exports the project's: the content and live
 * collection configs, so `getCollection()` and `getLiveCollection()` find the
 * collections, and in server builds the actions, so `astro:actions` has them.
 * Middleware isn't linked, since it could answer the render API's requests
 * itself; dev and static renders don't run it either.
 */
async function linkSrcDirConfigs(options: {
  projectDir: string;
  userSrcDir?: string | URL;
  srcDir: string;
  actions: boolean;
}) {
  const userSrcDir = options.userSrcDir
    ? resolve(options.projectDir, options.userSrcDir instanceof URL ? fileURLToPath(options.userSrcDir) : options.userSrcDir)
    : resolve(options.projectDir, 'src');
  const extensions = ['ts', 'mts', 'js', 'mjs'];
  const configs = [
    extensions.map((extension) => `content.config.${extension}`),
    extensions.map((extension) => `live.config.${extension}`),
    ...(options.actions
      ? [[...extensions.map((extension) => `actions/index.${extension}`), ...extensions.map((extension) => `actions.${extension}`)]]
      : [])
  ];
  let hasActions = false;

  for (const candidates of configs) {
    const name = candidates.find((candidate) => existsSync(resolve(userSrcDir, candidate)));

    if (name) {
      const link = resolve(options.srcDir, name);
      const isActions = name.startsWith('actions');
      // Astro adds the `/_actions/` route only when it finds an export named
      // `server` in the file, which it doesn't look for behind `export *`.
      const exported = isActions ? '{ server }' : '*';

      await mkdir(dirname(link), { recursive: true });
      await writeFile(link, `export ${exported} from ${JSON.stringify(importSpecifier(link, resolve(userSrcDir, name)))};\n`);
      hasActions ||= isActions;
    }
  }

  return { hasActions };
}

/** The project's astro.config.*, loaded the way Astro loads it (through Vite). */
async function loadProjectAstroConfig(projectDir: string): Promise<AstroInlineConfig & { integrations?: unknown[] }> {
  const configFile = CONFIG_FILENAMES
    .map((name) => resolve(projectDir, name))
    .find((file) => existsSync(file));

  if (!configFile) {
    return {};
  }

  const result = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile, projectDir);

  return (result?.config ?? {}) as AstroInlineConfig;
}

/**
 * The integrations in `framework.options.integrations`, plus each one in
 * astro.config they don't replace, as dev and static builds combine them: an
 * integration both list runs with the framework options (a Solid `include`
 * glob, say), so a story renders the same way in every mode.
 *
 * A framework Storybook took from astro.config (`fromAstroConfig`, which static
 * builds receive with the rest of the framework options) isn't listed: it
 * already runs from astro.config's own list, in its place there.
 */
export async function withFrameworkIntegrations(
  configIntegrations: unknown[],
  frameworkOptions: FrameworkOptions,
  projectDir: string
) {
  const listed = (frameworkOptions.integrations ?? []).filter((integration) => !integration.fromAstroConfig);
  const frameworkIntegrations = await Promise.all(
    listed.map((integration) => integration.loadIntegration(projectDir))
  );
  const names = new Set(frameworkIntegrations.map((integration) => integration.name));
  const otherIntegrations = (configIntegrations.flat().filter(Boolean) as AstroIntegration[]).filter(
    (integration) => !names.has(integration.name)
  );

  return [...frameworkIntegrations, ...otherIntegrations];
}

/**
 * An integration as the render app runs it: its renderers, Vite plugins and
 * config changes apply, but it adds no pages (Starlight's docs, a sitemap's
 * routes) and doesn't post-process the build output (sitemap files, Pagefind),
 * since the output is Storybook's. Integrations it adds, through `updateConfig`
 * or straight into the config's list as Starlight does, get the same
 * treatment. Its `prefetch` change is dropped, as dev drops it. With `dropSession` (server builds), its `session`
 * change is dropped too, since the render app sets its own session driver.
 *
 * Its `page` and `head-inline` scripts are left out too, as dev and static
 * renders leave them out: the renderer re-runs a render's scripts on every
 * render, so Alpine's would put a second, unstarted Alpine on `window` each
 * time. The preview sets up Alpine and the other client frameworks itself.
 * So is its middleware, like the site's own: an auth or locale middleware
 * could redirect or answer the render API's requests.
 */
export function forStoryBuild(integration: unknown, { dropSession = false } = {}): AstroIntegration {
  const { name, hooks } = integration as AstroIntegration;
  const setup = hooks['astro:config:setup'];
  const { 'astro:build:done': _buildDone, ...otherHooks } = hooks;

  return {
    name,
    hooks: {
      ...otherHooks,
      ...(setup && {
        'astro:config:setup': async (params) => {
          const wrapSplicedIntegrations = splicedIntegrationsWrapper(params.config?.integrations, { dropSession });

          await setup(Object.assign(copyWithHiddenProperties(params), {
            injectRoute: () => {},
            addMiddleware: () => {},
            injectScript: (stage, content) => {
              if (stage !== 'page' && stage !== 'head-inline') {
                params.injectScript(stage, content);
              }
            },
            updateConfig: (update) => {
              // Astro copies the list here, so what was spliced in is wrapped first.
              wrapSplicedIntegrations();

              const { prefetch: _prefetch, ...rest } = update;

              // A server build's session driver is set in the inline config.
              if (dropSession) {
                delete rest.session;
              }

              // Starlight sets `i18n` from its own locales.
              if (rest.i18n) {
                rest.i18n = localesOnly(rest.i18n as NonNullable<AstroInlineConfig['i18n']>) as typeof rest.i18n;
              }

              return params.updateConfig(
                rest.integrations
                  ? {
                      ...rest,
                      integrations: rest.integrations
                        .flat()
                        .filter(Boolean)
                        .map((added) => forStoryBuild(added, { dropSession }))
                    }
                  : rest
              );
            }
          } satisfies Partial<typeof params>));
          wrapSplicedIntegrations();
        }
      })
    }
  };
}

/** Wraps, in place, the integrations added to the config's list since this was called. */
function splicedIntegrationsWrapper(integrations: AstroIntegration[] | undefined, options: { dropSession: boolean }) {
  const known = new Set(integrations);

  return () => {
    for (const [index, integration] of (integrations ?? []).entries()) {
      if (integration && !known.has(integration)) {
        const wrapped = forStoryBuild(integration, options);

        integrations![index] = wrapped;
        known.add(wrapped);
      }
    }
  };
}

/**
 * The locales `astro:i18n` needs, without the routing: a site that prefixes its
 * default locale would have Astro answer the app's unprefixed paths with a 404.
 */
function localesOnly(i18n: NonNullable<AstroInlineConfig['i18n']>): NonNullable<AstroInlineConfig['i18n']> {
  return {
    defaultLocale: i18n.defaultLocale,
    locales: i18n.locales,
    routing: { prefixDefaultLocale: false, redirectToDefaultLocale: false }
  };
}

/**
 * Astro hides the hook functions it doesn't document, such as the
 * `addPageExtension` that `@astrojs/mdx` calls, by making them non-enumerable,
 * so a spread would leave them out (issue #422).
 */
function copyWithHiddenProperties<T extends object>(source: T): T {
  return Object.defineProperties({} as T, Object.getOwnPropertyDescriptors(source));
}

type StoryGroup = { storyIds: string[]; components: string[] };

/**
 * One group per story file: its stories, and every `.astro` component the
 * file reaches plus the ones the preview annotations reach (global decorators,
 * from `.storybook/preview`, `previewAnnotations` and addons).
 */
export async function groupStoriesByFile(options: {
  resolveFrom: string;
  configDir: string;
  staticDir: string;
  /** What the index's paths are relative to: where `storybook build` runs. */
  workingDir?: string;
}) {
  const workingDir = options.workingDir ?? process.cwd();
  // The module graph holds real paths with forward slashes, so a story file or
  // component, including one reached through a workspace symlink, is looked up
  // the same way.
  const moduleId = async (path: string) => normalizePath(await realpath(resolve(workingDir, path)));
  const previewModule = new RegExp(`^${escapeRegExp(await moduleId(options.configDir))}/preview\\.[cm]?[jt]sx?$`);
  const index = JSON.parse(await readFile(resolve(options.staticDir, 'index.json'), 'utf-8')) as {
    entries?: Record<string, { type?: string; id: string; importPath?: string; componentPath?: string }>;
  };
  const astroImports = JSON.parse(
    await readFile(storyAstroImportsFile(options.resolveFrom), 'utf-8')
  ) as StoryAstroImports;
  const previewComponents = [
    ...(astroImports[PROJECT_ANNOTATIONS_KEY] ?? []),
    ...Object.entries(astroImports)
      .filter(([id]) => previewModule.test(id))
      .flatMap(([, components]) => components)
  ];
  const groups = new Map<string, StoryGroup>();

  for (const entry of Object.values(index.entries ?? {})) {
    if (entry.type !== 'story' || !entry.importPath) {
      continue;
    }

    const storyFile = await moduleId(entry.importPath);
    let group = groups.get(storyFile);

    if (!group) {
      const components = new Set([...(astroImports[storyFile] ?? []), ...previewComponents]);

      // The indexer leaves a component path it couldn't resolve (an alias, a
      // package) as written; the module graph above still has the component.
      if (entry.componentPath?.endsWith('.astro')) {
        const component = await moduleId(entry.componentPath).catch(() => undefined);

        if (component) {
          components.add(component);
        }
      }

      group = { storyIds: [], components: [...components] };
      groups.set(storyFile, group);
    }

    group.storyIds.push(entry.id);
  }

  return [...groups.values()].filter((group) => group.components.length > 0);
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function importSpecifier(fromFile: string, toFile: string) {
  const specifier = relative(dirname(fromFile), toFile).replace(/\\/g, '/');

  return specifier.startsWith('.') ? specifier : `./${specifier}`;
}

/** The project's own `astro`, so the render app is built by the Astro version it uses. */
async function importProjectAstro(projectDir: string): Promise<{
  build: typeof astroBuild;
  sessionDrivers: { memory: () => unknown };
  mergeConfig: (base: Record<string, unknown>, overrides: Record<string, unknown>) => Record<string, unknown>;
}> {
  const require = createRequire(resolve(projectDir, 'package.json'));
  const [{ build }, { mergeConfig, sessionDrivers }] = await Promise.all([
    import(pathToFileURL(require.resolve('astro')).href),
    import(pathToFileURL(require.resolve('astro/config')).href)
  ]);

  return { build, mergeConfig, sessionDrivers };
}
