// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RenderContext } from 'storybook/internal/types';
import { Channel } from 'storybook/internal/channels';
import { addons } from 'storybook/internal/preview-api';
import { RENDER_INFO_EVENT, type AstroRenderer } from './types.ts';

const server = vi.hoisted(() => ({ render: vi.fn(), renderMode: 'dev' }));

type FrameworkRenderContext = {
  forceRemount: boolean;
  storyContext: {
    id: string;
    parameters: {
      story?: string;
      fail?: boolean;
      cleanupThrows?: boolean;
      waitFor?: Promise<void>;
      teardownWaitsFor?: Promise<void>;
    };
  };
};

// Stand-ins for the Storybook framework renderers a story delegates to, each
// unmounting the way the real one does. `unmounted` lists the stories whose
// effects cleaned up.
const frameworks = vi.hoisted(() => {
  const unmounted: string[] = [];

  // Like React: one root per canvas, replaced on a forced remount. Its
  // teardown unmounts whatever root the canvas has, and removing the root's
  // DOM throws once something else has cleared the canvas.
  const reactRoots = new Map<HTMLElement, { node: HTMLElement; story: string }>();

  function unmountReact(canvas: HTMLElement) {
    const root = reactRoots.get(canvas);

    if (!root) {
      return;
    }

    canvas.removeChild(root.node);
    reactRoots.delete(canvas);
    unmounted.push(root.story);
  }

  async function renderReact(ctx: FrameworkRenderContext, canvas: HTMLElement) {
    const { story = 'react', fail, cleanupThrows, waitFor, teardownWaitsFor } = ctx.storyContext.parameters;

    if (ctx.forceRemount) {
      unmountReact(canvas);
    }

    await waitFor;

    if (fail) {
      throw new Error('React render failed');
    }

    let root = reactRoots.get(canvas);

    if (!root) {
      root = { node: canvas.ownerDocument.createElement('div'), story };
      canvas.appendChild(root.node);
      reactRoots.set(canvas, root);
    }

    root.story = story;
    root.node.textContent = story;

    return async () => {
      // As when an effect cleanup throws: React rethrows from the unmount.
      if (cleanupThrows) {
        throw new Error('Effect cleanup failed');
      }

      unmountReact(canvas);
      // As @storybook/react's `act()` does, the teardown settles after the
      // root has unmounted.
      await teardownWaitsFor;
    };
  }

  // Like Solid: one root per story id, which is the canvas id on a Docs page.
  // It mounts a story id once and only disposes it in a teardown, or in a
  // forced remount through its own `mount`, which a delegated story never calls.
  const solidRoots = new Map<string, { node: HTMLElement; story: string }>();

  function renderSolid(ctx: FrameworkRenderContext, canvas: HTMLElement) {
    const { story = 'solid' } = ctx.storyContext.parameters;
    const storyId = canvas.id && canvas.id !== 'storybook-root' ? canvas.id : ctx.storyContext.id;

    if (!solidRoots.has(storyId)) {
      const node = canvas.ownerDocument.createElement('div');

      node.textContent = story;
      canvas.appendChild(node);
      solidRoots.set(storyId, { node, story });
    }

    return () => {
      const root = solidRoots.get(storyId);

      root?.node.remove();
      solidRoots.delete(storyId);

      if (root) {
        unmounted.push(root.story);
      }
    };
  }

  return {
    unmounted,
    react: { renderToCanvas: renderReact },
    solid: { renderToCanvas: renderSolid },
    reset() {
      unmounted.length = 0;
      reactRoots.clear();
      solidRoots.clear();
    }
  };
});

vi.mock('astro:scripts/page.js', () => ({}));
vi.mock('virtual:storybook-astro-renderer', () => ({
  init: undefined,
  applyStyles: undefined,
  render: server.render,
  get renderMode() {
    return server.renderMode;
  }
}));
vi.mock('virtual:storybook-renderer-fallback', () => ({
  react: frameworks.react,
  solid: frameworks.solid
}));

const { renderToCanvas } = await import('./render.tsx');

function astroComponent() {
  return Object.assign(() => {}, { isAstroComponentFactory: true, moduleId: '/src/Card.astro' });
}

