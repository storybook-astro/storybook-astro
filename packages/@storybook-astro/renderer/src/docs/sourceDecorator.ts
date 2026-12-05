import { STORY_RENDER_PHASE_CHANGED } from 'storybook/internal/core-events';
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
 * On Storybook 11 with the Docgen Server on, Storybook emits the story docs
 * provider's snippet too, from a `beforeEach`, so this snippet is emitted again
 * after any snippet Storybook emits for the story, and marked `previewOnly`,
 * so the Code panel shows it over the live snippet it would otherwise prefer.
 * With live snippets on as well, Storybook fills that snippet with the changed
 * args (issue #444), so the decorator stays quiet when the story docs have a
 * template for the story and the snippet it prints for the story as written:
 * the initial args and the merged `docs.source` parameters. Any other story
 * still gets this snippet: one the provider gave no snippet or template (its
 * args aren't literals, say), one whose preview-level args or `objectProps`
 * the provider can't see, one whose args an argTypes `mapping` changed,
 * which Storybook would fill with the option's key, and one whose template
 * has an arg with a `mapping` or `if`, which Storybook won't fill. So does a story whose `slots` arg a
 * control or `updateArgs` unset: Storybook gives the template's `children`
 * hole only the args that are set, so its filled snippet would keep the old
 * slot content. A standalone `<Source>` block shows Storybook's snippet
 * whenever the story docs have one, whatever the decorator emits, so for
 * those stories only the Code panel and Show code under a story show this
 * snippet.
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

    if (!storybookEmitsSnippets()) {
      // A `docs.source.transform` that throws is logged, as on the path below,
      // rather than left as an unhandled rejection.
      (async () => emitTransformCode(code, context))().catch((error: unknown) => {
        console.warn('[storybook-astro] Show code skipped: docs.source.transform failed', error);
      });

      return;
    }

    if (!storybookFillsSnippets()) {
      return showAfterStorybooksSnippet(code, context);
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

/**
 * The standard skip logic every renderer implements, so user overrides win.
 * Portable stories (addon-vitest, `composeStories`) have no Code panel, and
 * Storybook skips them too.
 */
function shouldSkipSourceRender(context: StoryContext<AstroRenderer>): boolean {
  const source = context?.parameters?.docs?.source;

  if (context?.parameters?.__isPortableStory) {
    return true;
  }

  if (source?.type === SourceType.DYNAMIC) {
    return false;
  }

  return (
    !context?.parameters?.__isArgsStory ||
    // An empty `code` is left to Storybook too: its Docs blocks show it.
    source?.code !== undefined ||
    source?.type === SourceType.CODE
  );
}

// Storybook 10.6 names its flag `experimentalDocgenServer` and emits no story
// docs snippet of its own, so both of these are Storybook 11 only.

/** Whether Storybook emits the story docs provider's snippet for each story render. */
function storybookEmitsSnippets(): boolean {
  return Boolean(features()?.docgenServer);
}

/** Whether that snippet is also filled with the args a control changed. */
function storybookFillsSnippets(): boolean {
  return storybookEmitsSnippets() && Boolean(features()?.experimentalLiveServerSnippets);
}

function features(): Record<string, unknown> | undefined {
  return (globalThis as { FEATURES?: Record<string, unknown> }).FEATURES;
}

/**
 * Whether the snippet Storybook emits for this story is the one this decorator
 * would: the story docs service has a template for it, so Storybook can fill
 * in the args a control changed, and its snippet is the one printed for the
 * story as written. Waits for the component's story docs to load, as
 * Storybook's own emit does. Without the service, or when the load fails, the
 * decorator emits as before.
 *
 * Storybook fills the template with `unmappedArgs`: the args before an
 * argTypes `mapping` turns an option's key into its value, and with the
 * conditional (`if`) args the canvas doesn't get. So whenever the canvas got
 * other args, such as a mapped value, the decorator's snippet, printed from
 * those args, is the one that matches it. (`context.argTypes`, which would
 * name the mappings, throws on Storybook 11 with the Docgen Server on.)
 *
 * A mapping with no entry for the chosen option, or an `if`, leaves the two
 * equal, so a template with an arg it can't follow (an `unfollowable` hole)
 * also leaves the snippet to the decorator: Storybook would show the story as
 * written, with a warning, for any change to that arg.
 */
async function storybookShowsThisSnippet(context: StoryContext<AstroRenderer>): Promise<boolean> {
  const input = { id: context.id.split('--')[0], scope: 'all' } as const;

  try {
    if (!sameArgs(context.args, context.unmappedArgs)) {
      return false;
    }

    // A namespace import: `getService` isn't in Storybook before 10.5, and a
    // named import of it would fail to load the module there.
    const { getService } = previewApi as unknown as { getService: GetStoryDocsService };
    const storyDocs = getService('core/story-docs', { internal: true }).queries.storyDocs;
    const payload = storyDocs.get(input) ?? (await loadStoryDocs(storyDocs, input, context));
    const story = payload?.stories?.[context.id];

    return (
      story?.template !== undefined &&
      !hasUnfollowableArg(story.template) &&
      story.snippet !== undefined &&
      story.snippet === astroSourceFor(context, context.initialArgs) &&
      // A `slots` the story sets and a control unset, which the template can't follow.
      !(context.initialArgs?.slots !== undefined && context.args?.slots === undefined)
    );
  } catch {
    return false;
  }
}

/**
 * Each story's story docs load, kept for as long as its parameters are, as
 * Storybook's own emit keeps it. `loaded` extracts the story docs again
 * whenever no load is running, so without this a story no provider gave story
 * docs would re-parse its stories file (or, in a built Storybook, request the
 * missing JSON again) on every Controls change. A load that finished without
 * story docs is final until the parameters change (an edit to the stories
 * file), and so is a built Storybook's 404 for a stories file it has no story
 * docs for, which Storybook 11 throws. Any other failed load (a network error)
 * is tried again on the next render.
 */
const storyDocsLoads = new WeakMap<object, Promise<StoryDocsPayload | undefined>>();

function loadStoryDocs(
  storyDocs: StoryDocsQuery,
  input: StoryDocsInput,
  context: StoryContext<AstroRenderer>
): Promise<StoryDocsPayload | undefined> {
  let load = storyDocsLoads.get(context.parameters);

  if (!load) {
    load = storyDocs.loaded(input).catch((error: unknown) => {
      // Storybook 11's `OpenServiceStaticSnapshotLoadError` carries the status.
      if ((error as { data?: { status?: number } } | undefined)?.data?.status === 404) {
        return undefined;
      }

      storyDocsLoads.delete(context.parameters);
      throw error;
    });
    storyDocsLoads.set(context.parameters, load);
  }

  return load;
}

/**
 * The snippet each story's decorator emitted on Storybook 11, until the
 * story's next render. Storybook's story docs addon emits its own snippet for
 * the story from a `beforeEach`, once the story docs have loaded and the
 * story's previous emit, with any async `docs.source.transform`, has settled
 * (`storyDocsSourceBeforeEach` in Storybook's preview runtime). That can land
 * before or after this decorator's emit, so the decorator's snippet is emitted
 * again after any other snippet that arrives for the story's args, and is
 * always the one the Code panel ends on.
 */
const shownSnippets = new Map<string, ShownSnippet>();

type ShownSnippet = {
  code: string;
  context: StoryContext<AstroRenderer>;
  /**
   * Whether the story has moved on from this render: a newer render of it
   * started, or Storybook emitted a snippet for other args. Storybook emits
   * for the story's next render before that render's decorator replaces this
   * entry, and that render may emit nothing of its own (a global hid an arg,
   * say), so from then on this snippet is never emitted again.
   */
  storybookMovedOn?: boolean;
};
/** How many of the decorator's own emits for each story haven't reached the channel yet. */
const ownEmitsOnTheWay = new Map<string, number>();
let listeningForSnippets = false;

type SnippetRendered = { id: string; args?: Record<string, unknown> };
type RenderPhaseChanged = { storyId: string; newPhase: string };

/** Emits `code` and keeps it last for the story until the returned function is called. */
function showAfterStorybooksSnippet(code: string, context: StoryContext<AstroRenderer>): () => void {
  const shown: ShownSnippet = { code, context };

  shownSnippets.set(context.id, shown);

  if (!listeningForSnippets) {
    listeningForSnippets = true;
    addons.getChannel().on(SNIPPET_RENDERED, ({ id, args }: SnippetRendered) => {
      const onTheWay = ownEmitsOnTheWay.get(id) ?? 0;

      // Each of the decorator's own emits comes through here too. While one
      // is still on the way, it will land after this snippet anyway.
      if (onTheWay > 0) {
        ownEmitsOnTheWay.set(id, onTheWay - 1);

        return;
      }

      const latest = shownSnippets.get(id);

      if (!latest) {
        return;
      }

      // Storybook emits for new args before the story's next render replaces
      // the snippet kept here, so a snippet for other args is left alone, and
      // an emit of this one still on its way is dropped: that render emits its
      // own, or leaves Storybook's in place.
      if (args !== undefined && !sameArgs(args, latest.context.unmappedArgs)) {
        latest.storybookMovedOn = true;
      }

      // After Storybook's snippet has reached every listener: the channel
      // calls them in the order they were added, and a Docs block added after
      // this one would otherwise get this snippet before Storybook's.
      if (!latest.storybookMovedOn) {
        queueMicrotask(() => void emitOwnSnippet(latest.code, latest.context));
      }
    });

    // Every render of a story starts loading before its beforeEach, where
    // Storybook emits its snippet, so this marks the kept snippet outdated
    // even when the new render keeps the same args.
    addons.getChannel().on(STORY_RENDER_PHASE_CHANGED, ({ storyId, newPhase }: RenderPhaseChanged) => {
      const latest = shownSnippets.get(storyId);

      if (newPhase === 'loading' && latest) {
        latest.storybookMovedOn = true;
      }
    });
  }

  void emitOwnSnippet(code, context);

  return () => {
    if (shownSnippets.get(context.id) === shown) {
      shownSnippets.delete(context.id);
    }
  };
}

/**
 * Emits the snippet as `previewOnly`, which Storybook 11's Code panel reads as
 * "show this, not the live snippet" (the flag a `docs.source.transform` sets).
 *
 * This is Storybook 11's `emitTransformCode`, with one check between the
 * `docs.source.transform` and the channel: an async transform (a formatter,
 * say) can settle after the story rendered again and Storybook emitted the
 * snippet for the new args, so a snippet whose render the story has moved on
 * from is dropped instead of replacing that one, including one whose next
 * render Storybook has emitted for but whose decorator hasn't run yet.
 */
async function emitOwnSnippet(code: string, context: StoryContext<AstroRenderer>) {
  const transform = context.parameters?.docs?.source?.transform as
    | ((code: string, context: StoryContext<AstroRenderer>) => string | Promise<string>)
    | undefined;
  let source: string | undefined;

  try {
    source = transform ? await transform(code, context) : code;
  } catch (error) {
    console.warn('[storybook-astro] Show code skipped: docs.source.transform failed', error);

    return;
  }

  const shown = shownSnippets.get(context.id);

  // The story rendered again meanwhile, or Storybook already emitted the
  // snippet for its next render.
  if (shown?.context !== context || shown.storybookMovedOn) {
    return;
  }

  ownEmitsOnTheWay.set(context.id, (ownEmitsOnTheWay.get(context.id) ?? 0) + 1);
  addons.getChannel().emit(SNIPPET_RENDERED, {
    id: context.id,
    source,
    args: context.unmappedArgs,
    previewOnly: true
  });
}

/**
 * Whether two renders' args hold the same values. Each render's args are a new
 * object, but an arg no control changed keeps its value.
 */
function sameArgs(a: Record<string, unknown>, b: Record<string, unknown> = {}): boolean {
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);

  return [...names].every((name) => Object.is(a[name], b[name]));
}

/** Whether the template has a hole for an argTypes `mapping` or `if` arg, which stops Storybook's fill. */
function hasUnfollowableArg(template: unknown): boolean {
  return (
    Array.isArray(template) &&
    template.some((segment) => (segment as { kind?: unknown } | null)?.kind === 'unfollowable')
  );
}

type StoryDocsInput = { id: string; scope: 'all' };
type StoryDocsPayload = { stories?: Record<string, { snippet?: string; template?: unknown }> };
type StoryDocsQuery = {
  get(input: StoryDocsInput): StoryDocsPayload | undefined;
  loaded(input: StoryDocsInput): Promise<StoryDocsPayload | undefined>;
};
type GetStoryDocsService = (
  id: 'core/story-docs',
  options: { internal: true }
) => { queries: { storyDocs: StoryDocsQuery } };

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
