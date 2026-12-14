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
        // renderer installed, or an old one without this entry (Vite throws
        // then). Ask Vite, which resolves the export line, so a renderer it
        // can't load fails only the stories delegated to it: this module is
        // imported by every story.
        let problem: string | undefined;

        try {
          if (!(await this.resolve(entry))) {
            problem = `Story uses parameters.renderer: '${integration.name}', but ${packageName(entry)} isn't installed. Install it to render this story.`;
          }
        } catch (error) {
          problem = `Story uses parameters.renderer: '${integration.name}', but ${entry} can't be loaded: ${error instanceof Error ? error.message : String(error)}`;
        }

        exports.push(
          problem
            ? missingRendererStub(integration.name, problem)
            : `export * as ${integration.name} from '${entry}';`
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

// `@storybook/react/entry-preview` → `@storybook/react`.
function packageName(specifier: string) {
  const parts = specifier.split('/');

  return parts.slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
}