function storyContext(
  storyFn: () => unknown,
  parameters: Record<string, unknown> = {},
  // Storybook passes every render a live signal.
  abortSignal: AbortSignal = new AbortController().signal
) {
  return {
    storyFn,
    kind: 'Card',
    name: 'Default',
    showMain: vi.fn(),
    showError: vi.fn(),
    forceRemount: false,
    storyContext: { id: 'card--default', title: 'Card', name: 'Default', args: {}, parameters, abortSignal }
  } as unknown as RenderContext<AstroRenderer>;
}

const renderAstro = (canvas: HTMLElement) => {
  const component = astroComponent();

  return renderToCanvas(storyContext(() => component), canvas);
};

/**
 * Renders a story that delegates to a framework. `forceRemount` is what
 * Storybook passes the first render of a story, as when a Docs story block
 * renders a story again, and a remount.
 */
function renderFrameworkStory(
  canvas: HTMLElement,
  renderer: 'react' | 'solid',
  story: string,
  {
    forceRemount = false,
    fail = false,
    cleanupThrows = false,
    waitFor,
    teardownWaitsFor
  }: {
    forceRemount?: boolean;
    fail?: boolean;
    cleanupThrows?: boolean;
    waitFor?: Promise<void>;
    teardownWaitsFor?: Promise<void>;
  } = {}
) {
  const context = storyContext(() => null, { renderer, story, fail, cleanupThrows, waitFor, teardownWaitsFor });

  return renderToCanvas({ ...context, forceRemount }, canvas);
}

/** A story's response: one stylesheet per class name, and markup naming the last one. */
function storyResponse(classNames: string | string[]) {
  const names = typeof classNames === 'string' ? [classNames] : classNames;

  return { html: `<div>${names[names.length - 1]}</div>`, styles: names.map((name) => ({ css: `.${name} {}` })) };
}

/** Has the next server render answer with this story's CSS and markup. */
function serverRespondsWith(classNames: string | string[]) {
  server.render.mockResolvedValueOnce(storyResponse(classNames));
}

/** Holds the next server render until the test answers or fails it. */
function serverWaits() {
  let respond!: (classNames: string | string[]) => void;
  let fail!: (error?: Error) => void;

  server.render.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      respond = (classNames) => resolve(storyResponse(classNames));
      fail = (error = new Error('Render failed')) => reject(error);
    })
  );

  return { respond, fail };
}

const headCss = () =>
  Array.from(document.head.querySelectorAll('style[data-storybook-astro-styles]')).map(
    (style) => style.textContent
  );

let canvas: HTMLElement;

beforeEach(() => {
  server.render.mockReset();
  frameworks.reset();
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="storybook-root"></div>';
  canvas = document.getElementById('storybook-root')!;
});

describe('rendering an Astro story', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test('sends a slot edited in Controls as slot content, not a prop (issue #203)', async () => {
    serverRespondsWith('first');
    const component = astroComponent();
    const context = storyContext(() => component);

    Object.assign(context.storyContext.args, {
      title: 'Hello',
      slots: { default: 'Old' },
      'slot-default': 'Edited'
    });

    await renderToCanvas(context, canvas);

    expect(server.render).toHaveBeenCalledWith(
      expect.objectContaining({ args: { title: 'Hello' }, slots: { default: 'Edited' } }),
      expect.anything()
    );
  });

  test('drops a rerender whose canvas was removed while it waited, and the teardown still clears the story it shows (issue #288)', async () => {
    vi.useFakeTimers();
    serverRespondsWith('first');
    await renderAstro(canvas);

    const lateRender = serverWaits();
    const rendering = renderAstro(canvas);

    await vi.advanceTimersByTimeAsync(250);
    canvas.remove();
    lateRender.respond('second');
    const teardown = await rendering;

    expect(canvas.innerHTML).toBe('<div>first</div>');
    expect(headCss()).toEqual(['.first {}']);
    expect(canvas.querySelector('[data-storybook-astro-loading]')).toBeNull();
    expect(canvas.style.position).toBe('');

    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
  });

  test('renders a story whose canvas was removed and put back while it waited', async () => {
    const lateRender = serverWaits();
    const rendering = renderAstro(canvas);

    canvas.remove();
    document.body.append(canvas);
    lateRender.respond('second');
    await rendering;

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(headCss()).toEqual(['.second {}']);
  });

  test('lets a live story remove CSS it shares with a story whose canvas was removed while it waited (issue #288)', async () => {
    const removedCanvas = document.createElement('div');

    document.body.append(removedCanvas);
    const lateRender = serverWaits();
    const rendering = renderAstro(removedCanvas);

    removedCanvas.remove();
    lateRender.respond(['shared', 'removed']);
    await rendering;

    serverRespondsWith(['shared', 'live']);
    const teardown = await renderAstro(canvas);

    await teardown?.();

    expect(headCss()).toEqual([]);
  });

  test('renders into a canvas that was never in the document', async () => {
    const detachedCanvas = document.createElement('div');

    serverRespondsWith('first');
    const teardown = await renderAstro(detachedCanvas);

    expect(detachedCanvas.innerHTML).toBe('<div>first</div>');

    await teardown?.();
  });

  test('moves stylesheet links to the head, but leaves one inside a noscript in the story', async () => {
    const noscript = '<noscript><link rel="stylesheet" href="./no-js.css"></noscript>';

    server.render.mockResolvedValueOnce({
      html: `<link rel="stylesheet" href="./card.css">${noscript}<div>card</div>`,
      styles: []
    });
    await renderAstro(canvas);

    const headLinks = Array.from(document.head.querySelectorAll('link[rel="stylesheet"]'));

    expect(headLinks.map((link) => link.getAttribute('href'))).toEqual(['./card.css']);
    expect(canvas.innerHTML).toBe(`${noscript}<div>card</div>`);
  });
});

