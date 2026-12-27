import { addons, simulateDOMContentLoaded, simulatePageLoad } from 'storybook/internal/preview-api';
import type {
  ArgsStoryFn,
  Renderer,
  RenderContext,
  StoryContext,
  TeardownRenderToCanvas
} from 'storybook/internal/types';
import { dedent } from 'ts-dedent';
import 'astro:scripts/page.js';
import {
  RENDER_INFO_EVENT,
  type AstroComponentFactory,
  type AstroComponentSlot,
  type AstroRenderer,
  type AstroRenderInfo,
  type SlotValue
} from './types';
import { serializeAstroComponentMarkers } from './astroComponentMarker';
import { isDecoratedTree } from './decoratedTree';
import { splitStoryArgs } from './slotArgs.ts';
import { describeRender } from './renderInfo.ts';
import {
  addStylesheetBeforeStoryStyles,
  putStoryStylesInHead,
  removeStoryStyles
} from './storyStyles.ts';
import {
  hideRenderLoadingIndicator,
  holdCanvasHeight,
  releaseCanvasHeight,
  showRenderLoadingIndicator
} from './renderLoadingIndicator.ts';
import * as astroRenderer from 'virtual:storybook-astro-renderer';
import * as renderers from 'virtual:storybook-renderer-fallback';

type FallbackRenderer = {
  render: (args: Record<string, unknown>, context: StoryContext<Renderer>) => unknown;
  renderToCanvas: (
    ctx: RenderContext<Renderer>,
    canvasElement: HTMLElement
  ) => void | TeardownRenderToCanvas | Promise<void | TeardownRenderToCanvas>;
};

type RendererRegistry = Record<string, FallbackRenderer>;

export const render: ArgsStoryFn<AstroRenderer> = (args, context) => {
  const { id, component: Component } = context;
  const renderer = context.parameters?.renderer as string | undefined;
  const typedRenderers = renderers as RendererRegistry;

  if (renderer && Object.hasOwn(typedRenderers, renderer)) {
    return typedRenderers[renderer].render(args, context) as AstroRenderer['storyResult'];
  }

  if (!Component) {
    throw new Error(
      `Unable to render story ${id} as the component annotation is missing from the default export`
    );
  }

  if (typeof Component === 'string') {
    return replaceTemplatePlaceholders(Component, args);
  }

  if (Component instanceof HTMLElement) {
    return cloneElementWithArgs(Component, args);
  }

  if (typeof Component === 'function') {
    const astroComponent = Component as unknown as AstroComponentFactory;

    if (astroComponent.isAstroComponentFactory) {
      return astroComponent;
    }

    if (renderer) {
      throw new Error(
        `Renderer '${renderer}' not found. Available renderers: ${Object.keys(typedRenderers).join(', ')}`
      );
    }

    throw new Error(
      `Component appears to be a framework component but no renderer is specified. ` +
        `Add 'parameters: { renderer: "framework-name" }' to your story configuration.`
    );
  }

  console.warn(dedent`
    Storybook's Astro renderer only supports rendering Astro components, DOM elements, and strings.
    Received: ${typeof Component} - ${Component}
  `);

  throw new Error(`Unable to render story ${id} - unsupported component type`);
};

function replaceTemplatePlaceholders(template: string, args: Record<string, unknown>): string {
  let output = template;

  Object.entries(args).forEach(([key, value]) => {
    const placeholder = `{{${key}}}`;

    output = output.replace(new RegExp(placeholder, 'g'), String(value));
  });

  return output;
}

function cloneElementWithArgs(element: HTMLElement, args: Record<string, unknown>): HTMLElement {
  const output = element.cloneNode(true) as HTMLElement;

  Object.entries(args).forEach(([key, value]) => {
    output.setAttribute(key, typeof value === 'string' ? value : JSON.stringify(value));
  });

  return output;
}

// Tracks the renderer last used to render into a given canvas, so we can detect
// framework switches and clear that canvas before the new framework mounts.
// Keyed per canvas (not a single module global): the Docs page renders stories
// into their own canvases, and a global would let a Docs render of one framework
// suppress the cleanup when a different framework's story later reuses the shared
// story canvas — stacking two components until a reload.
const lastRendererByCanvas = new WeakMap<HTMLElement, string | undefined>();

