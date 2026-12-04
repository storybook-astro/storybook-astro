import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

type SnippetListener = (payload: { id: string }) => void;

/** The preview's channel: an emit reaches every listener, as Storybook's does. */
const channel = {
  listeners: [] as SnippetListener[],
  on(_event: string, listener: SnippetListener) {
    this.listeners.push(listener);
  },
  emit(payload: { id: string }) {
    this.listeners.forEach((listener) => listener(payload));
  }
};

// Like Storybook's, it reaches the channel a microtask after it's called.
const emitTransformCode = vi.fn(async (_code: string, context: { id: string }) => {
  channel.emit({ id: context.id });
});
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

/** A story's context. Its `initialArgs` are its `args` unless the test sets them. */
function context(overrides: Record<string, unknown> = {}) {
  const args = overrides.args ?? { title: 'Hello' };

  return {
    component: astroStub('/src/components/Card.astro', 'Card'),
    id: 'astro-card--default',
    title: 'Astro/Card',
    args,
    initialArgs: args,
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
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Show code skipped'),
        expect.any(Error)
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

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('after a control changes an arg, Storybook fills that snippet in, so nothing is emitted', async () => {
    storyDocsService({ 'astro-card--default': providerStoryDoc({ title: 'Hello' }) });

    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));
    await settle();

    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('a story Storybook has no snippet for, such as one with fixture args, keeps this one', async () => {
    const storyDocs = storyDocsService({ 'astro-card--default': { snippet: undefined } });

    sourceDecorator(storyFn, context());

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    expect(storyDocs.loaded).toHaveBeenCalledWith({ id: 'astro-card', scope: 'all' });
    expect(emitTransformCode.mock.calls[0][0]).toContain('<Card title="Hello" />');
  });

  test('objectProps inline set in preview.js, which the provider never reads, keeps this snippet', async () => {
    const args = { media: { src: '/a.png' } };

    storyDocsService({ 'astro-card--default': providerStoryDoc(args) });
    sourceDecorator(storyFn, context({ args, parameters: { docs: { source: { objectProps: 'inline' } } } }));

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    expect(emitTransformCode.mock.calls[0][0]).toBe(providerSnippet(args, 'inline'));
  });

  test('args set in preview.js, which the provider never reads, keep this snippet', async () => {
    const args = { title: 'Hello', variant: 'outline' };

    storyDocsService({ 'astro-card--default': providerStoryDoc({ title: 'Hello' }) });
    sourceDecorator(storyFn, context({ args }));

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    expect(emitTransformCode.mock.calls[0][0]).toContain('<Card title="Hello" variant="outline" />');
  });

  test.each([
    ['the story sets the mapped arg to a key', { icon: 'Arrow' }, { icon: { name: 'arrow' } }],
    ['the story leaves the mapped arg out', {}, { icon: { name: 'arrow' } }],
    ['the story sets the mapped arg to a value that is no key', { icon: 'none' }, { icon: 'none' }]
  ])(
    'an argTypes mapping keeps this snippet, which prints the value the canvas renders: %s',
    async (_, initialArgs, args) => {
      storyDocsService({ 'astro-card--default': providerStoryDoc(initialArgs) });
      sourceDecorator(
        storyFn,
        context({ args, initialArgs, argTypes: { icon: { mapping: { Arrow: { name: 'arrow' } } } } })
      );

      await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
      expect(emitTransformCode.mock.calls[0][0]).toBe(
        generateAstroSource('Card', args, { importPath: './Card.astro', initialArgs })
      );
    }
  );

  test('a story whose story docs have its snippet but no template keeps this snippet', async () => {
    storyDocsService({ 'astro-card--default': { snippet: providerSnippet({ title: 'Hello' }) } });
    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    expect(emitTransformCode.mock.calls[0][0]).toContain('<Card title="Bye" />');
  });

  test("a snippet Storybook emits for the story after this one's is followed by this one again", async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    await settle();

    // Storybook's story docs addon emitting late, for this story and another
    channel.emit({ id: 'astro-card--default' });
    channel.emit({ id: 'astro-card--other' });
    await settle();

    expect(emitTransformCode).toHaveBeenCalledTimes(2);
    expect(emitTransformCode.mock.calls[1][0]).toContain('<Card title="Hello" />');
  });

  test('a story rendered twice on a Docs page follows a Storybook snippet with one more of its own', async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());
    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(2));
    await settle();

    channel.emit({ id: 'astro-card--default' });
    await settle();

    // The two renders' own emits don't set each other off.
    expect(emitTransformCode).toHaveBeenCalledTimes(3);
  });

  test("after the story's next render, its old snippet isn't emitted again", async () => {
    storyDocsService({ 'astro-card--default': { snippet: undefined } });
    sourceDecorator(storyFn, context());
    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    await settle();

    effectCleanups.splice(0).forEach((cleanup) => cleanup());
    channel.emit({ id: 'astro-card--default' });
    await settle();

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
  });

  test("type 'dynamic' next to hand-written code keeps the generated snippet", async () => {
    const code = '<Card title="Written by hand" />';

    storyDocsService({ 'astro-card--default': { snippet: code } });
    sourceDecorator(storyFn, context({ parameters: { docs: { source: { type: 'dynamic', code } } } }));

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    expect(emitTransformCode.mock.calls[0][0]).toBe(providerSnippet({ title: 'Hello' }));
  });

  test('unsetting the slots arg emits the snippet without the old children, as a fresh one has none', async () => {
    const initialArgs = { title: 'Hi', slots: { default: '<p>Body</p>' } };
    const args = { title: 'Hi' };

    storyDocsService({ 'astro-card--default': providerStoryDoc(initialArgs) });
    sourceDecorator(storyFn, context({ args, initialArgs }));

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
    expect(emitTransformCode.mock.calls[0][0]).toBe(
      generateAstroSource('Card', args, { importPath: './Card.astro', initialArgs })
    );
    expect(emitTransformCode.mock.calls[0][0]).toContain('<Card title="Hi" />');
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
    expect(emitTransformCode).not.toHaveBeenCalled();
  });

  test('without the story docs service, the snippet is emitted as before', async () => {
    getService.mockImplementation(() => {
      throw new Error('not registered');
    });

    sourceDecorator(storyFn, context());

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
  });

  test('when loading the story docs fails, the snippet is emitted as before', async () => {
    storyDocsService({}).loaded.mockRejectedValue(new Error('offline'));

    sourceDecorator(storyFn, context());

    await vi.waitFor(() => expect(emitTransformCode).toHaveBeenCalledTimes(1));
  });
});

describe('on Storybook 10 with the Docgen Server on', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('the snippet is emitted right away from the current args, without asking for story docs', () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });
    getService.mockReset();

    sourceDecorator(storyFn, context({ args: { title: 'Bye' }, initialArgs: { title: 'Hello' } }));

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
    expect(emitTransformCode.mock.calls[0][0]).toContain('<Card title="Bye" />');
    expect(getService).not.toHaveBeenCalled();
  });
});

describe('with live snippets off', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('the snippet is emitted without asking Storybook', () => {
    vi.stubGlobal('FEATURES', { docgenServer: true, experimentalLiveServerSnippets: false });
    getService.mockReset();

    sourceDecorator(storyFn, context());

    expect(emitTransformCode).toHaveBeenCalledTimes(1);
    expect(getService).not.toHaveBeenCalled();
  });
});

// Storybook 11 parses stories files with OXC and sets `docs.source.originalSource`
// to the story as authored, where 10 reprinted it with Babel. The parameters
// here come from the installed Storybook's csf-tools, so the storybook-11 CI job
// checks them against 11 (issue #207).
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
