import type { RenderComponentInput, RenderResponseMessage, StoryRender } from '@storybook-astro/renderer/types';

const STORY_RENDERS_FILE = 'astro-story-renders.json';

export const isStaticMode = true;
export const renderMode = 'static';

let prerenderedStoriesPromise: Promise<Record<string, StoryRender>> | undefined;

export async function render(data: RenderComponentInput) {
  // eslint-disable-next-line n/no-unsupported-features/node-builtins
  const id = crypto.randomUUID();
  const storyId = data.story?.id;

  if (!storyId) {
    throw new Error(
      'Astro static renderer expected a story id, but none was provided in the render payload.'
    );
  }

  const prerenderedStories = await loadPrerenderedStories();
  const story = prerenderedStories[storyId];

  if (story === undefined) {
    throw new Error(
      `No prerendered HTML was found for story "${storyId}". Rebuild Storybook static output.`
    );
  }

  return {
    id,
    ...story
  } satisfies RenderResponseMessage['data'];
}

export function init() {
  return;
}

export function applyStyles() {
  return;
}

async function loadPrerenderedStories() {
  if (!prerenderedStoriesPromise) {
    const jsonPath = resolvePrerenderedStoriesUrl();

    prerenderedStoriesPromise = fetch(jsonPath).then(async (response) => {
      if (!response.ok) {
        throw new Error(
          `Failed to load ${STORY_RENDERS_FILE}. Received ${response.status} ${response.statusText}.`
        );
      }

      return (await response.json()) as Record<string, StoryRender>;
    });
  }

  return prerenderedStoriesPromise;
}

function resolvePrerenderedStoriesUrl() {
  return new URL(STORY_RENDERS_FILE, window.location.href).toString();
}
