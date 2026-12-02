import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { serializeAstroComponentMarkers, STORY_STYLE_ATTRIBUTE } from '@storybook-astro/renderer/types';
import type { HandlerProps } from '../astroRenderHandler.ts';
import {
  composeProductionStoryRequest,
  createProductionRenderRuntime,
  type ProductionStoryEntry
} from '../productionRenderRuntime.ts';
import type { AstroIntegration } from 'astro';
import { logger } from 'storybook/internal/node-logger';
import type { StaticFrameworkOptions } from '../types.ts';
import { vitePluginServerIslandsInPlace } from '../vite/vitePluginServerIslandsInPlace.ts';
import { buildStoryApp, importSpecifier, serverAppDir } from './build.ts';
import { staticMiddlewareSource, staticPageSource, storyNodeSource } from './files.ts';

/** What the static renderer reads: each Astro story's HTML, by story id. */
export const PRERENDERED_STORIES_FILE = 'astro-prerendered-stories.json';

/**
 * Builds static mode's stories at the end of `storybook build`. Each Astro
 * story is composed under Node into the render request the browser would
 * send, then an Astro app renders the requests with `output: 'static'`: one
 * `getStaticPaths` page per set of components a story renders, so a story
 * ships only their styles and scripts. Astro writes each story's HTML; it
 * goes into `astro-prerendered-stories.json`, and Astro's assets into
 * Storybook's output.
 */
export async function buildStaticApp(options: {
  /** `framework.options.resolveFrom`: where the project's Astro and astro.config are. */
  projectDir: string;
  configDir: string;
  staticDir: string;
  /** The framework options as the project set them. */
  frameworkOptions: StaticFrameworkOptions;
  /** The fonts the preview build loads: `framework.options.fonts`, or else astro.config's. */
  fonts: StaticFrameworkOptions['fonts'];
}) {
  const { projectDir, staticDir, frameworkOptions } = options;
  const appDir = resolve(serverAppDir(projectDir), '..', 'storybook-static-app');
  const srcDir = resolve(appDir, 'src');
  const outDir = resolve(appDir, 'dist');
  const requests = await composeRequests({ projectDir, staticDir, frameworkOptions, fonts: options.fonts });

  // A Storybook without Astro stories needs no Astro build.
  if (Object.keys(requests).length === 0) {
    await writeFile(resolve(staticDir, PRERENDERED_STORIES_FILE), '{}');

    return;
  }

  const groups = groupByComponents(requests);

  await rm(appDir, { recursive: true, force: true });
  await mkdir(srcDir, { recursive: true });
  await writeFile(resolve(srcDir, 'StoryNode.astro'), storyNodeSource());
  // Story rules run around each page's render, as server mode's render API
  // runs them; the middleware finds the story by its page parameter.
  await writeFile(
    resolve(srcDir, 'stories.json'),
    JSON.stringify(Object.fromEntries(Object.entries(requests).map(([id, request]) => [id, request.story])))
  );
  await writeFile(resolve(srcDir, 'middleware.js'), staticMiddlewareSource());

  for (const [index, group] of groups.entries()) {
    const pageDir = resolve(srcDir, 'pages', 'story', String(index));
    const pageFile = resolve(pageDir, '[story].astro');

    await mkdir(pageDir, { recursive: true });
    await writeFile(
      resolve(pageDir, 'requests.json'),
      JSON.stringify(Object.fromEntries(group.storyIds.map((id) => [id, requests[id]])))
    );
    await writeFile(
      pageFile,
      staticPageSource({
        components: Object.fromEntries(group.modules.map((moduleId) => [moduleId, importSpecifier(pageFile, moduleId)])),
        storyNodeImport: importSpecifier(pageFile, resolve(srcDir, 'StoryNode.astro'))
      })
    );
  }

  await buildStoryApp({
    projectDir,
    srcDir,
    frameworkOptions,
    overrides: {
      outDir,
      publicDir: resolve(appDir, 'public'),
      output: 'static',
      adapter: undefined,
      // One page at a time: a story's module mocks replace a module's exports
      // for the length of its render.
      build: { format: 'file', concurrency: 1 }
    },
    integrations: [renderServerIslandsInPlace]
  });

  const fontVariables = await headFontVariables(staticDir);
  // Where the project's `public/` files are served from the site root.
  const publicDir = (await modulePath(resolve(projectDir, 'public'))).replace(/\/$/, '');
  // Each story's HTML, as the fragment the static renderer injects.
  const prerendered: Record<string, string> = {};

  for (const [index, group] of groups.entries()) {
    for (const storyId of group.storyIds) {
      const html = await readFile(resolve(outDir, 'story', String(index), `${storyId}.html`), 'utf-8').catch(
        () => undefined
      );

      if (html === undefined) {
        logger.warn(`[storybook-astro] Astro wrote no HTML for story "${storyId}"; it won't render in this build.`);
        continue;
      }

      prerendered[storyId] = await copyDevServerFiles(await toStoryFragment(html, { outDir, fontVariables }), {
        staticDir,
        publicDir
      });
    }
  }

  await writeFile(resolve(staticDir, PRERENDERED_STORIES_FILE), JSON.stringify(prerendered));

  // Astro's stylesheets, island scripts and images, at the URLs the HTML uses.
  for (const entry of await readdir(outDir)) {
    if (entry !== 'story') {
      await copyWithoutOverwriting(resolve(outDir, entry), resolve(staticDir, entry));
    }
  }
}

