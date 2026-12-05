import { composeStories, setProjectAnnotations } from 'storybook/preview-api';
import { test, expect } from 'vitest';
import { solidPreviewAnnotations as solidAnnotations } from '../../../solidPreviewAnnotations.ts';
import * as stories from './Accordion.stories.js';

const composedProjectAnnotations = setProjectAnnotations([solidAnnotations]);

const { Default } = composeStories(stories, composedProjectAnnotations);

test('Solid Accordion Default composes with native renderer', () => {
  expect(Default).toBeDefined();
  expect(Default.parameters?.renderer).toBe('solid');
});
