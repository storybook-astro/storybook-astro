import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { serializeAstroComponentMarkers, type StoryRender, type StoryStylesheet } from '@storybook-astro/renderer/types';
import type { HandlerProps } from '../astroRenderHandler.ts';
import {
  composeProductionStoryRequest,
  createProductionRenderRuntime,
  type ProductionStoryEntry
} from '../productionRenderRuntime.ts';
import type { AstroIntegration } from 'astro';
import { logger } from 'storybook/internal/node-logger';
import type { StaticFrameworkOptions } from '../types.ts';
import { relativeAssetUrls } from '../lib/relativeAssetUrls.ts';
import { vitePluginServerIslandsInPlace } from '../vite/vitePluginServerIslandsInPlace.ts';
import { buildStoryApp, importSpecifier, relativeStylesheetUrls, serverAppDir } from './build.ts';
import { staticMiddlewareSource, staticPageSource, storyNodeSource } from './files.ts';

/**
 * What the static renderer reads: each Astro story's HTML and CSS, by story id.
 * Rename it when its format changes: a browser can hold an old copy next to a
 * new renderer, or the other way round (#235).
 */
export const STORY_RENDERS_FILE = 'astro-story-renders.json';

/**
 * Builds static mode's stories at the end of `storybook build`. Each Astro
 * story is composed under Node into the render request the browser would
 * send, then an Astro app renders the requests with `output: 'static'`: one
 * `getStaticPaths` page per set of components a story renders, so a story
 * ships only their styles and scripts. Astro writes each story's HTML; it
 * goes into `astro-story-renders.json`, and Astro's assets into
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
    await writeFile(resolve(staticDir, STORY_RENDERS_FILE), '{}');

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
  const prerendered: Record<string, StoryRender> = {};

  for (const [index, group] of groups.entries()) {
    for (const storyId of group.storyIds) {
      const html = await readFile(resolve(outDir, 'story', String(index), `${storyId}.html`), 'utf-8').catch(
        () => undefined
      );

      if (html === undefined) {
        logger.warn(`[storybook-astro] Astro wrote no HTML for story "${storyId}"; it won't render in this build.`);
        continue;
      }

      const story = await toStoryRender(html, { outDir, fontVariables });
      const withCopiedFiles = (text: string) => copyDevServerFiles(text, { staticDir, publicDir });

      prerendered[storyId] = {
        html: await withCopiedFiles(story.html),
        styles: await Promise.all(
          story.styles.map(async (style) => ({ ...style, css: await withCopiedFiles(style.css) }))
        )
      };
    }
  }

  await writeFile(resolve(staticDir, STORY_RENDERS_FILE), JSON.stringify(prerendered));

  // Astro's stylesheets, island scripts and images, at the URLs the HTML uses.
  // The stories have their stylesheets' CSS by now, so the files can be
  // made relative to themselves for those an island loads at runtime.
  await relativeStylesheetUrls(resolve(outDir, '_astro'));

  for (const entry of await readdir(outDir)) {
    if (entry !== 'story') {
      // Leaving any file Storybook already wrote.
      await cp(resolve(outDir, entry), resolve(staticDir, entry), { recursive: true, force: false });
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

// Elements that keep the `<style>`s inside them, which only apply there: an
// inline SVG, a `<template>` (a custom element's shadow root, an island's
// slot) and a `<noscript>`.
const KEEPS_ITS_STYLES = new Set(['svg', 'template', 'noscript']);

// A comment, script, textarea, title or style, or any other tag. Each is matched
// whole, so a tag written in one's text or in an attribute (an iframe's `srcdoc`)
// isn't taken for one of the page's. An SVG's self-closed `<title/>` has no text.
const PAGE_TAG =
  /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<textarea(?=[\s>])[\s\S]*?<\/textarea\s*>|<title(?=[\s>])(?:"[^"]*"|'[^']*'|[^'">])*(?<!\/)>[\s\S]*?<\/title\s*>|<style(\s(?:"[^"]*"|'[^']*'|[^'">])*)?>([\s\S]*?)<\/style>|<(\/?[a-zA-Z][\w-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/g;

/**
 * One page of Astro's output as the static renderer takes it:
 * - its stylesheets apart from its markup, linked ones read from Astro's
 *   output, each with its own attributes (`media`, `id`, `nonce`);
 * - without `<Font>`'s CSS for families the iframe head already defines (#248),
 *   and without font preload links;
 * - with `/_astro/` URLs relative, so a Storybook served under a subpath
 *   loads them from its own folder.
 */
export async function toStoryRender(
  page: string,
  options: { outDir: string; fontVariables: Set<string> }
): Promise<StoryRender> {
  const styles: Array<StoryStylesheet | Promise<StoryStylesheet>> = [];
  let keepsStylesDepth = 0;

  const html = page
    .replace(/^<!DOCTYPE html>/i, '')
    .replace(/<link\b[^>]*\bas="font"[^>]*>/g, '')
    .replace(PAGE_TAG, (tag: string, styleAttributes?: string, css?: string, name?: string) => {
      const element = name?.replace('/', '');

      if (element && KEEPS_ITS_STYLES.has(element) && !tag.endsWith('/>')) {
        keepsStylesDepth = Math.max(0, keepsStylesDepth + (name === element ? 1 : -1));
      }

      if (keepsStylesDepth > 0) {
        return tag;
      }

      if (css !== undefined) {
        if (!isHeadFontCss(css, options.fontVariables)) {
          styles.push(storyStylesheet(css, styleAttributes?.trim()));
        }

        return '';
      }

      const href = name === 'link' && /\brel="stylesheet"/.test(tag) && /\bhref="\/(_astro\/[^"]+)"/.exec(tag)?.[1];

      if (href) {
        const media = /\bmedia="[^"]*"/.exec(tag)?.[0];

        styles.push(readFile(resolve(options.outDir, href), 'utf-8').then((linked) => ({
          ...storyStylesheet(linked, media),
          source: basename(href)
        })));

        return '';
      }

      return tag;
    });

  return { html: relativeAssetUrls(html), styles: await Promise.all(styles) };
}

function storyStylesheet(css: string, attributes?: string): StoryStylesheet {
  return { css: relativeAssetUrls(css), ...(attributes ? { attributes } : {}) };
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
