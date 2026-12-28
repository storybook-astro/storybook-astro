/** @jsxRuntime classic */
// Storybook 10 doesn't give manager code `react/jsx-runtime`, so the line above
// compiles the JSX to `React.createElement`, which every version provides.
import React, { memo, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { AddonPanel, SyntaxHighlighter } from 'storybook/internal/components';
import { addons, types, useChannel, useStorybookState } from 'storybook/manager-api';
import { styled } from 'storybook/theming';
import type { styled as Styled } from 'storybook/theming/emotion';
import {
  RENDER_INFO_EVENT,
  type AstroIslandInfo,
  type AstroRenderDetails,
  type AstroRenderInfo,
  type AstroStylesheetInfo
} from '@storybook-astro/renderer/types';

declare module 'storybook/theming' {
  // Both Storybook versions provide it to manager code, but 11 only types it
  // under `storybook/theming/emotion`, which 10 doesn't have.
  export const styled: typeof Styled;
}

// Highlighting 50 KB takes about a third of a second, and 200 KB over ten.
const MAX_HIGHLIGHTED_LENGTH = 50_000;

// By the name stories use in `parameters.renderer`, and Solid's Astro package.
const FRAMEWORK_NAMES = new Map([
  ['react', 'React'],
  ['preact', 'Preact'],
  ['vue', 'Vue'],
  ['svelte', 'Svelte'],
  ['solid', 'Solid'],
  ['solid-js', 'Solid']
]);

// The last render of each Storybook, by the ref it's composed through
// (undefined for this one). Storybook keeps their canvases when moving between
// them, so coming back to a story doesn't render it again.
const lastRenders = new Map<string | undefined, AstroRenderInfo>();

const Message = styled.p(({ theme }) => ({
  margin: 0,
  padding: 15,
  color: theme.textMutedColor,
  fontSize: theme.typography.size.s2
}));

const ErrorMessage = styled.pre(({ theme }) => ({
  margin: 15,
  whiteSpace: 'pre-wrap',
  color: theme.color.negativeText,
  fontFamily: theme.typography.fonts.mono,
  fontSize: theme.typography.size.s1
}));

const Section = styled.section(({ theme }) => ({
  padding: 15,
  borderTop: `1px solid ${theme.appBorderColor}`,
  fontSize: theme.typography.size.s2,
  h2: { margin: '0 0 10px', fontSize: theme.typography.size.s2, fontWeight: theme.typography.weight.bold },
  p: { margin: 0, color: theme.textMutedColor }
}));

const DataTable = styled.table(({ theme }) => ({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: theme.typography.size.s1,
  'th, td': { padding: '6px 15px 6px 0', textAlign: 'left', verticalAlign: 'top' },
  th: { color: theme.textMutedColor, fontWeight: theme.typography.weight.regular },
  'tbody tr': { borderTop: `1px solid ${theme.appBorderColor}` },
  'code, pre': { margin: 0, fontFamily: theme.typography.fonts.mono, overflowWrap: 'anywhere' },
  pre: { maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap' }
}));

/**
 * Renders its children only while they can be seen. Storybook keeps every
 * panel mounted and tells each one it's active, also behind another tab or
 * with the addon area closed.
 */
function WhileVisible({ children }: { children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => setIsVisible(entries[entries.length - 1].isIntersecting));

    observer.observe(container.current!);

    return () => observer.disconnect();
  }, []);

  return <div ref={container}>{isVisible && children}</div>;
}

