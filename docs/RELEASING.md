# Creating a Release

Step-by-step guide for publishing a new version of `@storybook-astro/framework` and `@storybook-astro/renderer` to npm.

## Before you start

**Who publishes**: Maintainers who can push a `v*` tag. The publish workflow publishes both packages through npm trusted publishing, which needs no stored token: npm trusts `publish.yml` in this repository for `@storybook-astro/framework` and `@storybook-astro/renderer` (#467). Its `publish` job runs in the `npm` GitHub environment, which only `v*` tags can use.

A tag runs the `publish.yml` in the tagged commit, and two kinds of tag still run an older one that publishes with the `NPM_TOKEN` secret: tags on `1.x`, and a [hotfix branched](#hotfix-while-a-canary-is-on-main) from `v2.1.0` or earlier. The secret is a granular npm token that expires after at most 90 days. An expired one fails "Publish renderer" with a `404`. Renew it on npmjs.com (read and write access to both `@storybook-astro` packages), set it with `pbpaste | gh secret set NPM_TOKEN`, then rerun the job.

**What gets published**: Only `packages/@storybook-astro/framework` and `packages/@storybook-astro/renderer`. The website, integration examples, and component library are not published.

**Branch rule**: Releases always tag from `main`. Never tag on `develop` or a feature branch — the publish workflow triggers on any `v*` tag push, regardless of branch. The exceptions are a [hotfix while a canary is on `main`](#hotfix-while-a-canary-is-on-main) and a [1.x hotfix](#1x-hotfix-astro-5), tagged on `1.x`.

**Milestone**: Each release has a GitHub milestone named for its version (`1.15.0`). Before you tag, every open issue on it is either fixed on `develop` or moved to the next release's milestone. Setting a milestone needs the API, because `gh issue edit --milestone` and `gh pr edit --milestone` fail in this repo (they still query the retired classic Projects):

```bash
gh api 'repos/storybook-astro/storybook-astro/milestones?state=all' --jq '.[] | "\(.number) \(.title) \(.state)"'
gh api -X PATCH repos/storybook-astro/storybook-astro/issues/<issue> -F milestone=<milestone-number>
```

---

## Decide the version number

Follow [Semantic Versioning](https://semver.org/):

| Change | Bump |
|---|---|
| Breaking API change | Major (`2.0.0`) |
| New feature, backward-compatible | Minor (`1.1.0`) |
| Bug fix, backward-compatible | Patch (`1.0.4`) |

Both packages always share the same version and are released together.

---

## Standard release

Releases are cut straight from `develop`, with no `release/*` branch; the canary on `main` is where a release gets tested before it ships. Cut a `release/x.y.z` branch from `develop` only when a release needs a freeze while `develop` keeps taking work for the next version. In that case, cut it before step 1, do steps 1 to 5 on the release branch instead of `develop`, merge it into `main` and `website` in place of `develop` in step 6, and merge it back into `develop` after the release.

### 1. Start from a clean `develop`

```bash
git checkout develop
git pull origin develop
```

Check that everything you want in the release is already merged to `develop`.

### 2. Bump the version

Edit **both** `package.json` files to the new version — they must always match:

- `packages/@storybook-astro/renderer/package.json`
- `packages/@storybook-astro/framework/package.json`

```json
{
  "version": "1.0.4"
}
```

### 3. Update both changelogs

In `CHANGELOG.md`, turn the `[Unreleased]` entries into the new version's section, and leave an empty `[Unreleased]` heading above it for the next cycle:

```markdown
## [1.0.4] - 2026-04-01

### Added
- `definePreview` and `defineMain` typed config helpers (#53)

### Fixed
- Smoke test infrastructure catches broken dist before publish (#54)
```

Use these section headings as needed: `Added`, `Changed`, `Fixed`, `Deprecated`, `Removed`, `Security`. A major release also opens with `Breaking changes`: a short list of what users must change, linking the migration guide, with each item's full entry under `Changed` or `Removed`. In the website changelog it stays first, one line per item.

Then add a condensed version of the section to `apps/website/src/content/docs/reference/changelog.md`: one line per change, grouping related issues. That page lists released versions only and never has an `[Unreleased]` section.

If a canary for this version already added both sections, just re-date them.

### 4. Validate locally

Run the full pre-release check sequence. These same checks run in CI, but catching failures locally saves time.

```bash
# Linting
yarn lint

# Link check
yarn lint:links

# Unit and integration tests (every workspace, including the Astro 6 and 7 apps)
yarn test

# Clean build
rm -rf packages/@storybook-astro/renderer/dist packages/@storybook-astro/framework/dist
yarn build:packages

# Smoke test — installs from tarball into a clean project outside the workspace,
# runs storybook build, vitest and storybook dev. Catches issues yarn test cannot.
# The dev check needs Chromium: npx playwright install chromium
yarn smoke
```

`yarn smoke` takes a few minutes. It creates a fresh Astro 6 and Astro 7 project in `/tmp/`, installs the packed tarballs with npm 12 (which skips dependency install scripts by default), runs `storybook build` and the component tests, then starts `storybook dev` and checks in Chromium that an Astro story, a React story and a React island render. If it fails, the working directory is preserved at `/tmp/sb-smoke-*` for inspection.

### 5. Commit and push to `develop`

```bash
git add packages/@storybook-astro/renderer/package.json \
        packages/@storybook-astro/framework/package.json \
        CHANGELOG.md \
        apps/website/src/content/docs/reference/changelog.md
git commit -m "chore: release v1.0.4"
git push origin develop
```

### 6. Merge `develop` into `main` and `website`

```bash
git checkout main
git pull origin main
git merge --no-ff develop
git push origin main

git checkout website
git pull origin website
git merge --no-ff develop
git push origin website
```

The `website` branch is what Cloudflare deploys to storybook-astro.org. Standard releases always merge to both.

### 7. Tag on `main` and push

```bash
git tag v1.0.4
git push origin v1.0.4
```

This triggers the **Publish to npm** workflow (`.github/workflows/publish.yml`). Its `build` job:

1. Lints and clean-builds both packages
2. Runs the Astro 7 and 6 integration tests
3. Runs smoke tests — tarball install on Astro 6 and 7, storybook build, vitest and storybook dev
4. Chooses the dist-tag (`scripts/release-dist-tag.mjs`): `latest` for a stable release, the pre-release label (`beta`, `canary` and so on) for any other

Then its `publish` job, the only one npm's trusted publishing accepts, installs without dependency scripts and takes the `build` job's `dist` folders. It:

5. Publishes renderer then framework with that dist-tag

Only one run of the workflow goes at a time, so an older tag can't move `latest` after a newer one; a second tag waits for the first. GitHub keeps only one waiting run, so a third tag pushed meanwhile cancels the waiting one: rerun that one from the Actions tab once the others finish.

A stable release of an older major than `latest` (a [1.x hotfix](#1x-hotfix-astro-5) once 2.x is out) is published under `latest-<major>` instead (`<label>-<major>`, such as `beta-1` or `rc-1`, for a pre-release), and `latest` stays where it is. The workflow fails before anything is published if the two packages' versions differ, if the version isn't newer under semver than the one its dist-tag points to, or if npm already has the version.

### 8. Verify the publish

```bash
# Watch the workflow
gh run list --repo storybook-astro/storybook-astro --workflow publish.yml --limit 1
gh run watch  # follow live

# Confirm the version is on npm
npm view @storybook-astro/framework dist-tags
npm view @storybook-astro/renderer dist-tags
```

`latest` should point to the new version. If it doesn't, see [If the workflow fails](#if-the-workflow-fails) below. A release of an older major than `latest` (a [1.x hotfix](#1x-hotfix-astro-5) once 2.x is out) should instead be on `latest-<major>`, with `latest` unchanged.

After a stable release, remove any pre-release dist-tag (`beta`, `canary`, `next` and so on) that now points to an older version than `latest`. A stable release doesn't move those tags, so `npm install @storybook-astro/framework@beta` would keep installing the old version without a warning. Once the tag is gone, that install fails instead, and the next pre-release with that label creates it again. Leave `latest-<major>` tags alone. You need to be signed in to npm:

```bash
npm dist-tag rm @storybook-astro/renderer beta
npm dist-tag rm @storybook-astro/framework beta
```

### 9. Sync `develop` with `main` (optional)

Only needed if `main` has commits that aren't in `develop` (e.g. a previous hotfix):

```bash
git checkout develop
git merge main
git push origin develop
```

### 10. Close out the milestone and the project board

Once the publish is verified:

1. **Close the milestone.** `gh` has no milestone command, so use the API:

   ```bash
   gh api -X PATCH repos/storybook-astro/storybook-astro/milestones/<milestone-number> -f state=closed
   ```

2. **Create the next release's milestone** if it doesn't exist yet:

   ```bash
   gh api -X POST repos/storybook-astro/storybook-astro/milestones -f title=1.16.0
   ```

3. **Check the [Storybook Astro Roadmap](https://github.com/orgs/storybook-astro/projects/1) board.** Issues the release closed should be in Done. Issues moved to the next milestone go to Ready if they're planned for it, or Backlog if not.

4. **Add a view for the next release** if it doesn't have one: board layout, filtered to `milestone:<version>`, columns by Status, like the existing per-release views. A view can be added in the project's UI, or with the GraphQL `createProjectV2View` and `updateProjectV2View` mutations.

### 11. Thank outside contributors and reporters

Do this only after step 8 confirms the new version is on npm, so the comment can tell people they can install it.

List the release's issues and PRs opened by someone outside the core team:

```bash
gh api 'repos/storybook-astro/storybook-astro/issues?milestone=<milestone-number>&state=all&per_page=100' --paginate \
  -q '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | "#\(.number) @\(.user.login) \(.title)"'
```

The list misses an outside reporter whose issue isn't on the milestone, such as one closed as a duplicate of an issue that is, so check the release's CHANGELOG entries for issues credited to someone else.

Comment on each issue or PR: thank them for the report or the contribution, and say which version has it, with a link to its CHANGELOG entry. One comment per person and issue is enough; don't mention people who are already in the core team.

---

## Hotfix release

For critical bugs in a published version that can't wait for the normal release cycle.

First check whether a canary is on `main`:

```bash
git fetch origin
git show origin/main:packages/@storybook-astro/framework/package.json | grep '"version"'
```

If the version has a pre-release label (`1.16.0-canary.1`), `main` holds unreleased code: a hotfix from `main` would ship it, and merging `main` into `website` would deploy its docs. Follow [Hotfix while a canary is on `main`](#hotfix-while-a-canary-is-on-main) instead of the steps below.

### 1. Branch from `main`

```bash
git checkout main
git pull origin main
git checkout -b fix/describe-the-bug
```

### 2. Fix, test, validate

Make the fix. Run the full check sequence from step 4 above (`yarn lint`, `yarn test`, `yarn build:packages`, `yarn smoke`).

### 3. Bump the patch version and update CHANGELOG.md

In both `package.json` files, increment the patch number only. Add a changelog entry.

### 4. Open PRs to `main` and `develop`

```bash
git push origin fix/describe-the-bug
gh pr create --base main --title "fix: describe the bug"
gh pr create --base develop --title "fix: describe the bug"
```

Merge the `main` PR first. The `develop` PR usually conflicts in `CHANGELOG.md` when `develop` has `[Unreleased]` entries, and in the `package.json` versions if a canary has bumped them. Resolve it on a separate branch cut from `develop` (`git checkout -b fix/describe-the-bug-develop origin/develop && git merge fix/describe-the-bug`), never on the shared `fix/*` branch: merging `develop` into that branch, which GitHub's "Resolve conflicts" button does, would put `develop`'s unreleased work into the `main` PR.

Don't open a PR to `website`. It only gets the fix by merging `main` once the patch is published (step 7), so the site never documents a version that isn't on npm.

### 5. Tag on `main`

```bash
git checkout main
git pull origin main
git tag v1.0.5
git push origin v1.0.5
```

The publish workflow handles the rest.

### 6. Verify the publish

Verify the publish as in [step 8](#8-verify-the-publish) of the standard release.

### 7. Merge `main` into `website`

```bash
git checkout website
git pull origin website
git merge --no-ff main
git push origin website
```

This deploys the hotfix's changelog entry and any docs it changed.

### 8. Thank the reporter

If the bug was reported or fixed by someone outside the core team, thank them on the issue or PR as in [step 11](#11-thank-outside-contributors-and-reporters).

### Hotfix while a canary is on `main`

Branch from the latest stable tag instead of `main`, and publish from the fix branch:

1. Branch from the stable tag: `git checkout -b fix/describe-the-bug v1.15.0`
2. Fix, validate, bump the patch version and update both changelogs, as in steps 2 and 3
3. Open a PR to `main` and wait for its checks, but don't merge it yet
4. Tag the fix branch and push the tag: `git tag v1.15.1 && git push origin v1.15.1`. This is the one case where the tag isn't on `main`. From `v2.1.0` or earlier, the tag runs the older publish workflow: see [Hotfixes from v2.1.0 or earlier](#hotfixes-from-v210-or-earlier) if it fails
5. Verify the publish as in [step 8](#8-verify-the-publish) of the standard release
6. Merge the fix branch, not `main`, into `website`: `git checkout website && git pull origin website && git merge --no-ff fix/describe-the-bug && git push origin website`
7. Merge the `main` PR, keeping the canary's version numbers in `package.json` where they conflict. Get the fix into `develop` as in step 4
8. Thank the reporter as in hotfix step 8 above

---

## 1.x hotfix (Astro 5)

2.0 drops Astro 5 ([#433](https://github.com/storybook-astro/storybook-astro/issues/433)). The `1.x` branch starts at `4de8c43` on `main`: the 1.19.1 release plus docs-only commits. It takes fixes that Astro 5 users need. It's protected like `develop`: a PR needs one approving review and the PR direction check, and only `lukemcd` and `slawekkolodziej` can bypass that. A maintainer's own hotfix PR doesn't wait for a second review: once its checks pass, merge it with the bypass. Fix on `1.x` only what can't wait for those users to move to 2.x.

`1.x` never merges into `develop` or `main`, and they never merge into it. The `Branch Protection` workflow fails a PR to `develop`, `main` or `website` that brings in `1.x` commits, and a PR to `1.x` that brings in commits from any of them, whatever the branch is called. It's a required check on `develop` and `1.x`, so such a PR can't merge there; `main` has no branch protection, so check a PR to `main` yourself. A fix that also applies to 2.x goes to `develop` in its own PR. PRs to `1.x` run the build and smoke checks, and `1.x`'s `publish.yml` has the `latest-<major>` rule from [step 7](#7-tag-on-main-and-push) of the standard release.

### 1. Branch from `1.x`

```bash
git fetch origin
git checkout -b fix/1.x-describe-the-bug origin/1.x
```

### 2. Fix, test, validate

Run the full check sequence from step 4 of the standard release. On `1.x`, `yarn smoke` covers Astro 5, 6 and 7.

### 3. Bump the patch version and update both changelogs

In both `package.json` files, increment the patch number only (`1.19.2`). Add the entry to `CHANGELOG.md` and `apps/website/src/content/docs/reference/changelog.md`.

### 4. Open a PR to `1.x`

```bash
git push origin fix/1.x-describe-the-bug
gh pr create --base 1.x --title "fix: describe the bug"
```

If the fix applies to 2.x too, port it in a separate PR from a branch cut from `develop`.

### 5. Tag on `1.x`

After the PR merges:

```bash
git checkout 1.x
git pull origin 1.x
git tag v1.19.2
git push origin v1.19.2
```

The tag runs the publish workflow as it is on `1.x`, which tests Astro 5, 6 and 7.

### 6. Verify the publish

Check the workflow and dist-tags as in [step 8](#8-verify-the-publish) of the standard release. Which tag the hotfix gets depends on what `latest` is:

- **While `latest` is a 1.x version** (until the first 2.x stable release), the hotfix becomes `latest` like any stable release.
- **Once `latest` is 2.x**, the hotfix is published under `latest-1` and `latest` doesn't move. `npm view @storybook-astro/framework dist-tags` shows `latest-1: 1.19.2`. Astro 5 users install it with `npm install @storybook-astro/framework@latest-1`. A 1.x pre-release goes to `<label>-1` (`beta-1`, `rc-1`), so it never reaches them that way.

### 7. Changelogs on `develop` and the website

Add the release's entries to `CHANGELOG.md` and the website changelog on `develop` in a changelog-only PR, so the history on `main` lists it.

While `latest` is 1.x, the site documents 1.x, so the changelog line goes to `website` too. Cherry-pick that changelog-only commit onto a branch from `website` and open a PR to `website`. Don't merge `1.x` into `website`: it would bring the 1.x version numbers and the fix's code along, and the next `develop` → `website` release merge would conflict on them. Once 2.x ships to `website`, the line reaches the site with the next 2.x release instead.

### 8. Thank the reporter

As in hotfix step 8.

---

## Website-only changes

Changes to `apps/website/` only — documentation updates, styling, copy — do **not** need a release:

- Branch from `main` (e.g. `website/update-docs`)
- Open PRs targeting both `main` and `website`
- Merge `main` first, then `website` — CloudFlare deploys from `website` automatically, no version bump or publish needed

A PR is website-only if it touches nothing under `packages/@storybook-astro/*`.

> **Why two branches?** The `website` branch is what Cloudflare deploys. Canary releases merge to `main` (to trigger the npm publish workflow) but never to `website`, so the public site always reflects the `latest` npm package.

---

## If the workflow fails

### Smoke test failed

The compiled dist is broken in some way. **Do not proceed with the publish.** The working directory is preserved in the CI runner logs.

Common causes:
- A missing `external` in `tsup.config.ts` caused a dep to be inlined that shouldn't be
- A new entry point added to `src/` but not to `tsup.config.ts` or package `exports`
- A package `exports` path points to a file that doesn't exist in `dist/`

If only the `storybook dev` check fails, look at the installed versions too. The templates install the newest Vite, `@vitejs/plugin-react` and React in range, so a new release of one can break the preview without a change on our side.

Run `yarn smoke 6 fresh` locally to reproduce.

### Publish step failed (after smoke passed)

If trusted publishing fails, Yarn doesn't say so: it drops the failed token exchange and stops a "Publish" step with `YN0033: No authentication configured for request`, without contacting npm. Check the trusted publisher settings of both packages on npmjs.com (GitHub Actions, `storybook-astro/storybook-astro`, workflow `publish.yml`, environment `npm`) and that the job still has `id-token: write` and `environment: npm`. A step that sets `YARN_NPM_AUTH_TOKEN` skips trusted publishing and uses that token instead. Tags that run an older workflow don't use trusted publishing: see the two sections below.

Once the cause is fixed, use **Re-run failed jobs** on the workflow run. It publishes the same tested build and skips a package that's already on npm, so it also finishes a release that stopped after the renderer. Don't use "Re-run all jobs": the `build` job refuses a version npm already has. If a newer release shipped in the meantime, the rerun stops at "Check that the dist-tag still applies" instead of moving the dist-tag back.

If the workflow can't publish at all, publish by hand from the tag, signed in to npm. Skip the renderer if `npm view @storybook-astro/renderer dist-tags` already shows the version. For a pre-release, replace `latest` with its label. For a version older than the one that dist-tag points to, use a dist-tag of its own, such as `v2.2.0`'s `release-2.2`, so nobody is moved back:

```bash
cd packages/@storybook-astro/renderer
rm -rf dist && yarn build
yarn npm publish --tag latest --access public

cd ../framework
rm -rf dist && yarn build
yarn npm publish --tag latest --access public
```

#### 1.x tags

The `1.x` workflow publishes with `NPM_TOKEN`, so a `404` on a "Publish" step means the token has expired (see [Before you start](#before-you-start)). If nothing was published, renew it and rerun. A rerun fails on a package that's already out: publish the other one by hand from the `1.x` tag with the commands above and `--tag latest-1`. Never move `latest` to a 1.x version.

#### Hotfixes from v2.1.0 or earlier

These tags run the older workflow, which publishes to `beta` with `NPM_TOKEN` and then promotes both packages to `latest`. If nothing was published, renew the token and rerun. Once the renderer is out, a rerun fails, so finish by hand: publish the framework from the tag with the commands above, if it's missing, then move `latest` for any package that isn't there yet:

```bash
npm dist-tag add @storybook-astro/renderer@2.1.1 latest
npm dist-tag add @storybook-astro/framework@2.1.1 latest
```

> **Always use `yarn npm publish`**, not `npm publish`. Yarn resolves the `workspace:*` renderer reference to the actual version at publish time. Raw `npm publish` publishes `workspace:*` verbatim, breaking installs for consumers.

> **Always `rm -rf dist` before building manually.** tsup can reuse a stale cache that omits recent changes. After rebuilding, `grep` for a known recent string in `dist/` to confirm your changes are present.

---

## Quick reference

| Scenario | Branch from | Merge to | Version bump | Tag on |
|---|---|---|---|---|
| Feature / fix | `develop` | `develop` → `main` + `website` | Yes | `main` |
| Canary / preview | `develop` | `main` only (not `website`) | Yes (pre-release label) | `main` |
| Hotfix | `main` | PRs to `main` + `develop`, then `main` → `website` after publish | Patch only | `main` |
| 1.x hotfix (Astro 5) | `1.x` | PR to `1.x`; changelog PR to `develop`, and to `website` while `latest` is 1.x | Patch only | `1.x` |
| Website-only | `main` | `main` + `website` | No | — |

### Key commands

```bash
yarn lint                          # Lint check
yarn test                          # Unit + portable story tests
yarn build:packages                # Build both packages (after rm -rf dist)
yarn smoke                         # Full tarball smoke test (Astro 6 + 7)
yarn smoke 6 fresh                 # Smoke test Astro 6 only
yarn smoke both upgrade            # Upgrade scenario (requires packages on npm)
git tag vX.Y.Z && git push origin vX.Y.Z   # Trigger publish workflow
gh run watch                       # Follow publish workflow live
gh api -X PATCH repos/storybook-astro/storybook-astro/milestones/<n> -f state=closed   # Close the release's milestone
gh api -X PATCH repos/storybook-astro/storybook-astro/issues/<issue> -F milestone=<n>  # Set an issue or PR's milestone
```
