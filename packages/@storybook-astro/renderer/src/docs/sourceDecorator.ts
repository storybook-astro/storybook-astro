import { SNIPPET_RENDERED, SourceType } from 'storybook/internal/docs-tools';
import * as previewApi from 'storybook/internal/preview-api';
import { addons, emitTransformCode, useEffect } from 'storybook/internal/preview-api';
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
 * #444), and an emit from here would replace it in the Code panel. The
 * provider reads only the stories file, so the decorator stays quiet only when
 * the story docs have a template for the story and the snippet it prints for
 * the story as written: the initial args and the merged `docs.source`
 * parameters. Any other story still gets this snippet, emitted again after
 * any snippet Storybook emits for it, so it's the one the Code panel shows:
 * one the provider gave no snippet or template (its args aren't literals,
 * say), one whose preview-level args or `objectProps` the provider can't see,
 * one with an argTypes `mapping`, which Storybook would fill with the
 * unmapped value, and one set to `docs.source.type: 'dynamic'` next to a
 * hand-written `code`. So does a story whose `slots` arg a control or
 * `updateArgs` unset: Storybook gives the template's `children` hole only the
 * args that are set, so its filled snippet would keep the old slot content.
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
      code = astroSourceFor(context, context.args);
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

    let canceled = false;
    let stopShowing = () => {};
    const emitUnlessStorybookShowsIt = async () => {
      if (!(await storybookShowsThisSnippet(context)) && !canceled) {
        stopShowing = showAfterStorybooksSnippet(code, context);
      }
    };

    void emitUnlessStorybookShowsIt();

    return () => {
      canceled = true;
      stopShowing();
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
 * Whether the snippet Storybook emits for this story is the one this decorator
 * would: the story docs service has a template for it, so Storybook can fill
 * in the args a control changed, and its snippet is the one printed for the
 * story as written. Waits for the component's story docs to load, as
 * Storybook's own emit does. Without the service, or when the load fails, the
 * decorator emits as before.
 *
 * A story with an argTypes `mapping` always gets this decorator's snippet:
 * Storybook fills the template with the args before mapping, so it would
 * print the option's key where the canvas renders the value it maps to.
 */
async function storybookShowsThisSnippet(context: StoryContext<AstroRenderer>): Promise<boolean> {
  const input = { id: context.id.split('--')[0], scope: 'all' } as const;

  if (Object.values(context.argTypes ?? {}).some((argType) => argType?.mapping)) {
    return false;
  }

  try {
    // A namespace import: `getService` isn't in Storybook before 10.5, and a
    // named import of it would fail to load the module there.
    const { getService } = previewApi as unknown as { getService: GetStoryDocsService };
    const storyDocs = getService('core/story-docs', { internal: true }).queries.storyDocs;
    // A loaded component is read as is; `loaded` would extract it again.
    const payload = storyDocs.get(input) ?? (await storyDocs.loaded(input));
    const story = payload?.stories?.[context.id];

    return (
      story?.template !== undefined &&
      story.snippet !== undefined &&
      story.snippet === astroSourceFor(context, context.initialArgs) &&
      !slotsWereUnset(context)
    );
  } catch {
    return false;
  }
}

/**
 * The snippet each story's decorator emitted on Storybook 11, until the
 * story's next render. Storybook's story docs addon emits its own snippet for
 * the story from a `beforeEach`, once the story docs have loaded and the
 * story's previous emit, with any async `docs.source.transform`, has settled
 * (`storyDocsSourceBeforeEach` in Storybook's preview runtime). That can land
 * before or after this decorator's emit, so the decorator's snippet is emitted
 * again after any other snippet that arrives for the story, and is always the
 * one the Code panel ends on.
 */
const shownSnippets = new Map<string, { code: string; context: StoryContext<AstroRenderer> }>();
/** How many of the decorator's own emits for each story haven't reached the channel yet. */
const ownEmitsOnTheWay = new Map<string, number>();
let listeningForSnippets = false;

/** Emits `code` and keeps it last for the story until the returned function is called. */
function showAfterStorybooksSnippet(code: string, context: StoryContext<AstroRenderer>): () => void {
  const shown = { code, context };

  shownSnippets.set(context.id, shown);

  if (!listeningForSnippets) {
    listeningForSnippets = true;
    addons.getChannel().on(SNIPPET_RENDERED, ({ id }: { id: string }) => {
      const onTheWay = ownEmitsOnTheWay.get(id) ?? 0;

      // Each of the decorator's own emits comes through here too. While one
      // is still on the way, it will land after this snippet anyway.
      if (onTheWay > 0) {
        ownEmitsOnTheWay.set(id, onTheWay - 1);

        return;
      }

      const latest = shownSnippets.get(id);

      if (latest) {
        emitOwnSnippet(latest.code, latest.context);
      }
    });
  }

  emitOwnSnippet(code, context);

  return () => {
    if (shownSnippets.get(context.id) === shown) {
      shownSnippets.delete(context.id);
    }
  };
}

function emitOwnSnippet(code: string, context: StoryContext<AstroRenderer>) {
  ownEmitsOnTheWay.set(context.id, (ownEmitsOnTheWay.get(context.id) ?? 0) + 1);

  // A `docs.source.transform` that fails stops the emit before the channel.
  emitTransformCode(code, context).catch(() => {
    ownEmitsOnTheWay.set(context.id, Math.max(0, (ownEmitsOnTheWay.get(context.id) ?? 0) - 1));
  });
}

/** Whether the story sets `slots` and its current args no longer do. */
function slotsWereUnset(context: StoryContext<AstroRenderer>): boolean {
  return context.initialArgs?.slots !== undefined && context.args?.slots === undefined;
}

type StoryDocsInput = { id: string; scope: 'all' };
type StoryDocsPayload = { stories?: Record<string, { snippet?: string; template?: unknown }> };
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
 * Returns the snippet for the story with `args`, or `null` when this story
 * isn't one we can describe in Astro template syntax.
 */
function astroSourceFor(
  context: StoryContext<AstroRenderer>,
  args: Record<string, unknown>
): string | null {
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

  return generateAstroSource(name, args ?? {}, {
    importPath: resolveImportPath(component.moduleId, name),
    objectProps: objectProps === 'inline' ? 'inline' : 'frontmatter',
    initialArgs: context.initialArgs
  });
}

type AstroStub = {
  moduleId?: string;
  __docgenInfo?: { displayName?: string };
};
