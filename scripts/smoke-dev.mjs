/**
 * Runs `storybook dev` in a smoke test project and checks what no build or
 * Vitest run covers: that Vite can serve the preview page and its
 * scripts, and that a React story and a React island in an Astro story render
 * and respond to clicks (#397).
 *
 * Usage: node scripts/smoke-dev.mjs <project directory>
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { chromium } from '@playwright/test';

const STARTUP_TIMEOUT_MS = 90_000;
const RENDER_TIMEOUT_MS = 45_000;

const STORIES = [
  { id: 'smoke-button--primary', text: 'Primary button' },
  { id: 'smoke-counter--default', text: 'React story: 0', afterClick: 'React story: 1' },
  { id: 'smoke-counterisland--default', text: 'Astro island: 0', afterClick: 'Astro island: 1' }
];

const projectDir = path.resolve(process.argv[2] ?? '.');
const port = await findFreePort();
const baseUrl = `http://localhost:${port}`;
let serverLog = '';

// Its own process group, so stopping it also stops the processes it starts.
const storybook = spawn(
  path.join(projectDir, 'node_modules/.bin/storybook'),
  ['dev', '--ci', '--exact-port', '--port', String(port)],
  { cwd: projectDir, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
);

for (const stream of [storybook.stdout, storybook.stderr]) {
  stream.on('data', (chunk) => {
    serverLog += chunk;
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopStorybook();
    // The handler is gone now, so this ends the process as the signal would have.
    process.kill(process.pid, signal);
  });
}

try {
  await waitForStorybook();
  await checkPreviewPage();
  await checkStories();
} catch (error) {
  console.error(serverLog);
  console.error(error);
  process.exitCode = 1;
} finally {
  stopStorybook();
}

async function findFreePort() {
  const server = createServer();

  await new Promise((resolve, reject) => server.once('error', reject).listen(0, resolve));
  const { port } = server.address();

  await new Promise((resolve) => server.close(resolve));

  return port;
}

async function waitForStorybook() {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (storybook.exitCode !== null) {
      throw new Error(`storybook dev exited with code ${storybook.exitCode}`);
    }

    const response = await fetch(`${baseUrl}/index.json`).catch(() => undefined);

    if (response?.ok) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`storybook dev didn't start within ${STARTUP_TIMEOUT_MS / 1000} seconds`);
}

/** #139 answered every request for iframe.html with a 500 while the server itself looked fine. */
async function checkPreviewPage() {
  const html = await fetchOk('/iframe.html');
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(([, src]) =>
    src.replaceAll('&amp;', '&')
  );

  if (scripts.length === 0) {
    throw new Error('iframe.html loads no scripts');
  }

  for (const src of scripts) {
    await fetchOk(src);
  }

  process.stdout.write(`iframe.html and its ${scripts.length} scripts load\n`);
}

async function fetchOk(url) {
  const response = await fetch(new URL(url, baseUrl));
  const body = await response.text();

  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}:\n${body.slice(0, 2000)}`);
  }

  return body;
}

async function checkStories() {
  const browser = await chromium.launch();

  try {
    for (const story of STORIES) {
      await checkStory(browser, story);
      process.stdout.write(`${story.id} renders\n`);
    }
  } finally {
    await browser.close();
  }
}

async function checkStory(browser, { id, text, afterClick }) {
  const page = await browser.newPage();
  const problems = [];

  page.on('pageerror', (error) => problems.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 400) {
      problems.push(`${response.status()} ${response.url()}`);
    }
  });

  try {
    await page.goto(`${baseUrl}/iframe.html?id=${id}&viewMode=story`);
    await page.getByRole('button', { name: text }).waitFor({ timeout: RENDER_TIMEOUT_MS });

    if (afterClick) {
      await clickUntilCounted(page, afterClick);
    }
  } catch (error) {
    throw new Error(`${id} failed. Page errors:\n${problems.join('\n') || 'none'}`, {
      cause: error
    });
  } finally {
    await page.close();
  }
}

/** An island's server HTML is on the page before React hydrates it, so an early click does nothing. */
async function clickUntilCounted(page, afterClick) {
  const deadline = Date.now() + RENDER_TIMEOUT_MS;
  const counted = page.getByRole('button', { name: afterClick });

  while (Date.now() < deadline) {
    await page.getByRole('button').click();

    if (await counted.waitFor({ timeout: 1000 }).then(() => true, () => false)) {
      return;
    }
  }

  throw new Error(`Clicking the button never showed "${afterClick}"`);
}

function stopStorybook() {
  try {
    process.kill(-storybook.pid, 'SIGTERM');
  } catch {
    // It already exited.
  }
}
