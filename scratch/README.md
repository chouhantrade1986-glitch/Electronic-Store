# ElectroMart Scratch Test Workspace

`scratch/test-*.js` files are active frontend regression suites discovered by
`scratch/run_all_tests.js` through the centralized manifest
`scripts/ci/active-regression-suite.json`.

Isolation rules (Phase 116):

- CI and release scripts invoke `npm run test:frontend` / `npm run test:regression`,
  which resolve the runner from the manifest instead of hard-coding raw paths.
- `scratch/` is never served by the public static middleware or `qa-static-server.js`.
- `scratch/` is excluded from Docker builds and git source archives (`export-ignore`),
  while full git history is preserved.
- Only `test-*.js` suites are auto-discovered; other helper scripts are not active
  regression entrypoints unless explicitly registered.
