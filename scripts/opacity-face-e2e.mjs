// 箱体透明度 + 组件贴面可调 e2e：示例→箱体层滑杆→组件层加铭牌/电压表→换面→开孔跟随
// 前置：cd app-web && npm run build；运行：node scripts/opacity-face-e2e.mjs
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';
const PORT = 4199;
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
const scene = (page) => page.evaluate(() => window.__openpackScene?.());
try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await click(page.getByTestId('empty-example'));
  await page.waitForTimeout(2500);

  // 1) 箱体透明度滑杆（箱体层属性）
  await click(page.getByTestId('layer-enclosure'));
  await page.waitForTimeout(400);
  const before = await scene(page);
  ok('shell opacity default', Math.abs(before.shellOpacity - 0.16) < 0.02, JSON.stringify(before));
  await page.getByTestId('enclosure-opacity').fill('80');
  await page.waitForTimeout(600);
  const afterShell = await scene(page);
  ok('shell opacity 80%', Math.abs(afterShell.shellOpacity - 0.8) < 0.02, JSON.stringify(afterShell));
  await page.getByTestId('lid-opacity').fill('55');
  await page.waitForTimeout(600);
  const afterLid = await scene(page);
  ok('lid opacity 55%', Math.abs(afterLid.lidOpacity - 0.55) < 0.02, JSON.stringify(afterLid));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('openpack.autosave.v1') || '{}'));
  ok('opacity persisted in input', saved.enclosure?.opacity === 0.8 && saved.enclosure?.lidOpacity === 0.55,
    JSON.stringify(saved.enclosure));
  // 质感档同样生效
  await click(page.getByText('质感', { exact: true }).first());
  await page.waitForTimeout(1500);
  const showScene = await scene(page);
  ok('showcase opacity kept', Math.abs(showScene.shellOpacity - 0.8) < 0.02, JSON.stringify(showScene));
  await page.screenshot({ timeout: 120000, path: '/tmp/opacity-face.png' });

  // 2) 组件贴面可调：铭牌默认前面 → 右面，列表中文面名
  await click(page.getByTestId('layer-components'));
  await page.waitForTimeout(400);
  await click(page.getByTestId('add-comp-nameplate'));
  await page.waitForTimeout(800);
  let body = await page.locator('[data-testid="properties-panel"]').innerText();
  ok('nameplate default front zh', body.includes('铭牌 · 前面') && !body.includes('front面'), body.slice(0, 300));
  await page.getByTestId('comp-face-select').selectOption('right');
  await page.waitForTimeout(800);
  body = await page.locator('[data-testid="properties-panel"]').innerText();
  ok('nameplate moved right zh', body.includes('铭牌 · 右面'), body.slice(0, 300));
  let sc = await scene(page);
  const plate = sc.components[sc.components.length - 1];
  ok('nameplate at right wall', plate.x > 200, JSON.stringify(plate)); // 内宽490/2-16=229
  ok('nameplate no cutout', sc.cutouts.length === 0, JSON.stringify(sc.cutouts));

  // 3) 电压表换顶面：位置映射 + 开孔跟随
  await click(page.getByTestId('add-comp-voltmeter'));
  await page.waitForTimeout(800);
  sc = await scene(page);
  ok('voltmeter cutout created front', sc.cutouts.length === 1 && sc.cutouts[0].face === 'front', JSON.stringify(sc.cutouts));
  await page.getByTestId('comp-face-select').selectOption('top');
  await page.waitForTimeout(800);
  sc = await scene(page);
  const meter = sc.components[sc.components.length - 1];
  ok('voltmeter on top', meter.y > 150, JSON.stringify(meter));
  ok('cutout follows to top', sc.cutouts.length === 1 && sc.cutouts[0].face === 'top', JSON.stringify(sc.cutouts));
  body = await page.locator('[data-testid="properties-panel"]').innerText();
  ok('voltmeter top zh', body.includes('电压表 · 顶面'), body.slice(0, 300));
  await page.screenshot({ timeout: 120000, path: '/tmp/opacity-face-top.png' });
  await browser.close();
  console.log(`OPACITY-FACE E2E ${pass} assertions green, shots /tmp/opacity-face*.png`);
} finally { server.kill(); setTimeout(() => process.exit(0), 300); }
