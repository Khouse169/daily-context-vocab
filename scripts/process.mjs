import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function run(command, args, { capture = false, env = {} } = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, ...env },
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    // Captured output can include credentials. Report only the command and exit status.
    throw new Error(`${command} failed (exit ${result.status ?? 'unknown'}).`);
  }
  return capture ? result.stdout.trim() : '';
}

export function npm(script, env = {}) {
  // Run npm through Node so Windows does not need a shell to execute npm.cmd.
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('Run this command through npm run.');
  return run(process.execPath, [npmCli, 'run', script], { env });
}
