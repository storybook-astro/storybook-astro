import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ViteDevServer } from 'vite';
import {
  isAstroComponentFactory,
  isAstroComponentSlot,
  serializeAstroComponentMarkers,
  type SlotValue
} from '@storybook-astro/renderer/types';
import type { HandlerProps } from './astroRenderHandler.ts';
import { splitStoryArgs } from '@storybook-astro/renderer/slotArgs';
import { ssrLoadModuleWithFsFallback } from './lib/ssr-load-module-with-fs-fallback.ts';
import { composeStory } from './portable-stories.ts';
import type { Integration } from './integrations/index.ts';
import type { FrameworkOptions } from './types.ts';
import { createStorySsrViteServer } from './storySsrVite.ts';

type LoadedStoryModule = Record<string, unknown>;

/** A decorator the prerender left out because it read a browser-only global under Node (issue #413). */
export type SkippedDecorator = {
  error: Error;
  missingGlobal: string;
};

export type ProductionRenderRuntime = {
  loadModule: (moduleId: string) => Promise<LoadedStoryModule>;
  /**
   * Composes an Astro story's decorators (Decorator Support, Step 4 — Gap A)
   * into the `SlotValue` tree `astroRenderHandler.ts` resolves as
   * `HandlerProps.node`. `node` is `undefined` when the story has no decorators
   * (or is a CSF4 story-factory export, not supported here yet — see the inline
   * note below), so the caller keeps rendering it exactly as before.
   * `skippedDecorators` lists the decorators left out because they read a
   * browser-only global; any other error a decorator or the story throws
   * rejects.
   */
  composeDecoratedTree: (options: {
    storyModule: LoadedStoryModule;
    exportName: string;
  }) => Promise<{ node: SlotValue | undefined; skippedDecorators: SkippedDecorator[] }>;
  close: () => Promise<void>;
};

export type ProductionStoryEntry = {
  id: string;
  importPath: string;
  componentPath: string;
  exportName: string;
  title?: string;
  name?: string;
};

type ProductionRenderRuntimeOptions = {
  integrations: Integration[];
  resolveFrom: string;
  fonts?: FrameworkOptions['fonts'];
};

/**
 * Creates the SSR runtime the static build composes stories with: it loads
 * story files and the preview under Node and runs their decorators, so each
 * story becomes the render request the browser would send.
 */
