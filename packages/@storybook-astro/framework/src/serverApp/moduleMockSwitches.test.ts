import { expect, test } from 'vitest';
import { createInlineStoryModuleMock, type StoryModuleMocks } from '../module-mocks.ts';
import { applyModuleMockSwitches, registerModuleMockSwitch } from './moduleMockSwitches.ts';

// Every specifier these tests mock, as the build found them in the rules file.
const switchedSpecifiers = ['./githubClient.ts', './npmClient.ts', './broken.ts', './lateBroken.ts'];

function storyMocks(specifier: string, exports: Record<string, unknown>): StoryModuleMocks {
  return new Map([[specifier, createInlineStoryModuleMock(exports)]]);
}

/** Stands in for a generated switch module: its live export, and how to flip it. */
function loadSwitchModule(specifier: string) {
  const module = { fetchStars: (): number => 66 };
  const realFetchStars = module.fetchStars;

  registerModuleMockSwitch(specifier, (mock) => {
    module.fetchStars = (mock?.exports?.fetchStars as typeof realFetchStars) ?? realFetchStars;
  });

  return module;
}

test('a story mock replaces the module for one render, then the real module is back', () => {
  const githubClient = loadSwitchModule('./githubClient.ts');
  const restore = applyModuleMockSwitches(storyMocks('./githubClient.ts', { fetchStars: () => 2413 }), switchedSpecifiers);

  expect(githubClient.fetchStars()).toBe(2413);

  restore();

  expect(githubClient.fetchStars()).toBe(66);
});

test('a module that first loads during a mocked render starts out mocked', () => {
  // A render page loads on its first request, after the story's mocks are applied.
  const restore = applyModuleMockSwitches(storyMocks('./npmClient.ts', { fetchStars: () => 2413 }), switchedSpecifiers);
  const npmClient = loadSwitchModule('./npmClient.ts');

  expect(npmClient.fetchStars()).toBe(2413);

  restore();

  expect(npmClient.fetchStars()).toBe(66);
});

test("a mock that can't be applied undoes the story's other mocks", () => {
  const githubClient = loadSwitchModule('./githubClient.ts');

  registerModuleMockSwitch('./broken.ts', (mock) => {
    if (mock) {
      throw new Error('replacement not in this build');
    }
  });

  const mocks: StoryModuleMocks = new Map([
    ['./githubClient.ts', createInlineStoryModuleMock({ fetchStars: () => 2413 })],
    ['./broken.ts', createInlineStoryModuleMock({})]
  ]);

  expect(() => applyModuleMockSwitches(mocks, switchedSpecifiers)).toThrow('replacement not in this build');
  expect(githubClient.fetchStars()).toBe(66);
});

test("a mock that can't be applied while its module loads fails that render only", () => {
  const mocks: StoryModuleMocks = new Map([['./lateBroken.ts', createInlineStoryModuleMock({})]]);
  const restore = applyModuleMockSwitches(mocks, switchedSpecifiers);

  // The render page loads mid-render; its module must still load.
  expect(() =>
    registerModuleMockSwitch('./lateBroken.ts', (mock) => {
      if (mock) {
        throw new Error("can't mock it");
      }
    })
  ).not.toThrow();
  expect(restore).toThrow("can't mock it");

  // The next render without the mock is fine.
  expect(applyModuleMockSwitches(new Map(), switchedSpecifiers)).not.toThrow();
});

test("a mock of a module the build found no mock() call for fails the render instead of running the real one", () => {
  const githubClient = loadSwitchModule('./githubClient.ts');
  const mocks: StoryModuleMocks = new Map([
    ['./githubClient.ts', createInlineStoryModuleMock({ fetchStars: () => 2413 })],
    ['./unlisted.ts', createInlineStoryModuleMock({})]
  ]);

  expect(() => applyModuleMockSwitches(mocks, switchedSpecifiers)).toThrow(
    "The server build can't mock ./unlisted.ts"
  );
  expect(githubClient.fetchStars()).toBe(66);
});
