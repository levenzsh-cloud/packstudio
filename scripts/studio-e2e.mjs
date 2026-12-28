// OpenPack Studio 全流程 e2e：空画布→选电芯→步进规模→逐层添加→报价→演示→车间
// 前置：cd app-web && npm run build；运行：node scripts/studio-e2e.mjs
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';

const PORT = 4187;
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
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  // S1 空画布
  ok('empty canvas', await page.getByTestId('empty-canvas').isVisible());
  await page.screenshot({ path: '/tmp/studio-empty.png' });
  await click(page.getByTestId('empty-pick-cell'));
  ok('cell picker', await page.getByTestId('cell-picker').isVisible());
  await page.getByTestId('cell-search').fill('32140');
  await page.waitForTimeout(300);
  await click(page.getByTestId('cell-lfp-32140-15'));
  await page.waitForTimeout(1200);
  ok('single cell layer', await page.getByTestId('layer-cells').isVisible());
  ok('sp 1S1P', (await page.getByTestId('sp-summary').innerText()).includes('1S1P'));

  // 步进规模（拖拽箭头的兜底通道；真实拖拽由 drag-e2e 覆盖同组件）
  const nums = page.locator('.props-fields input[type=number]');
  await nums.nth(0).fill('8'); await nums.nth(0).dispatchEvent('change');
  await page.waitForTimeout(400);
  await nums.nth(1).fill('4'); await nums.nth(1).dispatchEvent('change');
  await page.waitForTimeout(600);
  ok('sp 8S4P', (await page.getByTestId('sp-summary').innerText()).includes('8S4P'), await page.getByTestId('sp-summary').innerText());

  // S2 逐层添加
  for (const id of ['bracket', 'busbar', 'bms', 'wrap', 'enclosure', 'components']) {
    await click(page.getByTestId(`add-layer-${id}`));
    await page.waitForTimeout(350);
    ok(`layer ${id}`, await page.getByTestId(`layer-${id}`).isVisible());
  }
  await page.screenshot({ path: '/tmp/studio-layers.png' });
  ok('health panel', await page.getByTestId('health-panel').isVisible());
  ok('status bar', (await page.getByTestId('status-bar').innerText()).includes('32 支'));

  // Desk 切换：报价 / 演示 / 车间
  await click(page.getByTestId('desk-quote'));
  await page.waitForTimeout(700);
  ok('quote desk', (await page.locator('body').innerText()).includes('BOM'));
  await click(page.getByTestId('desk-demo'));
  await page.waitForTimeout(1500);
  ok('demo desk', await page.getByTestId('demo-step-title').isVisible());
  await page.screenshot({ path: '/tmp/studio-demo.png' });
  await click(page.getByTestId('desk-workshop'));
  await page.waitForTimeout(700);
  ok('workshop panel', await page.getByTestId('workshop-panel').isVisible());

  // Workspace 新方案 = 空画布；切回恢复
  await click(page.getByTestId('desk-design'));
  await click(page.getByTestId('ws-new'));
  await page.waitForTimeout(500);
  ok('new ws empty', await page.getByTestId('empty-canvas').isVisible());
  const tabs = page.locator('.ws-tab');
  await click(tabs.first());
  await page.waitForTimeout(800);
  ok('ws restore', (await page.getByTestId('sp-summary').innerText()).includes('8S4P'));

  // 键盘流：⌘K 命令面板
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(300);
  ok('palette', await page.getByTestId('palette').isVisible());
  await page.keyboard.press('Escape');


  // 面板缩放：真实指针拖竖缝（视口变宽）+ 横缝（层级变高）+ 持久化
  const vpBefore = await page.getByTestId('dock-viewport').boundingBox();
  const vRes = page.locator('.dock-resizer.v').first();
  const vb = await vRes.boundingBox();
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await page.mouse.down();
  await page.mouse.move(vb.x - 110, vb.y + vb.height / 2, { steps: 14 });
  await page.mouse.up(); await page.waitForTimeout(500);
  const vpAfter = await page.getByTestId('dock-viewport').boundingBox();
  ok('resize vertical widens viewport', vpAfter.width > vpBefore.width + 60, `${vpBefore.width}->${vpAfter.width}`);
  const layersBefore = await page.getByTestId('dock-layers').boundingBox();
  const hRes = page.locator('.dock-resizer.h').first();
  const hb = await hRes.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + 90, { steps: 14 });
  await page.mouse.up(); await page.waitForTimeout(500);
  const layersAfter = await page.getByTestId('dock-layers').boundingBox();
  ok('resize horizontal grows layers', layersAfter.height > layersBefore.height + 40, `${layersBefore.height}->${layersAfter.height}`);
  const canvasBox = await page.locator('.viewport-scene canvas').first().boundingBox();
  ok('canvas follows panel size', Math.abs(canvasBox.width - vpAfter.width) < 24, `${canvasBox.width} vs ${vpAfter.width}`);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(1000);
  const vpReload = await page.getByTestId('dock-viewport').boundingBox();
  ok('resize persisted', Math.abs(vpReload.width - vpAfter.width) < 6, `${vpAfter.width}->${vpReload.width}`);

  // 面板关闭后经视图菜单重开 + 布局重置
  await click(page.locator('[data-testid="tab-health"] .dock-x'));
  await page.waitForTimeout(400);
  ok('health closed', await page.getByTestId('tab-health').count() === 0);
  await click(page.getByTestId('view-menu-btn'));
  await page.waitForTimeout(300);
  ok('view menu lists panels', await page.getByTestId('view-toggle-health').isVisible());
  await click(page.getByTestId('view-toggle-health'));
  await page.waitForTimeout(500);
  ok('health reopened', await page.getByTestId('tab-health').isVisible());
  await click(page.getByTestId('view-reset'));
  await page.waitForTimeout(600);
  const vpReset = await page.getByTestId('dock-viewport').boundingBox();
  ok('layout reset restores size', Math.abs(vpReset.width - vpBefore.width) < 24, `${vpReset.width} vs ${vpBefore.width}`);
  await page.screenshot({ path: '/tmp/studio-after.png' });

  console.log(`STUDIO E2E ${pass} assertions green`);
  await browser.close();
} finally {
  server.kill();
}