export async function createProductionRenderRuntime(
  options: ProductionRenderRuntimeOptions
): Promise<ProductionRenderRuntime> {
  const viteServer = await createStorySsrViteServer({
    integrations: options.integrations,
    resolveFrom: options.resolveFrom,
    fonts: options.fonts
  });

  try {
    const previewProjectAnnotations = await loadPreviewProjectAnnotations(
      viteServer,
      options.resolveFrom
    );

    const loadModule = async (moduleId: string) => {
      return (await viteServer.ssrLoadModule(moduleId)) as LoadedStoryModule;
    };
    const composeDecoratedTree = async ({
      storyModule,
      exportName
    }: {
      storyModule: LoadedStoryModule;
      exportName: string;
    }) => {
      const rawStoryExport = storyModule[exportName];
      const skippedDecorators: SkippedDecorator[] = [];

      // CSF4 story-factory exports (`meta.story()`) aren't supported by
      // `composeStory` directly, and this SSR server stubs `@storybook/preview`
      // to a minimal factory (storySsrVite.ts) specifically so those modules can
      // load at all under Node. A CSF4 story's preview decorators aren't
      // applied here, whether it imports the `@storybook/preview` stub or the
      // real preview by path. Leave these stories on the existing undecorated
      // path (docs/specs/decorators.md#global-decorators covers CSF4
      // decorators).
      if (isRecord(rawStoryExport) && rawStoryExport._tag === 'Story') {
        return { node: undefined, skippedDecorators };
      }

      const meta = storyModule.default;

      if (!isRecord(meta)) {
        return { node: undefined, skippedDecorators };
      }

      // A decorator that reads `document` or `window` when it's called works
      // in the browser but not in this Node prerender. Wrap each one so only
      // that decorator is skipped and the story keeps its other decorators
      // (issue #413).
      const skipOnBrowserGlobalError = (annotations: Record<string, unknown>) =>
        annotations.decorators == null
          ? annotations
          : {
            ...annotations,
            decorators: [annotations.decorators]
              .flat()
              .map((decorator) => skipDecoratorOnBrowserGlobalError(decorator, skippedDecorators))
          };

      // A CSF2 function story is its own render, and Storybook reads its
      // `decorators`, `args` and the like from properties set on the function.
      // Spreading them into an object story keeps those decorators wrapped too.
      const storyAnnotations =
        typeof rawStoryExport === 'function'
          ? skipOnBrowserGlobalError({ ...rawStoryExport, render: rawStoryExport })
          : isRecord(rawStoryExport)
            ? skipOnBrowserGlobalError(rawStoryExport)
            : rawStoryExport;

      // `composeStory` (portable-stories.ts) merges in `applyDecorators` by
      // default, same as `render` — no need to pass it explicitly here.
      const composedStory = composeStory(
        storyAnnotations as never,
        skipOnBrowserGlobalError(meta) as never,
        skipOnBrowserGlobalError(previewProjectAnnotations) as never,
        exportName
      );
      const tree: unknown = await composedStory();

      if (!isAstroComponentSlot(tree) && !Array.isArray(tree)) {
        // No decorator wrapped anything around the story — nothing to add.
        return { node: undefined, skippedDecorators };
      }

      return { node: serializeAstroComponentMarkers(tree) as SlotValue, skippedDecorators };
    };

    return {
      loadModule,
      composeDecoratedTree,
      close: () => viteServer.close()
    };
  } catch (error) {
    await viteServer.close();
    throw error;
  }
}

const PREVIEW_CONFIG_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];

/** Finds the project's `.storybook/preview.*`, if any. */
function resolvePreviewConfigFilePath(resolveFrom: string): string | undefined {
  const previewBasePath = resolve(resolveFrom, '.storybook', 'preview');

  for (const extension of PREVIEW_CONFIG_EXTENSIONS) {
    const candidateFilePath = `${previewBasePath}${extension}`;

    if (existsSync(candidateFilePath)) {
      return candidateFilePath;
    }
  }

  return undefined;
}

/**
 * Loads the project's `.storybook/preview.*` so build-time decorator composition
 * sees the same global decorators/parameters/globals a live Storybook would.
 *
 * `render`/`renderToCanvas` are dropped even if present — a project using
 * `definePreview()` sets `render` to a function that lazily loads the renderer's
 * browser-only `entry-preview` (framework/src/index.ts) and throws when called
 * outside a browser. Dropping it here means `composeStory`'s own Node-safe
 * default `render` (portable-stories.ts, which returns the bare Astro component
 * factory) always wins instead.
 */
async function loadPreviewProjectAnnotations(
  viteServer: ViteDevServer,
  resolveFrom: string
): Promise<Record<string, unknown>> {
  const previewConfigFilePath = resolvePreviewConfigFilePath(resolveFrom);

  if (!previewConfigFilePath) {
    return {};
  }

  try {
    const previewModule = await ssrLoadModuleWithFsFallback<{ default?: unknown }>(
      viteServer,
      previewConfigFilePath,
      { fixStacktrace: true }
    );

    if (!isRecord(previewModule.default)) {
      return {};
    }

    const { render: _unusedRender, renderToCanvas: _unusedRenderToCanvas, ...rest } =
      previewModule.default;

    return rest;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    console.warn(
      `[storybook-astro] Unable to load ${previewConfigFilePath} for decorator composition during the ` +
        `static build; stories will compose without global decorators/parameters (${reason}).`
    );

    return {};
  }
}

/**
 * Composes one Astro story under Node into the render request the browser
 * would send: component, args, slots and decorator tree. `undefined` when the
 * story can't be prerendered.
 */
