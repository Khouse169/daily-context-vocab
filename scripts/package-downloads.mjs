import { createHash } from 'node:crypto';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { npm, root } from './process.mjs';
import { scanSecrets } from './scan-secrets.mjs';

try {
  npm('check');
  npm('security:audit');
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const output = '.output/downloads';
  const checksums = [];
  for (const browser of ['chrome', 'edge']) {
    npm(browser === 'chrome' ? 'zip' : 'zip:edge', {
      DCV_BUILD_ROOT: output,
      WXT_LOCAL_RELOAD: 'false',
    });
    const directory = path.join(root, output, `${browser}-mv3`);
    const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
    if (manifest.version !== pkg.version || manifest.permissions.includes('alarms')) {
      throw new Error('Download manifest has the wrong version or local reload permission.');
    }
    const background = await readFile(path.join(directory, 'background.js'), 'utf8');
    if (background.includes('check-local-build')) throw new Error('Local reload code must not be distributed.');
    const filename = `${pkg.name}-${browser}.zip`;
    await copyFile(
      path.join(root, output, `${pkg.name}-${pkg.version}-${browser}.zip`),
      path.join(root, output, filename),
    );
    const bytes = await readFile(path.join(root, output, filename));
    checksums.push(`${createHash('sha256').update(bytes).digest('hex')}  ${filename}`);
  }
  await scanSecrets(output);
  await writeFile(path.join(root, output, 'SHA256SUMS.txt'), `${checksums.join('\n')}\n`);
  console.log(`Verified Chrome and Edge downloads are ready in ${output}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
