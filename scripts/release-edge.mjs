import { cp, mkdir, readFile, readdir, rename, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { npm, root, run } from './process.mjs';
import { scanSecrets } from './scan-secrets.mjs';

async function publishToGitHub(revision) {
  const remote = run('git', ['remote', 'get-url', 'origin'], { capture: true });
  if (!/^(?:https:\/\/github\.com\/|git@github\.com:)Khouse169\/daily-context-vocab(?:\.git)?$/.test(remote)) {
    throw new Error('origin must point to Khouse169/daily-context-vocab on GitHub.');
  }
  run('git', ['-c', 'push.followTags=false', 'push', '--no-follow-tags', 'origin', 'refs/heads/main:refs/heads/main']);
  console.log('Waiting for GitHub checks before updating Edge...');
  let id;
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const runs = JSON.parse(run('gh', [
      'run', 'list', '--repo', 'Khouse169/daily-context-vocab', '--workflow', 'ci.yml',
      '--commit', revision, '--event', 'push', '--limit', '1', '--json', 'databaseId',
    ], { capture: true }));
    id = runs[0]?.databaseId;
    if (id) break;
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  if (!id) throw new Error('No GitHub CI run found. Edge was not updated.');
  run('gh', ['run', 'watch', String(id), '--repo', 'Khouse169/daily-context-vocab', '--exit-status']);
}

const lock = path.join(root, '.output', 'release-lock');
let locked = false;
try {
  await mkdir(path.dirname(lock), { recursive: true });
  try { await mkdir(lock); } catch { throw new Error('Another release is running, or .output/release-lock needs to be cleared.'); }
  locked = true;
  const localOnly = process.argv.includes('--local-only');
  if (process.argv.slice(2).some((arg) => arg !== '--local-only')) throw new Error('Unknown option.');
  const revision = run('git', ['rev-parse', 'HEAD'], { capture: true });
  const branch = run('git', ['branch', '--show-current'], { capture: true });
  if (!localOnly && branch !== 'main') throw new Error('Switch to main before publishing.');
  if (!localOnly && run('git', ['status', '--porcelain'], { capture: true })) {
    throw new Error('Commit your changes first so the tested code matches the pushed commit.');
  }
  await scanSecrets();
  npm('verify');
  run(process.execPath, [process.env.npm_execpath, 'audit', '--omit=dev', '--audit-level=high']);
  const buildId = `${revision}-${Date.now()}`;
  const stageRoot = '.output/release-stage';
  npm('build:edge', { DCV_BUILD_ROOT: stageRoot, WXT_LOCAL_RELOAD: 'true', WXT_LOCAL_BUILD_ID: buildId });
  const stage = path.join(root, stageRoot, 'edge-mv3');
  await scanSecrets(stage);
  // Changes made while tests/builds run must not be deployed as the tested revision.
  if (!localOnly && (
    run('git', ['rev-parse', 'HEAD'], { capture: true }) !== revision ||
    run('git', ['status', '--porcelain'], { capture: true })
  )) throw new Error('Working tree changed during validation. Run the release again.');
  if (!localOnly) await publishToGitHub(revision);

  const target = path.join(root, '.output', 'edge-mv3');
  await mkdir(target, { recursive: true });
  // Keep older hashed assets for open pages. Publish the marker only after all files are copied.
  for (const entry of await readdir(stage)) {
    if (entry === 'local-build.json') continue;
    await cp(path.join(stage, entry), path.join(target, entry), { recursive: true });
  }
  const manifest = JSON.parse(await readFile(path.join(target, 'manifest.json'), 'utf8'));
  if (!manifest.permissions.includes('alarms')) throw new Error('Local build is missing its reload permission.');
  const marker = path.join(target, 'local-build.json');
  await writeFile(`${marker}.tmp`, JSON.stringify({ buildId, revision }));
  await rename(`${marker}.tmp`, marker);
  console.log('Edge build updated. An already enabled local build reloads within about one minute.');
  console.log('First setup: reload the existing extension from .output/edge-mv3 once in edge://extensions.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (locked) await rmdir(lock);
}
