import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { HandlerProps } from '../astroRenderHandler.ts';
import { copyDevServerFiles, fsUrlToPath, groupByComponents, toStoryFragment } from './staticApp.ts';

describe('toStoryFragment', () => {
  let outDir: string;

  beforeEach(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'storybook-astro-static-'));
    await mkdir(join(outDir, '_astro'));
  });

  afterEach(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  const fragment = (html: string, fontVariables: string[] = []) =>
    toStoryFragment(html, { outDir, fontVariables: new Set(fontVariables) });

  test("a story's stylesheets become the style elements the renderer moves, a linked one inlined with its media", async () => {
    await writeFile(join(outDir, '_astro', 'Card.css'), '.card{color:red}');

    expect(
      await fragment('<!DOCTYPE html><link rel="stylesheet" href="/_astro/Card.css" media="print"><style>.a{b:c}</style><div class="card"></div>')
    ).toBe(
      '<style data-storybook-astro-styles media="print">.card{color:red}</style><style data-storybook-astro-styles>.a{b:c}</style><div class="card"></div>'
    );
  });

  test("an inline style keeps its own attributes", async () => {
    expect(await fragment('<style media="(prefers-color-scheme: dark)" id="dark">.a{b:c}</style>')).toBe(
      '<style data-storybook-astro-styles media="(prefers-color-scheme: dark)" id="dark">.a{b:c}</style>'
    );
  });

  test("CSS with a $ in it doesn't copy the story's markup into the style", async () => {
    await writeFile(join(outDir, '_astro', 'Price.css'), ".price::before{content:'$'}");

    expect(await fragment(`<link rel="stylesheet" href="/_astro/Price.css"><style>.x::after{content:"$'"}</style><p>$5</p>`)).toBe(
      `<style data-storybook-astro-styles>.price::before{content:'$'}</style><style data-storybook-astro-styles>.x::after{content:"$'"}</style><p>$5</p>`
    );
  });

  test("an inline SVG's own style stays in the SVG", async () => {
    const svg = '<svg viewBox="0 0 1 1"><style>.dot{fill:red}</style><circle class="dot"/></svg>';

    expect(await fragment(svg)).toBe(svg);
  });

  test('<Font> CSS for a family the head defines is left out, and its preload links', async () => {
    const fontCss = '<style>@font-face{font-family:Inter-1;src:url("/_astro/fonts/a.woff2")}:root{--font-inter:Inter-1,sans-serif;}</style>';

    expect(await fragment(`<link rel="preload" href="/_astro/fonts/a.woff2" as="font">${fontCss}<p>Hi</p>`, ['--font-inter'])).toBe(
      '<p>Hi</p>'
    );
    expect(await fragment(`${fontCss}<p>Hi</p>`, [])).toContain('@font-face');
  });

  test('every /_astro/ URL becomes relative: attributes, srcset entries, url() and island props', async () => {
    expect(
      await fragment(
        '<img srcset="/_astro/a.png 1x, /_astro/b.png 2x"><astro-island props="{&quot;src&quot;:[0,&quot;/_astro/c.png&quot;]}"></astro-island><style>.x{background:url(/_astro/d.png)}</style><a href="https://cdn.example/_astro/e.png"></a>'
      )
    ).toBe(
      '<img srcset="./_astro/a.png 1x, ./_astro/b.png 2x"><astro-island props="{&quot;src&quot;:[0,&quot;./_astro/c.png&quot;]}"></astro-island><style data-storybook-astro-styles>.x{background:url(./_astro/d.png)}</style><a href="https://cdn.example/_astro/e.png"></a>'
    );
  });
});

test('a dev server /@fs/ URL decodes to its file, Windows drive paths included', () => {
  expect(fsUrlToPath('/@fs/Users/me/My%20Site/logo.PNG?url')).toBe('/Users/me/My Site/logo.PNG');
  expect(fsUrlToPath('/@fs/C:/site/logo.png')).toBe('C:/site/logo.png');
  expect(fsUrlToPath('/@fs/site/50%off.png')).toBe('/site/50%off.png');
});

test('stories that render the same components share a page; one with a decorator gets its own', () => {
  const marker = (moduleId: string) => ({ __astroComponent: true, moduleId });
  const requests: Record<string, HandlerProps> = {
    'card--plain': { component: '/p/Card.astro', args: { title: 'A' } },
    'card--other': { component: '/p/Card.astro', args: { title: 'B' } },
    'card--wrapped': { component: '/p/Card.astro', node: { component: marker('/p/Wrapper.astro'), props: {} } as never },
    'card--pictured': { component: '/p/Card.astro', args: { image: { src: '/@fs/p/photo.JPG', width: 1, height: 1, format: 'jpg' } } }
  };

  expect(groupByComponents(requests)).toEqual([
    { modules: ['/p/Card.astro'], storyIds: ['card--plain', 'card--other'] },
    { modules: ['/p/Card.astro', '/p/Wrapper.astro'], storyIds: ['card--wrapped'] },
    { modules: ['/p/Card.astro', '/p/photo.JPG'], storyIds: ['card--pictured'] }
  ]);
});

describe('copyDevServerFiles', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'storybook-astro-devfiles-'));
    await mkdir(join(dir, 'static'));
    await writeFile(join(dir, 'sprite.svg'), '<svg></svg>');
    await writeFile(join(dir, '.env'), 'SECRET=1');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("copies an asset a story points at on the dev server, keeping the URL's #fragment", async () => {
    const html = await copyDevServerFiles(`<use href="/@fs${dir}/sprite.svg?url#close"></use>`, join(dir, 'static'));

    expect(html).toMatch(/^<use href="\.\/_astro\/sprite\.[0-9a-f]{8}\.svg#close"><\/use>$/);
  });

  test("doesn't publish a file that isn't an asset", async () => {
    const html = `<p>/@fs${dir}/.env</p>`;

    expect(await copyDevServerFiles(html, join(dir, 'static'))).toBe(html);
  });
});
