/* eslint n/no-unsupported-features/node-builtins: ["error", {"ignores": ["Request"]}] -- runs in the render app on Node 20+ and Workers */
/// <reference path="../virtual.d.ts" />

import type { APIContext } from 'astro';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { HandlerProps } from '../astroRenderHandler.ts';
import { assertValidSlotValue } from '../lib/reconstruct-component-args.ts';
import { runWithStoryRules } from '../storyRulesRuntime.ts';
import { applyModuleMockSwitches } from './moduleMockSwitches.ts';
import { RENDER_REQUEST_LOCAL, type RenderPages } from './renderRequest.ts';
import storyRulesConfigModule, {
  storybookAstroStoryRulesConfigFilePath
} from 'virtual:storybook-astro/story-rules';
import { switchedSpecifiers } from 'virtual:storybook-astro/mock-switches';
import {
  storybookAstroServerAuthHeader,
  storybookAstroServerAuthToken
} from 'virtual:storybook-astro/server-auth';

/**
 * The `/api` routes of the generated render app. A render runs in this
 * process: the story's render page is rendered through `context.rewrite`, so
 * Astro builds the HTML, styles and island scripts like for any page.
 *
 * This handler is the one place that changes once `@astrojs/runtime` ships a
 * `renderToResponse(Component, { props, slots })`: the rewrite becomes that call.
 */
export function createRenderApi(renderPages: RenderPages) {
  const app = new Hono<{ Bindings: APIContext }>().basePath('/api');
  // Story rules swap module exports for the length of one render, so renders
  // in one process run one at a time.
  let renderQueue = Promise.resolve();

  app.use(
    '*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST'],
      allowHeaders: ['Content-Type', storybookAstroServerAuthHeader]
    })
  );

  // A render returns HTML built from the request's args; the browser mustn't
  // read any response as another type.
  app.use('*', async (context, next) => {
    await next();
    context.header('X-Content-Type-Options', 'nosniff');
  });

  app.get('/', (context) => context.text('OK'));

  // The preview warms the server up with a GET while the Storybook UI loads.
  app.get('/render', (context) => context.body(null, 204));

  app.post('/render', async (context) => {
    if (!isRequestAuthorized(context.req.header(storybookAstroServerAuthHeader))) {
      return context.text('Unauthorized', 401);
    }

    // Only JSON, which a form on another site can't send without a CORS
    // preflight, so a cross-site form can't make this origin render its HTML.
    if (!/^application\/json\b/i.test(context.req.header('content-type') ?? '')) {
      return context.text('The render request must be sent as application/json.', 415);
    }

    let input: HandlerProps;

    try {
      input = (await context.req.json()) as HandlerProps;
    } catch {
      return context.text('The render request body must be JSON.', 400);
    }

    if (typeof input !== 'object' || input === null) {
      return context.text('The render request body must be a JSON object.', 400);
    }

    if (input.node !== undefined) {
      try {
        assertValidSlotValue(input.node, 'node');
      } catch (error) {
        return context.text(error instanceof Error ? error.message : String(error), 400);
      }
    }

    // Own keys only, so an id like `constructor` doesn't find Object.prototype's.
    const pageFor = (pages: Record<string, string>, key: string | undefined) =>
      key !== undefined && Object.hasOwn(pages, key) ? pages[key] : undefined;
    const page = pageFor(renderPages.stories, input.story?.id) ?? pageFor(renderPages.components, input.component);

    if (!page) {
      return context.text(`No server render page for ${input.story?.id ?? input.component}`, 404);
    }

    const renderStory = () =>
      runWithStoryRules(
        {
          story: input.story,
          rulesConfigFilePath: storybookAstroStoryRulesConfigFilePath,
          resolveRulesConfigModule: () => storyRulesConfigModule,
          applyModuleMocks: (moduleMocks) => applyModuleMockSwitches(moduleMocks, switchedSpecifiers)
        },
        async () => {
          // The page reads the request from `locals`, which a rewrite keeps;
          // requested directly, without it, the page answers 404.
          (context.env.locals as Record<string, unknown>)[RENDER_REQUEST_LOCAL] = input;

          // A fresh request: Astro can't rewrite one whose body was already read.
          const response = await context.env.rewrite(new Request(new URL(page, context.req.url)));

          return { status: response.status, html: await response.text() };
        }
      );
    const result = renderQueue.then(renderStory, renderStory);

    renderQueue = result.then(
      () => undefined,
      () => undefined
    );

    let rendered: { status: number; html: string };

    try {
      rendered = await result;
    } catch (error) {
      // Such as a mock the story rules can't apply.
      console.error(error);

      return context.text(error instanceof Error ? error.message : String(error), 500);
    }

    // An error message can echo the request (component and slot names), so it
    // goes back as plain text, never as HTML on the Storybook origin.
    if (rendered.status !== 200) {
      return context.text(rendered.html, rendered.status as 500);
    }

    // Astro starts every page with a doctype; the preview injects a fragment.
    return context.html(rendered.html.replace(/^<!DOCTYPE html>/i, ''));
  });

  return app;
}

/** Checks the incoming auth header against the configured render-server token. */
function isRequestAuthorized(headerValue: string | undefined) {
  if (!storybookAstroServerAuthToken) {
    return true;
  }

  let token = headerValue?.trim();

  if (storybookAstroServerAuthHeader === 'authorization' && token?.startsWith('Bearer ')) {
    token = token.slice('Bearer '.length).trim();
  }

  return Boolean(token) && isSecureEqual(token!, storybookAstroServerAuthToken);
}

/** Compares tokens in constant time, without `node:crypto` so it runs on any host. */
function isSecureEqual(actual: string, expected: string) {
  if (actual.length !== expected.length) {
    return false;
  }

  let difference = 0;

  for (let index = 0; index < actual.length; index++) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }

  return difference === 0;
}