export async function composeProductionStoryRequest(options: {
  story: ProductionStoryEntry;
  runtime: Pick<ProductionRenderRuntime, 'loadModule' | 'composeDecoratedTree'>;
  /** What the index's paths are relative to: where `storybook build` runs. */
  workingDir: string;
}): Promise<HandlerProps | undefined> {
  const storyModulePath = resolveProjectImportPath(options.story.importPath, options.workingDir);
  const componentPath = resolveProjectImportPath(options.story.componentPath, options.workingDir);
  const storyModule = await options.runtime.loadModule(storyModulePath);
  const { metaComponent, metaArgs, storyComponent, storyLevelArgs } = resolveStoryAnnotations(
    storyModule,
    options.story.exportName
  );

  if (typeof metaComponent !== 'function') {
    throw new Error(
      `Unable to prerender story "${options.story.id}". Missing component in ${options.story.importPath}.`
    );
  }

  // Build-time prerender only supports stories that keep the meta-level Astro component.
  if (storyComponent && storyComponent !== metaComponent) {
    return undefined;
  }

  const storyArgs = mergeMetaArgsWithStoryArgs(metaArgs, storyLevelArgs);
  const { props: componentArgs, slots: storySlots } = splitStoryArgs(storyArgs);

  let node: SlotValue | undefined;

  try {
    const composed = await options.runtime.composeDecoratedTree({
      storyModule,
      exportName: options.story.exportName
    });

    node = composed.node;
    warnAboutSkippedDecorators(options.story.id, composed.skippedDecorators);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    console.warn(
      `[storybook-astro] Dropped story "${options.story.id}" from the static build: decorator composition failed (${reason}).`
    );

    return undefined;
  }

  // The component the story file loaded: the index can record it as an alias
  // or package import (`@/components/Card.astro`), which isn't a path.
  const { moduleId } = metaComponent as { moduleId?: unknown };

  return {
    component: typeof moduleId === 'string' ? moduleId : componentPath,
    args: componentArgs,
    slots: storySlots,
    ...(node !== undefined ? { node } : {}),
    story: {
      id: options.story.id,
      title: options.story.title,
      name: options.story.name
    }
  };
}

/**
 * Reads the meta- and story-level component and args for one story export,
 * supporting both authoring styles:
 *
 * - CSF3: the meta is the module's default export and the named export holds the
 *   story's own args/component.
 * - CSF4 factories: there is no default export. The named export is a
 *   `{ _tag: 'Story', input, meta }` object produced by `meta.story()`, where the
 *   meta-level annotations live on `meta.input`.
 */
function resolveStoryAnnotations(storyModule: LoadedStoryModule, exportName: string) {
  const rawStoryExport: unknown = storyModule[exportName];

  if (isRecord(rawStoryExport) && rawStoryExport._tag === 'Story') {
    const storyInput = toRecord(rawStoryExport.input) ?? {};
    const meta = isRecord(rawStoryExport.meta) ? rawStoryExport.meta : {};
    const metaInput = toRecord(meta.input) ?? {};

    return {
      metaComponent: metaInput.component,
      metaArgs: toRecord(metaInput.args),
      storyComponent: storyInput.component,
      storyLevelArgs: toRecord(storyInput.args)
    };
  }

  const defaultStoryMeta = isRecord(storyModule.default) ? storyModule.default : {};
  const selectedStoryExport = isRecord(rawStoryExport) ? rawStoryExport : {};

  return {
    metaComponent: defaultStoryMeta.component,
    metaArgs: toRecord(defaultStoryMeta.args),
    storyComponent: selectedStoryExport.component,
    storyLevelArgs: toRecord(selectedStoryExport.args)
  };
}

function resolveProjectImportPath(importPath: string, workingDir: string) {
  if (importPath.startsWith('./') || importPath.startsWith('../')) {
    return resolve(workingDir, importPath);
  }

  return importPath;
}

