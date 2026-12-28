import { afterEach, describe, expect, test, vi } from 'vitest';
import { lockNonTextSlotControls, seedSlotArgs, slotArgName, splitStoryArgs } from './slotArgs.ts';

const slotArgTypes = {
  [slotArgName('default')]: { name: 'default', control: { type: 'text' } },
  [slotArgName('footer')]: { name: 'footer', control: { type: 'text' } }
};

describe('slotArgName', () => {
  test('is a key Storybook keeps in the URL', () => {
    // Storybook's validateArgs only writes keys matching this to the URL.
    expect(slotArgName('footer')).toMatch(/^[a-zA-Z0-9 _-]*$/);
  });

  test('splitStoryArgs folds the URL-safe key into the slots', () => {
    expect(splitStoryArgs({ 'slot-footer': 'Footer' })).toEqual({
      props: {},
      slots: { footer: 'Footer' }
    });
  });
});

describe('splitStoryArgs', () => {
  test('separates props from slot content', () => {
    expect(splitStoryArgs({ title: 'Hello', slots: { default: '<p>Body</p>' } })).toEqual({
      props: { title: 'Hello' },
      slots: { default: '<p>Body</p>' }
    });
  });

  test('folds a slot edited in Controls into the slots, over the story\'s own content', () => {
    const args = {
      title: 'Hello',
      slots: { default: '<p>Body</p>', footer: '<b>OK</b>' },
      [slotArgName('default')]: '<p>Edited</p>'
    };

    expect(splitStoryArgs(args)).toEqual({
      props: { title: 'Hello' },
      slots: { default: '<p>Edited</p>', footer: '<b>OK</b>' }
    });
  });

  test('adds a slot the story left empty', () => {
    expect(splitStoryArgs({ [slotArgName('footer')]: 'Footer' })).toEqual({
      props: {},
      slots: { footer: 'Footer' }
    });
  });

  test('a play function\'s change to args.slots shows while the slot control is unedited', () => {
    const initialArgs = {
      slots: { default: '<p>Body</p>' },
      [slotArgName('default')]: '<p>Body</p>'
    };
    const args = { ...initialArgs, slots: { default: '<p>From updateArgs</p>' } };

    expect(splitStoryArgs(args, initialArgs).slots).toEqual({ default: '<p>From updateArgs</p>' });
  });

  test('a slot edited in Controls still wins over a changed args.slots', () => {
    const initialArgs = {
      slots: { default: '<p>Body</p>' },
      [slotArgName('default')]: '<p>Body</p>'
    };
    const args = {
      slots: { default: '<p>From updateArgs</p>' },
      [slotArgName('default')]: '<p>Edited</p>'
    };

    expect(splitStoryArgs(args, initialArgs).slots).toEqual({ default: '<p>Edited</p>' });
  });

  test('a text edit never replaces a component the story put in the slot', () => {
    const Badge = () => {};
    const initialArgs = { slots: { default: Badge } };
    const args = { slots: { default: Badge }, [slotArgName('default')]: 'typed text' };

    expect(splitStoryArgs(args, initialArgs).slots).toEqual({ default: Badge });
  });

  test('ignores a slots arg that isn\'t an object', () => {
    expect(splitStoryArgs({ slots: 'nope' }).slots).toEqual({});
  });
});

describe('seedSlotArgs', () => {
  test('starts each slot control at the story\'s text content', () => {
    const seeded = seedSlotArgs({
      argTypes: slotArgTypes,
      initialArgs: { slots: { default: '<p>Body</p>', missing: 'not a slot the docgen found' } }
    } as never);

    expect(seeded).toEqual({ [slotArgName('default')]: '<p>Body</p>' });
  });

  test('leaves a slot holding a component unseeded', () => {
    const component = () => {};

    expect(
      seedSlotArgs({ argTypes: slotArgTypes, initialArgs: { slots: { default: component } } } as never)
    ).toEqual({});
  });
});

