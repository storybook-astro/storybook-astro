// @vitest-environment happy-dom
import { Channel } from 'storybook/internal/channels';
import {
  CONFIG_ERROR,
  CURRENT_STORY_WAS_SET,
  SET_CURRENT_STORY,
  STORY_ERRORED,
  STORY_MISSING,
  STORY_RENDER_PHASE_CHANGED,
  STORY_THREW_EXCEPTION,
  STORY_UNCHANGED
} from 'storybook/internal/core-events';
import { addons } from 'storybook/internal/preview-api';
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { reportNonAstroRender, reportRender } from './reportRender.ts';
import { reportStoryFailures } from './storyFailures.ts';
import { RENDER_INFO_EVENT, type AstroRenderInfo } from './types.ts';

vi.mock('virtual:storybook-astro-renderer', () => ({ renderMode: 'dev' }));

const channel = new Channel({ transport: { setHandler: () => {}, send: () => {} } });
const infos: AstroRenderInfo[] = [];

beforeAll(() => {
  addons.setChannel(channel);
  channel.on(RENDER_INFO_EVENT, (info: AstroRenderInfo) => infos.push(info));
  reportStoryFailures();
  // As when `definePreview` and the renderer both start it.
  reportStoryFailures();
});

beforeEach(() => {
  infos.length = 0;
});

// What Storybook sends as it runs a story.
const enterPhase = (newPhase: string) =>
  channel.emit(STORY_RENDER_PHASE_CHANGED, { newPhase, storyId: 'card--default', renderId: 1 });
const throwException = (message: string) => {
  channel.emit(STORY_THREW_EXCEPTION, { name: 'Error', message, stack: '' });
  enterPhase('errored');
};
const finishRender = () => reportRender('card--default', { id: '1', html: '<p></p>', styles: [] }, 5, document.head);

describe('a story that fails', () => {
  test('before its render, as in a loader, replaces the last render with its error', () => {
    enterPhase('loading');
    finishRender();
    enterPhase('loading');
    throwException('loader failed');

    expect(infos).toEqual([
      expect.objectContaining({ html: '<p></p>' }),
      { storyId: 'card--default', error: 'loader failed' }
    ]);
  });

  test('because the server is unreachable shows what the canvas says', () => {
    enterPhase('loading');
    enterPhase('rendering');
    channel.emit(STORY_ERRORED, { title: 'Unable to reach Astro rendering server.', description: 'It timed out.' });
    enterPhase('errored');

    expect(infos).toEqual([
      expect.objectContaining({ error: 'Unable to reach Astro rendering server.\nIt timed out.' })
    ]);
  });

  test('after its render, as in a play function, keeps the render', () => {
    enterPhase('loading');
    finishRender();
    enterPhase('playing');
    throwException('play failed');

    expect(infos).toEqual([expect.objectContaining({ html: '<p></p>' })]);
  });

  test('after returning an HTML string keeps saying it rendered no Astro component', () => {
    enterPhase('loading');
    reportNonAstroRender('card--default', 'html');
    enterPhase('playing');
    throwException('play failed');

    expect(infos).toEqual([{ storyId: 'card--default', renderedWith: 'html' }]);
  });

  test('because its file no longer loads replaces the last render', () => {
    enterPhase('loading');
    finishRender();
    channel.emit(STORY_MISSING, 'card--default');

    expect(infos[1]).toEqual({ storyId: 'card--default', error: expect.stringContaining('load') });
  });

  test('because the preview fails to start replaces the last render with its error', () => {
    window.history.replaceState({}, '', '/iframe.html?id=card--default&viewMode=story');
    enterPhase('loading');
    finishRender();
    channel.emit(CONFIG_ERROR, new Error('beforeAll failed'));

    expect(infos[1]).toEqual({ storyId: 'card--default', error: 'beforeAll failed' });
  });
});

test('a preview that fails to start shows its error on each story selected', () => {
  const selectStory = (storyId: string) => channel.emit(SET_CURRENT_STORY, { storyId, viewMode: 'story' });

  // Opened without a story in the URL.
  window.history.replaceState({}, '', '/iframe.html');
  channel.emit(CONFIG_ERROR, new Error('beforeAll failed'));
  selectStory('button--default');
  selectStory('card--default');

  expect(infos).toEqual([
    { storyId: 'button--default', error: 'beforeAll failed' },
    { storyId: 'card--default', error: 'beforeAll failed' }
  ]);
});

test('a preview that throws something other than an Error shows what it threw', () => {
  window.history.replaceState({}, '', '/iframe.html?id=card--default&viewMode=story');
  channel.emit(CONFIG_ERROR, 'no API key');
  channel.emit(CONFIG_ERROR, null);

  expect(infos).toEqual([
    { storyId: 'card--default', error: 'no API key' },
    { storyId: 'card--default', error: 'null' }
  ]);
});

test("line separators are escaped, since Storybook's manager drops messages that contain them", () => {
  const island = `<astro-island component-export="Card" props='{"title":[0,"a\u2028b"]}' client="load"></astro-island>`;

  reportRender('card--default', { id: '1', html: `<p>a\u2028b\u2029c</p>${island}`, styles: [] }, 5, document.head);
  enterPhase('loading');
  throwException('a\u2028b');

  expect(infos[0]).toMatchObject({
    html: expect.stringContaining('<p>a&#8232;b&#8233;c</p>'),
    islands: [{ props: expect.stringContaining('a\\u2028b') }]
  });
  expect(infos[1]).toEqual({ storyId: 'card--default', error: 'a\\u2028b' });
  expect(JSON.stringify(infos)).not.toMatch(/[\u2028\u2029]/);
});

describe('a story whose canvas comes back after a syntax error in another file', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/iframe.html?id=card--default&viewMode=story');
    enterPhase('loading');
    finishRender();
    channel.emit(CONFIG_ERROR, new Error('Unable to index'));
    channel.emit(CONFIG_ERROR, new Error('Still unable to index'));
    infos.length = 0;
  });

  test('gets its render back, since Storybook does not render it again', () => {
    channel.emit(STORY_UNCHANGED, 'card--default');
    channel.emit(STORY_UNCHANGED, 'card--default');

    expect(infos).toEqual([expect.objectContaining({ storyId: 'card--default', html: '<p></p>' })]);
  });

  test("does not get another story's render", () => {
    channel.emit(STORY_UNCHANGED, 'button--default');

    expect(infos).toEqual([]);
  });
});

test('a URL that names no story reports nothing', () => {
  channel.emit(STORY_MISSING);

  expect(infos).toEqual([]);
});

// Last, since the preview stays started for the rest of the file.
test("a story selected after a syntax error in another file does not get that file's error", () => {
  window.history.replaceState({}, '', '/iframe.html?id=card--docs&viewMode=docs');
  channel.emit(CURRENT_STORY_WAS_SET, { storyId: 'card--docs', viewMode: 'docs' });
  channel.emit(CONFIG_ERROR, new Error('Unable to index'));
  infos.length = 0;

  // The same whether the file is fixed by now or not: Storybook sends nothing
  // about it to a Docs page, and renders the story either way.
  channel.emit(SET_CURRENT_STORY, { storyId: 'card--default', viewMode: 'story' });
  expect(infos).toEqual([]);

  enterPhase('loading');
  finishRender();
  expect(infos).toEqual([expect.objectContaining({ html: '<p></p>' })]);
});
