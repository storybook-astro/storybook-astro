---
name: release-manager
description: Cut and verify Storybook Astro npm releases (@storybook-astro/framework and renderer) - version bumps, CHANGELOG and website changelog, merging develop to main and website, tagging to trigger publish.yml, verifying npm dist-tags, and closing out the GitHub milestone and project board. Use when the user asks to release, publish, cut or tag a version (e.g. "release 1.16.0"), publish a canary/next/rc/alpha preview, ship a hotfix from main or a 1.x (Astro 5) hotfix, fix a failed publish workflow, promote dist-tags, or close a milestone and thank contributors after a release.
---

# Release Manager Skill

Guide for releasing the Storybook Astro packages (`@storybook-astro/framework` and `@storybook-astro/renderer`) to npm.

`docs/RELEASING.md` is the authoritative release guide. This skill summarizes it, keeps the happy-path commands in front of you, and links to it for the rest. If the two disagree, follow `docs/RELEASING.md`.

## Key Concepts

### Versioning

Storybook Astro follows [Semantic Versioning](https://semver.org/):
- **Major** (`2.0.0`) — Breaking API changes
- **Minor** (`1.16.0`) — New features, backward-compatible
- **Patch** (`1.15.1`) — Bug fixes, backward-compatible

Both packages always share the same version and are released together. Only packages under `packages/@storybook-astro/*` are versioned. The website, integration examples, and component library are not.

### Dist-tags

`publish.yml` chooses the dist-tag from the renderer's version (`scripts/release-dist-tag.mjs`):

| Version | Dist-tag |
|---|---|
| `2.2.0` (stable) | `latest` |
| `2.2.0-beta.1` | `beta` |
| `2.2.0-canary.1` | `canary` |
| `2.2.0-next.1` | `next` |
| `2.2.0-alpha.1` | `alpha` |
| `2.2.0-rc.1` | `rc` |
| `1.19.2` once `latest` is 2.x | `latest-1` |
| `1.19.2-beta.1` or `1.19.2-rc.1` once `latest` is 2.x | `beta-1`, `rc-1` |

A stable version goes straight to `latest`, so there's no step between publishing and users getting it. A pre-release, `beta` included, never moves `latest`. Packages at different versions, a version that isn't newer under semver than the one its dist-tag points to, a pre-release without a label (`2.2.0-1`) and a version npm already has fail the workflow before publishing.

### Branches

- **`main`** — Releases are tagged here. Every release, canary included, merges here to trigger the publish workflow.
- **`website`** — What Cloudflare deploys to storybook-astro.org. Only stable releases, published hotfixes (merged from `main` after the publish) and website-only changes reach it, so the site matches the `latest` dist-tag. Canaries never touch it.
- **`develop`** — Integration branch. Features and fixes merge here first. It's protected: a PR needs one approving review, and only `lukemcd` and `slawekkolodziej` can push to it directly (as the release commit does). Anyone else opens a PR.
- **`1.x`** — The last 1.x release, for Astro 5 hotfixes after 2.0 dropped Astro 5. Protected like `develop`; a maintainer's own PR to it merges with the bypass once checks pass, without waiting for a second review. Never merges into `develop` or `main`, or they into it (the `Branch Protection` workflow, a required check, fails a PR that brings one line's commits into the other). PRs to it run the build and smoke checks.
- **`feature/*`**, **`fix/*`** — Branched from `develop`. Hotfix `fix/*` branches come from `main`, and 1.x hotfix branches from `1.x`.
- **`docs/*`** — Website-only changes, branched from `main`. (Git can't create a `website/…` branch next to `website`.)

Releases up to 1.14.0 used `release/*` branches. Current releases merge `develop` straight into `main` and `website`. Cut a release branch only when a release needs a freeze while `develop` takes work for the next version (see the start of the standard release in `docs/RELEASING.md`).

## Standard Release

Full walkthrough: `docs/RELEASING.md#standard-release`.

**Before tagging**, every open issue on the release's milestone (named for the version, e.g. `1.16.0`) is fixed on `develop` or moved to the next milestone. `gh issue edit --milestone` fails in this repo, so use `gh api -X PATCH repos/storybook-astro/storybook-astro/issues/<issue> -F milestone=<n>`.

**1. Start from a clean `develop`**

```bash
git checkout develop
git pull origin develop
```

**2. Bump versions and update both changelogs**

- Set the same version in `packages/@storybook-astro/renderer/package.json` and `packages/@storybook-astro/framework/package.json`.
- In `CHANGELOG.md`, turn the `[Unreleased]` entries into `## [1.16.0] - YYYY-MM-DD`, and leave the empty `[Unreleased]` heading above it for the next cycle. Sections follow [Keep a Changelog](https://keepachangelog.com/): `Added`, `Changed`, `Fixed`, `Deprecated`, `Removed`, `Security`. A major release opens with `Breaking changes` (see `docs/RELEASING.md`), which stays first in the website changelog too.
- Add a condensed version of the section to `apps/website/src/content/docs/reference/changelog.md`: one line per change, grouping related issues. That page lists released versions only and never has an `[Unreleased]` section.

If a canary for this version already added the section, just re-date it (see [Canary releases](#canary--preview-releases)).

**3. Validate locally** — `docs/RELEASING.md#4-validate-locally`

```bash
yarn lint
yarn lint:links
yarn test
rm -rf packages/@storybook-astro/renderer/dist packages/@storybook-astro/framework/dist
yarn build:packages
yarn smoke   # tarball install into fresh Astro 6 and 7 projects
```

**4. Commit and push to `develop`**

```bash
git add packages/@storybook-astro/renderer/package.json \
        packages/@storybook-astro/framework/package.json \
        CHANGELOG.md \
        apps/website/src/content/docs/reference/changelog.md
git commit -m "chore: release v1.16.0"
git push origin develop
```

**5. Merge `develop` into `main` and `website`**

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

**6. Tag on `main` and push**

Run each command on its own and check its result: a tag pushed after a failed merge publishes from the previous commit.

```bash
git checkout main
git fetch origin
git status -sb   # nothing ahead of or behind origin/main
git show HEAD:packages/@storybook-astro/renderer/package.json | grep '"version"'   # the new version
git tag v1.16.0
git push origin v1.16.0
```

Only tag on `main`: the publish workflow runs on any `v*` tag, whatever branch it's on.

The tag runs `.github/workflows/publish.yml`. Its `build` job, which can't publish:
1. Lints and clean-builds both packages
2. Runs the Astro 7 and 6 integration tests
3. Runs the smoke test (`scripts/smoke-test.sh both fresh`: tarball install on Astro 6 and 7, `storybook build`, vitest and `storybook dev`)
4. Chooses the dist-tag from the table above

Its `publish` job, the only one with `id-token: write`, installs without dependency scripts, takes the `build` job's `dist` folders and:

5. Publishes the renderer, then the framework, under that dist-tag

Runs don't overlap (`concurrency: publish`). GitHub keeps only one waiting run, so a third tag pushed while one runs and one waits cancels the waiting one: rerun it after the others finish.

**7. Verify the publish** — `docs/RELEASING.md#8-verify-the-publish`

```bash
gh run list --repo storybook-astro/storybook-astro --workflow publish.yml --limit 1
gh run watch
npm view @storybook-astro/framework dist-tags
npm view @storybook-astro/renderer dist-tags
```

`latest` should point to the new version on both packages. If not, see [If the workflow fails](#if-the-workflow-fails).

A stable release doesn't move `beta`, `canary` or other pre-release tags. If one now points to an older version than `latest`, ask the maintainer to remove it from both packages with `npm dist-tag rm @storybook-astro/<package> <label>` (it needs their npm sign-in), so nobody installs an outdated version from it. Leave `latest-<major>` tags alone.

**8. Sync `develop` with `main` (optional)**

Only needed when `main` has commits `develop` lacks, such as a hotfix. Merge locally (`git checkout develop && git merge main && git push origin develop`): the `Branch Protection` workflow rejects a PR from `main` into `develop`. After a normal release, `main` and `website` each hold a merge commit of `develop`, so the three branches don't share a commit.

**9. Close out the milestone and project board** — `docs/RELEASING.md#10-close-out-the-milestone-and-the-project-board`

```bash
gh api 'repos/storybook-astro/storybook-astro/milestones?state=all' --jq '.[] | "\(.number) \(.title) \(.state)"'
gh api -X PATCH repos/storybook-astro/storybook-astro/milestones/<n> -f state=closed
gh api -X POST repos/storybook-astro/storybook-astro/milestones -f title=1.17.0   # if the next one doesn't exist
```

Then check the [Storybook Astro Roadmap](https://github.com/orgs/storybook-astro/projects/1) board: shipped issues in Done, moved issues in Ready or Backlog, and a board view for the next release.

**10. Thank outside contributors and reporters** — `docs/RELEASING.md#11-thank-outside-contributors-and-reporters`

Only after step 7 confirms the version is on npm. RELEASING.md has the `gh api` query that lists the milestone's issues and PRs from outside the core team. Also check the CHANGELOG for credited issues that aren't on the milestone, such as duplicates. Comment once per person and issue, naming the version and linking its CHANGELOG entry.

## Canary / Preview Releases

Use these to publish a build for testing without changing what `npm install @storybook-astro/framework` gives users. Every pre-release stays on its label's dist-tag and never becomes `latest`.

- `canary` — Work-in-progress builds for early feedback, usually just before a stable release
- `next` — Validating a future release before committing to it
- `rc` — Feature-complete release candidates in final testing

**1. Bump both `package.json` files** on `develop` to the pre-release version, e.g. `1.16.0-canary.1`.

**2. Changelog.** A canary that comes right before a stable release may carry that release's dated section in both changelogs (`## [1.16.0] - YYYY-MM-DD`). It reaches `main` but not `website`, so it isn't deployed. The stable release commit then re-dates it. A canary not tied to an imminent release leaves the changelogs alone.

**3. Commit, merge to `main` only, and tag**

```bash
git commit -m "chore: release v1.16.0-canary.1 (canary)"
git push origin develop

git checkout main
git pull origin main
git merge --no-ff develop
git push origin main
git tag v1.16.0-canary.1
git push origin v1.16.0-canary.1
```

Do not merge to `website`: that would deploy docs for features that aren't in `latest`.

**4. Verify it did not become `latest`**

```bash
npm view @storybook-astro/framework dist-tags
# canary: 1.16.0-canary.1, latest unchanged
```

Consumers install it with `npm install @storybook-astro/framework@canary`. When a preview tag is no longer needed, remove it with `npm dist-tag rm @storybook-astro/<package> <label>` for both packages.

## Hotfix Release

Full walkthrough: `docs/RELEASING.md#hotfix-release`.

First check `main`'s version: `git show origin/main:packages/@storybook-astro/framework/package.json | grep '"version"'`. If it has a pre-release label, a canary is on `main` and a hotfix from `main` would ship its code. Follow `docs/RELEASING.md#hotfix-while-a-canary-is-on-main` instead: branch from the stable tag, tag the fix branch, and merge the fix branch (not `main`) into `website`.

1. Branch from `main`: `git checkout main && git pull origin main && git checkout -b fix/describe-the-bug`
2. Fix, then run the full validation from step 3 of the standard release (`yarn lint`, `yarn test`, `yarn build:packages`, `yarn smoke`)
3. Bump the patch version in both `package.json` files (e.g. `1.15.0` to `1.15.1`) and add the changelog entry to both changelogs
4. Push the branch and open PRs to `main` and `develop`, and merge the `main` PR first. Resolve any `develop` conflict (usually `CHANGELOG.md`) on a separate branch cut from `develop`, never on the shared `fix/*` branch. Don't open a PR to `website`
5. Tag on `main`:
   ```bash
   git checkout main
   git pull origin main
   git tag v1.15.1
   git push origin v1.15.1
   ```
6. Verify the publish as in the standard release
7. Merge `main` into `website` (`git checkout website && git pull origin website && git merge --no-ff main && git push origin website`), so the site only shows the patch once it's on npm
8. Thank the reporter if they're outside the core team

## 1.x Hotfix (Astro 5)

Full walkthrough: `docs/RELEASING.md#1x-hotfix-astro-5`. For fixes Astro 5 users need after 2.0 dropped Astro 5.

1. Branch from `1.x`: `git fetch origin && git checkout -b fix/1.x-describe-the-bug origin/1.x`
2. Fix and run the full validation. On `1.x`, `yarn smoke` covers Astro 5, 6 and 7
3. Bump the patch version in both `package.json` files (`1.19.2`) and add the entry to both changelogs
4. Open a PR to `1.x` (`gh pr create --base 1.x`). Port a fix that also applies to 2.x in a separate PR from `develop`; never merge `1.x` into `develop` or `main`
5. After it merges, tag on `1.x`:
   ```bash
   git checkout 1.x
   git pull origin 1.x
   git tag v1.19.2
   git push origin v1.19.2
   ```
6. Verify the publish. While `latest` is a 1.x version the hotfix becomes `latest`; once `latest` is 2.x it goes to `latest-1` and `latest` doesn't move
7. Add the changelog entries to `develop` in a changelog-only PR. While `latest` is 1.x, cherry-pick that commit into a PR to `website` too; never merge `1.x` into `website`
8. Thank the reporter if they're outside the core team

## If the Workflow Fails

Follow `docs/RELEASING.md#if-the-workflow-fails`. In short:

- **Smoke test failed**: the compiled dist is broken. Don't publish. Reproduce with `yarn smoke 6 fresh` (or `7`). Locally, the working directory is kept at `/tmp/sb-smoke-*`. Common causes are a missing `external` or entry point in `tsup.config.ts`, or a package `exports` path that doesn't exist in `dist/`.
- **Publish step failed after smoke passed**: fix the cause, then use "Re-run failed jobs" on the workflow run. It skips a package that's already on npm, so it also finishes a partial publish. Not "Re-run all jobs": the `build` job refuses a version npm already has. Only if the workflow can't publish at all, use the manual fallback in RELEASING.md.

Manual publishing always uses `yarn npm publish`, never `npm publish`: Yarn resolves the framework's `workspace:*` renderer dependency to a real version. Always `rm -rf dist` before building, and `grep` `dist/` for a recent string to confirm the build is current.

The workflow publishes through npm trusted publishing (no stored token; #467), from the `npm` GitHub environment that only `v*` tags can use. A failure on a "Publish" step shows as `YN0033: No authentication configured for request`, since Yarn drops a failed token exchange: check the trusted publisher settings on npmjs.com (environment `npm`), and `id-token: write` and `environment: npm` on the job. `1.x` tags run that branch's copy of the workflow, which works the same way (`docs/RELEASING.md#1x-tags`). A tag cut from `v2.1.0` or an earlier 2.x version can't publish, since its `publish.yml` needs an npm token that no longer exists: branch 2.x hotfixes from `v2.2.0` or later.

### Tagged the wrong commit

If the tag is on the wrong branch, or the tagged commit lacks the version bump (the `build` job then says the version is already on npm), delete the tag, fix `main`, and tag again:

```bash
git tag -d v1.16.0
git push origin :v1.16.0
# commit the fix on main, then:
git tag v1.16.0
git push origin v1.16.0
```

Check before tagging: `git show HEAD:packages/@storybook-astro/renderer/package.json | grep version`.

## Website-Only Changes

Changes to `apps/website/` only don't need a release. Branch from `main` (e.g. `website/update-docs`), open PRs to `main` and `website`, and merge `main` first. Cloudflare deploys from `website`. See `docs/RELEASING.md#website-only-changes`.

A change that touches both packages and the website follows the standard release. The website updates when the release merges to `website`.

## Checklist

### Standard release

- [ ] Every open issue on the milestone fixed on `develop` or moved to the next milestone
- [ ] Both `packages/@storybook-astro/*/package.json` files at the same new version
- [ ] `CHANGELOG.md` and `apps/website/src/content/docs/reference/changelog.md` have the dated section (no `[Unreleased]` on the website page)
- [ ] `yarn lint`, `yarn lint:links` and `yarn test` pass
- [ ] Clean `yarn build:packages` and `yarn smoke` (Astro 6 and 7) pass
- [ ] Release commit pushed to `develop`
- [ ] `develop` merged into `main` and `website` and pushed
- [ ] Tag created on `main` and pushed
- [ ] Publish workflow succeeded
- [ ] `latest` points to the new version on both packages
- [ ] Pre-release dist-tags older than `latest` removed from both packages
- [ ] Milestone closed, next milestone and board view exist, board statuses checked
- [ ] Outside contributors and reporters thanked

### Canary / preview release

- [ ] Version has a label (`canary`, `next`, `alpha`, `beta`, `rc`, `test`)
- [ ] Both `package.json` files at the same version
- [ ] Changelog section added only if a stable release follows
- [ ] Merged into `main` only, not `website`
- [ ] Tag created on `main` and pushed
- [ ] Publish workflow succeeded
- [ ] Dist-tags show the label but `latest` is unchanged

## References

- `docs/RELEASING.md` - Authoritative release guide (standard, hotfix, 1.x hotfix, website-only, failures)
- `CHANGELOG.md` - Release history
- `apps/website/src/content/docs/reference/changelog.md` - Website changelog (released versions only)
- `.github/workflows/publish.yml` - Publishes on `v*` tag push
- `.github/workflows/smoke-test.yml` - Smoke test on PRs to `main` (Astro 6, 7), with manual dispatch for the `upgrade` scenario after a publish
- `.github/workflows/branch-protection.yml` - Rejects PRs from `main` into `develop`, and PRs that bring `1.x` commits into `develop`, `main` or `website`, or their commits into `1.x`
- `scripts/release-dist-tag.mjs` - Chooses the dist-tag for a version
- `scripts/smoke-test.sh` - Smoke test script (`yarn smoke [6|7|both] [fresh|upgrade|both]`)
- `smoke/templates/` - Minimal Astro project templates used by smoke tests
