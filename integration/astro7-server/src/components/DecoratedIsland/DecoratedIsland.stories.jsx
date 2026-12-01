import CodeTabs from '@storybook-astro/components/CodeTabs/astro/CodeTabs.astro';
import Wrapper from '@storybook-astro/components/Decorator/Wrapper.astro';

// An Astro decorator (scoped <style>) around an Astro
// component that hydrates a React island styled by a CSS Module.
export default {
  title: 'Server/Decorated island',
  component: CodeTabs,
  decorators: [(_Story) => ({ component: Wrapper, props: { label: 'Story wrapper' } })],
  args: { framework: 'react' },
};

export const Default = {};