function mergeMetaArgsWithStoryArgs(
  metaArgs: Record<string, unknown> | undefined,
  storyArgs: Record<string, unknown> | undefined
) {
  return {
    ...(metaArgs ?? {}),
    ...(storyArgs ?? {})
  };
}

const BROWSER_ONLY_GLOBALS = new Set([
  'window',
  'document',
  'navigator',
  'location',
  'localStorage',
  'sessionStorage',
  'customElements',
  'getComputedStyle',
  'matchMedia',
  'requestAnimationFrame',
  'MutationObserver',
  'ResizeObserver',
  'IntersectionObserver',
  'self',
  'innerWidth',
  'innerHeight',
  'outerWidth',
  'outerHeight',
  'devicePixelRatio',
  'history',
  'screen',
  'scrollX',
  'scrollY',
  'cancelAnimationFrame',
  'addEventListener',
  'removeEventListener',
  'DOMParser',
  'Document',
  'DocumentFragment',
  'ShadowRoot'
]);

// Names users also define or import themselves (`Image` from astro:assets,
// `Node`, `Element`) are left out, so a missing import of one is reported as a
// bug. `Event` and `CustomEvent` are Node globals, so they never throw here.
const DOM_EVENT_CLASS =
  /^(UI|Keyboard|Mouse|Pointer|Focus|Input|Touch|Wheel|Drag|Clipboard|Animation|Transition|Composition)Event$/;

/**
 * The browser global a `ReferenceError` such as `document is not defined`
 * names, or `undefined` for any other error. An allowlist rather than any
 * missing name, so a real bug like a misspelled helper still drops the story.
 */
export function findMissingBrowserGlobal(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== 'ReferenceError') {
    return undefined;
  }

  const missingGlobal = /^(\S+) is not defined$/.exec(error.message)?.[1];

  if (!missingGlobal) {
    return undefined;
  }

  const isBrowserGlobal =
    BROWSER_ONLY_GLOBALS.has(missingGlobal) ||
    /^(HTML|SVG)\w*(Element|Document)$/.test(missingGlobal) ||
    DOM_EVENT_CLASS.test(missingGlobal);

  return isBrowserGlobal ? missingGlobal : undefined;
}

type DecoratorStory = (...args: unknown[]) => unknown;

/**
 * Wraps one decorator so that, when it throws a browser-global
 * `ReferenceError`, the prerender records it and renders the inner story in
 * its place. Bare Astro components in a `decorators` array run no code, so they're left as
 * they are (and `applyDecorators` still recognizes them).
 */
function skipDecoratorOnBrowserGlobalError(decorator: unknown, skippedDecorators: SkippedDecorator[]) {
  if (typeof decorator !== 'function' || isAstroComponentFactory(decorator)) {
    return decorator;
  }

  return (Story: DecoratorStory, context: unknown) => {
    try {
      return decorator(Story, context);
    } catch (error) {
      const missingGlobal = findMissingBrowserGlobal(error);

      if (!missingGlobal) {
        throw error;
      }

      skippedDecorators.push({ error: error as Error, missingGlobal });

      return Story();
    }
  };
}

function warnAboutSkippedDecorators(storyId: string, skippedDecorators: SkippedDecorator[]) {
  if (skippedDecorators.length === 0) {
    return;
  }

  const reasons = skippedDecorators.map(({ error }) => error.message).join('; ');
  const guards = [...new Set(skippedDecorators.map(({ missingGlobal }) => missingGlobal))]
    .map((missingGlobal) => `\`typeof ${missingGlobal} !== 'undefined'\``)
    .join(' or ');

  console.warn(
    `[storybook-astro] Prerendered story "${storyId}" without ${
      skippedDecorators.length === 1 ? 'a decorator that uses' : `${skippedDecorators.length} decorators that use`
    } a browser-only global, which the static build's Node prerender doesn't have (${reasons}). ` +
      `Guard that code with ${guards} to keep the decorator in the prerender.`
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  return value;
}
