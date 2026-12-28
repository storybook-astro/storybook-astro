// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';
import { describeRender } from './renderInfo.ts';

/** An island as Astro writes it, with its JSON attributes escaped. */
function island({
  client = 'load',
  name = 'Counter',
  value = true as unknown,
  props = {},
  rendererUrl = '/_astro/client.B1x2.js',
  children = ''
}) {
  const attribute = (json: unknown) => JSON.stringify(json).replaceAll('&', '&amp;').replaceAll('"', '&quot;');

  return `<astro-island client="${client}" renderer-url="${rendererUrl}" props="${attribute(props)}" opts="${attribute({ name, value })}" ssr>${children}</astro-island>`;
}

/** The iframe head, with the stylesheet links the renderer moved there. */
function headWith(links = '') {
  const head = document.createElement('head');

  head.innerHTML = links;

  return head;
}

const islandsIn = (html: string) => describeRender({ html, styles: [] }, headWith()).islands;

describe('islands', () => {
  test("shows an island's component, directive, props and, in dev, its framework", () => {
    const html = island({
      props: { label: [0, 'Say "hi" & wave'], count: [0, 3] },
      rendererUrl: '/@id/@astrojs/react/client.js'
    });

    expect(islandsIn(html)).toEqual([
      {
        name: 'Counter',
        directive: 'client:load',
        directiveValue: undefined,
        framework: 'react',
        props: JSON.stringify({ label: 'Say "hi" & wave', count: 3 }, null, 2)
      }
    ]);
  });

  test("shows a directive's value", () => {
    const [media, visible] = islandsIn(
      island({ client: 'media', value: '(max-width: 50em)' }) +
        island({ client: 'visible', value: { rootMargin: '200px' } })
    );

    expect(media.directiveValue).toBe('(max-width: 50em)');
    expect(visible.directiveValue).toBe('{"rootMargin":"200px"}');
  });

  test("a build's client:only island names its framework, and other islands' stays unknown", () => {
    const [only, load] = islandsIn(island({ client: 'only', value: 'solid-js' }) + island({}));

    expect(only.framework).toBe('solid-js');
    expect(load.framework).toBeUndefined();
  });

  test("an island in another island's slot gets its own row", () => {
    const html = island({ name: 'Tabs', children: `<astro-slot>${island({ name: 'Counter' })}</astro-slot>` });

    expect(islandsIn(html).map(({ name }) => name)).toEqual(['Tabs', 'Counter']);
  });

  test("shows every type of prop Astro serializes", () => {
    const [{ props }] = islandsIn(
      island({
        props: {
          list: [1, [[0, 'a'], [0, { nested: [0, null] }]]],
          pattern: [2, '^a+$'],
          date: [3, '2026-12-27T00:00:00.000Z'],
          map: [4, [[1, [[0, 'key'], [0, 1]]]]],
          set: [5, [[0, 'x']]],
          big: [6, '12'],
          url: [7, 'https://astro.build/'],
          bytes: [8, [1, 2]],
          infinite: [11, -1]
        }
      })
    );

    expect(JSON.parse(props!)).toEqual({
      list: ['a', { nested: null }],
      pattern: '/^a+$/',
      date: '2026-12-27T00:00:00.000Z',
      map: [['key', 1]],
      set: ['x'],
      big: '12n',
      url: 'https://astro.build/',
      bytes: [1, 2],
      infinite: '-Infinity'
    });
  });

  test("props that can't be read don't break the render", () => {
    expect(islandsIn('<astro-island client="load" props="{oops" opts=""></astro-island>')).toEqual([
      expect.objectContaining({ name: 'Unknown component', props: undefined })
    ]);
  });
});

describe('styles', () => {
  test('lists stylesheets as they apply: linked ones first, then the story CSS in the head, then the markup', () => {
    const { styles } = describeRender(
      {
        html: '<style>.b{}</style><link rel="stylesheet" href="./_astro/Card.B1x2.css?v=1" media="print"><p></p>',
        styles: [
          { css: '.a{content:"é"}', source: 'src/Card.astro', attributes: 'media="(min-width: 40em)" id="card"' },
          { css: 'astro-island,astro-slot,astro-static-slot{display:contents}' },
          { css: 'astro-island{height:100%}' }
        ]
      },
      headWith('<link rel="stylesheet" media="print" data-storybook-astro-style="./_astro/Card.B1x2.css?v=1">')
    );

    expect(styles).toEqual([
      { source: 'Card.B1x2.css', media: 'print' },
      { source: 'src/Card.astro', media: '(min-width: 40em)', bytes: 16 },
      { source: 'Astro islands', media: undefined, bytes: 59 },
      { source: 'Inline', media: undefined, bytes: 25 },
      { source: 'Inline', media: undefined, bytes: 4 }
    ]);
  });

  test('lists linked stylesheets in head order, where one from the last story keeps its place', () => {
    const { styles } = describeRender(
      { html: '<link rel="stylesheet" href="new.css"><link rel="stylesheet" href="kept.css">', styles: [] },
      headWith(
        '<link rel="stylesheet" data-storybook-astro-style="kept.css"><link rel="stylesheet" data-storybook-astro-style="new.css">'
      )
    );

    expect(styles.map(({ source }) => source)).toEqual(['kept.css', 'new.css']);
  });

  test("includes an inline SVG's style, which applies to the whole page, but not one in a noscript", () => {
    const { styles } = describeRender(
      { html: '<noscript><style>.a{}</style></noscript><svg><style>.bb{}</style></svg>', styles: [] },
      headWith()
    );

    expect(styles.map(({ source }) => source)).toEqual(['Inline']);
  });
});

describe('HTML', () => {
  const htmlOf = (html: string) => describeRender({ html, styles: [] }, headWith()).html;

  test("leaves out Astro's island scripts, from Astro 6 and 7, and their style", () => {
    const astro6 =
      '<style>astro-island,astro-slot,astro-static-slot{display:contents}</style>' +
      '<script>(()=>{var e=async t=>{};(self.Astro||(self.Astro={})).load=e;window.dispatchEvent(new Event("astro:load"));})();</script>' +
      '<script>(()=>{customElements.get("astro-island")||customElements.define("astro-island",f)})();</script>';
    const astro7 = '<script>(function(){customElements.get(`astro-island`)||customElements.define(`astro-island`,f)})();</script>';

    expect(htmlOf(`${astro6}${astro7}<p>Story</p>`)).toBe('<p>Story</p>');
  });

  test("keeps the story's own scripts and styles", () => {
    const html = '<style>.a{}</style><style>astro-island{height:100%}</style><script>document.querySelector("astro-island")</script><script type="module" src="/a.js"></script>';

    expect(htmlOf(html)).toBe(html);
  });

  test('keeps markup after a <script> written in a comment, an attribute or a textarea', () => {
    const islandScript = '<script>customElements.get("astro-island")||customElements.define("astro-island",f)</script>';

    for (const text of ['<!-- <script> -->', '<p title="<script>">a</p>', '<textarea><script></textarea>']) {
      expect(htmlOf(`${text}<p>Story</p>${islandScript}<p>End</p>`)).toBe(`${text}<p>Story</p><p>End</p>`);
    }
  });

  test("leaves out the source positions Astro's dev toolbar reads", () => {
    expect(htmlOf('<p class="a" data-astro-source-file="/x/Card.astro" data-astro-source-loc="3:4">Hi</p>')).toBe(
      '<p class="a">Hi</p>'
    );
  });
});
