import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Plugin } from 'vite';

/** Every `.astro` component a module reaches, keyed by module id. */
export type StoryAstroImports = Record<string, string[]>;

/**
 * The key for the components every preview annotation reaches: the project's
 * preview, `previewAnnotations` entries and addons' preview files, whose
 * decorators can wrap any story.
 */
export const PROJECT_ANNOTATIONS_KEY = 'storybook:project-annotations';

// Storybook's Vite builder imports every preview annotation from this module.
const PROJECT_ANNOTATIONS_MODULE = '\0virtual:/@storybook/builder-vite/project-annotations.js';

/**
 * Records, during the Storybook build, which `.astro` components every module
 * reaches through its imports. The server build reads it to give each story
 * file a render page that imports exactly the components its stories use,
 * including ones a story only passes as a slot or a decorator.
 *
 * Vite has already resolved every import here (aliases, packages, tsconfig
 * paths), so nothing is parsed by hand.
 */
export function vitePluginStoryAstroImports(outFile: string): Plugin {
  return {
    name: 'storybook-astro:story-astro-imports',
    apply: 'build',
    async generateBundle() {
      // The client build stubs `.astro` files, so their own imports are
      // server-side only; the walk stops at them. It follows packages too, since
      // a UI package can re-export its `.astro` components from a JS entry.
      // Each module gets its own walk, so an import cycle can't leave one with
      // a peer's half-finished result.
      const collect = (rootId: string) => {
        const components = new Set<string>();
        const visited = new Set([rootId]);
        const pending = [rootId];

        for (let moduleId = pending.pop(); moduleId !== undefined; moduleId = pending.pop()) {
          const inPackage = moduleId.includes('/node_modules/');
          const info = this.getModuleInfo(moduleId);

          for (const importedId of [...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? [])]) {
            const path = importedId.split('?')[0];

            // A project `.svg` can be passed as a component (#154), so the render
            // app imports it too, as Astro's SSR SvgComponent. A package's own
            // `.svg` imports are its assets.
            if (path.endsWith('.astro') || (path.endsWith('.svg') && !inPackage)) {
              components.add(path);
            } else if (!visited.has(importedId)) {
              visited.add(importedId);
              pending.push(importedId);
            }
          }
        }

        return components;
      };

      const imports: StoryAstroImports = {};

      // Story files and the preview are project modules, so only those are
      // recorded; packages are walked through, not from.
      for (const moduleId of this.getModuleIds()) {
        if (moduleId === PROJECT_ANNOTATIONS_MODULE) {
          imports[PROJECT_ANNOTATIONS_KEY] = [...collect(moduleId)];
          continue;
        }

        if (moduleId.startsWith('\0') || moduleId.endsWith('.astro') || moduleId.includes('/node_modules/')) {
          continue;
        }

        const components = collect(moduleId);

        if (components.size > 0) {
          imports[moduleId.split('?')[0]] = [...components];
        }
      }

      await mkdir(dirname(outFile), { recursive: true });
      await writeFile(outFile, JSON.stringify(imports, null, 2));
    }
  };
}
