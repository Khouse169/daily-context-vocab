import { npm } from './process.mjs';

try {
  npm('check');
  const env = { DCV_BUILD_ROOT: '.output/verify', WXT_LOCAL_RELOAD: 'false' };
  npm('build', env);
  npm('build:edge', env);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
