# Troubleshooting

Common issues and solutions when installing or using Storybook Astro.

## Runtime Issues

### `No loader is configured for ".node" files` (fsevents)

**Error:**
```
Error: Error during dependency optimization:
✘ [ERROR] No loader is configured for ".node" files:
    node_modules/.../fsevents/fsevents.node
```

**Cause:**

Vite's esbuild dependency prebundler scans installed packages and tries to bundle `fsevents`, a macOS-only native module used by Vite's HMR file watcher. esbuild has no loader for the `.node` binary it ships with, so the scan fails. The error is most commonly seen on macOS with pnpm because pnpm's directory layout makes `fsevents` visible to the scan path.

**Solution:**

Recent framework versions exclude `fsevents` from `optimizeDeps` automatically. If you're pinned to an older release, add it yourself in `.storybook/main.ts`:

```ts
const config: StorybookConfig = {
  // ...
  viteFinal: async (config) => {
    const { mergeConfig } = await import('vite');
    return mergeConfig(config, {
      optimizeDeps: { exclude: ['fsevents'] },
    });
  },
};
```

---

### `SyntaxError: redeclaration of import __vite__injectQuery` (portable stories)

**Error (browser console):**
```
Uncaught SyntaxError: redeclaration of import __vite__injectQuery
    chunk-XXXXXXXX.js
```

**Cause:**

When a story uses the CSF Next `preview.meta({...})` portable-stories shape, `storybook/internal/preview-api` can be processed by Vite's transform pipeline twice — once during dependency prebundling and again as a regular module. Each pass injects its own `__vite__injectQuery` helper import, producing a duplicate declaration in the generated chunk.

**Solution:**

Recent framework versions exclude `storybook/internal/preview-api` from `optimizeDeps` so it's only resolved once. If you're pinned to an older release, mirror the fsevents workaround above and add `'storybook/internal/preview-api'` to the same `optimizeDeps.exclude` list.

---

### Storybook won't start / "Astro components cannot be used in the browser"

**Error:**
```
Error: Astro components cannot be used in the browser
```

**Cause:**

This typically means the framework isn't properly configured or the middleware isn't running.

**Solution:**

1. Verify `.storybook/main.js` has the framework configured:
   ```javascript
   export default {
     framework: {
       name: '@storybook-astro/framework',
       options: {},
     },
   };
   ```

2. Check that you're running Storybook dev mode (not build):
   ```bash
   npm run dev
   ```

3. Try clearing Storybook's cache:
   ```bash
   rm -rf node_modules/.cache
   npm run dev
   ```

---

## Framework Integration Issues

### Framework components don't render (show blank or error)

**Cause:**

Framework integration may not be configured properly or the glob patterns are too restrictive.

**Solution:**

1. Add integrations to `.storybook/main.js`:
   ```javascript
   import { react, vue, svelte } from '@storybook-astro/framework/integrations';

   export default {
     framework: {
       name: '@storybook-astro/framework',
       options: {
         integrations: [
           react({ include: ['**/react/**'] }),
           vue(),
           svelte(),
         ],
       },
     },
   };
   ```

2. Make sure glob patterns use recursive `**` notation:
   ```javascript
   // ❌ Won't match nested files
   react({ include: ['*/react/*'] })
   
   // ✅ Correct - matches nested files
   react({ include: ['**/react/**'] })
   ```

3. Verify the framework component is in a location matching the glob:
   ```
   src/components/react/Button.jsx  ← matches **/react/**
   src/react/Button.jsx             ← matches **/react/**
   src/Button.jsx                   ← does NOT match **/react/**
   ```

---

## Known Limitations

### Production Builds

Storybook Astro is currently optimized for development. Production builds (`npm run build`) are still more limited than dev mode.

---

## Getting Help

If you encounter an issue not listed here:

1. Check [existing GitHub issues](https://github.com/storybook-astro/storybook-astro/issues)
2. Search [Storybook's GitHub discussions](https://github.com/storybookjs/storybook/discussions)
3. Open a [new GitHub issue](https://github.com/storybook-astro/storybook-astro/issues/new) with:
   - Error message and full stack trace
   - Node.js, npm, Storybook, and Astro versions
   - Reproduction steps or a minimal example
   - Output of `npm ls` to show dependency versions