describe('the teardown renderToCanvas returns for an Astro story', () => {
  test('clears the story markup and its CSS', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
  });

  test('leaves a newer story alone when it runs late, as a Docs story block runs it', async () => {
    serverRespondsWith('first');
    const lateTeardown = await renderAstro(canvas);

    serverRespondsWith('second');
    await renderAstro(canvas);
    await lateTeardown?.();

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(headCss()).toEqual(['.second {}']);
  });

  test('still clears the last story when a rerender throws before reaching the server', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    const failingStory = storyContext(() => {
      throw new Error('Decorator failed');
    });

    await expect(renderToCanvas(failingStory, canvas)).rejects.toThrow('Decorator failed');
    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
  });

  test('still clears the last story when the server render fails', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    server.render.mockRejectedValueOnce(new Error('Render failed'));
    await expect(renderAstro(canvas)).rejects.toThrow('Render failed');

    expect(canvas.innerHTML).toBe('<div>first</div>');

    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
  });

  test('leaves no CSS behind when it runs late and the newer render then fails', async () => {
    serverRespondsWith('first');
    const lateTeardown = await renderAstro(canvas);

    const secondRender = serverWaits();
    const rendering = renderAstro(canvas);

    await lateTeardown?.();
    secondRender.fail();
    await expect(rendering).rejects.toThrow('Render failed');

    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
  });

  test('belongs to the newer story when a slow response arrives after it', async () => {
    const slowRender = serverWaits();
    const slowRendering = renderAstro(canvas);

    serverRespondsWith('second');
    const teardown = await renderAstro(canvas);

    slowRender.respond('first');
    await slowRendering;

    expect(canvas.innerHTML).toBe('<div>second</div>');

    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
  });

  test('keeps a newer story, without the error, when an older render fails after it', async () => {
    const slowRender = serverWaits();
    const slowRendering = renderAstro(canvas);

    serverRespondsWith('second');
    await renderAstro(canvas);

    slowRender.fail();
    await slowRendering;

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(headCss()).toEqual(['.second {}']);
  });

  test('keeps an earlier render\'s response when a rerender\'s story function throws', async () => {
    const slowRender = serverWaits();
    const slowRendering = renderAstro(canvas);
    const failingStory = storyContext(() => {
      throw new Error('Decorator failed');
    });

    await expect(renderToCanvas(failingStory, canvas)).rejects.toThrow('Decorator failed');
    slowRender.respond('first');
    await slowRendering;

    expect(canvas.innerHTML).toBe('<div>first</div>');
  });

  test('leaves a framework story alone when the Astro response arrives after it', async () => {
    const slowRender = serverWaits();
    const slowRendering = renderAstro(canvas);

    await renderToCanvas(storyContext(() => null, { renderer: 'react' }), canvas);
    slowRender.respond('first');
    const teardown = await slowRendering;

    await teardown?.();

    expect(canvas.innerHTML).toBe('<div>react</div>');
    expect(headCss()).toEqual([]);
  });

  test('leaves a framework story alone when it runs late', async () => {
    serverRespondsWith('first');
    const lateTeardown = await renderAstro(canvas);

    await renderToCanvas(storyContext(() => null, { renderer: 'react' }), canvas);
    await lateTeardown?.();

    expect(canvas.innerHTML).toBe('<div>react</div>');
    expect(headCss()).toEqual([]);
  });
});

