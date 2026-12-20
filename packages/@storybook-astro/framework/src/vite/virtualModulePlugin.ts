import type { Plugin, Rollup } from 'vite';

type CreateVirtualModuleOptions = {
  pluginName: string;
  virtualModuleId: string;
  load: (this: Rollup.PluginContext, id: string) => string | Promise<string> | undefined;
};

export function createVirtualModule(options: CreateVirtualModuleOptions): Plugin {
  const resolvedVirtualModuleId = `\0${options.virtualModuleId}`;

  return {
    name: options.pluginName,
    resolveId(id) {
      if (id === options.virtualModuleId) {
        return resolvedVirtualModuleId;
      }
    },
    async load(id) {
      if (id === resolvedVirtualModuleId) {
        return options.load.call(this, id);
      }
    }
  } satisfies Plugin;
}
