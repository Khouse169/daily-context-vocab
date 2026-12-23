import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from './process.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const output = path.join(root, '.output');
await mkdir(output, { recursive: true });
const temporary = await mkdtemp(path.join(output, 'edge-reload-test-'));
let edge;
let endpoint;

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const requests = new Map();
    let sequence = 0;
    socket.addEventListener('error', () => reject(new Error('DevTools connection failed.')));
    socket.addEventListener('message', ({ data }) => {
      const response = JSON.parse(String(data));
      const pending = requests.get(response.id);
      if (!pending) return;
      requests.delete(response.id);
      if (response.error) pending.reject(new Error('DevTools command failed.'));
      else pending.resolve(response.result);
    });
    socket.addEventListener('open', () => resolve({
      socket,
      call(method, params = {}) {
        return new Promise((resolve, reject) => {
          const id = ++sequence;
          requests.set(id, { resolve, reject });
          socket.send(JSON.stringify({ id, method, params }));
        });
      },
    }));
  });
}

try {
  if (process.platform !== 'win32') throw new Error('This Edge smoke test is configured for Windows.');
  const extension = path.join(temporary, 'extension');
  const profile = path.join(temporary, 'profile');
  await cp(path.join(output, 'edge-mv3'), extension, { recursive: true });
  const marker = JSON.parse(await readFile(path.join(extension, 'local-build.json'), 'utf8'));
  const binary = path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe');
  edge = spawn(binary, [
    '--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profile}`, `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
    '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking', 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  edge.on('error', () => {});
  let worker;
  let client;
  const startDeadline = Date.now() + 30_000;
  while (Date.now() < startDeadline) {
    try {
      const [port] = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
      endpoint = `http://127.0.0.1:${port}`;
      const targets = await (await fetch(`${endpoint}/json/list`)).json();
      for (const target of targets.filter((target) => target.type === 'service_worker' && target.url.endsWith('/background.js'))) {
        const candidate = await connect(target.webSocketDebuggerUrl);
        await candidate.call('Runtime.enable');
        const result = await candidate.call('Runtime.evaluate', {
          expression: 'chrome.runtime.getManifest().name', returnByValue: true,
        });
        if (result.result?.value === 'Daily Context Vocab') {
          worker = target;
          client = candidate;
          break;
        }
        candidate.socket.close();
      }
      if (worker) break;
    } catch {}
    await pause(500);
  }
  if (!worker) throw new Error('Edge did not load the isolated test extension.');
  const evaluate = async (expression) => {
    const result = await client.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(
      `Extension evaluation failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`,
    );
    return result.result.value;
  };
  if (await evaluate('chrome.runtime.getManifest().name') !== 'Daily Context Vocab') {
    throw new Error('Unexpected extension in test profile.');
  }
  const expression = "fetch(chrome.runtime.getURL('local-build.json')+'?check='+Date.now(),{cache:'no-store'}).then(r=>r.json()).then(r=>r.buildId)";
  if (await evaluate(expression) !== marker.buildId) throw new Error('Cannot read the initial build marker.');
  const next = `${marker.buildId}-smoke-test`;
  const background = await readFile(path.join(extension, 'background.js'), 'utf8');
  if (!background.includes(marker.buildId)) throw new Error('Build ID is missing from the local background script.');
  await writeFile(path.join(extension, 'background.js'), background.replaceAll(marker.buildId, next));
  await writeFile(path.join(extension, 'local-build.json'), JSON.stringify({ ...marker, buildId: next }));
  if (await evaluate(expression) !== next) throw new Error('Edge cached the old packaged marker.');
  console.log('Edge reads updated packaged files. Waiting for automatic extension reload...');
  await evaluate("chrome.alarms.create('check-local-build',{when:Date.now()+500})");
  client.socket.close();
  const deadline = Date.now() + 90_000;
  let replacement;
  while (Date.now() < deadline) {
    const targets = await (await fetch(`${endpoint}/json/list`)).json();
    replacement = targets.find((target) => target.url === worker.url && target.id !== worker.id);
    if (replacement) break;
    await pause(1000);
  }
  if (!replacement) throw new Error('Edge did not reload after a new build was published.');
  console.log('PASS: Edge automatically restarted the extension after its packaged build changed.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (endpoint) {
    try {
      const info = await (await fetch(`${endpoint}/json/version`)).json();
      const browser = await connect(info.webSocketDebuggerUrl);
      browser.socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      browser.socket.close();
      await pause(1500);
    } catch {}
  }
  if (edge && edge.exitCode === null) edge.kill();
  if (path.dirname(temporary) !== output) throw new Error('Invalid test directory.');
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
}
