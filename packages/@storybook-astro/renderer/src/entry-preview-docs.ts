import { sourceDecorator } from './docs/sourceDecorator.ts';
import './docs/registerPrintHole.ts';

// On every Storybook version. On Storybook 11 with the Docgen Server and live
// snippets on, Storybook emits the story docs provider's snippet, filled with
// the changed args (issue #444), and the decorator skips a story whose provider
// snippet is the one it prints for the story as written and has a template. Any other story, such
// as one whose args use an imported fixture or one with args set in
// preview.js, keeps the snippet the decorator generates from its args.
export const decorators = [sourceDecorator];
