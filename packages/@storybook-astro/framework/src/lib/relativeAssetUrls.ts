/**
 * Makes every root-relative `/_astro/` URL in a story's HTML relative
 * (`./_astro/`): attributes, `srcset` entries, `url()` and the JSON props of
 * islands. The preview injects the HTML into `iframe.html`, which sits next
 * to `_astro/`, so a Storybook served under a subpath loads the files from its
 * own folder.
 *
 * Text that reads `/_astro/` changes too; telling it apart from a URL in an
 * island's props would take parsing each context.
 */
export function relativeAssetUrls(html: string) {
  return html.replace(/(?<![\w.\-/])\/_astro\//g, './_astro/');
}
