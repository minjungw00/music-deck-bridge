import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const candidates = process.platform === 'win32'
  ? [['py', ['-3']], ['python', []]]
  : [['python3', []], ['python', []]];
if (['chrome', 'firefox', 'firefox-signing'].includes(process.argv[2])) await import('./build-player.mjs');
const firefoxSigning = process.argv[2] === 'firefox-signing';
const tool = fileURLToPath(new URL(firefoxSigning ? './firefox_sign.py' : './package.py', import.meta.url));
const args = process.argv.slice(firefoxSigning ? 3 : 2);
for (const [command, prefix] of candidates) {
  const probe = spawnSync(command, [...prefix, '-c', 'import sys; sys.exit(sys.version_info < (3, 10))']);
  if (probe.status !== 0) continue;
  const result = spawnSync(command, [...prefix, tool, ...args], { stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  process.exit(result.status ?? 1);
}
console.error('Python 3.10+ is required. Install python3, python, or the Windows py launcher.');
process.exit(1);
