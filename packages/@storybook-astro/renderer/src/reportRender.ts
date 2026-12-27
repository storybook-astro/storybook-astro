import {
  STORY_ERRORED,
  STORY_RENDER_PHASE_CHANGED,
  STORY_THREW_EXCEPTION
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

function sendRenderInfo(info: AstroRenderInfo) {
  addons.getChannel().emit(RENDER_INFO_EVENT, info);
}

/**
 * Reports a story that failed before its render reached the canvas: a loader,
 * `beforeEach`, a decorator or the request to the server. Storybook doesn't
 * call the renderer for the first two, so this follows the events it sends for
 * every failure. An error after the render, as in a play function, leaves the
 * render in the panel.
 */
export async function reportStoryFailures() {
  const channel = await addons.ready();
  let renderReported = false;
  let error: string | undefined;

  channel.on(RENDER_INFO_EVENT, () => {
    renderReported = true;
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
}
