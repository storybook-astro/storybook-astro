// Kept free of virtual-module imports, so the framework's `definePreview` can
// listen for failures right away. It loads the renderer later, by which time the
// preview's `beforeAll` or a story's loader may have failed.
import type { Channel } from 'storybook/internal/channels';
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
import { RENDER_INFO_EVENT, type AstroRenderInfo } from './types.ts';

// Storybook starts a selected story within a few milliseconds.
const STORY_START_TIMEOUT_MS = 500;

// `definePreview` and the renderer it loads both start the reporting.
let isReporting = false;

export function sendRenderInfo(info: AstroRenderInfo) {
  addons.getChannel().emit(RENDER_INFO_EVENT, escapeLineSeparators(info));
}

/** Replaces the last render in the panel, so it doesn't show an old one as current. */
export function reportFailedRender(storyId: string, error: string) {
  sendRenderInfo({ storyId, error });
}

/**
 * Storybook's manager drops a message with a U+2028 or U+2029 line separator in
 * it, which pasted text can contain. HTML gets the character reference, which
 * means the same there, and other text the JavaScript escape.
 */
function escapeLineSeparators(info: AstroRenderInfo): AstroRenderInfo {
  const escaped =
    'html' in info
      ? { ...info, html: info.html.replace(/[\u2028\u2029]/g, (character) => `&#${character.charCodeAt(0)};`) }
      : info;

  return JSON.parse(
    JSON.stringify(escaped).replace(/[\u2028\u2029]/g, (character) => `\\\\u${character.charCodeAt(0).toString(16)}`)
  );
}

/**
 * Reports a story that failed before its render reached the canvas: its file
 * didn't load, or the preview's setup, a loader, `beforeEach`, a decorator or
 * the request to the server failed. Storybook doesn't call the renderer for most
 * of these, so this follows the events it sends for every failure. An error after
 * the render, as in a play function, leaves the render in the panel.
 */
export function reportStoryFailures() {
  if (isReporting) {
    return;
  }

  isReporting = true;

  // Without waiting when there's a channel, so no event is missed.
  if (addons.hasChannel()) {
    followStoryFailures(addons.getChannel());
  } else {
    void addons.ready().then(followStoryFailures);
  }
}

function followStoryFailures(channel: Channel) {
  let renderReported = false;
  let error: string | undefined;
  let lastRender: AstroRenderInfo | undefined;
  let configError: string | undefined;
  let selectedStoryId: string | undefined;
  let waitForSelectedStory: ReturnType<typeof setTimeout> | undefined;

  channel.on(RENDER_INFO_EVENT, (info: AstroRenderInfo) => {
    renderReported = true;
    lastRender = info;
    configError = undefined;
  });
  // Neither error event names its story. The `errored` phase that follows does.
  channel.on(STORY_THREW_EXCEPTION, ({ message }: { message: string }) => {
    error = message;
  });
  channel.on(STORY_ERRORED, ({ title, description }: { title: string; description: string }) => {
    error = `${title}\n${description}`;
  });
  channel.on(STORY_RENDER_PHASE_CHANGED, ({ newPhase, storyId }: { newPhase: string; storyId: string }) => {
    if (storyId === selectedStoryId) {
      clearTimeout(waitForSelectedStory);
    }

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
  channel.on(CONFIG_ERROR, (thrown: unknown) => {
    const storyId = new URLSearchParams(window.location.search).get('id');

    configError = (thrown as Error | null)?.message ?? String(thrown);

    if (storyId) {
      reportConfigError(storyId, configError);
    }
  });
  // After such an error Storybook may still render the stories selected next, as
  // when it's in another file, or be unable to render any, as when the preview
  // didn't start. Only a story it renders enters a phase.
  channel.on(SET_CURRENT_STORY, ({ storyId }: { storyId: string }) => {
    clearTimeout(waitForSelectedStory);
    selectedStoryId = storyId;

    if (configError !== undefined) {
      waitForSelectedStory = setTimeout(() => {
        if (configError !== undefined) {
          reportConfigError(storyId, configError);
        }
      }, STORY_START_TIMEOUT_MS);
    }
  });
  // Once that's fixed, Storybook shows a story it didn't change without
  // rendering it again.
  channel.on(STORY_UNCHANGED, (storyId: string) => {
    if (configError !== undefined && lastRender?.storyId === storyId) {
      sendRenderInfo(lastRender);
    }
  });

  // Keeps the render and the error, which listening to its own report clears.
  function reportConfigError(storyId: string, message: string) {
    const renderBeforeError = lastRender;

    reportFailedRender(storyId, message);
    lastRender = renderBeforeError;
    configError = message;
  }
}