// Each render into a canvas gets its own token. The latest token is the last
// render that started, and only it may write the server's response, so a slow
// response can't replace a newer story. The shown token is the Astro render on
// the canvas, if any, and an Astro teardown only clears the canvas while it
// still shows the teardown's own render. A Docs story block runs its teardown
// a microtask late, after the next render into the same canvas may have
// written, and that late teardown must leave the new story alone.
const latestRenderByCanvas = new WeakMap<HTMLElement, object>();
const shownRenderByCanvas = new WeakMap<HTMLElement, object>();

/** Clears an Astro render's markup and CSS, unless the canvas has moved on to another render. */
function teardownAstroRender(canvasElement: HTMLElement, renderToken: object): TeardownRenderToCanvas {
  return () => {
    if (shownRenderByCanvas.get(canvasElement) !== renderToken) {
      return;
    }

    shownRenderByCanvas.delete(canvasElement);
    holdCanvasHeight(canvasElement);
    clearAstroRender(canvasElement);
  };
}

// The framework story a canvas holds: the render that mounted it and the
// teardown its framework returned. Like an Astro teardown, a framework
// teardown only unmounts while the canvas still holds its render's root
// (#238). React and Svelte unmount whatever root the canvas has, Vue drops
// whatever app the canvas has registered, and Solid disposes by story id, so a
// late Docs teardown would otherwise unmount or orphan the newer story that
// took the canvas over.
const frameworkStoryByCanvas = new WeakMap<
  HTMLElement,
  { render: object; teardown: TeardownRenderToCanvas }
>();

/**
 * Unmounts the framework story the canvas holds, while its DOM is still in the
 * canvas. An error from the story's cleanup is logged rather than thrown, so
 * the next story still renders, as it did before #238 when the old story's
 * teardown never ran: Storybook awaits the teardown it holds without a catch
 * before it renders the next story.
 */
async function unmountFrameworkStory(
  canvasElement: HTMLElement,
  frameworkStory: { teardown: TeardownRenderToCanvas }
) {
  frameworkStoryByCanvas.delete(canvasElement);

  try {
    await frameworkStory.teardown();
  } catch (error) {
    console.error(error);
  }
}

/** Unmounts a framework story, unless the canvas has moved on to another render. */
function teardownFrameworkStory(canvasElement: HTMLElement, renderToken: object): TeardownRenderToCanvas {
  return async () => {
    const frameworkStory = frameworkStoryByCanvas.get(canvasElement);

    if (frameworkStory?.render !== renderToken) {
      return;
    }

    await unmountFrameworkStory(canvasElement, frameworkStory);
  };
}

/** The markup goes with its CSS, so the old story never shows unstyled while the next one renders. */
function clearAstroRender(canvasElement: HTMLElement) {
  removeStoryStyles(canvasElement);
  canvasElement.innerHTML = '';
}

