import type { Integration } from './integrations/index.ts';
import { createVirtualModule } from './vite/virtualModulePlugin.ts';

export function viteStorybookRendererFallbackPlugin(integrations: Integration[]) {
  const safeIntegrations = integrations ?? [];

  return createVirtualModule({
    pluginName: 'storybook-renderer-fallback',
    virtualModuleId: 'virtual:storybook-renderer-fallback',
    async load() {
      const exports: string[] = [];

      for (const integration of safeIntegrations) {
        const entry = integration.storybookEntryPreview;

        if (!entry) {
          if (integration.storybookRendererError) {
            exports.push(missingRendererStub(integration.name, integration.storybookRendererError));
          }
          continue;
        }

        if (!integration.fromAstroConfig) {
          exports.push(`export * as ${integration.name} from '${entry}';`);
          continue;
        }

        // A framework from `astro.config` may have islands but no Storybook
        // renderer installed, an old one without this entry (Vite throws
        // then), or one that fails to load. Every story imports this module,
        // so such a renderer must fail only the stories delegated to it: ask
        // Vite whether it resolves, and import it only when a story needs it.
        let problem: string | undefined;

        try {
          if (!(await this.resolve(entry))) {
            problem = `Story uses parameters.renderer: '${integration.name}', but ${packageName(entry)} isn't installed. Install it to render this story.`;
          }
        } catch (error) {
          problem = `Story uses parameters.renderer: '${integration.name}', but ${entry} can't be loaded: ${error instanceof Error ? error.message : String(error)}`;
        }

        exports.push(
          problem ? missingRendererStub(integration.name, problem) : lazyRenderer(integration.name, entry)
        );
      }

      return exports.join('\n');
    }
  });
}

function missingRendererStub(name: string, message: string) {
  const quoted = JSON.stringify(message);

  return [
    `export const ${name} = {`,
    `  render() { throw new Error(${quoted}); },`,
    `  renderToCanvas() { throw new Error(${quoted}); }`,
    '};'
  ].join('\n');
}

// Loads the renderer when a story first delegates to it. Storybook calls
// `renderToCanvas` first (`render.tsx`), which calls `render` through
// `storyFn`, so `render` can stay synchronous. The first load can take
// seconds in dev, so a story the user has left meanwhile (Storybook aborted
// its render, #271) doesn't mount over the story they moved to.
function lazyRenderer(name: string, entry: string) {
  const failure = JSON.stringify(`Story uses parameters.renderer: '${name}', but ${entry} failed to load: `);

  return [
    `let ${name}Renderer;`,
    `export const ${name} = {`,
    `  render(args, context) { return ${name}Renderer.render(args, context); },`,
    '  async renderToCanvas(context, canvasElement) {',
    `    ${name}Renderer ??= await import('${entry}').catch((error) => {`,
    `      throw new Error(${failure} + error.message, { cause: error });`,
    '    });',
    '',
    '    if (context.storyContext?.abortSignal?.aborted) {',
    '      return;',
    '    }',
    '',
    `    return ${name}Renderer.renderToCanvas(context, canvasElement);`,
    '  }',
    '};'
  ].join('\n');
}

// `@storybook/react/entry-preview` → `@storybook/react`.
function packageName(specifier: string) {
  const parts = specifier.split('/');

  return parts.slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
}
