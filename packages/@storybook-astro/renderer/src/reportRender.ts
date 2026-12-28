import { renderMode } from 'virtual:storybook-astro-renderer';
import { describeRender } from './renderInfo.ts';
import { sendRenderInfo } from './storyFailures.ts';
import type { RenderResponseMessage } from './types.ts';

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

/**
 * Tells the Astro panel that Astro didn't render the story: a framework did, or
 * the story returned an HTML string or a DOM node.
 */
export function reportNonAstroRender(storyId: string, renderedWith: string) {
  sendRenderInfo({ storyId, renderedWith });
}
