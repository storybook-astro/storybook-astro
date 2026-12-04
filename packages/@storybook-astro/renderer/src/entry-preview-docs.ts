import { sourceDecorator } from './docs/sourceDecorator.ts';
import './docs/registerPrintHole.ts';

// On every Storybook version. On Storybook 11 with the Docgen Server and live
// snippets on, Storybook emits the story docs provider's snippet, filled with
// the changed args (issue #444), and the decorator skips the stories it has a
// snippet for. A story it can't write one for, such as one whose args use an
// imported fixture, keeps the snippet the decorator generates from its args.
export const decorators = [sourceDecorator];
