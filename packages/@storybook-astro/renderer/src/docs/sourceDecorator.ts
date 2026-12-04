import { SourceType } from 'storybook/internal/docs-tools';
import * as previewApi from 'storybook/internal/preview-api';
import { emitTransformCode, useEffect } from 'storybook/internal/preview-api';
import type { PartialStoryFn, StoryContext } from 'storybook/internal/types';
import type { AstroRenderer } from '../types.ts';
import {
  generateAstroSource,
  resolveComponentName,
  resolveImportPath
} from './generateAstroSource.ts';

/**
 * Emits the Astro template a story's args describe, so Docs "Show code" and the
 * Code Panel show component usage instead of the raw story file
 * (docs/specs/code-panel-source.md).
 *
 * Delivered as a docs-only preview annotation, so projects without addon-docs
 * never load it. The snippet is generated from `context.component` + args
 * rather than from what `storyFn()` returns, which keeps it independent of
 * decorators and of which render mode produced the HTML.
 *
 * On Storybook 11 with the Docgen Server and live snippets on, Storybook emits
 * the story docs provider's snippet, filled with the changed args (issue
 * #444), so the decorator leaves a story with one alone: its emit would
 * replace Storybook's in the Code panel. A story the provider gave no snippet
 * (its args aren't literals, say) still gets this one, in place of the raw
 * story source Storybook falls back to.
 */
export const sourceDecorator = (
  storyFn: PartialStoryFn<AstroRenderer>,
  context: StoryContext<AstroRenderer>
) => {
  const story = storyFn();

  // Generating source is a side effect of rendering, never a transform of it —
  // the story value is returned untouched.
  useEffect(() => {
    if (shouldSkipSourceRender(context)) {
      return;
    }

    let code: string | null;

    // Show code is a docs feature, so an arg it can't print (a getter that
    // throws, say) must not surface as a story render error (issue #273).
    // The snippet is skipped instead, and the error is logged so the skip is
    // visible.
    try {
      code = astroSourceFor(context);
    } catch (error) {
      console.warn('[storybook-astro] Show code skipped: generating the Astro snippet failed', error);

      return;
    }

    if (!code) {
      return;
    }

    if (!storybookFillsSnippets()) {
      emitTransformCode(code, context);

      return;
    }

    let cancelled = false;
    const emitUnlessStorybookHasSnippet = async () => {
      if (!(await storybookHasSnippetFor(context)) && !cancelled) {
        emitTransformCode(code, context);
      }
    };

    void emitUnlessStorybookHasSnippet();

    return () => {
      cancelled = true;
    };
  });

  return story;
};

/** The standard skip logic every renderer implements, so user overrides win. */
function shouldSkipSourceRender(context: StoryContext<AstroRenderer>): boolean {
  const source = context?.parameters?.docs?.source;

  if (source?.type === SourceType.DYNAMIC) {
    return false;
  }

  return (
    !context?.parameters?.__isArgsStory ||
    Boolean(source?.code) ||
    source?.type === SourceType.CODE
  );
}

// Storybook 10.6 names its flag `experimentalDocgenServer` and has no
// templates, so this is Storybook 11 only.
function storybookFillsSnippets(): boolean {
  const features = (globalThis as { FEATURES?: Record<string, unknown> }).FEATURES;

  return Boolean(features?.docgenServer && features.experimentalLiveServerSnippets);
}

/**
 * Whether Storybook's story docs service has a snippet for this story, which
 * it emits itself. Waits for the component's story docs to load, as
 * Storybook's own emit does, and then for one more task, so an emit that
 * follows lands after Storybook's raw-source fallback. Without the service,
 * or when the load fails, the decorator emits as before.
 */
async function storybookHasSnippetFor(context: StoryContext<AstroRenderer>): Promise<boolean> {
  const input = { id: context.id.split('--')[0], scope: 'all' } as const;

  try {
    // A namespace import: `getService` isn't in Storybook before 10.5, and a
    // named import of it would fail to load the module there.
    const { getService } = previewApi as unknown as { getService: GetStoryDocsService };
    const storyDocs = getService('core/story-docs', { internal: true }).queries.storyDocs;
    // A loaded component is read as is; `loaded` would extract it again.
    const payload = storyDocs.get(input) ?? (await storyDocs.loaded(input));

    if (payload?.stories?.[context.id]?.snippet !== undefined) {
      return true;
    }
  } catch {
    return false;
  }

  await new Promise((resolve) => setTimeout(resolve, 0));

  return false;
}

type StoryDocsInput = { id: string; scope: 'all' };
type StoryDocsPayload = { stories?: Record<string, { snippet?: string }> };
type GetStoryDocsService = (
  id: 'core/story-docs',
  options: { internal: true }
) => {
  queries: {
    storyDocs: {
      get(input: StoryDocsInput): StoryDocsPayload | undefined;
      loaded(input: StoryDocsInput): Promise<StoryDocsPayload | undefined>;
    };
  };
};

/**
 * Returns the snippet, or `null` when this story isn't one we can describe in
 * Astro template syntax.
 */
function astroSourceFor(context: StoryContext<AstroRenderer>): string | null {
  // `parameters.renderer` is `'astro'` for every story and is never unset, so a
  // *delegated* framework story is one set to something else (see the note on
  // `applyDecorators` in ../decorators.ts). Those render through the
  // framework's own pipeline and would need its source generator, not ours.
  const renderer = context?.parameters?.renderer as string | undefined;

  if (renderer && renderer !== 'astro') {
    return null;
  }

  const component = context?.component as AstroStub | undefined;

  // Astro component stubs carry `moduleId`. Anything else — a string or an
  // HTMLElement story — has no component usage to show.
  if (!component?.moduleId) {
    return null;
  }

  const name = resolveComponentName({
    displayName: component.__docgenInfo?.displayName,
    moduleId: component.moduleId,
    title: context.title
  });

  // Set in preview, meta or story parameters, which Storybook merges, so it
  // applies globally, per component or per story.
  const objectProps = context.parameters?.docs?.source?.objectProps;

  return generateAstroSource(name, context.args ?? {}, {
    importPath: resolveImportPath(component.moduleId, name),
    objectProps: objectProps === 'inline' ? 'inline' : 'frontmatter',
    initialArgs: context.initialArgs
  });
}

type AstroStub = {
  moduleId?: string;
  __docgenInfo?: { displayName?: string };
};
