import type { WebRenderer } from 'storybook/internal/types';
import type { AstroComponentMarker } from './astroComponentMarker';

export {
  ASTRO_COMPONENT_MARKER,
  isAstroComponentMarker,
  isAstroComponentFactory,
  isAstroComponentSlot,
  serializeAstroComponentMarkers
} from './astroComponentMarker';
export type { AstroComponentMarker } from './astroComponentMarker';

/**
 * A child component placed in a slot together with its own props and slots — the
 * "configured component" slot value. After crossing the render boundary
 * `component` is a marker; in the testing/portable path it's a real factory. Its
 * `slots` are themselves {@link SlotValue}s, so configured components nest.
 */
export type AstroComponentSlot = {
  component: AstroComponentMarker | AstroComponentFactory;
  props?: Record<string, unknown>;
  slots?: Record<string, SlotValue>;
};

/** One slot entry: an HTML string, a component reference, or a configured component. */
type SingleSlotValue = string | AstroComponentMarker | AstroComponentFactory | AstroComponentSlot;

/** Slot content: a single entry, or a list of entries concatenated into one slot. */
export type SlotValue = SingleSlotValue | SingleSlotValue[];

/**
 * Mirrors the shape that the Astro language server gives to `.astro` imports:
 * a callable factory function with an optional `isAstroComponentFactory` marker.
 * Keeping this structurally compatible ensures that assigning an imported Astro
 * component to `component:` is clean under strict TypeScript / ESLint rules.
 */
export type AstroComponentFactory = {
  (result: unknown, props: unknown, slots: unknown): unknown | Promise<unknown>;
  isAstroComponentFactory?: boolean;
  moduleId?: string | undefined;
};

/**
 * Storybook renderer type for Astro components.
 *
 * Astro components are server-side rendered, so storyResult can be an Astro component
 * factory (routed to SSR), a string (HTML), an HTMLElement (DOM node), or — once
 * `applyDecorators` has composed a decorator chain around it — any other SlotValue
 * shape (an `AstroComponentSlot` wrapper, or an array mixing wrapper strings with
 * nested nodes). See docs/specs/decorators.md.
 */
export interface AstroRenderer extends WebRenderer {
  component: AstroComponentFactory | string | HTMLElement | ((...args: unknown[]) => unknown);
  storyResult: HTMLElement | SlotValue;
}

export type RenderComponentInput = {
  component: string;
  args: Record<string, unknown>;
  slots: Record<string, SlotValue>;
  /**
   * The serialized decorator tree (Step 3), sent alongside the undecorated
   * `component`/`args`/`slots` above so an older server that doesn't know about
   * `node` can still render the story undecorated instead of erroring — graceful
   * version skew (see docs/specs/decorators.md#known-limitations).
   */
  node?: SlotValue;
  story?: {
    id: string;
    title?: string;
    name?: string;
  };
};

export type RenderRequestOptions = {
  /**
   * Storybook's abort signal for the story. When it fires, the dev transport
   * drops the request and the server-mode transport cancels the fetch, and both
   * reject with the signal's reason (#342). The static transport ignores it,
   * since it reads prerendered HTML from one shared fetch, so callers must not
   * rely on the transport alone to settle an aborted render.
   */
  signal?: AbortSignal;
  timeoutMs?: number;
};

/** One stylesheet a story ships, which the renderer puts in the iframe head as its own `<style>`. */
export type StoryStylesheet = {
  css: string;
  /** The `<style>` element's own attributes as Astro wrote them, such as `media="print"`. */
  attributes?: string;
  /** Where the CSS came from, for the Astro panel: a source file in dev, a built file in a static build. */
  source?: string;
};

/** A rendered story: its markup, and its CSS in cascade order (#235). */
export type StoryRender = {
  html: string;
  /** Empty in server mode, whose HTML links its stylesheets. */
  styles: StoryStylesheet[];
};

export type RenderResponseMessage = {
  type: 'astro:render:response';
  data: StoryRender & {
    id: string;
    /** How long the server worked on the render, without the time it waited for other renders. */
    serverMs?: number;
    /** Dev answers a failed render with HTML that shows the error; this is its message. */
    error?: string;
  };
};

export type RenderMode = 'dev' | 'static' | 'server';

/** The preview sends the Astro panel an {@link AstroRenderInfo} after each render of a story. */
export const RENDER_INFO_EVENT = 'storybook-astro/render-info';

export type AstroIslandInfo = {
  name: string;
  /** Such as `client:visible`. */
  directive: string;
  /** What the directive was given, such as a media query. */
  directiveValue?: string;
  /** Known in dev, and for `client:only` in a build. */
  framework?: string;
  /** The props as indented JSON. */
  props?: string;
};

export type AstroStylesheetInfo = {
  source: string;
  media?: string;
  /** Unknown for a linked stylesheet, which the browser loads. */
  bytes?: number;
};

/** What the Astro panel shows for a story. */
export type AstroRenderInfo = AstroRenderDetails | AstroRenderFailure | NonAstroRender;

export type AstroRenderDetails = {
  storyId: string;
  mode: RenderMode;
  html: string;
  islands: AstroIslandInfo[];
  /** In cascade order. */
  styles: AstroStylesheetInfo[];
  serverMs?: number;
  /** From sending the render request to having its response. Not set in a static build. */
  roundTripMs?: number;
};

export type AstroRenderFailure = {
  storyId: string;
  error: string;
};

export type NonAstroRender = {
  storyId: string;
  /** What rendered the story: a framework's name, or 'html' when it returned an HTML string or a DOM node. */
  renderedWith: string;
};

export type RenderRequestMessage = {
  type: 'astro:render:request';
  data: RenderComponentInput & {
    id: string;
  };
};

export type Message = RenderRequestMessage | RenderResponseMessage;

// Global type extensions
declare global {
  interface Window {
    preact?: {
      h: (type: string | ((props: Record<string, unknown>) => unknown), props: Record<string, unknown> | null, ...children: unknown[]) => unknown;
      render: (element: unknown, container: HTMLElement) => void;
    };
    Alpine?: {
      start: () => void;
      _isStarted?: boolean;
    };
  }
}