// Astro won't build a server island without an adapter.
const renderServerIslandsInPlace: AstroIntegration = {
  name: 'storybook-astro:server-islands-in-place',
  hooks: {
    'astro:config:setup': ({ updateConfig }) => {
      // Astro's Vite types can differ from the framework's.
      updateConfig({ vite: { plugins: [vitePluginServerIslandsInPlace() as never] } });
    }
  }
};

/**
 * Stories grouped by the modules their render request names: its component,
 * the components in its args, slots and decorators, and its image args. Each
 * group gets one page, which imports only those, so Astro ships only their
 * styles with the story.
 */
export function groupByComponents(requests: Record<string, HandlerProps>) {
  const groups = new Map<string, { modules: string[]; storyIds: string[] }>();

  for (const [storyId, request] of Object.entries(requests)) {
    const modules = [...new Set([request.component, ...markerModules(request), ...imageFiles(request)])].sort();
    const key = modules.join('\n');
    const group = groups.get(key) ?? { modules, storyIds: [] };

    group.storyIds.push(storyId);
    groups.set(key, group);
  }

  return [...groups.values()];
}

/** The module ids of the components a request passes as markers. */
function markerModules(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(markerModules);
  }

  if (!value || typeof value !== 'object') {
    return [];
  }

  const record = value as Record<string, unknown>;
  const own = record.__astroComponent === true && typeof record.moduleId === 'string' ? [record.moduleId] : [];

  return [...own, ...Object.values(record).flatMap(markerModules)];
}

/** The image files a request's args use, which its page imports so Astro's build emits them. */
function imageFiles(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(imageFiles);
  }

  if (!value || typeof value !== 'object') {
    return [];
  }

  const record = value as Record<string, unknown>;

  if (typeof record.src === 'string' && record.src.startsWith('/@fs/') && typeof record.format === 'string') {
    return [fsUrlToPath(record.src)];
  }

  return Object.values(record).flatMap(imageFiles);
}

/** A Vite dev server `/@fs/` URL's file path, with forward slashes (`/@fs/C:/x.png` → `C:/x.png`). */
export function fsUrlToPath(url: string) {
  const path = url.slice('/@fs'.length).split(/[?#]/)[0];
  let decoded = path;

  // A file name can hold a stray `%` (`50%off.png`), which isn't an escape.
  try {
    decoded = decodeURI(path);
  } catch {
    // Used as written.
  }

  return decoded.replace(/^\/([a-zA-Z]:\/)/, '$1');
}

/** The font variables the iframe head defines: the families the preview build resolved. */
async function headFontVariables(staticDir: string) {
  const iframe = await readFile(resolve(staticDir, 'iframe.html'), 'utf-8').catch(() => '');
  const css = /<style data-storybook-astro-fonts[^>]*>([\s\S]*?)<\/style>/.exec(iframe)?.[1] ?? '';

  return new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]));
}

