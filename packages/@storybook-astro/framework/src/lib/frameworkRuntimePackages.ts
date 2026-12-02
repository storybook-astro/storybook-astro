import { createRequire } from 'node:module';
import { resolve } from 'node:path';

/** UI framework runtimes that must resolve to one copy, or hooks and islands break. */
const FRAMEWORK_RUNTIME_PACKAGES = ['preact', 'react', 'react-dom', 'vue', 'svelte', 'solid-js', 'alpinejs'];

/**
 * The framework runtimes a Vite server or build can dedupe: the ones its root
 * can resolve. Vite resolves a deduped package from its root, so deduping one
 * that only a workspace package depends on (pnpm, Yarn's `hoistingLimits`), or
 * that only `resolveFrom` has when `.storybook` lives elsewhere, would stop it
 * resolving.
 */
export function projectFrameworkRuntimePackages(viteRoot: string) {
  const require = createRequire(resolve(viteRoot, 'package.json'));

  return FRAMEWORK_RUNTIME_PACKAGES.filter((name) => {
    try {
      require.resolve(`${name}/package.json`);

      return true;
    } catch (error) {
      // Installed, but its exports don't list package.json.
      return (error as NodeJS.ErrnoException).code === 'ERR_PACKAGE_PATH_NOT_EXPORTED';
    }
  });
}