export async function renderToCanvas(
  ctx: RenderContext<AstroRenderer>,
  canvasElement: HTMLElement
): Promise<void | TeardownRenderToCanvas> {
  const { storyFn, kind, name, showMain, showError, forceRemount, storyContext } = ctx;
  const renderer = ctx.storyContext.parameters?.renderer as string | undefined;
  const typedRenderers = renderers as RendererRegistry;

  // On the Docs page a story renders inside `.sbdocs-content`, whose typography
  // styles bleed into the rendered component (e.g. overriding an `<h2>`'s color).
  // Storybook exempts `.sb-unstyled` descendants from that typography, so tag the
  // canvas container with it in docs view to preserve each component's own look.
  canvasElement.classList.toggle('sb-unstyled', storyContext?.viewMode === 'docs');

  const thisRender = {};

  // A framework story the canvas still holds is unmounted before anything
  // else touches the canvas: its teardown removes its own DOM, which fails
  // once that DOM has been cleared, and a Docs story block runs the teardown
  // Storybook holds late, after this render has started (#238). That covers
  // a switch to another framework or to Astro, and a remount, which Solid
  // only honors in its own `mount`, never called for a delegated story.
  // Checked first, so a canvas without a framework story renders without
  // waiting a tick.
  const heldFrameworkStory = frameworkStoryByCanvas.get(canvasElement);

  if (heldFrameworkStory && (forceRemount || renderer !== lastRendererByCanvas.get(canvasElement))) {
    // This render claims the canvas before it waits, so a render that starts
    // during the unmount takes the canvas over and this one stands down,
    // rather than resuming to clear and overwrite the newer story. That claims
    // it before the story function runs, an exception to the rule below that
    // only a story function that succeeds claims the canvas. It's harmless:
    // a canvas holding a framework story has no Astro render in flight that
    // this could make look out of date.
    latestRenderByCanvas.set(canvasElement, thisRender);
    await unmountFrameworkStory(canvasElement, heldFrameworkStory);

    if (latestRenderByCanvas.get(canvasElement) !== thisRender) {
      return;
    }
  }

  const rendererChanged = renderer !== lastRendererByCanvas.get(canvasElement);

  // When this canvas's framework changes, clear it so the previous framework's
  // DOM doesn't stack alongside the new one. Same-framework rerenders are
  // unaffected.
  if (rendererChanged) {
    canvasElement.innerHTML = '';
  }
  lastRendererByCanvas.set(canvasElement, renderer);

  if (renderer && Object.hasOwn(typedRenderers, renderer)) {
    latestRenderByCanvas.set(canvasElement, thisRender);

    // The canvas no longer shows an Astro render, so a late Astro teardown
    // leaves it alone, and this removes that render's CSS instead.
    shownRenderByCanvas.delete(canvasElement);
    removeStoryStyles(canvasElement);
    hideRenderLoadingIndicator(canvasElement);
    releaseCanvasHeight(canvasElement);
    showMain();
    // A rerender that throws leaves the story the canvas held mounted, and
    // Storybook keeps that story's teardown, so it still unmounts it. On a
    // remount or a change of renderer, that story was already unmounted above.
    const teardown = await typedRenderers[renderer].renderToCanvas(ctx, canvasElement);

    if (renderer === 'svelte') {
      astroRenderer.applyStyles?.();
    }

    // Preact returns no teardown, as under its own renderer. A newer render
    // that started while this one mounted owns the canvas, so this render's
    // teardown must leave it alone.
    if (!teardown || latestRenderByCanvas.get(canvasElement) !== thisRender) {
      return;
    }

    frameworkStoryByCanvas.set(canvasElement, { render: thisRender, teardown });

    return teardownFrameworkStory(canvasElement, thisRender);
  }

  let element: ReturnType<typeof storyFn>;

  try {
    element = storyFn();
  } catch (error) {
    // Storybook shows the error in place of the story, so neither a height a
    // teardown held for this render nor an earlier render's indicator, still
    // waiting on the server, should stay over it.
    hideRenderLoadingIndicator(canvasElement);
    releaseCanvasHeight(canvasElement);
    reportFailedRender(storyContext, error);
    throw error;
  }

  // Only once the story function succeeds (except after unmounting a held
  // framework story, above), so a story that throws doesn't make an earlier
  // render's response look out of date.
  latestRenderByCanvas.set(canvasElement, thisRender);
  showMain();

  if (isAstroComponent(element) || isDecoratedTree(element)) {
    const canvasWasConnected = canvasElement.isConnected;

    showRenderLoadingIndicator(canvasElement);

    try {
      await renderAstroToCanvas(
        element,
        storyContext.args,
        canvasElement,
        thisRender,
        canvasWasConnected,
        storyContext
      );
    } catch (error) {
      // Storybook keeps the last render's teardown when a render throws, and
      // that teardown no longer matches once this render has written, so
      // clean up here. A render that failed before writing leaves the canvas
      // to whichever render it shows, with the error shown over it.
      if (shownRenderByCanvas.get(canvasElement) === thisRender) {
        shownRenderByCanvas.delete(canvasElement);
        clearAstroRender(canvasElement);
      }

      // A newer render has taken over the canvas, or the story has gone, so
      // this one's error is out of date. A portable story's showError throws,
      // and a Docs page's would reach a story block that has unmounted (#303).
      if (
        latestRenderByCanvas.get(canvasElement) === thisRender &&
        !renderWasAbandoned(canvasElement, canvasWasConnected, storyContext.abortSignal)
      ) {
        reportFailedRender(storyContext, error);

        if (!isAstroServerUnavailableError(error)) {
          throw error;
        }

        showError({
          title: 'Unable to reach Astro rendering server.',
          description: dedent`
            Storybook could not connect to the Astro rendering server, so this Astro story cannot be rendered.
            ${error.message}
          `
        });
      }
    } finally {
      // Only the latest render settles what the canvas shows. An older one
      // that finishes late leaves the newer render's indicator and held
      // height alone. A render Storybook aborted keeps the height a teardown
      // held: Storybook removed its story, and the next render into the
      // canvas releases the height when it writes or fails. A canvas that only
      // left the document gets no such next render, so it gets its height back.
      if (latestRenderByCanvas.get(canvasElement) === thisRender) {
        hideRenderLoadingIndicator(canvasElement);

        if (!storyContext.abortSignal?.aborted) {
          releaseCanvasHeight(canvasElement);
        }
      }
    }

    // Storybook calls this when it removes the story: on navigation, on a
    // remount, for each story on a Docs page when the page goes, and at the
    // start of the next portable story run. It replaces the teardown Storybook
    // held, so when this render didn't write (a server error, or a newer
    // render took over) it clears whatever Astro render the canvas shows.
    const shownRender = shownRenderByCanvas.get(canvasElement);

    return shownRender && teardownAstroRender(canvasElement, shownRender);
  }

  // A story that rendered Astro before can return something else on a
  // rerender, and Storybook then drops the teardown that would remove its CSS.
  removeStoryStyles(canvasElement);
  shownRenderByCanvas.delete(canvasElement);
  hideRenderLoadingIndicator(canvasElement);
  releaseCanvasHeight(canvasElement);

  if (typeof element === 'string') {
    canvasElement.innerHTML = element;
    simulatePageLoad(canvasElement);

    return;
  }

  if (element instanceof window.Node) {
    if (canvasElement.firstChild === element && !forceRemount) {
      return;
    }

    canvasElement.innerHTML = '';
    canvasElement.appendChild(element);
    simulateDOMContentLoaded();

    return;
  }

  canvasElement.innerHTML = '';
  showError({
    title: `Expecting an HTML snippet or DOM node from the story: "${name}" of "${kind}".`,
    description: dedent`
      Did you forget to return the HTML snippet from the story?
      Use "() => <your snippet or node>" or when defining the story.
    `
  });
}

