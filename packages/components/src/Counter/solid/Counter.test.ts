import { composeStories, setProjectAnnotations } from 'storybook/preview-api';
import { test, expect } from 'vitest';
import { solidPreviewAnnotations as solidAnnotations } from '../../../solidPreviewAnnotations.ts';
import * as stories from './Counter.stories.js';

const composedProjectAnnotations = setProjectAnnotations([solidAnnotations]);

const { Default } = composeStories(stories, composedProjectAnnotations);

test('Solid Counter Default composes with native renderer', () => {
  expect(Default).toBeDefined();
  expect(Default.parameters?.renderer).toBe('solid');
});