function AstroPanel() {
  const { storyId, refId } = useStorybookState();
  const info = lastRenders.get(refId);
  const [, showLastRender] = useReducer((count: number) => count + 1, 0);

  useChannel({ [RENDER_INFO_EVENT]: () => showLastRender() });
  // For a render that came in before useChannel's effect, just above, listened.
  useEffect(() => showLastRender(), []);

  if (refId && !info) {
    return (
      <Message>
        The Storybook this story comes from hasn't sent any Astro render details. Only Storybook Astro 2.2 and later
        sends them.
      </Message>
    );
  }

  if (!info || info.storyId !== storyId) {
    return <Message>This story hasn't rendered yet.</Message>;
  }

  if ('renderedWith' in info) {
    return (
      <Message>
        {info.renderedWith === 'html'
          ? 'This story returned HTML, not an Astro component'
          : `This story renders with ${frameworkName(info.renderedWith)}, not Astro`}
        , so there's nothing to show here.
      </Message>
    );
  }

  if ('error' in info) {
    return (
      <>
        <Message>The last render failed.</Message>
        <ErrorMessage>{info.error}</ErrorMessage>
      </>
    );
  }

  return (
    <>
      <Message>{describeTiming(info)}</Message>
      <PanelSection title="Islands">
        {info.islands.length > 0 ? (
          <IslandsTable islands={info.islands} />
        ) : (
          <p>No islands. This story hydrates no framework components.</p>
        )}
      </PanelSection>
      <PanelSection title="Styles">
        {info.styles.length > 0 ? <StylesTable styles={info.styles} /> : <p>This story ships no CSS.</p>}
      </PanelSection>
      <PanelSection title="HTML">
        <StoryHtml html={info.html} />
      </PanelSection>
    </>
  );
}

// Highlighting is slow, and the panel rerenders on every change to Storybook's
// UI state, so only new HTML is highlighted again.
const StoryHtml = memo(function StoryHtml({ html }: { html: string }) {
  const language = html.length > MAX_HIGHLIGHTED_LENGTH ? 'text' : 'html';

  // SyntaxHighlighter renders the old code once more when it changes. The key
  // stops it from highlighting HTML that was too long.
  return (
    <SyntaxHighlighter
      key={language}
      language={language}
      copyable
      bordered
      padded
      format={false}
    >
      {html}
    </SyntaxHighlighter>
  );
});

function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section aria-label={title}>
      <h2>{title}</h2>
      {children}
    </Section>
  );
}

function IslandsTable({ islands }: { islands: AstroIslandInfo[] }) {
  return (
    <DataTable>
      <thead>
        <tr>
          <th>Component</th>
          <th>Directive</th>
          <th>Props</th>
        </tr>
      </thead>
      <tbody>
        {islands.map(({ name, framework, directive, directiveValue, props }, index) => (
          <tr key={index}>
            <td>
              {name}
              {framework && ` (${frameworkName(framework)})`}
            </td>
            <td>
              <code>{directiveValue === undefined ? directive : `${directive}="${directiveValue}"`}</code>
            </td>
            <td>{props === undefined ? 'None' : <pre>{props}</pre>}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function StylesTable({ styles }: { styles: AstroStylesheetInfo[] }) {
  return (
    <DataTable>
      <thead>
        <tr>
          <th>Source, in cascade order</th>
          <th>Size</th>
        </tr>
      </thead>
      <tbody>
        {styles.map(({ source, media, bytes }, index) => (
          <tr key={index}>
            <td>
              <code>{source}</code>
              {media && ` (${media})`}
            </td>
            <td>{bytes === undefined ? 'Linked file' : formatBytes(bytes)}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

function describeTiming({ mode, serverMs, roundTripMs }: AstroRenderDetails) {
  if (mode === 'static') {
    return 'Static build: prerendered at build time.';
  }

  const times = [
    serverMs !== undefined && `rendered in ${formatMs(serverMs)}`,
    roundTripMs !== undefined && `round trip ${formatMs(roundTripMs)}`
  ].filter(Boolean);

  return `${mode === 'dev' ? 'Dev server' : 'Server build'}: ${times.join(', ')}.`;
}

function frameworkName(name: string) {
  return FRAMEWORK_NAMES.get(name) ?? name;
}

function formatMs(ms: number) {
  return ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function formatBytes(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

addons.register('storybook-astro', (api) => {
  // Storybook calls the listener with the event, which names its ref, as `this`.
  api.on(RENDER_INFO_EVENT, function (this: { refId?: string }, info: AstroRenderInfo) {
    lastRenders.set(this.refId, info);
  });

  addons.add('storybook-astro/panel', {
    title: 'Astro',
    type: types.PANEL,
    // `parameters.astroPanel.disable` hides the tab. Framework stories keep it:
    // Storybook leaves a hidden tab selected, so the addon area would go blank
    // when moving to one from an Astro story.
    paramKey: 'astroPanel',
    render: ({ active }) => (
      <AddonPanel active={Boolean(active)}>
        <WhileVisible>
          <AstroPanel />
        </WhileVisible>
      </AddonPanel>
    )
  });
});