function isAstroComponent(element: unknown): element is AstroComponentFactory {
  return (
    typeof element === 'function' &&
    element !== null &&
    'isAstroComponentFactory' in element &&
    (element as AstroComponentFactory).isAstroComponentFactory === true
  );
}

/**
 * The story went away while its render waited on the server. Storybook aborts
 * a render when it removes the story (navigation, a remount, a Docs page
 * closing). A canvas that leaves the document, as when a later portable story
 * run removed an earlier run's container, gets its teardown late or never
 * (#288). A canvas that was never in the document, such as a caller's own
 * detached div, still gets the story.
 */
function renderWasAbandoned(
  canvasElement: HTMLElement,
  canvasWasConnected: boolean,
  abortSignal: AbortSignal | undefined
) {
  return Boolean(abortSignal?.aborted) || (canvasWasConnected && !canvasElement.isConnected);
}

/** What `serverResponseUnlessAborted` settles with once Storybook aborts the render. */
const RENDER_ABORTED = Symbol('render aborted');

/**
 * Settles with the server's response, or with `RENDER_ABORTED` as soon as
 * Storybook aborts the render. Storybook's teardown waits only three ticks for
 * an aborted render to settle before it reloads the preview iframe (#271).
 * The transport cancels the request on the same signal (#342), but this
 * doesn't count on how many ticks its rejection takes to arrive.
 *
 * It expects a signal that hasn't aborted yet. `renderAstroToCanvas` returns
 * before sending a request for a story Storybook has already removed (#342),
 * so an already-aborted signal never reaches it. If one did, the dev and
 * server transports would still reject at once, but the static transport,
 * which ignores the signal, would hold the race until its shared fetch
 * settles.
 */
async function serverResponseUnlessAborted<T>(
  response: Promise<T>,
  abortSignal: AbortSignal | undefined
): Promise<T | typeof RENDER_ABORTED> {
  if (!abortSignal) {
    return response;
  }

  let settleAsAborted!: () => void;
  const aborted = new Promise<typeof RENDER_ABORTED>((resolve) => {
    settleAsAborted = () => resolve(RENDER_ABORTED);
    abortSignal.addEventListener('abort', settleAsAborted);
  });

  // The race keeps a handler on the server's promise, so a failure that
  // arrives after the abort isn't reported as unhandled.
  try {
    return await Promise.race([response, aborted]);
  } finally {
    abortSignal.removeEventListener('abort', settleAsAborted);
  }
}

