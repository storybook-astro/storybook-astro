declare module 'virtual:astro-container-renderers' {
  import type { experimental_AstroContainer as AstroContainer } from 'astro/container';

  export function addRenderers(container: AstroContainer): void;
  export function resolveClientModules(specifier: string): string | undefined;
}

declare module 'virtual:storybook-astro-renderer' {
  import type {
    RenderComponentInput,
    RenderMode,
    RenderRequestOptions,
    RenderResponseMessage
  } from '@storybook-astro/renderer/types';

  export function render(
    input: RenderComponentInput,
    options?: RenderRequestOptions
  ): Promise<RenderResponseMessage['data']>;
  export function init(): void;
  export function applyStyles(): void;
  export const isStaticMode: boolean;
  export const renderMode: RenderMode;
}

declare module 'virtual:storybook-astro/sanitize-config' {
  import type { SanitizationOptions } from './lib/sanitization.ts';

  const sanitization: SanitizationOptions | undefined;

  export default sanitization;
}

declare module 'virtual:storybook-astro/story-rules' {
  const configModule: unknown;

  export default configModule;
  export const storybookAstroStoryRulesConfigFilePath: string | undefined;
}

declare module 'virtual:storybook-astro/mock-switches' {
  export const switchedSpecifiers: string[];
}

declare module 'virtual:storybook-astro/server-auth' {
  export const storybookAstroServerAuthToken: string | undefined;
  export const storybookAstroServerAuthHeader: string;
}

declare module 'virtual:storybook-renderer-fallback' {}