describe('the teardown renderToCanvas returns for a framework story (issue #238)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('unmounts the story, so its effects clean up when Storybook removes it', async () => {
    const teardown = await renderFrameworkStory(canvas, 'react', 'first', { forceRemount: true });

    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(frameworks.unmounted).toEqual(['first']);
  });

  test('leaves a newer story alone when it runs late, as a Docs story block runs it', async () => {
    const lateTeardown = await renderFrameworkStory(canvas, 'react', 'first', { forceRemount: true });
    const teardown = await renderFrameworkStory(canvas, 'react', 'second', { forceRemount: true });

    await lateTeardown?.();

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(frameworks.unmounted).toEqual(['first']);

    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(frameworks.unmounted).toEqual(['first', 'second']);
  });

  test('still unmounts the last story when a rerender throws', async () => {
    const teardown = await renderFrameworkStory(canvas, 'react', 'first', { forceRemount: true });

    await expect(renderFrameworkStory(canvas, 'react', 'second', { fail: true })).rejects.toThrow(
      'React render failed'
    );
    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(frameworks.unmounted).toEqual(['first']);
  });

  test('a render that finishes after a newer one leaves the unmounting to the newer render\'s teardown', async () => {
    let finishSlowRender!: () => void;
    const slowRendering = renderFrameworkStory(canvas, 'react', 'first', {
      forceRemount: true,
      waitFor: new Promise((resolve) => (finishSlowRender = resolve))
    });
    const teardown = await renderFrameworkStory(canvas, 'react', 'second', { forceRemount: true });

    finishSlowRender();
    const slowTeardown = await slowRendering;

    // The framework may still write into its root late, which the renderer
    // can't stop, but the stale render gets no teardown that could unmount
    // the newer story.
    expect(slowTeardown).toBeUndefined();
    expect(frameworks.unmounted).toEqual([]);
    expect(canvas.childElementCount).toBe(1);

    await teardown?.();

    expect(frameworks.unmounted).toHaveLength(1);
    expect(canvas.innerHTML).toBe('');
  });

  test('unmounts the story before an Astro story replaces it in a Docs block, so its late teardown doesn\'t throw', async () => {
    const lateTeardown = await renderFrameworkStory(canvas, 'react', 'first', { forceRemount: true });

    serverRespondsWith('second');
    await renderAstro(canvas);
    await lateTeardown?.();

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(frameworks.unmounted).toEqual(['first']);
  });

  test('unmounts the story before another framework\'s story replaces it', async () => {
    const lateTeardown = await renderFrameworkStory(canvas, 'react', 'first', { forceRemount: true });

    await renderFrameworkStory(canvas, 'solid', 'second', { forceRemount: true });
    await lateTeardown?.();

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(frameworks.unmounted).toEqual(['first']);
  });

  test('renders the next story when the previous story\'s cleanup throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderFrameworkStory(canvas, 'react', 'first', { forceRemount: true, cleanupThrows: true });

    serverRespondsWith('second');
    await renderAstro(canvas);

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Effect cleanup failed' }));
  });

  test('logs a cleanup that throws when Storybook runs the teardown, so the next story still renders', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const teardown = await renderFrameworkStory(canvas, 'react', 'first', {
      forceRemount: true,
      cleanupThrows: true
    });

    // Storybook awaits this without a catch before it renders the next story.
    await expect(teardown?.()).resolves.toBeUndefined();

    serverRespondsWith('second');
    await renderAstro(canvas);

    expect(canvas.innerHTML).toBe('<div>second</div>');
    expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Effect cleanup failed' }));
  });

  test('a render waiting on the old story\'s unmount stands down when a newer render takes the canvas', async () => {
    let finishUnmount!: () => void;

    await renderFrameworkStory(canvas, 'react', 'first', {
      forceRemount: true,
      teardownWaitsFor: new Promise((resolve) => (finishUnmount = resolve))
    });

    const solidRendering = renderFrameworkStory(canvas, 'solid', 'second', { forceRemount: true });

    serverRespondsWith('third');
    await renderAstro(canvas);

    finishUnmount();

    expect(await solidRendering).toBeUndefined();
    expect(canvas.innerHTML).toBe('<div>third</div>');
    expect(frameworks.unmounted).toEqual(['first']);
  });

  test('disposes a Solid story before a Docs story block renders its canvas again, so the new story shows', async () => {
    const docsCanvas = document.createElement('div');

    docsCanvas.id = 'story--counter--default-inner';
    document.body.append(docsCanvas);

    const lateTeardown = await renderFrameworkStory(docsCanvas, 'solid', 'first', { forceRemount: true });
    const teardown = await renderFrameworkStory(docsCanvas, 'solid', 'second', { forceRemount: true });

    await lateTeardown?.();

    expect(docsCanvas.innerHTML).toBe('<div>second</div>');
    expect(frameworks.unmounted).toEqual(['first']);

    await teardown?.();

    expect(docsCanvas.innerHTML).toBe('');
    expect(frameworks.unmounted).toEqual(['first', 'second']);
  });
});

