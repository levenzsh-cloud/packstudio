// WASM 实体 CAD e2e：示例 → Manifold 实体就绪 → 质感截图 → Pin 批注 → STEP 导出回读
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
const ok = (name, cond, extra = '') => { if (!cond) throw new Error(`${name} ${extra}`); pass++; console.log('ok', name, extra); };
try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1180, height: 780 } });
  page.setDefaultTimeout(180000);
  const wasmReqs = [];
  page.on('request', (r) => { if (r.url().endsWith('.wasm')) wasmReqs.push(r.url().split('/').pop()); });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('[step]') || m.text().includes('[cad]')) console.log('CONSOLE', m.text()); });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  ok('首屏无 WASM 请求（懒加载）', wasmReqs.length === 0, wasmReqs.join(','));
  await page.getByTestId('empty-example').evaluate((el) => el.click());
  // 等实体就绪
  await page.waitForFunction(() => window.__openpackCad?.status === 'ready', null, { timeout: 180000, animations: 'disabled' });
  const cad = await page.evaluate(() => window.__openpackCad);
  console.log('cad', JSON.stringify(cad));
  ok('实体 5 件', cad.parts.length === 5, cad.parts.map((p) => p.id).join(','));
  ok('箱体/盖板/支架/汇流片齐', ['enclosure', 'lid', 'bracket-top', 'bracket-bottom', 'busbar'].every((id) => cad.parts.some((p) => p.id === id && p.tris > 50)));
  ok('Manifold WASM 已懒加载', wasmReqs.some((u) => u.includes('manifold')), wasmReqs.join(','));
  ok('Replicad WASM 未加载（STEP 前）', !wasmReqs.some((u) => u.includes('replicad')));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: '/tmp/wasm-design.png', timeout: 180000, animations: 'disabled' });
  // 质感档 + 开盖看内部实体
  await page.getByText('质感', { exact: true }).first().evaluate((el) => el.click());
  await page.waitForTimeout(6000);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shot = await page.evaluate(() => document.querySelector('canvas')?.toDataURL('image/png'));
  const { writeFileSync } = await import('fs');
  if (shot) writeFileSync('/tmp/wasm-showcase.png', Buffer.from(shot.split(',')[1], 'base64'));
  ok('质感画布截图', !!shot && shot.length > 10000, String(shot?.length));
  const fps = await page.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(n / 2); };
    requestAnimationFrame(tick);
  }));
  console.log('fps(swiftshader)', fps.toFixed(1));
  // Pin 批注：点画布中心
  await page.getByTestId('pin-toggle').evaluate((el) => el.click());
  const box = await page.locator('canvas').first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(1200);
  const pins = await page.evaluate(() => JSON.parse(localStorage.getItem('openpack.pins.v1') || '[]'));
  ok('Pin 锚定落点', pins.length === 1 && Number.isFinite(pins[0].x), JSON.stringify(pins[0] || {}));
  await page.screenshot({ path: '/tmp/wasm-pin.png', timeout: 180000, animations: 'disabled' });
  // 车间面板 STEP 导出（真实点击，捕获下载）
  await page.getByTestId('activity-workshop').evaluate((el) => el.click());
  await page.waitForTimeout(800);
  const dlP = page.waitForEvent('download', { timeout: 420000 });
  const poll = setInterval(async () => {
    try { console.log('step-status:', await page.getByTestId('step-status').innerText({ timeout: 2000 })); } catch { /* not yet */ }
  }, 30000);
  await page.getByTestId('export-step').evaluate((el) => el.click());
  const dl = await dlP; clearInterval(poll);
  const path = await dl.path();
  const { readFileSync, statSync } = await import('fs');
  const head = readFileSync(path, 'utf8').slice(0, 2000);
  ok('STEP 下载 AP242', head.includes('AP242'), `${dl.suggestedFilename()} ${(statSync(path).size / 1048576).toFixed(2)}MB`);
  await page.waitForFunction(() => document.querySelector('[data-testid="step-status"]')?.textContent?.includes('STEP 完成'), null, { timeout: 240000 });
  const stepStatus = await page.getByTestId('step-status').innerText();
  console.log('stepStatus', stepStatus);
  ok('STEP 回读完成', stepStatus.includes('AP242=true'));
  ok('Replicad WASM 导出时才加载', wasmReqs.some((u) => u.includes('replicad')), wasmReqs.join(','));
  await browser.close();
  console.log(`WASM CAD E2E ${pass} assertions green, shots /tmp/wasm-*.png`);
} finally { server.kill(); setTimeout(() => process.exit(0), 300); }