/**
 * One page of Astro's output as the static renderer takes it:
 * - its stylesheets as `<style data-storybook-astro-styles>` elements, which
 *   the renderer moves into the iframe head and removes with the story; a
 *   linked stylesheet is inlined, keeping its `media`;
 * - without `<Font>`'s CSS for families the iframe head already defines (#248),
 *   and without font preload links;
 * - with `/_astro/` URLs relative, so a Storybook served under a subpath
 *   loads them from its own folder.
 *
 * An inline SVG's own `<style>` stays in the SVG.
 */
export async function toStoryFragment(html: string, options: { outDir: string; fontVariables: Set<string> }) {
  const storyStyle = (css: string, media?: string) =>
    `<style ${STORY_STYLE_ATTRIBUTE}${media ? ` media="${media}"` : ''}>${css}</style>`;
  let fragment = html.replace(/^<!DOCTYPE html>/i, '').replace(/<link\b[^>]*\bas="font"[^>]*>/g, '');

  for (const link of fragment.match(/<link\b[^>]*\brel="stylesheet"[^>]*>/g) ?? []) {
    const href = /\bhref="\/(_astro\/[^"]+)"/.exec(link)?.[1];

    if (href) {
      const css = await readFile(resolve(options.outDir, href), 'utf-8');
      const media = /\bmedia="([^"]*)"/.exec(link)?.[1];

      // `</style` in the CSS (in a string or comment) would end the element
      // early, as the dev render handler guards against too.
      fragment = fragment.replace(link, () => storyStyle(css.replace(/<\/(style)/gi, '<\\/$1'), media));
    }
  }

  // A `<style>` inside an inline SVG stays there, and a script's text and
  // comments are left alone. Whole `<style>`, `<script>` and comments are
  // matched, so `<svg` in their text doesn't count as an SVG.
  let svgDepth = 0;

  fragment = fragment.replace(
    /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style(\s[^>]*)?>([\s\S]*?)<\/style>|<svg(?=[\s/>])[^>]*>|<\/svg\s*>/g,
    (element, attributes = '', css?: string) => {
      if (element.startsWith('<svg') && !element.endsWith('/>')) {
        svgDepth += 1;
      } else if (element.startsWith('</svg')) {
        svgDepth = Math.max(0, svgDepth - 1);
      }

      if (css === undefined || svgDepth > 0 || element.startsWith(`<style ${STORY_STYLE_ATTRIBUTE}`)) {
        return element;
      }

      // Its own attributes (`media`, `id`, `nonce`) stay.
      return isHeadFontCss(css, options.fontVariables) ? '' : `<style ${STORY_STYLE_ATTRIBUTE}${attributes}>${css}</style>`;
    }
  );

  // Every root-relative `/_astro/` URL: attributes, `srcset` entries, `url()`
  // and the JSON props of islands. Text that reads `/_astro/` changes too
  // (documented in the static-builds guide); telling it apart from a URL in
  // island props would take parsing each context.
  return fragment.replace(/(?<![\w.\-/])\/_astro\//g, './_astro/');
}

// File types a story's HTML may still point at on the dev server, such as a
// `?url` import passed as an arg. Anything else behind a `/@fs/` URL (a
// component's source, an `.env` file) is left alone rather than published.
const COPYABLE_ASSET_RE =
  /\.(apng|avif|bmp|gif|ico|jfif|jpe?g|pjp(eg)?|png|svg|tiff?|webp|cur|mp4|webm|ogg|mp3|wav|flac|aac|opus|mov|m4a|vtt|woff2?|eot|ttf|otf|pdf|txt|webmanifest)$/i;

