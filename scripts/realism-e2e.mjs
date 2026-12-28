// 逼真版 e2e：示例方案 → 设计质感/演示截图 + 帧率采样
// 前置：cd app-web && npm run build；运行：SHOT_PREFIX=before node scripts/realism-e2e.mjs
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';
const PORT = 4197;
const PREFIX = process.env.SHOT_PREFIX || 'realism';
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: new URL('../app-web', import.meta.url).pathname, stdio: 'pipe',
});
const waitServer = async () => {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('preview server did not start');
};
let pass = 0;
const ok = (name, cond, extra = '') => { if (!cond) throw new Error(`${name} ${extra}`); pass++; console.log('ok', name); };
const click = async (loc) => loc.evaluate((el) => el.click(), undefined, { timeout: 120000 }).catch(() => loc.evaluate((el) => el.click()));
try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  // 打开示例（全层方案）
  const demoBtn = page.getByTestId('empty-open-demo');
  if (await demoBtn.count()) await click(demoBtn);
  else await click(page.getByText('打开示例').first());
  await page.waitForTimeout(2500);
  ok('demo loaded', (await page.locator('body').innerText()).length > 100);
  await page.screenshot({ timeout: 120000, path: `/tmp/${PREFIX}-design.png` });
  // 切质感（若设计屏有切换）
  const showBtn = page.getByText('质感', { exact: true }).first();
  if (await showBtn.count()) { await click(showBtn); await page.waitForTimeout(1800); }
  await page.screenshot({ timeout: 120000, path: `/tmp/${PREFIX}-showcase.png` });
  // 帧率采样：rAF 计数 2s（SwiftShader 软件渲染，仅作相对参考）
  const fps = await page.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(n / 2); };
    requestAnimationFrame(tick);
  }));
  console.log('fps(swiftshader)', fps.toFixed(1));
  ok('fps sampled', fps > 0);
  const canvases = await page.locator('canvas').count();
  ok('canvas present', canvases >= 1, String(canvases));
  await browser.close();
  console.log(`REALISM E2E ${pass} assertions green, shots /tmp/${PREFIX}-*.png`);
} finally { server.kill(); setTimeout(() => process.exit(0), 300); }
