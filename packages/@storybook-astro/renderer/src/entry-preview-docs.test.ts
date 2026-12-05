import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('storybook/internal/preview-api', () => ({
  emitTransformCode: () => {},
  useEffect: () => {}
}));

/** The docs decorators a preview started with these features gets. */
async function docsDecoratorsWith(features: Record<string, unknown> | undefined) {
  vi.stubGlobal('FEATURES', features);
  vi.resetModules();
  const { decorators } = await import('./entry-preview-docs.ts');

  return decorators.map((decorator) => decorator.name);
}

describe('the Code panel snippet', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The decorator itself skips the stories Storybook fills a snippet for, so
  // a story Storybook has none for still gets one (issue #444).
  test('comes from the source decorator on Storybook 11 with live snippets on', async () => {
    expect(
      await docsDecoratorsWith({ docgenServer: true, experimentalLiveServerSnippets: true })
    ).toEqual(['sourceDecorator']);
  });

  test('comes from the source decorator when the preview has no features', async () => {
    expect(await docsDecoratorsWith(undefined)).toEqual(['sourceDecorator']);
  });
});
