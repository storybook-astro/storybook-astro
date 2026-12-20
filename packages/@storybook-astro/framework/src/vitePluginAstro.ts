import { mergeConfig, type InlineConfig, type Plugin } from 'vite';
import type { Integration } from './integrations/index.ts';
import { importAstroConfig } from './importAstroConfig.ts';
import { loadRenderIntegrations, loadUserAstroCompileOptions } from './loadUserAstroConfig.ts';

const ASTRO_PLUGINS_THAT_ARE_SUPPOSEDLY_NOT_NEEDED_IN_STORYBOOK = [
  '@astro/plugin-actions',
  '@astrojs/vite-plugin-astro-ssr-manifest',
  'astro-content-virtual-mod-plugin',
  'astro:actions',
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
  'astro:prefetch',
  'astro:scanner',
  'astro:scripts:page-ssr',
  'astro:server',
  'astro:vite-plugin-env',
  'astro:vite-plugin-file-url'
];

export async function mergeWithAstroConfig(
  config: InlineConfig,
  integrations: Integration[] = [],
  resolveFrom = process.cwd(),
  mode = 'development',
  command: 'build' | 'serve' = 'serve'
) {
  const { getViteConfig } = await importAstroConfig(resolveFrom);
  const renderIntegrations = await loadRenderIntegrations(integrations ?? [], resolveFrom);

  const astroConfig = await getViteConfig(
    {},
    {
      configFile: false,
      ...(await loadUserAstroCompileOptions(resolveFrom)),
      integrations: renderIntegrations
    }
  )({
    mode,
    command
  });

  const filteredPlugins = (astroConfig.plugins!.flat() as (Plugin | null | undefined | false)[])
    .filter((plugin): plugin is Plugin =>
      plugin != null &&
      plugin !== false &&
      !ASTRO_PLUGINS_THAT_ARE_SUPPOSEDLY_NOT_NEEDED_IN_STORYBOOK.includes(plugin.name)
    );

  return mergeConfig(config, {
    ...astroConfig,
    plugins: filteredPlugins
  });
}
