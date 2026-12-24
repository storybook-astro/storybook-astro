import { screen } from '@testing-library/dom';
import { test, expect } from 'vitest';
import { composeStories, renderStory } from '@storybook-astro/framework/testing';
import * as stories from './CounterIsland.stories.js';

const { Default } = composeStories(stories);

test('the island renders on the server', async () => {
  await renderStory(Default);
  expect(screen.getByRole('button')).toHaveTextContent('Astro island: 0');
});