/**
 * Points the files a story's HTML still loads from the dev server at
 * Storybook's output, keeping each URL's `#fragment` (an SVG sprite's icon
 * id). A file in the project's `public/` directory keeps its path from the
 * site root, as Astro serves it; an asset file elsewhere is copied into
 * `_astro/`.
 */
export async function copyDevServerFiles(fragment: string, options: { staticDir: string; publicDir: string }) {
  const copied = new Map<string, string | undefined>();
  let html = '';
  let cursor = 0;

  for (let start = fragment.indexOf('/@fs/'); start !== -1; start = fragment.indexOf('/@fs/', cursor)) {
    const url = await devServerUrl(fragment.slice(start));
    const file = fsUrlToPath(url.path);

    if (!copied.has(file)) {
      copied.set(file, await publishedUrl(file, options));
    }

    const published = copied.get(file);

    html += fragment.slice(cursor, start) + (published ? `${published}${url.hash}` : url.text);
    cursor = start + url.text.length;
  }

  return html + fragment.slice(cursor);
}

/**
 * The `/@fs/` URL at the start of `text`: its path, then Vite's query (whose
 * `&` the HTML escapes as `&#38;` or `&amp;`) and `#fragment`. A path can hold
 * spaces (`My Site/`), but a `srcset` entry ends at one, so a space ends the
 * path unless the file goes on past it.
 */
async function devServerUrl(text: string) {
  // As far as its attribute, `url()` or text runs. An escaped quote ends it
  // too, as in an island's props (`&quot;/@fs/…/logo.png?url&quot;`); only
  // the `&` between query parameters is escaped inside the URL.
  const run = /^[^"'<>()\n]*/.exec(text)![0].split(/&(?!amp;|#38;)#?\w+;/)[0];
  const pathRun = /^[^?#]*/.exec(run)![0];
  let path = /^[^\s,]*/.exec(pathRun)![0];

  for (const word of pathRun.matchAll(/[^\s,]+/g)) {
    const end = word.index + word[0].length;

    if (end > path.length && (await isFile(fsUrlToPath(pathRun.slice(0, end))))) {
      path = pathRun.slice(0, end);
    }
  }

  const rest = run.slice(path.length);
  const query = path === pathRun ? (/^\?(?:&#?\w+;|[^\s#,])*/.exec(rest)?.[0] ?? '') : '';
  const hash = path === pathRun ? (/^#[^\s,]*/.exec(rest.slice(query.length))?.[0] ?? '') : '';

  return { path, hash, text: path + query + hash };
}

async function isFile(file: string) {
  return (await stat(file).catch(() => undefined))?.isFile() ?? false;
}

/** Where Storybook's output serves a dev server file from, if anywhere. */
async function publishedUrl(file: string, options: { staticDir: string; publicDir: string }) {
  if (file.startsWith(`${options.publicDir}/`)) {
    return `.${encodeURI(file.slice(options.publicDir.length))}`;
  }

  const contents = COPYABLE_ASSET_RE.test(file) ? await readFile(file).catch(() => undefined) : undefined;

  if (!contents) {
    return undefined;
  }

  const hash = createHash('sha256').update(contents).digest('hex').slice(0, 8);
  const name = `${basename(file, extname(file))}.${hash}${extname(file)}`;

  await mkdir(resolve(options.staticDir, '_astro'), { recursive: true });
  await writeFile(resolve(options.staticDir, '_astro', name), contents);

  return `./_astro/${encodeURI(name)}`;
}

/** Whether a `<style>` holds only `<Font>`'s `@font-face` rules and `:root` variables the head defines. */
function isHeadFontCss(css: string, fontVariables: Set<string>) {
  if (!css.includes('@font-face')) {
    return false;
  }

  const variables = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]);
  const rest = css.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/:root\s*\{[^}]*\}/g, '').trim();

  return rest === '' && variables.length > 0 && variables.every((variable) => fontVariables.has(variable));
}

/**
 * Copies Astro's output into Storybook's, leaving any file Storybook already
 * wrote. (`fs.cp` is still experimental on Node 20.)
 */
async function copyWithoutOverwriting(from: string, to: string): Promise<void> {
  const entries = await readdir(from, { withFileTypes: true }).catch(() => undefined);

  if (!entries) {
    await copyFile(from, to, constants.COPYFILE_EXCL).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') {
        throw error;
      }
    });

    return;
  }

  await mkdir(to, { recursive: true });

  for (const entry of entries) {
    await copyWithoutOverwriting(join(from, entry.name), join(to, entry.name));
  }
}

