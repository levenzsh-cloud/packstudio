// 实体/透视 + HUD + 工作站 + 显示开关 e2e（真实指针点击）
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';
const PORT = 4201;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: new URL('../app-web', import.meta.url).pathname, stdio: 'pipe' });
const wait = async () => { for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) return; } catch {} await new Promise((r) => setTimeout(r, 500)); } throw new Error('no server'); };
let pass = 0; const ok = (n, c, x = '') => { if (!c) throw new Error(`${n} ${x}`); pass++; console.log('ok', n); };
try {
  await wait();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByTestId('empty-example').click(); await page.waitForTimeout(3000);
  ok('hud visible', await page.getByTestId('hud').isVisible());
  ok('hud cells', (await page.getByTestId('hud').innerText()).includes('208'));
  const scene = () => page.evaluate(() => window.__openpackScene?.());
  ok('xray default', (await scene()).shellMode === 'xray');
  await page.screenshot({ path: '/tmp/studio-xray.png', animations: 'disabled', timeout: 45000 }).catch((e) => console.log('shot skip', e.message));
  await page.getByTestId('shell-mode').getByText('实体').click(); await page.waitForTimeout(2500);
  const solid = await scene();
  ok('solid mode', solid.shellMode === 'solid' && solid.shellOpacity === 1, JSON.stringify(solid));
  await page.screenshot({ path: '/tmp/studio-solid.png', animations: 'disabled', timeout: 45000 }).catch((e) => console.log('shot skip', e.message));
  await page.getByTestId('view-bottom').click(); await page.waitForTimeout(600);
  await page.getByTestId('view-iso').click(); await page.waitForTimeout(600);
  ok('display bar', await page.getByTestId('display-bar').isVisible());
  await page.getByTestId('tab-station').evaluate((el) => el.click()); await page.waitForTimeout(500);
  ok('station panel', await page.getByTestId('station-panel').isVisible());
  await page.getByTestId('preset-name').evaluate((el) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(el, '测试预设'); el.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(300);
  await page.getByTestId('preset-save').evaluate((el) => el.click()); await page.waitForTimeout(400);
  ok('preset saved', (await page.getByTestId('station-panel').innerText()).includes('测试预设'));
  await page.screenshot({ path: '/tmp/studio-station.png', animations: 'disabled', timeout: 45000 }).catch((e) => console.log('shot skip', e.message));
  console.log(`SOLID-XRAY ${pass} PASS`);
  await browser.close();
} finally { server.kill(); }