describe('lockNonTextSlotControls', () => {
  test('removes the control from a slot whose story content isn\'t text', () => {
    const argTypes = lockNonTextSlotControls({
      argTypes: slotArgTypes,
      initialArgs: { slots: { default: [{ component: 'Card' }], footer: '<b>OK</b>' } }
    } as never);

    expect(argTypes[slotArgName('default')].control).toEqual({ disable: true });
    expect(argTypes[slotArgName('footer')].control).toEqual({ type: 'text' });
  });

  test('hides the slots row when every slot has its own control', () => {
    const argTypes = lockNonTextSlotControls({
      argTypes: slotArgTypes,
      initialArgs: { slots: { default: '<p>Body</p>' } }
    } as never);

    expect(argTypes.slots).toEqual({ control: { disable: true }, table: { disable: true } });
  });

  test('keeps the slots row, without its JSON editor, for a project that asks for it', () => {
    const argTypes = lockNonTextSlotControls({
      argTypes: { ...slotArgTypes, slots: { name: 'slots', table: { category: 'content', disable: false } } },
      initialArgs: { slots: { default: '<p>Body</p>' } }
    } as never);

    expect(argTypes.slots).toEqual({
      name: 'slots',
      control: { disable: true },
      table: { category: 'content', disable: false }
    });
  });

  /** A story with two text slots, whose default slot's row the project changed. */
  const storyWith = (row: object, parameters: object = {}) =>
    lockNonTextSlotControls({
      argTypes: { ...slotArgTypes, [slotArgName('default')]: { ...slotArgTypes[slotArgName('default')], ...row } },
      initialArgs: { slots: { default: '<p>Body</p>', footer: '<b>OK</b>' } },
      parameters
    } as never);

  test.each([
    ['its row is hidden', { table: { disable: true } }, {}],
    ['its control is off', { control: { disable: true } }, {}],
    ['it has no control', { control: undefined }, {}],
    ['Controls only includes slots', {}, { controls: { include: ['slots'] } }],
    ['Controls excludes it', {}, { controls: { exclude: /^default$/ } }]
  ])('keeps the slots row and its JSON editor for a slot that can\'t be edited because %s', (_, row, parameters) => {
    expect(storyWith(row, parameters).slots).toBeUndefined();
  });

  test.each([
    ['its row is conditional', { if: { arg: 'title' } }, {}],
    ['the Docs Controls block excludes it', {}, { docs: { controls: { exclude: ['default'] } } }],
    ['the Docs ArgTypes block excludes it', {}, { docs: { argTypes: { exclude: ['default'] } } }]
  ])('keeps the slots row, without its JSON editor, for a slot only shown in some places because %s', (_, row, parameters) => {
    // An edit in the slot's own control would override the JSON.
    expect(storyWith(row, parameters).slots).toEqual({ control: { disable: true } });
  });

  test('with the Docgen Server on, locks the JSON editor for a slot only the Controls panel excludes', () => {
    vi.stubGlobal('FEATURES', { docgenServer: true });

    // Docs doesn't use the panel's filter then, so it still shows the slot's control.
    expect(storyWith({}, { controls: { exclude: ['default'] } }).slots).toEqual({ control: { disable: true } });
    expect(
      storyWith({}, { controls: { exclude: ['default'] }, docs: { controls: { exclude: ['default'] } } }).slots
    ).toBeUndefined();

    vi.unstubAllGlobals();
  });

  test('hides the slots row when a filter leaves every slot row in', () => {
    const argTypes = lockNonTextSlotControls({
      argTypes: slotArgTypes,
      initialArgs: { slots: { default: '<p>Body</p>' } },
      parameters: { controls: { exclude: ['title'] } }
    } as never);

    expect(argTypes.slots?.table).toEqual({ disable: true });
  });

  test('keeps the row of a documented prop named slots', () => {
    const prop = { name: 'slots', type: { name: 'number' }, table: { type: { summary: 'number' } } };
    const argTypes = lockNonTextSlotControls({
      argTypes: { ...slotArgTypes, slots: prop },
      initialArgs: { slots: { default: '<p>Body</p>' } }
    } as never);

    expect(argTypes.slots).toEqual({
      ...prop,
      control: { disable: true }
    });
  });

  test('keeps the slots row and its JSON editor for a slot the docgen didn\'t find', () => {
    const argTypes = lockNonTextSlotControls({
      argTypes: slotArgTypes,
      initialArgs: { slots: { default: '<p>Body</p>', aside: '<p>Aside</p>' } }
    } as never);

    expect(argTypes.slots).toBeUndefined();
  });

  test('keeps the slots row and its JSON editor for a slot holding an array, which has no text control', () => {
    const argTypes = lockNonTextSlotControls({
      argTypes: slotArgTypes,
      initialArgs: { slots: { default: ['<p>a</p>', '<p>b</p>'] } }
    } as never);

    expect(argTypes[slotArgName('default')].control).toEqual({ disable: true });
    expect(argTypes.slots).toBeUndefined();
  });

  test('keeps the slots row and its JSON editor when the story fills no slots', () => {
    const argTypes = lockNonTextSlotControls({
      argTypes: {},
      initialArgs: { slots: {} }
    } as never);

    expect(argTypes.slots).toBeUndefined();
  });
});

