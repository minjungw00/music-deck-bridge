import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const candidates = process.platform === 'win32'
  ? [['py', ['-3']], ['python', []]]
  : [['python3', []], ['python', []]];
const component = process.argv[2];
if (['chrome', 'firefox', 'firefox-signing', 'firefox-listed', 'amo'].includes(component)) {
  await import('./build-player.mjs');
}
const script = component === 'firefox-signing' ? './firefox_sign.py'
  : component === 'firefox-listed' ? './firefox_listed.py' : './package.py';
const tool = fileURLToPath(new URL(script, import.meta.url));
const args = process.argv.slice(script === './package.py' ? 2 : 3);
for (const [command, prefix] of candidates) {
  const probe = spawnSync(command, [...prefix, '-c', 'import sys; sys.exit(sys.version_info < (3, 10))']);
  if (probe.status !== 0) continue;
  const result = spawnSync(command, [...prefix, tool, ...args], { stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  process.exit(result.status ?? 1);
}
console.error('Python 3.10+ is required. Install python3, python, or the Windows py launcher.');
process.exit(1);
