import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { serializeAstroComponentMarkers, STORY_STYLE_ATTRIBUTE } from '@storybook-astro/renderer/types';
import type { HandlerProps } from '../astroRenderHandler.ts';
import {
  composeProductionStoryRequest,
  createProductionRenderRuntime,
  type ProductionStoryEntry
} from '../productionRenderRuntime.ts';
import type { StaticFrameworkOptions } from '../types.ts';
import { buildStoryApp, groupStoriesByFile, importSpecifier, serverAppDir } from './build.ts';
import { staticPageSource, storyNodeSource } from './files.ts';

/** What the static renderer reads: each Astro story's HTML, by story id. */
export const PRERENDERED_STORIES_FILE = 'astro-prerendered-stories.json';

/**
 * Builds static mode's stories at the end of `storybook build`. Each Astro
 * story is composed under Node into the render request the browser would
 * send, then an Astro app with one `getStaticPaths` page per story file is
 * built with `output: 'static'`. Astro writes each story's HTML with its
 * stylesheets and island scripts; the HTML goes into
 * `astro-prerendered-stories.json`, and Astro's assets into Storybook's output.
 */
export async function buildStaticApp(options: {
  /** `framework.options.resolveFrom`: where the project's Astro and astro.config are. */
  projectDir: string;
  configDir: string;
  staticDir: string;
  frameworkOptions: StaticFrameworkOptions;
}) {
  const { projectDir, staticDir, frameworkOptions } = options;
  const appDir = resolve(serverAppDir(projectDir), '..', 'storybook-static-app');
  const srcDir = resolve(appDir, 'src');
  const outDir = resolve(appDir, 'dist');
  const requests = await composeRequests({ projectDir, staticDir, frameworkOptions });
  const groups = await groupStoriesByFile({ ...options, resolveFrom: projectDir });

  await rm(appDir, { recursive: true, force: true });
  await mkdir(srcDir, { recursive: true });
  await writeFile(resolve(srcDir, 'StoryNode.astro'), storyNodeSource());

  for (const [index, group] of groups.entries()) {
    const groupRequests = Object.fromEntries(
      group.storyIds.filter((id) => requests[id]).map((id) => [id, requests[id]])
    );

    if (Object.keys(groupRequests).length === 0) {
      continue;
    }

    const pageDir = resolve(srcDir, 'pages', 'story', String(index));
    const pageFile = resolve(pageDir, '[story].astro');

    await mkdir(pageDir, { recursive: true });
    await writeFile(resolve(pageDir, 'requests.json'), JSON.stringify(groupRequests));
    await writeFile(
      pageFile,
      staticPageSource({
        components: Object.fromEntries(
          [...new Set([...group.components, ...imageFiles(groupRequests)])].map((moduleId) => [
            moduleId,
            importSpecifier(pageFile, moduleId)
          ])
        ),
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
      build: { format: 'file' }
    }
  });

  // Each story's HTML, as the fragment the static renderer injects.
  const prerendered: Record<string, string> = {};

  for (const [index, group] of groups.entries()) {
    for (const storyId of group.storyIds) {
      const html = await readFile(resolve(outDir, 'story', String(index), `${storyId}.html`), 'utf-8').catch(
        () => undefined
      );

      if (html !== undefined) {
        prerendered[storyId] = await toStoryFragment(html, {
          outDir,
          fontVariables: new Set((frameworkOptions.fonts ?? []).map((family) => family.cssVariable))
        });
      }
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

/**
 * One page of Astro's output as the static renderer takes it:
 * - its stylesheets as `<style data-storybook-astro-styles>` elements, which
 *   the renderer moves into the iframe head and removes with the story; a
 *   linked stylesheet is inlined;
 * - without `<Font>`'s CSS for families the iframe head already defines (#248),
 *   and without font preload links;
 * - with `/_astro/` URLs relative, so a Storybook served under a subpath
 *   loads them from its own folder.
 */
export async function toStoryFragment(html: string, options: { outDir: string; fontVariables: Set<string> }) {
  const relativeAssetUrls = (text: string) => text.replace(/(url\(\s*["']?|=")\/_astro\//g, '$1./_astro/');
  const storyStyle = (css: string) => `<style ${STORY_STYLE_ATTRIBUTE}>${relativeAssetUrls(css)}</style>`;
  let fragment = html.replace(/^<!DOCTYPE html>/i, '').replace(/<link\b[^>]*\bas="font"[^>]*>/g, '');

  for (const link of fragment.match(/<link\b[^>]*\brel="stylesheet"[^>]*>/g) ?? []) {
    const href = /\bhref="\/(_astro\/[^"]+)"/.exec(link)?.[1];

    if (href) {
      fragment = fragment.replace(link, storyStyle(await readFile(resolve(options.outDir, href), 'utf-8')));
    }
  }

  fragment = fragment.replace(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g, (element, css: string) => {
    if (element.startsWith(`<style ${STORY_STYLE_ATTRIBUTE}>`)) {
      return element;
    }

    return isHeadFontCss(css, options.fontVariables) ? '' : storyStyle(css);
  });

  return relativeAssetUrls(fragment);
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
}) {
  const index = JSON.parse(await readFile(resolve(options.staticDir, 'index.json'), 'utf-8')) as {
    entries?: Record<string, Partial<ProductionStoryEntry> & { type?: string }>;
  };
  const stories = Object.values(index.entries ?? {}).filter(
    (entry): entry is ProductionStoryEntry & { type: string } =>
      entry.type === 'story' && Boolean(entry.componentPath?.endsWith('.astro'))
  );
  const runtime = await createProductionRenderRuntime({
    integrations: options.frameworkOptions.integrations ?? [],
    resolveFrom: options.projectDir,
    fonts: options.frameworkOptions.fonts
  });
  const requests: Record<string, HandlerProps> = {};

  try {
    for (const story of stories) {
      const request = await composeProductionStoryRequest({ story, runtime, resolveFrom: options.projectDir });

      if (request) {
        requests[story.id] = serializeAstroComponentMarkers(
          markSvgComponents({ ...request, component: await realpath(request.component) })
        ) as HandlerProps;
      }
    }
  } finally {
    await runtime.close();
  }

  return requests;
}

/** The image files a story's args use, which its page imports so Astro's build emits them. */
function imageFiles(requests: Record<string, HandlerProps>) {
  return [...JSON.stringify(requests).matchAll(/"src":"\/@fs(\/[^"?]+\.(?:png|jpe?g|gif|webp|avif|svg))[^"]*"/g)].map(
    (match) => decodeURI(match[1])
  );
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

    return { src, width, height, format, __astroComponent: true, moduleId: decodeURI(src.slice('/@fs'.length).split('?')[0]) };
  }

  // Only plain objects can hold one; a Date or class instance passes through.
  const prototype = Object.getPrototypeOf(value);

  if (typeof value === 'function' || (prototype !== Object.prototype && prototype !== null)) {
    return value;
  }

  return Object.fromEntries(Object.entries(record).map(([key, nested]) => [key, markSvgComponents(nested)]));
}