async function renderAstroToCanvas(
  element: AstroComponentFactory | AstroComponentSlot | SlotValue[],
  args: Record<string, unknown>,
  canvasElement: HTMLElement,
  renderToken: object,
  canvasWasConnected: boolean,
  storyContext?: StoryContext<AstroRenderer>
): Promise<void> {
  const abortSignal = storyContext?.abortSignal;

  // Storybook removed the story before this render began, as when a play
  // function calls `mount()` after the story was aborted or a Docs block cleans
  // up late. Nothing would show the server's render, so don't ask for one
  // (#342).
  if (abortSignal?.aborted) {
    return;
  }

  // An undecorated story's root moduleId is `element` itself. A decorated tree
  // carries the story leaf somewhere inside it instead (wherever a decorator
  // placed `Story()`), so its moduleId comes from the story's own meta
  // component — set independently of decoration, same as the plain `render()`
  // path above.
  const rootComponent = isAstroComponent(element)
    ? element
    : (storyContext?.component as AstroComponentFactory | undefined);

  if (!rootComponent?.moduleId) {
    throw new Error('Astro component missing moduleId');
  }

  const { props: componentArgs, slots } = splitStoryArgs(args, storyContext?.initialArgs);
  const decoratedTree = isDecoratedTree(element) ? element : undefined;

  const requestedAt = performance.now();
  const response = await serverResponseUnlessAborted(astroRenderer.render({
    component: rootComponent.moduleId,
    args: serializeAstroComponentMarkers(componentArgs) as Record<string, unknown>,
    slots: serializeAstroComponentMarkers(slots) as Record<string, SlotValue>,
    ...(decoratedTree ? { node: serializeAstroComponentMarkers(decoratedTree) as SlotValue } : {}),
    story: storyContext
      ? {
          id: storyContext.id,
          title: storyContext.title,
          name: storyContext.name
        }
      : undefined
  }, { signal: abortSignal }), abortSignal);

  const roundTripMs = performance.now() - requestedAt;

  // A newer render into this canvas started while this one waited on the
  // server, so this response is out of date.
  if (latestRenderByCanvas.get(canvasElement) !== renderToken) {
    return;
  }

  // The story went away while this render waited. Writing it would leave its
  // CSS in the head, which would count the gone canvas as one of its holders
  // (#288).
  if (response === RENDER_ABORTED || renderWasAbandoned(canvasElement, canvasWasConnected, abortSignal)) {
    return;
  }

  // Put back the overlay's position and the height a teardown held before the
  // story's markup goes in and its scripts measure the layout.
  hideRenderLoadingIndicator(canvasElement);
  releaseCanvasHeight(canvasElement);
  astroRenderer.applyStyles?.();
  putStoryStylesInHead(response.styles, canvasElement);
  canvasElement.innerHTML = hoistStylesheetLinks(response.html, canvasElement.ownerDocument, storyContext?.viewMode);
  shownRenderByCanvas.set(canvasElement, renderToken);
  invokeScriptTags(canvasElement);

  if (response.error !== undefined) {
    reportFailedRender(storyContext, response.error);
  } else {
    reportRender(storyContext, () => ({
      ...describeRender(response),
      serverMs: response.serverMs,
      // A static build reads every story from one file, so its time says nothing about this story.
      roundTripMs: astroRenderer.renderMode === 'static' ? undefined : roundTripMs
    }));
  }
}

/**
 * Tells the Astro panel what a render produced. Story view only: the panel
 * isn't there on a Docs page, which would send every story's HTML.
 */
function reportRender(
  storyContext: StoryContext<AstroRenderer> | undefined,
  describe: () => Omit<AstroRenderInfo, 'storyId' | 'mode'>
) {
  if (storyContext?.viewMode !== 'story') {
    return;
  }

  addons.getChannel().emit(RENDER_INFO_EVENT, {
    storyId: storyContext.id,
    mode: astroRenderer.renderMode,
    ...describe()
  } satisfies AstroRenderInfo);
}

/** Replaces the last render in the panel, so it doesn't show an old one as current. */
function reportFailedRender(storyContext: StoryContext<AstroRenderer> | undefined, error: unknown) {
  reportRender(storyContext, () => ({
    html: '',
    islands: [],
    styles: [],
    error: error instanceof Error ? error.message : String(error)
  }));
}

/**
 * Server mode returns stylesheet links in the HTML. Keeps those in the iframe
 * head, so Controls rerenders reuse them instead of refetching, and returns
 * the rest of the HTML to write into the page. Moving the template's nodes
 * instead would turn `<noscript>` content into live elements, since templates
 * parse with scripting off.
 */
