# Security

## Credentials and local data

- Enter provider keys in extension Settings. Keys are kept in browser-local
  storage, restricted to trusted extension contexts, and are excluded from backups.
- Provider requests send credentials in headers. Error messages redact the key.
- Saved credentials are reused only for their configured provider and base URL.
  Switching provider or endpoint requires entering a credential for the new target.
- GitHub authentication stays in the operating system credential store. The
  extension and release artifacts do not receive GitHub tokens.
- Environment files, signing keys, browser profiles, generated files and vocabulary
  exports must not be committed. `.gitignore` excludes the usual local paths;
  the secret scanner also rejects tracked credential filenames.
- Prefixes `WXT_` and `VITE_` expose values to browser builds. Never put secrets
  in variables with those prefixes.

## Publication checks

The release command requires a clean committed `main`, scans its reachable
history and publishable files with Gitleaks, tests the code, audits all
dependencies including build tools, scans generated files, pushes only `main`,
and waits for CI. Release, pre-push and CI checks fail on any audit finding,
including low-severity findings.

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

The December 24, 2026 full audit reports zero known vulnerabilities after replacing
the old parser in WXT's `linkedom` dependency chain. The five previous high-severity
entries all traced to `htmlparser2` 10.1.0 using `domutils` 3.2.2. The fixed
`domutils` line starts at 4.1.0; the lockfile now resolves 4.1.2 throughout.

A scoped npm override pins only `linkedom`'s `htmlparser2` dependency to 11.0.0,
which supports the fixed `domutils` line. `linkedom` has not yet updated its own
declared parser range, so npm cannot apply this fix automatically. Node.js 24 is
required; compatibility tests cover both ESM and CommonJS loading, actual side-panel
HTML and WXT-style HTML rewriting. Build and browser checks also validate the change.
Reevaluate the override when `linkedom` adopts a maintained parser version.

Upstream advisories: [removeSubsets](https://github.com/advisories/GHSA-42h4-gpjh-8xhf)
and [getFeed](https://github.com/advisories/GHSA-67qx-9g9r-35qr).