describe('while an Astro story renders', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test('shows a loading indicator once the server takes over 200 ms, and replaces it with the story', async () => {
    vi.useFakeTimers();
    const slowRender = serverWaits();
    const rendering = renderAstro(canvas);

    await vi.advanceTimersByTimeAsync(250);

    expect(canvas.querySelector('[data-storybook-astro-loading]')).not.toBeNull();

    slowRender.respond('first');
    await rendering;

    expect(canvas.innerHTML).toBe('<div>first</div>');
  });

  test('shows the slow hint well before the render times out at 5 s', async () => {
    vi.useFakeTimers();
    const slowRender = serverWaits();
    const rendering = renderAstro(canvas);

    await vi.advanceTimersByTimeAsync(4900);

    const hint = Array.from(canvas.querySelectorAll('span')).find((span) =>
      span.textContent?.includes('Still working')
    );

    expect(hint?.hidden).toBe(false);

    slowRender.respond('first');
    await rendering;
  });

  test('overlays a story a slow Controls change rerenders, and puts the canvas back before the new markup goes in', async () => {
    serverRespondsWith('first');
    await renderAstro(canvas);

    vi.useFakeTimers();
    const slowRender = serverWaits();
    const rerendering = renderAstro(canvas);

    await vi.advanceTimersByTimeAsync(250);

    expect(canvas.querySelector('[data-storybook-astro-loading]')).not.toBeNull();
    expect(canvas.style.position).toBe('relative');

    let positionWhenMarkupWritten: string | undefined;
    const writeMarkup = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!;

    Object.defineProperty(canvas, 'innerHTML', {
      configurable: true,
      get: () => writeMarkup.get!.call(canvas),
      set: (html: string) => {
        positionWhenMarkupWritten = canvas.style.position;
        writeMarkup.set!.call(canvas, html);
      }
    });

    slowRender.respond('second');
    await rerendering;

    expect(positionWhenMarkupWritten).toBe('');
    expect(canvas.style.position).toBe('');
    expect(canvas.innerHTML).toBe('<div>second</div>');
  });

  test('keeps the held height when an older render finishes after a newer one started', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 900 });
    await teardown?.();

    const olderRender = serverWaits();
    const older = renderAstro(canvas);
    const newerRender = serverWaits();
    const newer = renderAstro(canvas);

    olderRender.respond('older');
    await older;

    expect(canvas.style.minHeight).toBe('900px');

    newerRender.respond('newer');
    await newer;

    expect(canvas.style.minHeight).toBe('');
    expect(canvas.innerHTML).toBe('<div>newer</div>');
  });

  test('keeps the newer render\'s indicator when an older render finishes late', async () => {
    vi.useFakeTimers();
    const olderRender = serverWaits();
    const older = renderAstro(canvas);
    const newerRender = serverWaits();
    const newer = renderAstro(canvas);

    await vi.advanceTimersByTimeAsync(250);
    olderRender.respond('older');
    await older;

    expect(canvas.querySelector('[data-storybook-astro-loading]')).not.toBeNull();

    newerRender.respond('newer');
    await newer;

    expect(canvas.querySelector('[data-storybook-astro-loading]')).toBeNull();
  });

  test('gives the height back when the next story function throws', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 900 });
    await teardown?.();

    expect(canvas.style.minHeight).toBe('900px');

    const brokenStory = storyContext(() => {
      throw new Error('Story failed');
    });

    await expect(renderToCanvas(brokenStory, canvas)).rejects.toThrow('Story failed');
    expect(canvas.style.minHeight).toBe('');
  });

  test('removes an earlier render\'s indicator when the next story function throws, so it doesn\'t cover the error', async () => {
    vi.useFakeTimers();
    const slowRender = serverWaits();
    const rendering = renderAstro(canvas);

    await vi.advanceTimersByTimeAsync(250);

    expect(canvas.querySelector('[data-storybook-astro-loading]')).not.toBeNull();

    const brokenStory = storyContext(() => {
      throw new Error('Story failed');
    });

    await expect(renderToCanvas(brokenStory, canvas)).rejects.toThrow('Story failed');
    expect(canvas.querySelector('[data-storybook-astro-loading]')).toBeNull();

    slowRender.respond('first');
    await rendering;
  });

  test('fails when the render module answers with nothing', async () => {
    server.render.mockResolvedValueOnce(undefined);

    await expect(renderAstro(canvas)).rejects.toThrow();
  });

  test('removes the indicator when the render fails', async () => {
    vi.useFakeTimers();
    const slowRender = serverWaits();
    const rendering = renderAstro(canvas);

    await vi.advanceTimersByTimeAsync(250);
    slowRender.fail();
    await expect(rendering).rejects.toThrow('Render failed');

    expect(canvas.querySelector('[data-storybook-astro-loading]')).toBeNull();
  });

  test('keeps the canvas height from a teardown until the next render writes', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 900 });
    await teardown?.();

    expect(canvas.style.minHeight).toBe('900px');

    serverRespondsWith('second');
    await renderAstro(canvas);

    expect(canvas.style.minHeight).toBe('');
  });

  test('gives the canvas its own height back before the next story runs its inline scripts', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 900 });
    await teardown?.();

    // A browser runs a classic inline script as it goes into the document.
    // happy-dom doesn't run scripts, so note the height at that moment.
    const heightWhenScriptsRan: string[] = [];
    const insertScript = Node.prototype.replaceChild;

    vi.spyOn(Node.prototype, 'replaceChild').mockImplementation(function (
      this: Node,
      newChild,
      oldChild
    ) {
      if (newChild instanceof HTMLScriptElement) {
        heightWhenScriptsRan.push(canvas.style.minHeight);
      }

      return insertScript.call(this, newChild, oldChild);
    });

    server.render.mockResolvedValueOnce({ html: '<div>second</div><script>measureLayout()</script>', styles: [] });
    await renderAstro(canvas);

    expect(heightWhenScriptsRan).toEqual(['']);
  });

  test('keeps the held height when Storybook aborts the next render, until a render writes', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 900 });
    await teardown?.();

    const story = new AbortController();
    const component = astroComponent();
    const slowRender = serverWaits();
    const aborted = renderToCanvas(storyContext(() => component, {}, story.signal), canvas);

    story.abort();
    await aborted;
    slowRender.respond('second');

    expect(canvas.style.minHeight).toBe('900px');

    serverRespondsWith('third');
    await renderAstro(canvas);

    expect(canvas.style.minHeight).toBe('');
    expect(canvas.innerHTML).toBe('<div>third</div>');
  });

  test('gives the held height back when the canvas leaves the document while the next render waits', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 900 });
    await teardown?.();

    const component = astroComponent();
    const slowRender = serverWaits();
    const rendering = renderToCanvas(storyContext(() => component), canvas);

    canvas.remove();
    slowRender.respond('second');
    await rendering;

    expect(canvas.style.minHeight).toBe('');
  });

  test('gives the height back when a framework story renders next', async () => {
    serverRespondsWith('first');
    const teardown = await renderAstro(canvas);

    Object.defineProperty(canvas, 'offsetHeight', { configurable: true, value: 900 });
    await teardown?.();
    await renderToCanvas(storyContext(() => null, { renderer: 'react' }), canvas);

    expect(canvas.style.minHeight).toBe('');
  });
});

