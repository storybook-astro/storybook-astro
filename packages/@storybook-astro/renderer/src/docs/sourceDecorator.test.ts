import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORY_RENDER_PHASE_CHANGED } from 'storybook/internal/core-events';
import { SNIPPET_RENDERED } from 'storybook/internal/docs-tools';

/** A `SNIPPET_RENDERED` event: the story, the args it was emitted for and the snippet. */
type SnippetRendered = {
  id: string;
  args?: Record<string, unknown>;
  source?: string;
  previewOnly?: boolean;
};
type Listener = (payload: never) => void;

/**
 * The preview's channel: an emit reaches the event's listeners in the order
 * they were added, as Storybook's does. The decorator emits
 * `(event, payload)`; tests emit Storybook's snippets as just the payload.
 */
const channel = {
  listeners: [] as Array<{ event: string; listener: Listener }>,
  /** Every snippet that reached the channel, in order. */
  payloads: [] as SnippetRendered[],
  get sources() {
    return this.payloads.map((payload) => payload.source);
  },
  on(event: string, listener: Listener) {
    this.listeners.push({ event, listener });
  },
  emit(...args: [SnippetRendered] | [string, object]) {
    const [event, payload] = args.length === 2 ? args : [SNIPPET_RENDERED, args[0]];

    if (event === SNIPPET_RENDERED) {
      this.payloads.push(payload as SnippetRendered);
    }

    this.listeners
      .filter((entry) => entry.event === event)
      .forEach(({ listener }) => listener(payload as never));
  }
};

/** The story's next render starting, as Storybook announces it before its beforeEach. */
function startRender(storyId = 'astro-card--default') {
  channel.emit(STORY_RENDER_PHASE_CHANGED, { storyId, newPhase: 'loading' });
}

/**
 * A Docs block (`SourceContainer`) listening on the channel from now on, so
 * after the decorator when the story rendered in the canvas first. Returns the
 * snippets it receives, in the order it receives them.
 */
function docsBlock(): SnippetRendered[] {
  const received: SnippetRendered[] = [];

  channel.on(SNIPPET_RENDERED, (payload: SnippetRendered) => received.push(payload));

  return received;
}

/** The snippets the decorator emitted itself on Storybook 11, which it marks `previewOnly`. */
const ownEmits = () => channel.payloads.filter((payload) => payload.previewOnly);

// Like Storybook's, it reaches the channel a microtask after it's called, once
// any `docs.source.transform` has run.
const emitTransformCode = vi.fn(
  async (code: string, context: { id: string; unmappedArgs?: Record<string, unknown> }) => {
    await Promise.resolve();
    channel.emit({ id: context.id, args: context.unmappedArgs, source: code });
  }
);
const getService = vi.fn();
const effectCleanups: Array<() => void> = [];

// `useEffect` runs the callback immediately here — the decorator's emission is
// what we're asserting on, not Storybook's effect scheduling. Its cleanup runs
// after each test, as the story's next render would run it.
vi.mock('storybook/internal/preview-api', () => ({
  addons: { getChannel: () => channel },
  emitTransformCode: (...args: [string, { id: string }]) => emitTransformCode(...args),
  getService: (...args: unknown[]) => getService(...args),
  useEffect: (fn: () => (() => void) | void) => {
    const cleanup = fn();

    if (cleanup) {
      effectCleanups.push(cleanup);
    }
  }
}));

const { sourceDecorator } = await import('./sourceDecorator.ts');
const { generateAstroSource, generateAstroTemplate } = await import('./generateAstroSource.ts');

/** A stand-in for the client stub `vitePluginAstroComponentMarker` produces. */
function astroStub(moduleId: string, displayName?: string) {
  const stub = () => {};

  Object.assign(stub, {
    isAstroComponentFactory: true,
    moduleId,
    ...(displayName ? { __docgenInfo: { displayName } } : {})
  });

  return stub;
}

