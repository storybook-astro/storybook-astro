import {
  CONFIG_ERROR,
  STORY_ERRORED,
  STORY_MISSING,
  STORY_RENDER_PHASE_CHANGED,
  STORY_THREW_EXCEPTION,
  STORY_UNCHANGED
} from 'storybook/internal/core-events';
import { addons } from 'storybook/internal/preview-api';
import { renderMode } from 'virtual:storybook-astro-renderer';
import { describeRender } from './renderInfo.ts';
import { RENDER_INFO_EVENT, type AstroRenderInfo, type RenderResponseMessage } from './types.ts';

/** Tells the Astro panel what a render put in the canvas. */
export function reportRender(
  storyId: string,
  response: RenderResponseMessage['data'],
  roundTripMs: number,
  head: HTMLHeadElement
) {
  sendRenderInfo({
    storyId,
    mode: renderMode,
    ...describeRender(response, head),
    serverMs: response.serverMs,
    // A static build reads every story from one file, so its time says nothing about this story.
    roundTripMs: renderMode === 'static' ? undefined : roundTripMs
  });
}

/** Replaces the last render in the panel, so it doesn't show an old one as current. */
export function reportFailedRender(storyId: string, error: string) {
  sendRenderInfo({ storyId, mode: renderMode, html: '', islands: [], styles: [], error });
}

/**
 * Replaces the last render of a story that now returned an HTML string or a DOM
 * node, as after a change in Controls.
 */
export function reportNonAstroRender(storyId: string) {
  sendRenderInfo({ storyId, mode: renderMode, html: '', islands: [], styles: [], notAstro: true });
}

function sendRenderInfo(info: AstroRenderInfo) {
  addons.getChannel().emit(RENDER_INFO_EVENT, info);
}

/**
 * Reports a story that failed before its render reached the canvas: its file
 * didn't load, or the preview's setup, a loader, `beforeEach`, a decorator or
 * the request to the server failed. Storybook doesn't call the renderer for most
 * of these, so this follows the events it sends for every failure. An error after
 * the render, as in a play function, leaves the render in the panel.
 */
export async function reportStoryFailures() {
  const channel = await addons.ready();
  let renderReported = false;
  let error: string | undefined;
  let lastRender: AstroRenderInfo | undefined;
  let configFailed = false;

  channel.on(RENDER_INFO_EVENT, (info: AstroRenderInfo) => {
    renderReported = true;
    lastRender = info;
    configFailed = false;
  });
  // Neither error event names its story. The `errored` phase that follows does.
  channel.on(STORY_THREW_EXCEPTION, ({ message }: { message: string }) => {
    error = message;
  });
  channel.on(STORY_ERRORED, ({ title, description }: { title: string; description: string }) => {
    error = `${title}\n${description}`;
  });
  channel.on(STORY_RENDER_PHASE_CHANGED, ({ newPhase, storyId }: { newPhase: string; storyId: string }) => {
    if (newPhase === 'loading') {
      renderReported = false;
      error = undefined;
    } else if (newPhase === 'errored' && error !== undefined && !renderReported) {
      reportFailedRender(storyId, error);
    }
  });

  // A story file that doesn't load. The event has no error, and no story when
  // the URL names none.
  channel.on(STORY_MISSING, (storyId?: unknown) => {
    if (typeof storyId === 'string') {
      reportFailedRender(storyId, "Storybook couldn't load this story. The canvas shows the error.");
    }
  });
  // A preview that fails to start, as in `beforeAll`, or a syntax error in any
  // story file. The event doesn't name a story, and Storybook may not have
  // selected one yet, but the iframe's URL does.
  channel.on(CONFIG_ERROR, (configError: Error) => {
    const storyId = new URLSearchParams(window.location.search).get('id');

    if (storyId) {
      const renderBeforeError = lastRender;

      reportFailedRender(storyId, configError.message);
      lastRender = renderBeforeError;
      configFailed = true;
    }
  });
  // Once that's fixed, Storybook shows a story it didn't change without
  // rendering it again.
  channel.on(STORY_UNCHANGED, (storyId: string) => {
    if (configFailed && lastRender?.storyId === storyId) {
      sendRenderInfo(lastRender);
    }
  });
}