describe('when Storybook leaves an Astro story while the server renders it', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Storybook's `StoryRender.teardown()` aborts the render, then checks up to
   * three times, a `setTimeout(0)` apart, whether it is still pending, and
   * reloads the preview iframe if it is (#271).
   */
  async function settlesBeforeStorybookReloads(rendering: Promise<unknown>) {
    let settled = false;

    rendering.finally(() => (settled = true)).catch(() => {});

    for (let check = 0; check < 3; check += 1) {
      if (settled) {
        return true;
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return false;
  }

  test('settles as soon as Storybook aborts the render, so leaving the story doesn\'t reload the preview (issue #271)', async () => {
    serverRespondsWith('first');
    await renderAstro(canvas);

    const story = new AbortController();
    const component = astroComponent();
    const slowRender = serverWaits();
    const rendering = renderToCanvas(storyContext(() => component, {}, story.signal), canvas);

    story.abort();

    expect(await settlesBeforeStorybookReloads(rendering)).toBe(true);

    slowRender.respond('second');
    const teardown = await rendering;

    expect(canvas.innerHTML).toBe('<div>first</div>');
    expect(headCss()).toEqual(['.first {}']);
    expect(canvas.querySelector('[data-storybook-astro-loading]')).toBeNull();

    await teardown?.();

    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
  });

  test('removes the loading indicator as soon as Storybook aborts the render', async () => {
    serverRespondsWith('first');
    await renderAstro(canvas);

    vi.useFakeTimers();
    const story = new AbortController();
    const component = astroComponent();
    const slowRender = serverWaits();
    const rendering = renderToCanvas(storyContext(() => component, {}, story.signal), canvas);

    await vi.advanceTimersByTimeAsync(250);

    expect(canvas.querySelector('[data-storybook-astro-loading]')).not.toBeNull();

    story.abort();
    await rendering;

    expect(canvas.querySelector('[data-storybook-astro-loading]')).toBeNull();
    expect(canvas.innerHTML).toBe('<div>first</div>');

    slowRender.respond('second');
  });

  test('doesn\'t ask the server to render when Storybook aborted the render before it started (issue #342)', async () => {
    const story = new AbortController();
    const component = astroComponent();
    const context = storyContext(() => component, {}, story.signal);

    story.abort();

    await expect(renderToCanvas(context, canvas)).resolves.toBeUndefined();
    expect(server.render).not.toHaveBeenCalled();
    expect(canvas.innerHTML).toBe('');
    expect(headCss()).toEqual([]);
    expect(context.showError).not.toHaveBeenCalled();
  });

  test('hands Storybook\'s abort signal to the render request, so leaving the story cancels it (issue #342)', async () => {
    const story = new AbortController();
    const component = astroComponent();
    const slowRender = serverWaits();
    const rendering = renderToCanvas(storyContext(() => component, {}, story.signal), canvas);

    expect(server.render).toHaveBeenCalledWith(expect.anything(), { signal: story.signal });

    story.abort();
    slowRender.fail(new DOMException('The operation was aborted.', 'AbortError'));

    await expect(rendering).resolves.toBeUndefined();
  });

  test('doesn\'t show the error when the server fails after Storybook aborted the render', async () => {
    const story = new AbortController();
    const component = astroComponent();
    const context = storyContext(() => component, {}, story.signal);
    const slowRender = serverWaits();
    const rendering = renderToCanvas(context, canvas);

    story.abort();
    slowRender.fail();

    await expect(rendering).resolves.toBeUndefined();
    expect(context.showError).not.toHaveBeenCalled();
  });

  test('doesn\'t throw the error when the server fails after the canvas left the document (issue #303)', async () => {
    const component = astroComponent();
    const context = storyContext(() => component);
    const slowRender = serverWaits();
    const rendering = renderToCanvas(context, canvas);

    canvas.remove();
    slowRender.fail();

    await expect(rendering).resolves.toBeUndefined();
    expect(context.showError).not.toHaveBeenCalled();
  });

  test('doesn\'t show the unreachable-server error after the canvas left the document (issue #303)', async () => {
    const component = astroComponent();
    const context = storyContext(() => component);
    const slowRender = serverWaits();
    const rendering = renderToCanvas(context, canvas);
    const unavailable = Object.assign(new Error('Unable to reach Astro rendering server'), {
      name: 'AstroRenderServerUnavailableError'
    });

    canvas.remove();
    slowRender.fail(unavailable);

    await expect(rendering).resolves.toBeUndefined();
    expect(context.showError).not.toHaveBeenCalled();
  });

  test('still shows the unreachable-server error for a story that is still there', async () => {
    const component = astroComponent();
    const context = storyContext(() => component);
    const unavailable = Object.assign(new Error('Unable to reach Astro rendering server'), {
      name: 'AstroRenderServerUnavailableError'
    });

    server.render.mockRejectedValueOnce(unavailable);
    await renderToCanvas(context, canvas);

    expect(context.showError).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Unable to reach Astro rendering server.' })
    );
  });
});

describe('telling the Astro panel about a render', () => {
  const infos: unknown[] = [];
  const recordInfo = (info: unknown) => infos.push(info);

  beforeEach(() => {
    infos.length = 0;
    server.renderMode = 'dev';
    addons.setChannel(new Channel({ transport: { setHandler: () => {}, send: () => {} } }));
    addons.getChannel().on(RENDER_INFO_EVENT, recordInfo);
  });

  /** An Astro story as the canvas shows it, or a Docs page. */
  function astroStory({ viewMode = 'story', abortSignal }: { viewMode?: string; abortSignal?: AbortSignal } = {}) {
    const component = astroComponent();
    const context = storyContext(() => component, {}, abortSignal);

    context.storyContext.viewMode = viewMode as 'story' | 'docs';

    return context;
  }

  test('sends what the render produced and how long it took', async () => {
    server.render.mockResolvedValueOnce({ ...storyResponse('card'), serverMs: 12 });
    await renderToCanvas(astroStory(), canvas);

    expect(infos).toEqual([
      {
        storyId: 'card--default',
        mode: 'dev',
        html: '<div>card</div>',
        islands: [],
        styles: [{ source: 'Inline', bytes: 8 }],
        serverMs: 12,
        roundTripMs: expect.any(Number)
      }
    ]);
  });

  test('a static build sends no times, since its stories were rendered at build time', async () => {
    server.renderMode = 'static';
    serverRespondsWith('card');
    await renderToCanvas(astroStory(), canvas);

    expect(infos).toEqual([expect.objectContaining({ mode: 'static' })]);
    expect(infos[0]).not.toHaveProperty('serverMs');
    expect(infos[0]).not.toHaveProperty('roundTripMs');
  });

  test('sends one event for two renders when a newer one takes the canvas over', async () => {
    const slowRender = serverWaits();
    const first = renderToCanvas(astroStory(), canvas);

    serverRespondsWith('second');
    await renderToCanvas(astroStory(), canvas);
    slowRender.respond('first');
    await first;

    expect(infos).toEqual([expect.objectContaining({ html: '<div>second</div>' })]);
  });

  test('sends nothing for a story Storybook removed, on success or failure', async () => {
    for (const settle of ['respond', 'fail'] as const) {
      const story = new AbortController();
      const slowRender = serverWaits();
      const rendering = renderToCanvas(astroStory({ abortSignal: story.signal }), canvas);

      story.abort();
      slowRender[settle]('card' as never);
      await rendering;
    }

    expect(infos).toEqual([]);
  });

  test('sends nothing from a Docs page', async () => {
    serverRespondsWith('card');
    await renderToCanvas(astroStory({ viewMode: 'docs' }), canvas);

    expect(infos).toEqual([]);
  });

  test('names the framework that rendered the story', async () => {
    const context = storyContext(() => null, { renderer: 'react', story: 'react story' });

    context.storyContext.viewMode = 'story';
    await renderToCanvas(context, canvas);

    expect(infos).toEqual([{ storyId: 'card--default', renderedWith: 'react' }]);
  });

  test('describes a story Astro renders because its renderer is not a Storybook one', async () => {
    const context = astroStory();

    context.storyContext.parameters = { renderer: 'alpine' };
    serverRespondsWith('card');
    await renderToCanvas(context, canvas);

    expect(infos).toEqual([expect.objectContaining({ html: '<div>card</div>' })]);
  });

  test('a story that returns an HTML string or a DOM node replaces the last render', async () => {
    for (const element of ['<p>plain</p>', document.createElement('p')]) {
      const context = storyContext(() => element, {});

      context.storyContext.viewMode = 'story';
      await renderToCanvas(context, canvas);
    }

    expect(infos).toEqual([
      { storyId: 'card--default', renderedWith: 'html' },
      { storyId: 'card--default', renderedWith: 'html' }
    ]);
  });

  test('a failed render in dev replaces the last one with its error', async () => {
    server.render.mockResolvedValueOnce({ html: '<pre>title is required</pre>', styles: [], error: 'title is required' });
    await renderToCanvas(astroStory(), canvas);

    expect(infos).toEqual([{ storyId: 'card--default', error: 'title is required' }]);
  });
});
