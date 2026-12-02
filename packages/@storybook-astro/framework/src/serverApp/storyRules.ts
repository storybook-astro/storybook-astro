/// <reference path="../virtual.d.ts" />

import { runWithStoryRules } from '../storyRulesRuntime.ts';
import type { HandlerProps } from '../astroRenderHandler.ts';
import { applyModuleMockSwitches } from './moduleMockSwitches.ts';
import storyRulesConfigModule, {
  storybookAstroStoryRulesConfigFilePath
} from 'virtual:storybook-astro/story-rules';
import { switchedSpecifiers } from 'virtual:storybook-astro/mock-switches';

/**
 * Runs one story's render inside its story rules: their `use()` setups and
 * cleanups, and their module mocks, switched on for the length of `render`.
 * Server mode's render API and static mode's build both render through it.
 */
export function withStoryRules<T>(story: HandlerProps['story'], render: () => Promise<T>) {
  return runWithStoryRules(
    {
      story,
      rulesConfigFilePath: storybookAstroStoryRulesConfigFilePath,
      resolveRulesConfigModule: () => storyRulesConfigModule,
      applyModuleMocks: (moduleMocks) => applyModuleMockSwitches(moduleMocks, switchedSpecifiers)
    },
    render
  );
}
