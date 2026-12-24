import { mergeConfig, type InlineConfig, type Plugin } from 'vite';
import type { Integration } from './integrations/index.ts';
import { importAstroConfig } from './importAstroConfig.ts';
import { loadRenderIntegrations, loadUserAstroCompileOptions } from './loadUserAstroConfig.ts';
import { placeholderAstroAdapter } from './placeholderAstroAdapter.ts';
import { vitePluginNoPrefetch } from './vite/vitePluginNoPrefetch.ts';

const ASTRO_PLUGINS_THAT_ARE_SUPPOSEDLY_NOT_NEEDED_IN_STORYBOOK = [
  '@astro/plugin-actions',
  '@astrojs/vite-plugin-astro-ssr-manifest',
  'astro-content-virtual-mod-plugin',
  'astro:build:normal',
  'astro:container',
  'astro:content-asset-propagation',
  'astro:content-imports',
  'astro:content-listen',
  'astro:dev-toolbar',
  'astro:head-metadata',
  'astro:html',
  'astro:i18n',
  'astro:integration-container',
  'astro:jsx',
  'astro:markdown',
  'astro:postprocess',
  'astro:scanner',
  'astro:scripts:page-ssr',
  'astro:server',
  'astro:vite-plugin-env',
  'astro:vite-plugin-file-url'
];

// `@astrojs/mdx`, which Starlight adds too, compiles every `.mdx` file into an
// Astro component. The `.mdx` files in Storybook's preview are docs pages that
// `@storybook/addon-docs` compiles, and a file compiled twice fails to parse
// (issue #422). Without that addon, `@astrojs/mdx` is what compiles an `.mdx`
// file a story imports, so its plugins stay. The servers that render stories
// keep these plugins, for components that import MDX.
const ASTRO_MDX_PLUGINS = [
  '@astrojs/mdx-postprocess',
  // `@astrojs/mdx` 8
  '@mdx-js/rolldown',
  // `@astrojs/mdx` before 8
  '@mdx-js/rollup'
];

export async function mergeWithAstroConfig(
  config: InlineConfig,
  integrations: Integration[] = [],
  resolveFrom = process.cwd(),
  mode = 'development',
  command: 'build' | 'serve' = 'serve',
  addonDocsCompilesMdx = false
) {
  const { getViteConfig } = await importAstroConfig(resolveFrom);
  const renderIntegrations = await loadRenderIntegrations(integrations ?? [], resolveFrom);

  const astroConfig = await getViteConfig(
    {},
    {
      configFile: false,
      ...(await loadUserAstroCompileOptions(resolveFrom)),
      integrations: renderIntegrations,
      adapter: placeholderAstroAdapter,
      // Starlight turns prefetching on unless the config sets it. The preview
      // runs the page scripts integrations add, and has no pages to prefetch.
      prefetch: false
    }
  )({
    mode,
    command
  });

  const filteredPlugins = (astroConfig.plugins!.flat() as (Plugin | null | undefined | false)[])
    .filter((plugin): plugin is Plugin =>
      plugin != null &&
      plugin !== false &&
      !ASTRO_PLUGINS_THAT_ARE_SUPPOSEDLY_NOT_NEEDED_IN_STORYBOOK.includes(plugin.name) &&
      !(addonDocsCompilesMdx && ASTRO_MDX_PLUGINS.includes(plugin.name))
    )
    .map((plugin) => (plugin.name === 'astro:actions' ? withoutServerRestart(plugin) : plugin));

  return mergeConfig(config, {
    ...astroConfig,
    plugins: [vitePluginNoPrefetch(), ...filteredPlugins]
  });
}

/**
 * Astro's `astro:actions` plugin, which a UI framework component or a script
 * imports its actions from in the browser. It also restarts the dev server when
 * the project's actions file is added or removed, which is for Astro's own
 * server, not Storybook's.
 */
function withoutServerRestart(plugin: Plugin): Plugin {
  return { ...plugin, configureServer: undefined };
}