describe('with the Docgen Server on', () => {
  // The preview gets no docgen on this path, so no `slot-<name>` argTypes: the
  // payload's rows reach the manager, which deep-merges the preview's rows over
  // them (#267). So the preview adds a row for each slot the story fills.
  const astroStory = {
    component: { isAstroComponentFactory: true },
    parameters: { renderer: 'astro' }
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test.each(['experimentalDocgenServer', 'docgenServer'])(
    'gives a text slot a text control in the slots category and seeds it (%s)',
    (flag) => {
      vi.stubGlobal('FEATURES', { [flag]: true });

      const initialArgs = { slots: { default: 'Hi' } };
      const argTypes = lockNonTextSlotControls({ ...astroStory, argTypes: {}, initialArgs } as never);

      expect(argTypes[slotArgName('default')]).toEqual({
        name: 'default',
        table: { category: 'slots' },
        control: { type: 'text' }
      });
      expect(seedSlotArgs({ ...astroStory, argTypes, initialArgs } as never)).toEqual({
        [slotArgName('default')]: 'Hi'
      });
    }
  );

  test('gives a slot holding a component a locked row, so the payload\'s text control stays off', () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });

    const Badge = () => {};
    const initialArgs = { slots: { default: Badge } };
    const argTypes = lockNonTextSlotControls({ ...astroStory, argTypes: {}, initialArgs } as never);

    expect(argTypes[slotArgName('default')]).toEqual({
      name: 'default',
      table: { category: 'slots' },
      control: { disable: true }
    });
    expect(seedSlotArgs({ ...astroStory, argTypes, initialArgs } as never)).toEqual({});
  });

  test('locks a preview row it already has for a slot holding a component', () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });

    const argTypes = lockNonTextSlotControls({
      ...astroStory,
      argTypes: { [slotArgName('default')]: { name: 'default', description: 'Body' } },
      initialArgs: { slots: { default: () => {} } }
    } as never);

    expect(argTypes[slotArgName('default')]).toEqual({
      name: 'default',
      description: 'Body',
      control: { disable: true }
    });
  });

  test('hides the slots row when every filled slot holds text, so a JSON edit is never silently overridden', () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });

    const argTypes = lockNonTextSlotControls({
      ...astroStory,
      argTypes: {},
      initialArgs: { slots: { default: '<p>A</p>', footer: '<b>OK</b>' } }
    } as never);

    expect(argTypes.slots).toEqual({ control: { disable: true }, table: { disable: true } });
  });

  test.each([true, false])('gives a slot the project only described a text control (Docgen Server: %s)', (docgenServer) => {
    vi.stubGlobal('FEATURES', { docgenServer });

    const argTypes = lockNonTextSlotControls({
      ...astroStory,
      argTypes: { [slotArgName('default')]: { name: 'default', description: 'Body' } },
      initialArgs: { slots: { default: 'Hi' } }
    } as never);

    expect(argTypes[slotArgName('default')]).toEqual({ name: 'default', description: 'Body', control: { type: 'text' } });
    expect(argTypes.slots).toEqual({ control: { disable: true }, table: { disable: true } });
  });

  test('keeps the slots JSON editor for a slot holding a component', () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });

    const argTypes = lockNonTextSlotControls({
      ...astroStory,
      argTypes: {},
      initialArgs: { slots: { default: '<p>A</p>', footer: () => {} } }
    } as never);

    expect(argTypes.slots).toBeUndefined();
  });

  test('leaves a story delegated to a framework renderer alone, since only Astro stories fold slot args back', () => {
    vi.stubGlobal('FEATURES', { experimentalDocgenServer: true });

    const context = {
      component: () => {},
      parameters: { renderer: 'vue' },
      argTypes: {},
      initialArgs: { slots: { default: 'Hi', footer: () => {} } }
    } as never;

    expect(seedSlotArgs(context)).toEqual({});
    expect(lockNonTextSlotControls(context)).toEqual({});
  });

  test('without it, a slot the docgen didn\'t find gets no arg and no row', () => {
    vi.stubGlobal('FEATURES', {});

    expect(seedSlotArgs({ argTypes: {}, initialArgs: { slots: { default: '<p>Body</p>' } } } as never)).toEqual({});
    expect(
      lockNonTextSlotControls({ argTypes: {}, initialArgs: { slots: { default: () => {} } } } as never)
    ).toEqual({});
  });
});
