import type { APIContext } from 'astro';
import { expect, test, vi } from 'vitest';
import { createRenderApi } from './renderApi.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

vi.mock('virtual:storybook-astro/server-auth', () => ({
  storybookAstroServerAuthToken: undefined,
  storybookAstroServerAuthHeader: 'authorization'
}));

// A story rule whose `use()` takes 100 ms.
vi.mock('./storyRules.ts', () => ({
  withStoryRules: async (_story: unknown, render: () => Promise<unknown>) => {
    await wait(100);

    return render();
  }
}));

test("a render's Server-Timing includes its story rules but not its wait for the render before it", async () => {
  const app = createRenderApi({ stories: { 'card--default': '/render/0' }, components: {} });
  const render = async () => {
    const response = await app.request(
      '/api/render',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ component: 'Card.astro', story: { id: 'card--default' } })
      },
      { locals: {}, rewrite: async () => new Response('<p></p>') } as unknown as APIContext
    );

    return Number(/^astro-render;dur=([\d.]+)$/.exec(response.headers.get('server-timing')!)![1]);
  };

  for (const duration of await Promise.all([render(), render()])) {
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(180);
  }
});