function hoistStylesheetLinks(html: string, document: Document, viewMode?: string) {
  const template = document.createElement('template');

  template.innerHTML = html;
  syncServerRenderedStylesheets(template.content, document, viewMode);

  return template.innerHTML;
}

/**
 * Keeps server-rendered stylesheets in the iframe head across controls rerenders.
 *
 * In the Canvas (one story at a time) we drop links the current render no longer
 * uses, so a previous story's stylesheets don't linger. On a Docs page every
 * story renders into the *same* head, so dropping "stale" links would let each
 * story strip the others' stylesheets (e.g. CodeTabs' per-framework CSS) — there
 * we only add, letting all stories' stylesheets coexist.
 */
function syncServerRenderedStylesheets(
  fragment: DocumentFragment,
  document: Document,
  viewMode?: string
) {
  const nextHrefs = new Set<string>();
  // A template parses `<noscript>` content as elements, but a link in one only
  // applies with JavaScript off, so it stays where it is.
  const stylesheetLinks = Array.from(
    fragment.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
  ).filter((link) => !link.closest('noscript'));

  stylesheetLinks.forEach((link) => {
    const href = link.getAttribute('href');

    if (!href) {
      link.remove();

      return;
    }

    nextHrefs.add(href);

    if (!document.head.querySelector(`link[data-storybook-astro-style="${cssEscape(href)}"]`)) {
      const nextLink = document.createElement('link');

      Array.from(link.attributes).forEach((attribute) => {
        nextLink.setAttribute(attribute.name, attribute.value);
      });

      nextLink.setAttribute('data-storybook-astro-style', href);
      addStylesheetBeforeStoryStyles(nextLink, document);
    }

    link.remove();
  });

  // On a Docs page, multiple stories share one head — keep every story's
  // stylesheets. Only the single-story Canvas prunes links it no longer needs.
  if (viewMode === 'docs') {
    return;
  }

  Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[data-storybook-astro-style]')).forEach(
    (link) => {
      const href = link.getAttribute('data-storybook-astro-style');

      if (href && !nextHrefs.has(href)) {
        link.remove();
      }
    }
  );
}

/** Escapes one attribute value for use inside a CSS attribute selector. */
function cssEscape(value: string) {
  return value.replace(/(["\\])/g, '\\$1');
}

// Each story render re-injects the component's scripts. The browser executes a
// given module URL at most once per realm, so re-inserting an external module
// script (`<script type="module" src="…">` — what Astro compiles hoisted
// `<script>` blocks into) is a silent no-op on story navigation: client setup
// runs on the first view and never again until a full page reload. Bump a
// unique query on the src so the browser re-imports and re-runs it against the
// freshly rendered DOM. Inline and classic scripts already re-run on insertion.
let scriptReloadToken = 0;

function invokeScriptTags(element: HTMLElement) {
  Array.from<HTMLScriptElement>(element.querySelectorAll('script')).forEach((oldScript) => {
    const newScript = document.createElement('script');

    Array.from(oldScript.attributes).forEach((attribute) => {
      newScript.setAttribute(attribute.name, attribute.value);
    });

    const src = newScript.getAttribute('src');

    if (src && newScript.type === 'module') {
      // The token goes first in the query: a processed Astro script's URL ends
      // in `&lang.ts`, and Vite only compiles it as TypeScript while that stays
      // the last parameter (issue #187).
      const token = `sbAstroReload=${(scriptReloadToken += 1)}`;
      const queryStart = src.indexOf('?');

      newScript.setAttribute(
        'src',
        queryStart === -1
          ? `${src}?${token}`
          : `${src.slice(0, queryStart)}?${token}&${src.slice(queryStart + 1)}`
      );
    }

    newScript.appendChild(document.createTextNode(oldScript.innerHTML));
    oldScript.parentNode?.replaceChild(newScript, oldScript);
  });
}

function isAstroServerUnavailableError(error: unknown): error is Error {
  if (!(error instanceof Error)) {
    return false;
  }

  return (
    error.name === 'AstroRenderServerUnavailableError' ||
    error.message.includes('Unable to reach Astro rendering server')
  );
}

(function initializeAstroRenderer() {
  if ('Alpine' in window && window.Alpine && !window.Alpine._isStarted) {
    window.Alpine.start();
  }

  astroRenderer.init?.();
})();