/** A story's context. Its `initialArgs` and `unmappedArgs` are its `args` unless the test sets them. */
function context(overrides: Record<string, unknown> = {}) {
  const args = overrides.args ?? { title: 'Hello' };

  return {
    component: astroStub('/src/components/Card.astro', 'Card'),
    id: 'astro-card--default',
    title: 'Astro/Card',
    args,
    initialArgs: args,
    unmappedArgs: args,
    ...overrides,
    parameters: {
      __isArgsStory: true,
      renderer: 'astro',
      fileName: '/src/components/Card.stories.jsx',
      ...(overrides.parameters as Record<string, unknown> | undefined)
    }
  } as never;
}

const storyFn = () => 'story-result';

beforeEach(() => {
  emitTransformCode.mockClear();
  channel.payloads = [];
});
afterEach(() => {
  effectCleanups.splice(0).forEach((cleanup) => cleanup());
});

describe('emitting Astro source', () => {
  test('emits component usage for an Astro args story', () => {
    sourceDecorator(storyFn, context());

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
    expect(emitTransformCode.mock.calls[0][0]).toBe(
      ["---", "import Card from './Card.astro';", '---', '<Card title="Hello" />'].join('\n')
    );
  });

  test('returns the story untouched', () => {
    expect(sourceDecorator(storyFn, context())).toBe('story-result');
  });

  test('prefers the docgen displayName over the filename', () => {
    sourceDecorator(
      storyFn,
      context({ component: astroStub('/src/components/Card.astro', 'HeroHijri') })
    );

    expect(emitTransformCode.mock.calls[0][0]).toContain('<HeroHijri title="Hello" />');
  });
});

describe('the objectProps parameter', () => {
  test('writes object props inline when set to inline (issue #190)', () => {
    sourceDecorator(
      storyFn,
      context({ args: { media: { src: '/a.png' } }, parameters: { docs: { source: { objectProps: 'inline' } } } })
    );

    expect(emitTransformCode.mock.calls[0][0]).toContain('media={{');
    expect(emitTransformCode.mock.calls[0][0]).not.toContain('const media');
  });

  test('keeps them in the frontmatter by default', () => {
    sourceDecorator(storyFn, context({ args: { media: { src: '/a.png' } } }));

    expect(emitTransformCode.mock.calls[0][0]).toContain('const media = {');
  });
});

describe('args the snippet cannot print (issue #273)', () => {
  test('an arg that throws while being read skips the snippet without breaking the story', () => {
    const args = {
      get broken() {
        throw new Error('getter failed');
      }
    };

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      expect(sourceDecorator(storyFn, context({ args }))).toBe('story-result');
      expect(emitTransformCode).not.toHaveBeenCalled();
      // The getter's own error, not a wrapper around it.
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Show code skipped'),
        expect.objectContaining({ message: 'getter failed' })
      );
    } finally {
      warn.mockRestore();
    }
  });

  test('a Symbol or circular arg is left out and the rest still emits', () => {
    const loop: Record<string, unknown> = {};

    loop.self = loop;
    sourceDecorator(storyFn, context({ args: { title: 'Hello', tag: Symbol('t'), loop } }));

    expect(emitTransformCode.mock.calls[0][0]).toContain('<Card title="Hello" />');
  });
});

