import { createHash } from 'node:crypto';
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, run } from './process.mjs';

const version = '8.30.1';
const archives = {
  'win32-x64': ['windows_x64.zip', 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e'],
  'linux-x64': ['linux_x64.tar.gz', '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb'],
};

async function scanner() {
  const archive = archives[`${process.platform}-${process.arch}`];
  if (!archive) throw new Error('The pinned scanner supports Windows x64 and Linux x64.');
  const [suffix, checksum] = archive;
  const tools = path.join(root, '.output', 'security-tools', version);
  await mkdir(tools, { recursive: true });
  const name = `gitleaks_${version}_${suffix}`;
  const archivePath = path.join(tools, name);
  let bytes;
  try { bytes = await readFile(archivePath); } catch {
    const response = await fetch(`https://github.com/gitleaks/gitleaks/releases/download/v${version}/${name}`);
    if (!response.ok) throw new Error('Could not download the pinned secret scanner.');
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if (createHash('sha256').update(bytes).digest('hex') !== checksum) {
    throw new Error('Secret scanner checksum does not match.');
  }
  await writeFile(archivePath, bytes);
  // Git hooks run under Git Bash, whose tar interprets C: as a remote host.
  const tar = process.platform === 'win32'
    ? path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe')
    : 'tar';
  run(tar, ['-xf', archivePath, '-C', tools]);
  const binary = path.join(tools, process.platform === 'win32' ? 'gitleaks.exe' : 'gitleaks');
  if (process.platform !== 'win32') await chmod(binary, 0o755);
  return binary;
}

export async function scanSecrets(extraDirectory) {
  const binary = await scanner();
  const flags = ['--redact=100', '--no-banner', '--exit-code=1'];
  // Scan HEAD's reachable history because only the current main branch is published.
  run(binary, ['git', root, '--log-opts=HEAD', ...flags]);
  const files = run('git', ['ls-files', '-co', '--exclude-standard', '-z'], { capture: true })
    .split('\0').filter(Boolean);
  await mkdir(path.join(root, '.output'), { recursive: true });
  const snapshot = await mkdtemp(path.join(root, '.output', 'secret-scan-'));
  try {
    for (const file of new Set(files)) {
      if (/(?:^|\/)(?:\.env(?:\..*)?|credentials\.json|secrets\.json)$|\.(?:pem|key|p12|pfx|crx)$/i.test(file)) {
        throw new Error(`Sensitive file must not be tracked: ${file}`);
      }
      const source = path.join(root, file);
      let stat;
      try { stat = await lstat(source); } catch { continue; }
      if (!stat.isFile()) throw new Error(`Only regular files can be published: ${file}`);
      const destination = path.join(snapshot, file);
      await mkdir(path.dirname(destination), { recursive: true });
      await cp(source, destination);
    }
    run(binary, ['dir', snapshot, ...flags]);
    if (extraDirectory) run(binary, ['dir', path.resolve(root, extraDirectory), ...flags]);
  } finally {
    // snapshot is created by mkdtemp within this project's ignored .output directory.
    if (path.dirname(snapshot) !== path.join(root, '.output')) throw new Error('Invalid scan directory.');
    await rm(snapshot, { recursive: true, force: true });
  }
  console.log('Secret scan passed for branch history and publishable files.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await scanSecrets(process.argv[2]); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
