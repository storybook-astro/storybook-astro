import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { HandlerProps } from '../astroRenderHandler.ts';
import { copyDevServerFiles, fsUrlToPath, groupByComponents, toStoryRender } from './staticApp.ts';

describe('toStoryRender', () => {
  let outDir: string;

  beforeEach(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'storybook-astro-static-'));
    await mkdir(join(outDir, '_astro'));
  });

  afterEach(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  const storyRender = (html: string, fontVariables: string[] = []) =>
    toStoryRender(html, { outDir, fontVariables: new Set(fontVariables) });

  test("a story's stylesheets come apart from its markup in order, a linked one read from Astro's output with its media", async () => {
    await writeFile(join(outDir, '_astro', 'Card.css'), '.card{color:red}');

    expect(
      await storyRender('<!DOCTYPE html><link rel="stylesheet" href="/_astro/Card.css" media="print"><style>.a{b:c}</style><div class="card"></div>')
    ).toEqual({
      html: '<div class="card"></div>',
      styles: [{ css: '.card{color:red}', attributes: 'media="print"', source: 'Card.css' }, { css: '.a{b:c}' }]
    });
  });

  test("an inline style keeps its own attributes", async () => {
    expect(await storyRender('<style media="(prefers-color-scheme: dark)" id="dark">.a{b:c}</style>')).toEqual({
      html: '',
      styles: [{ css: '.a{b:c}', attributes: 'media="(prefers-color-scheme: dark)" id="dark"' }]
    });
  });

  test("CSS and markup with a $ in them come through as written", async () => {
    await writeFile(join(outDir, '_astro', 'Price.css'), ".price::before{content:'$'}");

    expect(await storyRender(`<link rel="stylesheet" href="/_astro/Price.css"><style>.x::after{content:"$'"}</style><p>$5</p>`)).toEqual({
      html: '<p>$5</p>',
      styles: [{ css: ".price::before{content:'$'}", source: 'Price.css' }, { css: `.x::after{content:"$'"}` }]
    });
  });

  test("an inline SVG's own style stays in the SVG", async () => {
    const svg = '<svg viewBox="0 0 1 1"><style>.dot{fill:red}</style><circle class="dot"/></svg>';

    expect(await storyRender(svg)).toEqual({ html: svg, styles: [] });
  });

  test("a self-closing SVG or one in a comment doesn't keep later styles in the canvas", async () => {
    expect(await storyRender('<svg/><!-- <svg> --><style>.a{b:c}</style>')).toEqual({
      html: '<svg/><!-- <svg> -->',
      styles: [{ css: '.a{b:c}' }]
    });
  });

  test('a style that only applies inside its element stays there: a template or a noscript', async () => {
    const html =
      '<my-card><template shadowrootmode="open"><style>p{color:red}</style><p>Hi</p></template></my-card><noscript><style>.a{b:c}</style><link rel="stylesheet" href="./_astro/no-js.css"></noscript>';

    expect(await storyRender(`${html}<style>.b{c:d}</style>`)).toEqual({ html, styles: [{ css: '.b{c:d}' }] });
  });

  test('tags shown as text in a textarea or title are part of the markup', async () => {
    const html =
      '<textarea rows="3"><svg><style>body{display:none}</style></textarea><svg><title><style>.t{u:v}</style></title></svg>';

    expect(await storyRender(`${html}<style>.a{b:c}</style>`)).toEqual({ html, styles: [{ css: '.a{b:c}' }] });
  });

  test("an SVG's empty self-closed title doesn't hide the styles after it", async () => {
    const html = '<svg><title/></svg><svg><title>Dot</title></svg>';

    expect(await storyRender(html.replace('</svg><svg>', '</svg><style>.a{b:c}</style><svg>'))).toEqual({
      html,
      styles: [{ css: '.a{b:c}' }]
    });
  });

  test("a style written in an attribute is part of the markup", async () => {
    const html = `<iframe srcdoc="<style>p{color:red}</style><p>Hi</p>"></iframe><astro-island props='{"html":"<style>b{}</style>"}'></astro-island>`;

    expect(await storyRender(html)).toEqual({ html, styles: [] });
  });

  test("a nested SVG's style stays in it, and <svg in CSS or a script doesn't count as an SVG", async () => {
    const nested = '<svg><svg><rect/></svg><style>.a{fill:red}</style></svg>';

    expect(await storyRender(nested)).toEqual({ html: nested, styles: [] });
    expect(
      await storyRender(`<style>.i{background:url('data:image/svg+xml,<svg xmlns="x"></svg>')}</style><script>const s = '<svg>';</script><style>.b{c:d}</style>`)
    ).toEqual({
      html: "<script>const s = '<svg>';</script>",
      styles: [{ css: `.i{background:url('data:image/svg+xml,<svg xmlns="x"></svg>')}` }, { css: '.b{c:d}' }]
    });
  });

  test('<Font> CSS for a family the head defines is left out, and its preload links', async () => {
    const fontCss = '<style>@font-face{font-family:Inter-1;src:url("/_astro/fonts/a.woff2")}:root{--font-inter:Inter-1,sans-serif;}</style>';

    expect(await storyRender(`<link rel="preload" href="/_astro/fonts/a.woff2" as="font">${fontCss}<p>Hi</p>`, ['--font-inter'])).toEqual({
      html: '<p>Hi</p>',
      styles: []
    });
    expect((await storyRender(`${fontCss}<p>Hi</p>`, [])).styles[0].css).toContain('@font-face');
  });

  test('every /_astro/ URL becomes relative: attributes, srcset entries, url() and island props', async () => {
    expect(
      await storyRender(
        '<img srcset="/_astro/a.png 1x, /_astro/b.png 2x"><astro-island props="{&quot;src&quot;:[0,&quot;/_astro/c.png&quot;]}"></astro-island><style>.x{background:url(/_astro/d.png)}</style><a href="https://cdn.example/_astro/e.png"></a>'
      )
    ).toEqual({
      html: '<img srcset="./_astro/a.png 1x, ./_astro/b.png 2x"><astro-island props="{&quot;src&quot;:[0,&quot;./_astro/c.png&quot;]}"></astro-island><a href="https://cdn.example/_astro/e.png"></a>',
      styles: [{ css: '.x{background:url(./_astro/d.png)}' }]
    });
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
  let options: { staticDir: string; publicDir: string };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'storybook-astro-devfiles-'));
    options = { staticDir: join(dir, 'static'), publicDir: join(dir, 'public') };
    await mkdir(options.staticDir);
    await mkdir(join(dir, 'My Site'));
    await writeFile(join(dir, 'sprite.svg'), '<svg></svg>');
    await writeFile(join(dir, 'My Site', 'logo.png'), 'png');
    await writeFile(join(dir, '.env'), 'SECRET=1');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("copies an asset a story points at on the dev server, keeping the URL's #fragment", async () => {
    const html = await copyDevServerFiles(`<use href="/@fs${dir}/sprite.svg?url#close"></use>`, options);

    expect(html).toMatch(/^<use href="\.\/_astro\/sprite\.[0-9a-f]{8}\.svg#close"><\/use>$/);
  });

  test("drops an image URL's whole query, escaped & included", async () => {
    const html = await copyDevServerFiles(
      `<img src="/@fs${dir}/sprite.svg?origWidth=1&#38;origHeight=1&amp;origFormat=svg" alt="">`,
      options
    );

    expect(html).toMatch(/^<img src="\.\/_astro\/sprite\.[0-9a-f]{8}\.svg" alt="">$/);
  });

  test('a path with a space is rewritten, encoded or not, and srcset entries stay apart', async () => {
    const html = await copyDevServerFiles(
      `<img src="/@fs${dir}/My Site/logo.png" srcset="/@fs${encodeURI(dir)}/My%20Site/logo.png 1x, /@fs${dir}/sprite.svg 2x">`,
      options
    );

    expect(html).toMatch(
      /^<img src="\.\/_astro\/logo\.([0-9a-f]{8})\.png" srcset="\.\/_astro\/logo\.\1\.png 1x, \.\/_astro\/sprite\.[0-9a-f]{8}\.svg 2x">$/
    );
  });

  test("an island's props point at the copy, their escaped quotes kept", async () => {
    const html = await copyDevServerFiles(
      `<astro-island props="{&quot;src&quot;:[0,&quot;/@fs${dir}/sprite.svg?url&quot;]}"></astro-island>`,
      options
    );

    expect(html).toMatch(/^<astro-island props="\{&quot;src&quot;:\[0,&quot;\.\/_astro\/sprite\.[0-9a-f]{8}\.svg&quot;\]\}"><\/astro-island>$/);
  });

  test("a public/ file keeps its path from the site root, whatever its type", async () => {
    expect(await copyDevServerFiles(`<a href="/@fs${dir}/public/docs/guide.html?x=1">`, options)).toBe(
      '<a href="./docs/guide.html">'
    );
  });

  test("doesn't publish a file that isn't an asset", async () => {
    const html = `<p>/@fs${dir}/.env</p>`;

    expect(await copyDevServerFiles(html, options)).toBe(html);
  });
});
