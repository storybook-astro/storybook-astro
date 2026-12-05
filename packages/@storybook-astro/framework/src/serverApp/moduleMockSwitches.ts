import { getStoryModuleMockExports, type StoryModuleMocks } from '../module-mocks.ts';

/** A factory mock's exports, or the replacement module a path mock points at. */
type ActiveMock = { exports?: Record<string, unknown>; replacement: string };
type ApplyMock = (mock: ActiveMock | undefined) => void;

const switchesBySpecifier = new Map<string, ApplyMock[]>();
const activeMocks = new Map<string, ActiveMock>();
// Renders run one at a time, so this belongs to the current render.
let mockErrorWhileLoading: unknown;

/** Called by each generated switch module (vite/vitePluginModuleMockSwitches.ts) when it loads. */
export function registerModuleMockSwitch(specifier: string, applyMock: ApplyMock) {
  switchesBySpecifier.set(specifier, [...(switchesBySpecifier.get(specifier) ?? []), applyMock]);

  // Astro loads a render page on its first request, so a module can load in
  // the middle of a mocked render; it starts out mocked like the rest.
  const activeMock = activeMocks.get(specifier);

  if (activeMock) {
    // Thrown here, the error would fail the module, and Node would keep that
    // failure for every later render of the page. The module loads real
    // instead, and the render fails when its mocks are undone.
    try {
      applyMock(activeMock);
    } catch (error) {
      mockErrorWhileLoading ??= error;
    }
  }
}

/**
 * Points every switch for a mocked specifier at the story's mock; returns how
 * to undo it. If one mock can't be applied, the ones already applied are undone
 * before the error reaches the render, so later stories get the real modules.
 *
 * `switchedSpecifiers` are the ones the build found in the rules file; a mock
 * of any other module fails the render rather than leave the real one running.
 */
export function applyModuleMockSwitches(
  moduleMocks: StoryModuleMocks,
  switchedSpecifiers: readonly string[]
): () => void {
  for (const specifier of moduleMocks.keys()) {
    if (!switchedSpecifiers.includes(specifier)) {
      throw new Error(
        `[storybook-astro] The server build can't mock ${specifier}: it found no mock('${specifier}', ...) call. Call mock() with the module as a string literal, in the rules file or a module it imports with a relative path.`
      );
    }
  }

  mockErrorWhileLoading = undefined;

  const restore = () => {
    for (const specifier of moduleMocks.keys()) {
      activeMocks.delete(specifier);

      for (const applyMock of switchesBySpecifier.get(specifier) ?? []) {
        applyMock(undefined);
      }
    }

    const error = mockErrorWhileLoading;

    mockErrorWhileLoading = undefined;

    if (error) {
      throw error;
    }
  };

  try {
    for (const [specifier, mockEntry] of moduleMocks) {
      const mock = { exports: getStoryModuleMockExports(mockEntry), replacement: mockEntry.replacement };

      activeMocks.set(specifier, mock);

      for (const applyMock of switchesBySpecifier.get(specifier) ?? []) {
        applyMock(mock);
      }
    }
  } catch (error) {
    try {
      restore();
    } catch {
      // The error being thrown already fails the render.
    }

    throw error;
  }

  return restore;
}
