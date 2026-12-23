import { run } from './process.mjs';

try {
  run('git', ['config', '--local', 'core.hooksPath', '.githooks']);
  console.log('Pre-push checks enabled for this repository. Publish with npm run release:edge.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
