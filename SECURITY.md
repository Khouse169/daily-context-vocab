# Security

## Credentials and local data

- Enter provider keys in extension Settings. Keys are kept in browser-local
  storage, restricted to trusted extension contexts, and are excluded from backups.
- Provider requests send credentials in headers. Error messages redact the key.
- GitHub authentication stays in the operating system credential store. The
  extension and release artifacts do not receive GitHub tokens.
- Environment files, signing keys, browser profiles, generated files and vocabulary
  exports must not be committed. `.gitignore` excludes the usual local paths;
  the secret scanner also rejects tracked credential filenames.
- Prefixes `WXT_` and `VITE_` expose values to browser builds. Never put secrets
  in variables with those prefixes.

## Publication checks

The release command requires a clean committed `main`, scans its reachable
history and publishable files with Gitleaks, tests the code, audits runtime
dependencies, scans generated files, pushes only `main`, and waits for CI.

Gitleaks is pinned to 8.30.1. Downloaded archives are checked against pinned
SHA-256 checksums before extraction. GitHub Actions dependencies are pinned to
commit IDs. These checks reduce accidental exposure; they do not guarantee
that every possible secret or vulnerability can be detected.

## Local reload

Only the local Edge build requests the `alarms` permission. It reads its own
packaged `local-build.json` once per minute and calls `runtime.reload()` after
the release process publishes a new build. There is no network reload listener,
GitHub token, external message endpoint or downloaded remote code in this feature.
An in-progress study-pack request defers reload. Ordinary release artifacts
do not include the local reload code or permission.

## Dependency audit

At the December 24, 2026 check, `npm audit --omit=dev` reported zero known runtime
vulnerabilities. The complete audit reported five high-severity entries in the
build-tool dependency chain (`domutils`, `htmlparser2`, `linkedom`, `wxt`, and
`@wxt-dev/module-react`), with no automatic fix available. The release gate checks
runtime dependencies; these build-tool alerts remain open and need reevaluation
when upstream patches are available. No forced incompatible dependency override
has been applied.
