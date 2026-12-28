// 手绘汇流片 e2e：空画布→选电芯→4S3P→汇流片层→手绘 A→拐点→B→进 BOM/校核
// 前置：cd app-web && npm run build；运行：node scripts/handwire-e2e.mjs
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';
const PORT = 4193;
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
const click = async (loc) => loc.evaluate((el) => el.click());
try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await click(page.getByTestId('empty-pick-cell'));
  await page.getByTestId('cell-search').fill('32140'); await page.waitForTimeout(300);
  await click(page.getByTestId('cell-lfp-32140-15')); await page.waitForTimeout(1500);
  const nums = page.locator('.props-fields input[type=number]');
  await nums.nth(0).fill('4'); await nums.nth(0).dispatchEvent('change'); await page.waitForTimeout(400);
  await nums.nth(1).fill('3'); await nums.nth(1).dispatchEvent('change'); await page.waitForTimeout(900);
  ok('4S3P', (await page.getByTestId('sp-summary').innerText()).includes('4S3P'));
  await click(page.getByTestId('add-layer-busbar')); await page.waitForTimeout(800);
  await page.screenshot({ path: '/tmp/hw-e2e-1-busbar.png' });
  await click(page.getByTestId('tool-wire')); await page.waitForTimeout(700);
  ok('wire status hint', (await page.getByTestId('wire-status').innerText()).includes('点一颗电芯的端子 A'));
  await page.screenshot({ path: '/tmp/hw-e2e-2-wiremode.png' });
  const cells = (await page.evaluate(() => window.__openpackHandles?.()) || []).filter((h) => h.kind === 'cell');
  ok('cell handles', cells.length >= 12, String(cells.length));
  const A = cells[0], B = cells[cells.length - 1];
  await page.mouse.click(A.x, A.y); await page.waitForTimeout(800);
  ok('A snapped', (await page.getByTestId('wire-status').innerText()).includes('端子 A #'));
  // 拐点：阵列上方空白（远离端子吸附半径）
  const mx = A.x - 130, my = A.y + 30;
  await page.mouse.move(mx, my, { steps: 8 }); await page.waitForTimeout(600);
  const prev = await page.evaluate(() => window.__openpackWirePreview?.());
  ok('waypoint not snapped', prev && prev.snappedCell === null, JSON.stringify(prev));
  await page.mouse.click(mx, my); await page.waitForTimeout(800);
  ok('waypoint placed', (await page.getByTestId('wire-status').innerText()).includes('已落拐点 1'));
  await page.screenshot({ path: '/tmp/hw-e2e-3-waypoint.png' });
  await page.mouse.move(B.x, B.y, { steps: 8 }); await page.waitForTimeout(600);
  await page.mouse.click(B.x, B.y); await page.waitForTimeout(1000);
  ok('manual count 1', (await page.getByTestId('manual-count').innerText()).includes('手绘段 1 条'));
  ok('manual list row', /手绘 #\d+ → #\d+ · 1 拐点/.test(await page.locator('body').innerText()));
  await page.screenshot({ path: '/tmp/hw-e2e-4-done.png' });
  // BOM/校核：报价 desk BOM 含汇流片行，体检面板可见
  await click(page.getByTestId('desk-quote')); await page.waitForTimeout(900);
  const body = await page.locator('body').innerText();
  ok('bom busbar row', body.includes('汇流') || body.includes('铜排'));
  await click(page.getByTestId('desk-design')); await page.waitForTimeout(700);
  ok('health visible', await page.getByTestId('health-panel').isVisible());
  // 右键取消：再起一段后右键
  ok('still wire mode', await page.getByTestId('wire-status').isVisible());
  const cells2 = (await page.evaluate(() => window.__openpackHandles?.()) || []).filter((h) => h.kind === 'cell');
  await page.mouse.click(cells2[1].x, cells2[1].y); await page.waitForTimeout(700);
  await page.mouse.click(cells2[1].x + 60, cells2[1].y - 60, { button: 'right' }); await page.waitForTimeout(700);
  ok('right-click cancel', (await page.getByTestId('wire-status').innerText()).includes('已取消'));
  console.log(`HANDWIRE E2E ${pass} assertions green`);
  await browser.close();
} finally { server.kill(); }
