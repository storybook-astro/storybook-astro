// @vitest-environment happy-dom
import { Channel } from 'storybook/internal/channels';
import {
  CONFIG_ERROR,
  SET_CURRENT_STORY,
  STORY_ERRORED,
  STORY_MISSING,
  STORY_RENDER_PHASE_CHANGED,
  STORY_THREW_EXCEPTION,
  STORY_UNCHANGED
} from 'storybook/internal/core-events';
import { addons } from 'storybook/internal/preview-api';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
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

describe('a story selected after a config error', () => {
  const selectStory = (storyId: string) => channel.emit(SET_CURRENT_STORY, { storyId, viewMode: 'story' });

  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/iframe.html');
    channel.emit(CONFIG_ERROR, new Error('Unable to index'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('shows the error when Storybook does not start the story, as when the preview never started', () => {
    selectStory('button--default');
    vi.runAllTimers();
    selectStory('card--default');
    vi.runAllTimers();

    expect(infos).toEqual([
      { storyId: 'button--default', error: 'Unable to index' },
      { storyId: 'card--default', error: 'Unable to index' }
    ]);
  });

  test('does not show it when the story starts, however long its render takes', () => {
    selectStory('card--default');
    enterPhase('preparing');
    vi.runAllTimers();
    expect(infos).toEqual([]);

    enterPhase('loading');
    finishRender();
    expect(infos).toEqual([expect.objectContaining({ html: '<p></p>' })]);
  });

  test('shows it for a story that does not start after one that did', () => {
    selectStory('card--default');
    enterPhase('preparing');
    channel.emit(CONFIG_ERROR, new Error('No renderToCanvas'));
    selectStory('button--default');
    // The last story's render winds down.
    enterPhase('aborted');
    vi.runAllTimers();

    expect(infos).toEqual([{ storyId: 'button--default', error: 'No renderToCanvas' }]);
  });

  test('shows it only for the story selected last', () => {
    selectStory('button--default');
    selectStory('card--default');
    vi.runAllTimers();

    expect(infos).toEqual([{ storyId: 'card--default', error: 'Unable to index' }]);
  });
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
