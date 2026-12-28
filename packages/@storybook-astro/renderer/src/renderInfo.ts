import type { AstroIslandInfo, AstroRenderDetails, AstroStylesheetInfo, StoryRender } from './types';

/**
 * Describes a render for the Astro panel, once the renderer has written it.
 * Islands are read from the server's HTML, not the canvas, which hydration
 * changes. Linked stylesheets are read from the iframe `head`, where the
 * renderer moves them: a link already there from the last story keeps its place.
 * Design record: docs/specs/astro-panel.md.
 */
export function describeRender(
  response: StoryRender,
  head: HTMLHeadElement
): Pick<AstroRenderDetails, 'html' | 'islands' | 'styles'> {
  const template = document.createElement('template');

  template.innerHTML = response.html;

  return {
    html: withoutAstroInternals(response.html),
    islands: Array.from(template.content.querySelectorAll('astro-island'), describeIsland),
    styles: describeStylesheets(response, template.content, head)
  };
}

// The scripts Astro inlines before the first island and before each new
// directive (`astro-island` itself, `client:load`, …). They're the same for
// every site.
const ISLAND_SCRIPT = /customElements\.get\(["'`]astro-island["'`]\)|\(self\.Astro\|\|\(self\.Astro=\{\}\)\)/;

// The rule Astro adds to a page with islands, whole, so a project's own
// `astro-island` CSS isn't taken for it.
const ISLAND_CSS = /^\s*astro-island,astro-slot(?:,astro-static-slot)?\{display:contents\}\s*$/;

const OPENING_TAG = /^<[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/;

// A comment, an element whose content is text, or any other opening tag. Each
// is matched whole, so a `<script>` written in a comment, an attribute or a
// textarea isn't taken for a real one.
const HTML_TAG =
  /<!--[\s\S]*?-->|<(script|style|textarea|title)(?=[\s>])(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1\s*>|<[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/gi;

/**
 * Leaves out what Astro adds for itself, which buries the story's own markup:
 * its inline island scripts and styles, and the source position it marks
 * elements with in dev for its toolbar.
 */
function withoutAstroInternals(html: string) {
  return html.replace(HTML_TAG, (tag: string) => {
    if (tag.startsWith('<!--')) {
      return tag;
    }

    if (tag.startsWith('<script>') && ISLAND_SCRIPT.test(tag)) {
      return '';
    }

    if (tag.startsWith('<style>') && ISLAND_CSS.test(tag.slice('<style>'.length, -'</style>'.length))) {
      return '';
    }

    const openingTag = OPENING_TAG.exec(tag)![0];

    return openingTag.replace(/ data-astro-source-(?:file|loc)="[^"]*"/g, '') + tag.slice(openingTag.length);
  });
}

function describeIsland(island: Element): AstroIslandInfo {
  const options = parseJson(island.getAttribute('opts')) as { name?: string; value?: unknown } | undefined;
  const directive = island.getAttribute('client') ?? '';
  const isClientOnly = directive === 'only';
  // Astro writes `value: true` for a directive without one, such as `client:load`.
  const directiveValue = options?.value === true ? undefined : options?.value;
  // A build bundles the renderer into a chunk whose name doesn't tell the
  // framework, but `client:only` names it.
  const framework =
    /@astrojs\/([\w-]+)/.exec(island.getAttribute('renderer-url') ?? '')?.[1] ??
    (isClientOnly && typeof directiveValue === 'string' ? directiveValue.replace('@astrojs/', '') : undefined);
  const props = parseJson(island.getAttribute('props'));

  return {
    name: options?.name ?? 'Unknown component',
    directive: `client:${directive}`,
    directiveValue:
      directiveValue === undefined || typeof directiveValue === 'string'
        ? directiveValue
        : JSON.stringify(directiveValue),
    framework,
    props: isRecord(props) && Object.keys(props).length > 0 ? JSON.stringify(readObject(props), null, 2) : undefined
  };
}

/**
 * Turns one of Astro's `[type, value]` island props into something JSON can
 * show. The types are `PROP_TYPE` in Astro's `runtime/server/serialize`.
 */
function readProp(prop: unknown): unknown {
  if (!Array.isArray(prop)) {
    return prop;
  }

  const [type, value] = prop as [number, unknown];

  switch (type) {
    case 0:
      return isRecord(value) ? readObject(value) : value;
    case 1: // Array
    case 4: // Map, as its entries
    case 5: // Set
      return Array.isArray(value) ? value.map(readProp) : value;
    case 2: // RegExp
      return `/${String(value)}/`;
    case 6: // BigInt
      return `${String(value)}n`;
    case 11:
      return value === -1 ? '-Infinity' : 'Infinity';
    default: // Dates and URLs are strings, typed arrays are arrays.
      return value;
  }
}

function readObject(value: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(value).map(([key, prop]) => [key, readProp(prop)]));
}

/** The story's CSS in cascade order: the renderer puts linked stylesheets before the response's own. */
function describeStylesheets(
  response: StoryRender,
  content: DocumentFragment,
  head: HTMLHeadElement
): AstroStylesheetInfo[] {
  const links = Array.from(head.querySelectorAll('link[data-storybook-astro-style]'), (link) => ({
    source: fileName(link.getAttribute('data-storybook-astro-style')!),
    media: link.getAttribute('media') ?? undefined
  }));
  // An inline SVG's `<style>` applies to the whole page, like any other.
  const inHtml = Array.from(content.querySelectorAll('style'))
    .filter((style) => !style.closest('noscript'))
    .map((style) => describeCss(style.textContent ?? '', undefined, style.getAttribute('media')));
  const inHead = response.styles.map(({ css, source, attributes }) =>
    describeCss(css, source, /\bmedia="([^"]*)"/.exec(attributes ?? '')?.[1])
  );

  return [...links, ...inHead, ...inHtml];
}

function describeCss(css: string, source?: string, media?: string | null): AstroStylesheetInfo {
  return {
    source: source ?? (ISLAND_CSS.test(css) ? 'Astro islands' : 'Inline'),
    media: media ?? undefined,
    bytes: new TextEncoder().encode(css).length
  };
}

function fileName(href: string) {
  return href.split(/[?#]/)[0].split('/').pop() || href;
}

function parseJson(text: string | null): unknown {
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
