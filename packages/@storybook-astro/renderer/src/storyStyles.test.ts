// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';
import { addStylesheetBeforeStoryStyles, putStoryStylesInHead, removeStoryStyles } from './storyStyles.ts';
import type { StoryStylesheet } from './types.ts';

/** Puts a render's CSS in the head for a canvas, the way render.tsx does. */
function renderInto(canvas: HTMLElement, stylesheets: Array<string | StoryStylesheet>) {
  putStoryStylesInHead(
    stylesheets.map((stylesheet) => (typeof stylesheet === 'string' ? { css: stylesheet } : stylesheet)),
    canvas
  );
}

const headStyles = () => Array.from(document.head.querySelectorAll('style[data-storybook-astro-styles]'));
const headCss = () => headStyles().map((style) => style.textContent);

function createCanvas() {
  const canvas = document.createElement('div');

  document.body.appendChild(canvas);

  return canvas;
}

beforeEach(() => {
  document.head.innerHTML = '<style id="global">body { margin: 0; }</style>';
  document.body.innerHTML = '';
});

describe('putStoryStylesInHead', () => {
  test('puts a story\'s CSS at the end of the head, in order', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.page {}', '.card {}']);

    expect(headCss()).toEqual(['.page {}', '.card {}']);
    expect(document.head.firstElementChild?.id).toBe('global');
  });

  test('drops CSS deleted in an edit when the story rerenders', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.card { color: red; }']);
    renderInto(canvas, ['.card {}']);

    expect(headCss()).toEqual(['.card {}']);
  });

  test('puts changed CSS after stylesheets added since the last render', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.card {}']);
    document.head.insertAdjacentHTML('beforeend', '<style id="imported">.card { color: red; }</style>');
    renderInto(canvas, ['.card { color: blue; }']);

    expect(document.head.lastElementChild?.textContent).toBe('.card { color: blue; }');
  });

  test('puts edited CSS and the CSS it still ships after stylesheets added since the last render', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.card {}', '.global {}']);
    document.head.insertAdjacentHTML('beforeend', '<style id="island">.card { color: red; }</style>');
    renderInto(canvas, ['.card { color: blue; }', '.global {}']);

    expect(Array.from(document.head.children).map((element) => element.id || element.textContent)).toEqual([
      'global',
      'island',
      '.card { color: blue; }',
      '.global {}',
    ]);
  });

  test('follows a rerender that ships the same stylesheets in a new order', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.a {}', '.b {}']);
    renderInto(canvas, ['.b {}', '.a {}']);

    expect(headCss()).toEqual(['.b {}', '.a {}']);
  });

  test('keeps the last copy of a stylesheet a render ships twice, so it still wins ties', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.a {}', '.b {}', '.a {}']);

    expect(headCss()).toEqual(['.b {}', '.a {}']);
  });

  test('puts CSS in the head again when something moved its element out of the head', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.card {}']);
    document.body.appendChild(headStyles()[0]);
    renderInto(canvas, ['.card {}', '.badge {}']);

    expect(headCss()).toEqual(['.card {}', '.badge {}']);
  });

  test('keeps the server\'s attributes on the style elements it adds', () => {
    renderInto(createCanvas(), [{ css: '.card {}', attributes: 'media="print" id="paper"' }]);

    expect(headStyles()[0].getAttribute('media')).toBe('print');
    expect(headStyles()[0].id).toBe('paper');
  });

  test('puts a "</style" inside the CSS in the head as it is', () => {
    renderInto(createCanvas(), ['.quote::after { content: "</style>"; }', '.card {}']);

    expect(headCss()).toEqual(['.quote::after { content: "</style>"; }', '.card {}']);
  });

  test('the same CSS for another media stays its own element, in one render and across canvases', () => {
    const print = { css: '.card {}', attributes: 'media="print"' };

    renderInto(createCanvas(), ['.card {}', print]);
    renderInto(createCanvas(), [print]);

    expect(headStyles().map((style) => style.getAttribute('media'))).toEqual([null, 'print']);
  });

  test('keeps the same elements when a Controls change rerenders with the same CSS', () => {
    const cardCanvas = createCanvas();
    const badgeCanvas = createCanvas();

    renderInto(cardCanvas, ['.card {}']);
    renderInto(badgeCanvas, ['.badge {}']);
    renderInto(cardCanvas, ['.card {}']);

    expect(headCss()).toEqual(['.card {}', '.badge {}']);
  });

  test('gives each story on a Docs page its own CSS', () => {
    const cardCanvas = createCanvas();
    const badgeCanvas = createCanvas();

    renderInto(cardCanvas, ['.card {}']);
    renderInto(badgeCanvas, ['.badge {}']);
    renderInto(cardCanvas, ['.card { color: blue; }']);

    expect(headCss()).toEqual(['.badge {}', '.card { color: blue; }']);
  });

  test('puts CSS that several stories on a Docs page ship in the head once (issue #234)', () => {
    const firstCard = createCanvas();
    const secondCard = createCanvas();

    renderInto(firstCard, ['.card {}']);
    renderInto(secondCard, ['.card {}']);

    expect(headCss()).toEqual(['.card {}']);
  });

  test('keeps a shared global stylesheet ahead of the component CSS that overrides it', () => {
    // Button ships global.css then button.css, which sets `a`'s color. Link
    // ships global.css too. A second copy of global.css after button.css would
    // override Button's links.
    const buttonCanvas = createCanvas();
    const linkCanvas = createCanvas();

    renderInto(buttonCanvas, ['a { color: inherit; }', 'a { color: red; }']);
    renderInto(linkCanvas, ['a { color: inherit; }']);

    expect(headCss()).toEqual(['a { color: inherit; }', 'a { color: red; }']);
  });

  test('keeps CSS another story still uses when one story changes', () => {
    const firstCard = createCanvas();
    const secondCard = createCanvas();

    renderInto(firstCard, ['.card {}']);
    renderInto(secondCard, ['.card {}']);
    renderInto(firstCard, ['.card { color: blue; }']);

    expect(headCss()).toEqual(['.card {}', '.card { color: blue; }']);
  });

  test('keeps CSS the canvas still ships in place when other CSS changes', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['.global {}', '.card {}']);
    const globalStyle = headStyles()[0];

    renderInto(canvas, ['.global {}', '.card { color: blue; }']);

    expect(headStyles()[0]).toBe(globalStyle);
    expect(headCss()).toEqual(['.global {}', '.card { color: blue; }']);
  });

  test('puts a global stylesheet ahead of component CSS another story already shared', () => {
    const buttonCanvas = createCanvas();
    const pageCanvas = createCanvas();

    renderInto(buttonCanvas, ['.button {}']);
    renderInto(pageCanvas, ['.global {}', '.button {}']);

    expect(headCss()).toEqual(['.global {}', '.button {}']);
  });

  test('keeps an edited global stylesheet ahead of the component CSS that overrides it', () => {
    const canvas = createCanvas();

    renderInto(canvas, ['a { color: inherit; }', 'a { color: red; }']);
    renderInto(canvas, ['a { color: inherit; x: 1; }', 'a { color: red; }']);

    expect(headCss()).toEqual(['a { color: inherit; x: 1; }', 'a { color: red; }']);
  });

  test('keeps an edited global stylesheet ahead of component CSS another story shares', () => {
    const buttonCanvas = createCanvas();
    const otherButtonCanvas = createCanvas();

    renderInto(buttonCanvas, ['.global {}', '.button {}']);
    renderInto(otherButtonCanvas, ['.button {}']);
    renderInto(buttonCanvas, ['.global { color: red; }', '.button {}']);

    expect(headCss()).toEqual(['.global { color: red; }', '.button {}']);
  });

  test('puts a new story\'s reset ahead of a global stylesheet another story already shared', () => {
    const buttonCanvas = createCanvas();
    const linkCanvas = createCanvas();

    renderInto(buttonCanvas, ['.global {}', '.button {}']);
    renderInto(linkCanvas, ['.reset {}', '.global {}', '.link {}']);

    expect(headCss()).toEqual(['.reset {}', '.global {}', '.button {}', '.link {}']);
  });

  test('keeps a story\'s own CSS in its order when another story put the shared stylesheets in the opposite order', () => {
    const otherCanvas = createCanvas();
    const canvas = createCanvas();

    renderInto(otherCanvas, ['.theme {}', '.reset {}']);
    renderInto(
      canvas,
      ['.card {}', '.reset {}', '.badge {}', '.theme {}']
    );

    const css = headCss();

    expect(css.indexOf('.card {}')).toBeLessThan(css.indexOf('.badge {}'));
    expect(css.indexOf('.card {}')).toBeLessThan(css.indexOf('.reset {}'));
    expect(css.indexOf('.reset {}')).toBeLessThan(css.indexOf('.badge {}'));
  });

  test('keeps a story\'s own CSS after the shared stylesheets it ships ahead of it, when another story put them in another order', () => {
    const otherCanvas = createCanvas();
    const canvas = createCanvas();

    renderInto(otherCanvas, ['.reset {}', '.theme {}', '.global {}']);
    renderInto(
      canvas,
      ['.global {}', '.reset {}', '.card {}', '.theme {}']
    );

    const css = headCss();

    expect(css.indexOf('.global {}')).toBeLessThan(css.indexOf('.card {}'));
    expect(css.indexOf('.reset {}')).toBeLessThan(css.indexOf('.card {}'));
  });

  test('keeps a story\'s own CSS ahead of every shared stylesheet it ships after it, when another story put them in another order', () => {
    const linkCanvas = createCanvas();
    const cardCanvas = createCanvas();

    renderInto(linkCanvas, ['.reset {}', '.link {}']);
    renderInto(cardCanvas, ['.card {}', '.link {}', '.reset {}']);

    const css = headCss();

    expect(css.indexOf('.card {}')).toBeLessThan(css.indexOf('.link {}'));
    expect(css.indexOf('.card {}')).toBeLessThan(css.indexOf('.reset {}'));
  });
});

describe('removeStoryStyles', () => {
  test('keeps CSS another canvas still uses', () => {
    const firstCard = createCanvas();
    const secondCard = createCanvas();

    renderInto(firstCard, ['.card {}']);
    renderInto(secondCard, ['.card {}']);
    removeStoryStyles(firstCard);

    expect(headCss()).toEqual(['.card {}']);

    removeStoryStyles(secondCard);

    expect(headCss()).toEqual([]);
  });

  test('removes only that canvas\'s CSS', () => {
    const cardCanvas = createCanvas();
    const badgeCanvas = createCanvas();

    renderInto(cardCanvas, ['.card {}']);
    renderInto(badgeCanvas, ['.badge {}']);
    removeStoryStyles(cardCanvas);

    expect(headCss()).toEqual(['.badge {}']);
    expect(document.getElementById('global')).not.toBeNull();
  });
});

describe('addStylesheetBeforeStoryStyles', () => {
  test('puts a stylesheet ahead of the story CSS, so the story CSS wins ties', () => {
    renderInto(createCanvas(), ['.card {}']);

    const link = document.createElement('link');

    addStylesheetBeforeStoryStyles(link, document);

    expect(link.nextElementSibling?.textContent).toBe('.card {}');
  });
});
