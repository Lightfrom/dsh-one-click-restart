# Contributing

Thanks for taking the time to improve the restart button. This document covers the
checks a change has to pass and the few rules that are not negotiable.

## Before You Start

- Open an issue first for anything larger than a bug fix or a typo, so the design
  does not get re-litigated in review.
- Keep pull requests small and focused. One concern per PR.
- For a security problem, do not open a public issue — follow
  [SECURITY.md](SECURITY.md).

## Development Setup

No dependency installation is needed for the core checks; the tests use only
`node:` builtins.

```bash
git clone <repository-url> dsh-one-click-restart
cd dsh-one-click-restart
node --test
node scripts/verify-package.mjs
```

To try the plugin inside a running Harness, install it into a test profile rather
than your daily one:

```bash
dsh plugin --profile test add /absolute/path/to/dsh-one-click-restart
dsh --profile test --dump-config   # confirm the plugin line is composed
```

## Required Checks

Run all of these before opening a PR. The same commands run in CI.

```bash
node --check index.js client.js restart-helper.mjs
node scripts/verify-package.mjs
node --test
```

If you change the wire format between the page, the Host and the helper, run a
real restart against a Harness instance and check the helper log under
`%TEMP%` (POSIX: `$TMPDIR`). Report what you observed in the PR description.

## Rules That Do Not Bend

- The restart route stays registered on the Host's HTTP interface with the
  framework's `auth: 'required'` policy (never `anonymous`). Do not add an
  unauthenticated variant, a query parameter bypass, or a different prefix, and
  do not call the connection service from the handler: the composition's
  `webserver/authorize` stage owns the Host/Origin and session checks.
- The helper must be started detached (`stdio: 'ignore'`, `detached: true`,
  `unref()`). A helper that shares the Host's stdio dies with it and the restart
  silently fails.
- The executable and argument list come from the Host's own process, never from
  an HTTP request.
- No secrets, tokens, personal paths or user-specific absolute paths in the
  repository, the tests, the docs or the packaged files. `scripts/verify-package.mjs`
  enforces this for the shipped set.
- Keep `README.md` and `README_CN.md` in sync. A change to one needs the same
  change in the other. The locale dictionary keys must stay identical between
  `zh` and `en`; the test suite checks parity.

## Style

- Two-space indentation, single quotes, semicolons only where the code needs them
  (the existing files omit trailing semicolons — match the file you are editing).
- Prefer small named functions with a short comment stating why, not what.
- No new runtime dependencies without a discussion. The plugin declares exactly
  one peer dependency, `@deepseek-ai/schemastery`, which Harness already ships;
  official `@deepseek-ai/*` packages belong in `peerDependencies`, not
  `dependencies`.

## Commit Messages

Conventional Commits, imperative mood, English:

```
feat: add optional confirmation toggle
fix: keep the page polling when ping returns 503
docs: describe the log fields
test: cover the 405 method branch
```

## Review and License

By submitting a pull request you agree that your contribution is licensed under
the MIT license of this repository. Reviews focus on correctness, security and
whether the failure modes are honest. Explain any check you could not run; an
untested change reported as tested will be sent back.
