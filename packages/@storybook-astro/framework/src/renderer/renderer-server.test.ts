import { afterEach, describe, expect, test, vi } from 'vitest';
import { createServerRenderer } from './renderer-server.ts';

const renderPayload = {
  component: '/src/components/Button.astro',
  args: { label: 'Click' },
  slots: {},
  story: undefined
};

describe('createServerRenderer', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('sends bearer auth header with default authorization header', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      text: async () => '<div>rendered</div>'
    }));

    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-1' });

    const renderer = createServerRenderer({
      authToken: 'secret'
    });

    const story = new AbortController();
    const removeListener = vi.spyOn(story.signal, 'removeEventListener');

    await expect(
      renderer.render(renderPayload, { signal: story.signal, timeoutMs: 1000 })
    ).resolves.toEqual({
      id: 'uuid-1',
      html: '<div>rendered</div>',
      styles: []
    });
    // A settled request stops listening on the story's signal, so rerenders
    // don't pile up listeners on it.
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      './api/render',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer secret'
        }
      })
    );
  });

  test("reads the render's time from Server-Timing, among entries a host added", async () => {
    const renderedWith = async (serverTiming: string) => {
      vi.stubGlobal('fetch', async () => new Response('<p></p>', { headers: { 'Server-Timing': serverTiming } }));

      return (await createServerRenderer().render(renderPayload)).serverMs;
    };

    expect(await renderedWith('cdn-cache;desc=MISS, astro-render;dur=42.5, edge;dur=3')).toBe(42.5);
    expect(await renderedWith('edge;dur=3')).toBeUndefined();
  });

  test('uses custom auth header without bearer prefix', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      text: async () => '<div>ok</div>'
    }));

    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-2' });

    const renderer = createServerRenderer({
      authToken: 'token-123',
      authHeader: 'x-storybook-token'
    });

    await renderer.render(renderPayload, { timeoutMs: 1000 });

    expect(fetchMock).toHaveBeenCalledWith(
      './api/render',
      expect.objectContaining({
        headers: {
          'content-type': 'application/json',
          'x-storybook-token': 'token-123'
        }
      })
    );
  });

  test('throws a clear error when server rejects auth', async () => {
    vi.stubGlobal('fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => ''
      }))
    );
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-3' });

    const renderer = createServerRenderer({
      authToken: 'wrong'
    });

    await expect(renderer.render(renderPayload, { timeoutMs: 1000 })).rejects.toThrow(
      'Astro rendering server rejected the request with 401.'
    );
  });

  test("a failed render shows the server's error message", async () => {
    vi.stubGlobal('fetch',
      vi.fn(async () => ({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: async () => 'Wrapper.astro is not part of this story\'s server build. Import it in the story file or the preview.\n'
      }))
    );
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-4' });

    await expect(createServerRenderer({}).render(renderPayload, { timeoutMs: 1000 })).rejects.toThrow(
      "Server responded with 500: Wrapper.astro is not part of this story's server build. Import it in the story file or the preview."
    );
  });

  test('cancels the request when Storybook removes the story (issue #342)', async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          requestSignal = init.signal;
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        })
    );

    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-4' });

    const story = new AbortController();
    const renderer = createServerRenderer();
    const rendering = renderer.render(renderPayload, { signal: story.signal, timeoutMs: 1000 });

    story.abort();

    await expect(rendering).rejects.toMatchObject({ name: 'AbortError' });
    expect(requestSignal?.aborted).toBe(true);
  });

  test('doesn\'t send a request for a story Storybook has already removed (issue #342)', async () => {
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    const story = new AbortController();

    story.abort();

    const renderer = createServerRenderer();

    await expect(
      renderer.render(renderPayload, { signal: story.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('still reports a timed-out request as an unreachable server', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch',
      vi.fn(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () =>
              reject(new DOMException('The operation was aborted.', 'AbortError'))
            );
          })
      )
    );
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-5' });
    // A Storybook served under a subpath.
    vi.stubGlobal('document', { baseURI: 'https://example.com/sb/iframe.html' });

    const renderer = createServerRenderer();
    const rendering = renderer.render(renderPayload, {
      signal: new AbortController().signal,
      timeoutMs: 1000
    });
    const failure = expect(rendering).rejects.toMatchObject({
      name: 'AstroRenderServerUnavailableError',
      message: expect.stringContaining('at https://example.com/sb/api.')
    });

    await vi.advanceTimersByTimeAsync(1000);
    await failure;
  });

  test('a response whose body stalls after its headers still times out', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch',
      vi.fn(async (_url: string, init: { signal: AbortSignal }) => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: () =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () =>
              reject(new DOMException('The operation was aborted.', 'AbortError'))
            );
          })
      }))
    );
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-6' });
    // A Storybook served under a subpath.
    vi.stubGlobal('document', { baseURI: 'https://example.com/sb/iframe.html' });

    const rendering = createServerRenderer().render(renderPayload, { timeoutMs: 1000 });
    const failure = expect(rendering).rejects.toMatchObject({ name: 'AstroRenderServerUnavailableError' });

    await vi.advanceTimersByTimeAsync(1000);
    await failure;
  });
});