/** Composes every Astro story in the built index into a JSON-ready render request. */
async function composeRequests(options: {
  projectDir: string;
  staticDir: string;
  frameworkOptions: StaticFrameworkOptions;
  fonts: StaticFrameworkOptions['fonts'];
}) {
  const indexFile = resolve(options.staticDir, 'index.json');
  const index = JSON.parse(await readFile(indexFile, 'utf-8')) as {
    entries?: Record<string, Partial<ProductionStoryEntry> & { type?: string }>;
  };
  const stories = Object.values(index.entries ?? {}).filter(
    (entry) => entry.type === 'story' && Boolean(entry.componentPath?.endsWith('.astro'))
  );

  for (const entry of stories) {
    if (!entry.id || !entry.importPath || !entry.exportName) {
      throw new Error(`[storybook-astro] Encountered an invalid Storybook index entry in ${indexFile}.`);
    }
  }

  const runtime = await createProductionRenderRuntime({
    integrations: options.frameworkOptions.integrations ?? [],
    resolveFrom: options.projectDir,
    fonts: options.fonts
  });
  const requests: Record<string, HandlerProps> = {};

  try {
    for (const story of stories as ProductionStoryEntry[]) {
      // The index's paths are relative to where `storybook build` runs, which
      // in a monorepo (`storybook build -c apps/site/.storybook`) isn't the project.
      const request = await composeProductionStoryRequest({ story, runtime, workingDir: process.cwd() });

      if (request) {
        const serialized = (await withModulePaths(serializeAstroComponentMarkers(markSvgComponents(request)))) as HandlerProps;

        requests[story.id] = { ...serialized, component: await modulePath(request.component) };
      }
    }
  } finally {
    await runtime.close();
  }

  return requests;
}

/** A file's real path with forward slashes, as Vite names modules. */
async function modulePath(path: string) {
  return (await realpath(path).catch(() => path)).replace(/\\/g, '/');
}

/**
 * A request with every marker's module named as its component is, so the
 * story is found in its decorator tree and each module is imported once.
 */
async function withModulePaths(value: unknown): Promise<unknown> {
  if (Array.isArray(value)) {
    return Promise.all(value.map(withModulePaths));
  }

  // Only plain objects hold markers; a Date passes through.
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return value;
  }

  const record = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};

  for (const [key, nested] of Object.entries(record)) {
    result[key] =
      key === 'moduleId' && record.__astroComponent === true && typeof nested === 'string'
        ? await modulePath(nested)
        : await withModulePaths(nested);
  }

  return result;
}

/**
 * An `.svg` import composed under Node arrives as image metadata with a dev
 * `/@fs/` URL. Mark it as a component, as the browser-side marker plugin does
 * (#154), so the page renders Astro's SSR SvgComponent.
 */
function markSvgComponents(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(markSvgComponents);
  }

  if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
    return value;
  }

  const record = value as Record<string, unknown>;

  // Under Node the import is Astro's SvgComponent function with the metadata
  // merged onto it; in the browser it's the plain metadata object.
  if (record.format === 'svg' && typeof record.src === 'string' && record.src.startsWith('/@fs/')) {
    const { src, width, height, format } = record;

    return { src, width, height, format, __astroComponent: true, moduleId: fsUrlToPath(src) };
  }

  // Only plain objects can hold one; a Date or class instance passes through.
  const prototype = Object.getPrototypeOf(value);

  if (typeof value === 'function' || (prototype !== Object.prototype && prototype !== null)) {
    return value;
  }

  return Object.fromEntries(Object.entries(record).map(([key, nested]) => [key, markSvgComponents(nested)]));
}
