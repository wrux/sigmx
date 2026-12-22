# Releasing

Three npm packages publish from this repository: `sigmx` first, then `@sigmx/astro` and `@sigmx/hono` (both peer-depend on `sigmx`).

## Verify the candidate

Use Node 22 with dependencies installed for the root and SDKs. Run these checks before tagging, and repeat the package checks if you change a manifest. SDK builds clear their generated `dist/` directories.

```bash
npm run test:coverage
npm run build:sdks
npm run test:coverage:sdks
npm run test:package -- --sdks
```

Check the browser and example results for the same revision. Follow the [release checks](CONTRIBUTING.md#coverage-and-generated-checks) for generated cases, the ten-minute browser stress test and screen-reader verification. The npm publish hooks only run a subset of these checks.

## Publish

```bash
# 1. sigmx
npm run check && npm test && npm run size          # everything green, note the sizes for the changelog
npm version patch                                   # or minor; creates the tag
npm publish                                         # prepack builds dist; prepublishOnly re-runs check + test

# 2. @sigmx/astro
cd sdks/astro
npm version patch
npm publish

# 3. @sigmx/hono
cd ../hono
npm version patch
npm publish

# 4. push commits and tags
cd ../..
git push --follow-tags

# 5. check all three reached npm (0.3.0's core package was once missed while both SDKs went out)
npm view sigmx version && npm view @sigmx/astro version && npm view @sigmx/hono version

# 6. the GitHub release, with that version's section of CHANGELOG.md as its notes
awk '/^## /{f=0} /^## 0\.3\.0/{f=1;next} f' CHANGELOG.md > /tmp/notes.md
gh release create v0.3.0 --verify-tag --title "sigmx 0.3.0" --notes-file /tmp/notes.md --latest
```

All three packages are published (`sigmx`, `@sigmx/astro`, `@sigmx/hono`). When the versions were already bumped by hand in the release commit (as for 0.2.0 and 0.3.0), skip `npm version` and tag instead: `git tag v0.3.0 && git push --follow-tags`. The SDKs import `sigmx/server`, so whenever the core gains or changes a server export, release it first and raise the SDKs' `peerDependencies.sigmx` to that version before publishing them. `@sigmx/hono` 0.1.0 was published against the wrong range; after 0.1.1 run `npm deprecate @sigmx/hono@0.1.0 "needs sigmx >= 0.1.1"`.

`@sigmx/emdash` (sdks/emdash) is not published yet. It depends on `@sigmx/astro` and peer-depends on `sigmx`, so it goes out after both: `cd sdks/emdash && npm test && npm run test:sandbox && npm publish`, then add it to the checks in step 5. Its first release should also switch `examples/emdash` from `file:../../sdks/emdash` to the published version, drop the example's `.npmrc`, and point the example's CI step at the published package as the other examples do.

After a release that the examples depend on, run `npm install` in `examples/hono` and `examples/express` so their lockfiles pick up the published version.

`npm publish` publishes the directory it runs in and ignores `--prefix`, so change into each SDK directory first. `npm pack --dry-run` in any of the three directories lists exactly what would ship: `dist/`, `README.md`, `LICENSE` and `package.json`.
