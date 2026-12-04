import { sourceDecorator } from './docs/sourceDecorator.ts';
import './docs/registerPrintHole.ts';

// On Storybook 11 with the Docgen Server and live snippets on, core fills the
// story docs provider's snippet template with the changed args, and warns when
// it can't print one (issue #444). The decorator's emit would replace that
// snippet in the Code panel, so it stays out, as React's `jsxDecorator` does.
// Storybook 10.6 names its flag `experimentalDocgenServer` and has no
// templates, so it keeps the decorator.
const features = (globalThis as { FEATURES?: Record<string, unknown> }).FEATURES;
const storybookFillsSnippets = Boolean(
  features?.docgenServer && features.experimentalLiveServerSnippets
);

export const decorators = storybookFillsSnippets ? [] : [sourceDecorator];