describe('skipping', () => {
  test('a story with docs.source.code set — the documented workaround wins', () => {
    sourceDecorator(storyFn, context({ parameters: { docs: { source: { code: 'custom' } } } }));

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('a custom-render story, which has no args to describe', () => {
    sourceDecorator(storyFn, context({ parameters: { __isArgsStory: false } }));

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('a framework-delegated story', () => {
    sourceDecorator(storyFn, context({ parameters: { renderer: 'react' } }));

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('a story whose component is not an Astro stub', () => {
    sourceDecorator(storyFn, context({ component: () => {} }));

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('docs.source.type CODE', () => {
    sourceDecorator(storyFn, context({ parameters: { docs: { source: { type: 'code' } } } }));

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('an empty docs.source.code is left to Storybook too, as any other code is', () => {
    sourceDecorator(storyFn, context({ parameters: { docs: { source: { code: '' } } } }));

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('but DYNAMIC forces emission even for a non-args story', () => {
    sourceDecorator(
      storyFn,
      context({ parameters: { __isArgsStory: false, docs: { source: { type: 'dynamic' } } } })
    );

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
  });
});

describe('the renderer default does not suppress emission', () => {
  // `parameters.renderer` is 'astro' for every story and is never unset, so a
  // naive "skip when renderer is set" check would emit nothing at all.
  test('the default astro renderer still emits', () => {
    sourceDecorator(storyFn, context({ parameters: { renderer: 'astro' } }));

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
  });
});

/** Storybook 11's story docs service, holding these story docs for the Card stories. */
function storyDocsService(stories: Record<string, { snippet?: string; template?: unknown }>) {
  const storyDocs = {
    get: vi.fn(() => undefined),
    loaded: vi.fn(async ({ id }: { id: string }) =>
      id === 'astro-card' ? { id, stories } : undefined
    )
  };

  getService.mockReturnValue({ queries: { storyDocs } });

  return storyDocs;
}

/** The snippet the story docs provider writes for the Card stories file, from the args in it. */
function providerSnippet(args: Record<string, unknown>, objectProps?: 'inline') {
  return generateAstroSource('Card', args, { importPath: './Card.astro', initialArgs: args, objectProps });
}

/** The story docs the provider writes for a Card story on Storybook 11: its snippet and template. */
function providerStoryDoc(args: Record<string, unknown>) {
  return {
    snippet: providerSnippet(args),
    template: generateAstroTemplate('Card', args, { importPath: './Card.astro', initialArgs: args })
  };
}

/** A story context as Storybook 11 with the Docgen Server on passes it: reading `argTypes` throws. */
function withHiddenArgTypes(storyContext: object) {
  return Object.defineProperty(storyContext, 'argTypes', {
    get() {
      throw new Error('`argTypes` is no longer part of the story context');
    }
  }) as never;
}

/** Lets the decorator's wait for the story docs run out. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('on Storybook 11 with live snippets on (issue #444)', () => {
  beforeEach(() => {
    vi.stubGlobal('FEATURES', { docgenServer: true, experimentalLiveServerSnippets: true });
    getService.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('a story whose provider snippet is the one it shows as written is left to Storybook', async () => {
    storyDocsService({ 'astro-card--default': providerStoryDoc({ title: 'Hello' }) });

    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(getService).toHaveBeenCalled());
    await settle();

    expect(ownEmits()).toHaveLength(0);
  });

  test('after a control changes an arg, Storybook fills that snippet in, so nothing is emitted', async () => {
    storyDocsService({ 'astro-card--default': providerStoryDoc({ title: 'Hello' }) });

    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));
    await settle();

    expect(ownEmits()).toHaveLength(0);
  });

  test('a story Storybook has no snippet for, such as one with fixture args, keeps this one', async () => {
    const storyDocs = storyDocsService({ 'astro-card--default': { snippet: undefined } });

    sourceDecorator(storyFn, context());

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(storyDocs.loaded).toHaveBeenCalledWith({ id: 'astro-card', scope: 'all' });
    expect(ownEmits()[0].source).toContain('<Card title="Hello" />');
  });

  test('objectProps inline set in preview.js, which the provider never reads, keeps this snippet', async () => {
    const args = { media: { src: '/a.png' } };

    storyDocsService({ 'astro-card--default': providerStoryDoc(args) });
    sourceDecorator(storyFn, context({ args, parameters: { docs: { source: { objectProps: 'inline' } } } }));

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(ownEmits()[0].source).toBe(providerSnippet(args, 'inline'));
  });

  test('args set in preview.js, which the provider never reads, keep this snippet', async () => {
    const args = { title: 'Hello', variant: 'outline' };

    storyDocsService({ 'astro-card--default': providerStoryDoc({ title: 'Hello' }) });
    sourceDecorator(storyFn, context({ args }));

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(ownEmits()[0].source).toContain('<Card title="Hello" variant="outline" />');
  });

  test.each([
    ['the story sets the mapped arg to a key', { icon: 'Arrow' }, { icon: 'Arrow' }],
    ['a control picks a key for a mapped arg the story leaves out', {}, { icon: 'Arrow' }]
  ])(
    'an argTypes mapping keeps this snippet, which prints the value the canvas renders: %s',
    async (_, initialArgs, unmappedArgs) => {
      const args = { icon: { name: 'arrow' } };

      storyDocsService({ 'astro-card--default': providerStoryDoc(initialArgs) });
      sourceDecorator(storyFn, withHiddenArgTypes(context({ args, unmappedArgs, initialArgs })));

      await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
      expect(ownEmits()[0].source).toBe(
        generateAstroSource('Card', args, { importPath: './Card.astro', initialArgs })
      );
    }
  );

  test('a mapped arg set to a value that is no key is left to Storybook, which prints the same value', async () => {
    const args = { icon: 'none', title: 'Hello' };

    storyDocsService({ 'astro-card--default': providerStoryDoc(args) });
    sourceDecorator(storyFn, withHiddenArgTypes(context({ args })));
    await settle();

    expect(ownEmits()).toHaveLength(0);
  });

  test('a story whose story docs have its snippet but no template keeps this snippet', async () => {
    storyDocsService({ 'astro-card--default': { snippet: providerSnippet({ title: 'Hello' }) } });
    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(ownEmits()[0].source).toContain('<Card title="Bye" />');
  });

  test("a snippet Storybook emits for the story after this one's is followed by this one again", async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    await settle();

    // Storybook's story docs addon emitting late, for this story and another
    channel.emit({ id: 'astro-card--default', args: { title: 'Hello' }, source: 'storybook' });
    channel.emit({ id: 'astro-card--other', args: { title: 'Hello' }, source: 'storybook' });
    await settle();

    expect(ownEmits()).toHaveLength(2);
    expect(ownEmits()[1].source).toContain('<Card title="Hello" />');
    expect(channel.payloads.filter(({ id }) => id === 'astro-card--default').at(-1)?.source).toBe(
      ownEmits()[1].source
    );
  });

  test('it marks its emits previewOnly, so the Code panel shows them over the live snippet', async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(ownEmits()[0]).toEqual({
      id: 'astro-card--default',
      args: { title: 'Hello' },
      source: expect.stringContaining('<Card title="Hello" />'),
      previewOnly: true
    });
  });

  test('a docs.source.transform runs on the snippet before it is emitted', async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(
      storyFn,
      context({ parameters: { docs: { source: { transform: async (code: string) => `// formatted\n${code}` } } } })
    );

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(ownEmits()[0].source).toMatch(/^\/\/ formatted\n---/);
  });

  test("a snippet whose async transform settles after the story's next render is dropped", async () => {
    // A formatter still running on the snippet for the cleared title when a
    // Reset re-renders the story as written, which Storybook's snippet covers.
    const pending: Array<() => void> = [];
    const transform = (code: string) => new Promise<string>((resolve) => pending.push(() => resolve(code)));
    const parameters = { docs: { source: { transform } } };

    storyDocsService({ 'astro-card--default': providerStoryDoc({ title: 'Hello' }) });
    sourceDecorator(storyFn, context({ args: { title: 'Hello' }, initialArgs: { title: 'Hello' }, parameters, unmappedArgs: { title: 'Bye' } }));
    await vi.waitFor(() => expect(pending).toHaveLength(1));

    effectCleanups.splice(0).forEach((cleanup) => cleanup());
    sourceDecorator(storyFn, context({ parameters }));
    await settle();
    pending.forEach((finish) => finish());
    await settle();

    expect(ownEmits()).toHaveLength(0);
  });

  test("a snippet whose async transform settles after Storybook emitted for the story's next args is dropped", async () => {
    // Clearing an arg, then Reset: Storybook emits the snippet for the story as
    // written before the reset render's decorator runs.
    const pending: Array<() => void> = [];
    const transform = (code: string) => new Promise<string>((resolve) => pending.push(() => resolve(code)));
    const parameters = { docs: { source: { transform } } };

    storyDocsService({ 'astro-card--default': providerStoryDoc({ title: 'Hello' }) });
    sourceDecorator(storyFn, context({ args: { title: 'Hello' }, initialArgs: { title: 'Hello' }, parameters, unmappedArgs: { title: 'Bye' } }));
    await vi.waitFor(() => expect(pending).toHaveLength(1));

    channel.emit({ id: 'astro-card--default', args: { title: 'Hello' }, source: 'storybook' });
    pending.forEach((finish) => finish());
    await settle();

    expect(ownEmits()).toHaveLength(0);
    expect(channel.sources.at(-1)).toBe('storybook');
  });

  test('an argTypes if or mapping arg the template cannot follow keeps this snippet', async () => {
    // `label` has `if: { arg: 'showLabel' }`, so `args` and `unmappedArgs` match.
    const initialArgs = { label: 'Hi', showLabel: true };
    const args = { label: 'Bye', showLabel: true };

    storyDocsService({
      'astro-card--default': {
        snippet: providerSnippet(initialArgs),
        template: generateAstroTemplate('Card', initialArgs, {
          importPath: './Card.astro',
          initialArgs,
          unfollowableArgs: ['label', 'showLabel']
        })
      }
    });
    sourceDecorator(storyFn, context({ args, initialArgs }));

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(ownEmits()[0].source).toContain('label="Bye"');
  });

  test('a story no provider gave story docs loads them once, not on every Controls change', async () => {
    const storyDocs = storyDocsService({});

    storyDocs.loaded.mockResolvedValue(undefined as never);

    const story = context();

    sourceDecorator(storyFn, story);
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    effectCleanups.splice(0).forEach((cleanup) => cleanup());
    sourceDecorator(storyFn, story);
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(2));

    expect(storyDocs.loaded).toHaveBeenCalledTimes(1);
  });

  test('a story docs load that failed is tried again on the next render', async () => {
    const storyDocs = storyDocsService({});

    storyDocs.loaded.mockRejectedValueOnce(new Error('offline'));

    const story = context();

    sourceDecorator(storyFn, story);
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    effectCleanups.splice(0).forEach((cleanup) => cleanup());
    sourceDecorator(storyFn, story);
    await vi.waitFor(() => expect(storyDocs.loaded).toHaveBeenCalledTimes(2));
  });

  test("a built Storybook's missing story docs file is requested once, not on every Controls change", async () => {
    const storyDocs = storyDocsService({});

    // What Storybook 11's static loader throws for a 404.
    storyDocs.loaded.mockRejectedValueOnce(
      Object.assign(new Error('Failed to load open-service static snapshot'), { data: { status: 404 } })
    );

    const story = context();

    sourceDecorator(storyFn, story);
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    effectCleanups.splice(0).forEach((cleanup) => cleanup());
    sourceDecorator(storyFn, story);
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(2));

    expect(storyDocs.loaded).toHaveBeenCalledTimes(1);
  });

  test('a portable story (addon-vitest) emits nothing and asks for no story docs', async () => {
    sourceDecorator(storyFn, context({ parameters: { __isPortableStory: true } }));
    await settle();

    expect(ownEmits()).toHaveLength(0);
    expect(getService).not.toHaveBeenCalled();
  });

  test('a Storybook snippet for newer args is left alone until the next render', async () => {
    // Clear the slots, then Reset controls: Storybook emits the story's own
    // snippet for the reset args before the next render replaces the kept one.
    const initialArgs = { title: 'Hi', slots: { default: '<p>Body</p>' } };
    const cleared = { title: 'Hi' };

    storyDocsService({ 'astro-card--default': providerStoryDoc(initialArgs) });
    sourceDecorator(storyFn, context({ args: cleared, initialArgs }));
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    await settle();

    const storybooks = providerSnippet(initialArgs);

    channel.emit({ id: 'astro-card--default', args: initialArgs, source: storybooks });
    await settle();
    effectCleanups.splice(0).forEach((cleanup) => cleanup());
    sourceDecorator(storyFn, context({ args: initialArgs, initialArgs }));
    await settle();

    expect(ownEmits()).toHaveLength(1);
    expect(channel.sources.at(-1)).toBe(storybooks);
  });

  test('a story rendered twice on a Docs page follows a Storybook snippet with one more of its own', async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());
    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(2));
    await settle();

    channel.emit({ id: 'astro-card--default', args: { title: 'Hello' } });
    await settle();

    // The two renders' own emits don't set each other off.
    expect(ownEmits()).toHaveLength(3);
  });

  test("after the story's next render, its old snippet isn't emitted again", async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    await settle();

    effectCleanups.splice(0).forEach((cleanup) => cleanup());
    channel.emit({ id: 'astro-card--default', args: { title: 'Hello' } });
    await settle();

    expect(ownEmits()).toHaveLength(1);
  });

  test("a rerender with the same args that emits nothing leaves Storybook's snippet last", async () => {
    // A global that hides an arg through `if: { global }` rerenders the story
    // with the same args, and Storybook emits for that render before its
    // decorator runs and stays quiet.
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    await settle();

    startRender();
    channel.emit({ id: 'astro-card--default', args: { title: 'Hello' }, source: 'storybook' });
    await settle();
    effectCleanups.splice(0).forEach((cleanup) => cleanup());

    expect(ownEmits()).toHaveLength(1);
    expect(channel.sources.at(-1)).toBe('storybook');
  });

  test('unsetting the slots arg emits the snippet without the old children, as a fresh one has none', async () => {
    const initialArgs = { title: 'Hi', slots: { default: '<p>Body</p>' } };
    const args = { title: 'Hi' };

    storyDocsService({ 'astro-card--default': providerStoryDoc(initialArgs) });
    sourceDecorator(storyFn, context({ args, initialArgs }));

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
    expect(ownEmits()[0].source).toBe(
      generateAstroSource('Card', args, { importPath: './Card.astro', initialArgs })
    );
    expect(ownEmits()[0].source).toContain('<Card title="Hi" />');
  });

  test('story docs already loaded are read without loading them again', async () => {
    const storyDocs = storyDocsService({});

    storyDocs.get.mockReturnValue({
      id: 'astro-card',
      stories: { 'astro-card--default': providerStoryDoc({ title: 'Hello' }) }
    } as never);

    sourceDecorator(storyFn, context());
    await settle();

    expect(storyDocs.loaded).not.toHaveBeenCalled();
    expect(ownEmits()).toHaveLength(0);
  });

  test('without the story docs service, the snippet is emitted as before', async () => {
    getService.mockImplementation(() => {
      throw new Error('not registered');
    });

    sourceDecorator(storyFn, context());

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
  });

  test('when loading the story docs fails, the snippet is emitted as before', async () => {
    storyDocsService({}).loaded.mockRejectedValue(new Error('offline'));

    sourceDecorator(storyFn, context());

    await vi.waitFor(() => expect(ownEmits()).toHaveLength(1));
  });
});

describe('on Storybook 10 with the Docgen Server on', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('a docs.source.transform that throws is logged, not left as an unhandled rejection', async () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });
    emitTransformCode.mockRejectedValueOnce(new Error('formatter failed'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      sourceDecorator(storyFn, context());
      await settle();

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('docs.source.transform failed'),
        expect.objectContaining({ message: 'formatter failed' })
      );
    } finally {
      warn.mockRestore();
    }
  });

  test('the snippet is emitted right away from the current args, without asking for story docs', () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });
    getService.mockReset();

    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
    expect(emitTransformCode.mock.calls[0]).toHaveLength(2);
    expect(emitTransformCode.mock.calls[0][0]).toContain('<Card title="Bye" />');
    expect(getService).not.toHaveBeenCalled();
  });
});

describe('on Storybook 11 with live snippets off', () => {
  beforeEach(() => {
    vi.stubGlobal('FEATURES', { docgenServer: true, experimentalLiveServerSnippets: false });
    getService.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('the snippet is emitted without asking Storybook', () => {
    sourceDecorator(storyFn, context());

    expect(ownEmits()).toHaveLength(1);
    expect(getService).not.toHaveBeenCalled();
  });

  test("Storybook's snippet for the story as written, landing last on a cold first render, is followed by this one", async () => {
    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));
    await settle();

    channel.emit({ id: 'astro-card--default', args: { title: 'Bye' }, source: providerSnippet({ title: 'Hello' }) });
    await settle();

    expect(ownEmits()).toHaveLength(2);
    expect(channel.sources.at(-1)).toContain('<Card title="Bye" />');
  });

  test('a Docs block that started listening after the decorator also ends on its snippet', async () => {
    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));
    await settle();

    // A Docs page opened after the story rendered in the canvas.
    const received = docsBlock();

    channel.emit({ id: 'astro-card--default', args: { title: 'Bye' }, source: providerSnippet({ title: 'Hello' }) });
    await settle();

    expect(received.at(-1)?.source).toContain('<Card title="Bye" />');
  });

  test("a Storybook snippet that arrives while the decorator's own is on its way still ends with the decorator's", async () => {
    const transform = async (code: string) => {
      await settle();

      return code;
    };

    sourceDecorator(storyFn, context({ parameters: { docs: { source: { transform } } } }));

    // The decorator's emit is still in its transform.
    expect(channel.sources).toEqual([]);
    channel.emit({ id: 'astro-card--default', args: { title: 'Hello' }, source: 'storybook' });
    await vi.waitFor(() => expect(ownEmits()).toHaveLength(2));

    expect(channel.sources[0]).toBe('storybook');
    expect(channel.sources.at(-1)).toContain('<Card title="Hello" />');
  });
});

// Storybook 11 parses stories files with OXC and sets `docs.source.originalSource`
// to the story as authored, where 10 reprinted it with Babel. The parameters
// here come from the installed Storybook's csf-tools, so CI checks them against
// 11 and, in the storybook-10 job, against 10 (issue #207).
const { versions } = await import('storybook/internal/common');
const isStorybook11 = Number.parseInt(versions.storybook, 10) >= 11;

describe('the parameters Storybook reads from the stories file (issue #207)', () => {
  const storiesFile = [
    "import Card from './Card.astro';",
    'export default { component: Card };',
    'export const Featured = {',
    '  args: { title: "Hello",   featured: true },',
    '};',
    "export const Custom = { render: () => 'custom' };"
  ].join('\n');

  async function storyParameters(name: string) {
    const csfTools = await import('storybook/internal/csf-tools');
    const csf = csfTools.loadCsf(storiesFile, { makeTitle: () => 'Astro/Card' }).parse();
    // What addon-docs stores as `originalSource`. Storybook 11 slices it from
    // the file's text; 10 reprints the node and takes no second argument.
    const extractSource = csfTools.extractSource as (node: unknown, code: string) => string;

    return {
      __isArgsStory: csf._stories[name].parameters?.__isArgsStory,
      docs: { source: { originalSource: extractSource(csf.getStoryExport(name), storiesFile) } }
    };
  }

  test('an args story still shows the Astro snippet, not the story as authored', async () => {
    const parameters = await storyParameters('Featured');

    sourceDecorator(
      storyFn,
      context({ args: { title: 'Hello', featured: true }, parameters })
    );

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
    expect(emitTransformCode.mock.calls[0][0]).toBe(
      ['---', "import Card from './Card.astro';", '---', '<Card featured title="Hello" />'].join('\n')
    );
  });

  test('a custom-render story emits nothing, so Show code falls back to originalSource', async () => {
    const parameters = await storyParameters('Custom');

    sourceDecorator(storyFn, context({ parameters }));

    expect(parameters.__isArgsStory).toBe(false);
    expect(parameters.docs.source.originalSource).toContain("render: () => 'custom'");
    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test.runIf(isStorybook11)('on Storybook 11, originalSource is the story exactly as written', async () => {
    const { docs } = await storyParameters('Featured');

    expect(docs.source.originalSource).toBe('{\n  args: { title: "Hello",   featured: true },\n}');
  });
});
