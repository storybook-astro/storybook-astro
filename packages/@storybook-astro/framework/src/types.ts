import type { CompatibleString, Options, StorybookConfig as StorybookConfigBase } from 'storybook/internal/types';
import type { AstroIntegration } from 'astro';
import type { InlineConfig } from 'vite';
import type { AstroDocgenOptions } from './docgen/index.ts';
import type { Integration } from './integrations/index.ts';
import type { SanitizationOptions } from './lib/sanitization.ts';
import type { StoryRulesOptions } from './rules-options.ts';
import type { StorybookFontFamily } from './vitePluginAstroFonts.ts';

type FrameworkName = CompatibleString<'@storybook-astro/framework'>;

export type { AstroDocgenOptions, Integration, SanitizationOptions, StoryRulesOptions, StorybookFontFamily };
export type RenderMode = 'static' | 'server';

export type ServerBuildOptions = {
  authToken?: string;
  authHeader?: string;
};

export type RenderStoryInput = {
  id: string;
  title?: string;
  name?: string;
};

type BaseFrameworkOptions = {
  integrations?: Integration[];
  sanitization?: SanitizationOptions;
  resolveFrom?: string;
  /**
   * Astro font families to resolve and inject as @font-face CSS during story
   * rendering. Pass the same array you have in your `astro.config.ts` under
   * `fonts:`. When set, it replaces the astro.config's fonts, in builds too.
   * The `local` provider isn't supported in development (#244).
   */
  fonts?: StorybookFontFamily[];
  /**
   * Controls the props table and description autodocs generates from a
   * component's frontmatter JSDoc. Pass `false` to turn extraction off
   * entirely (docs/specs/docgen.md).
   */
  docgen?: false | AstroDocgenOptions;
};

export type ServerFrameworkOptions = BaseFrameworkOptions & {
  renderMode: 'server';
  storyRules?: StoryRulesOptions;
  server: ServerBuildOptions & {
    /**
     * The Astro adapter `storybook build` builds the render app with, such as
     * `node({ mode: 'standalone' })` from `@astrojs/node` or `vercel()` from
     * `@astrojs/vercel`. Use the adapter version that matches your Astro.
     */
    adapter: AstroIntegration;
    /**
     * Lets scripts and islands in the built Storybook call the project's Astro
     * actions. Off by default:
     * anyone who can open the Storybook can call them, `authToken` doesn't
     * cover them and the site's middleware doesn't run first. Rendering a
     * component that imports `astro:actions` doesn't need this.
     */
    actions?: boolean;
  };
};

export type StaticFrameworkOptions = BaseFrameworkOptions & {
  renderMode?: 'static';
  storyRules?: StoryRulesOptions;
  server?: never;
};

export type FrameworkOptions = ServerFrameworkOptions | StaticFrameworkOptions;

type StorybookConfigFramework = {
  framework: {
    name: FrameworkName;
    options?: FrameworkOptions;
  };
};

type ViteFinal = (config: InlineConfig, options: Options) => InlineConfig | Promise<InlineConfig>;

export type StorybookConfigVite = {
  viteFinal?: ViteFinal;
};

export type StorybookConfig = Omit<StorybookConfigBase, 'framework'> & StorybookConfigFramework & StorybookConfigVite;
