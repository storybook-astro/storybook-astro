import Counter from './Counter.jsx';

export default {
  title: 'Smoke/Counter',
  component: Counter,
  parameters: { renderer: 'react' },
};

export const Default = {
  args: { label: 'React story' },
};
