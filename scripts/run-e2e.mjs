import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1'],
  { stdio: 'ignore', windowsHide: true },
);
async function ready() {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) throw new Error(`Next.js exited with code ${server.exitCode}`);
    try {
      const response = await fetch('http://127.0.0.1:3000/', { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {}
    await delay(1000);
  }
  throw new Error('Timed out waiting for Next.js. Run npm run build first.');
}
function stopServer() {
  if (!server.pid) return;
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  else server.kill('SIGTERM');
}
try {
  await ready();
  const tests = spawn(
    process.execPath,
    ['node_modules/playwright/cli.js', 'test', ...process.argv.slice(2)],
    { stdio: 'inherit', windowsHide: true, env: { ...process.env, XMEMO_E2E_EXTERNAL: '1' } },
  );
  const code = await new Promise((resolve) => tests.on('close', resolve));
  process.exitCode = typeof code === 'number' ? code : 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  stopServer();
  process.exit(process.exitCode ?? 1);
}
