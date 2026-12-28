// 面板窗体 e2e：关/活动栏重开/拖缝缩放/组合后无空白洞+底栏可见/旧布局自愈
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';
const PORT = 4191;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: new URL('../app-web', import.meta.url).pathname, stdio: 'pipe',
});
const waitServer = async () => { for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) return; } catch {} await new Promise((r) => setTimeout(r, 500)); } throw new Error('no server'); };
let pass = 0; const ok = (n, c, x = '') => { if (!c) throw new Error(`${n} ${x}`); pass++; console.log('ok', n); };
try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  // 注入旧版损坏布局：collapsed + 未知面板 + 坏尺寸，验证自愈
  await page.evaluate(() => localStorage.setItem('openpack-studio.layouts.v1', JSON.stringify({
    design: { type: 'row', sizes: [0, -5, 'x'], children: [
      { type: 'tabs', id: 'a', panels: ['layers', 'bogus'], active: 'bogus', collapsed: true },
      { type: 'tabs', id: 'b', panels: ['viewport'], active: 'viewport', collapsed: true },
      { type: 'tabs', id: 'c', panels: ['health'], active: 'health' },
    ] },
  })));
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(700);
  const coverage = () => page.evaluate(() => {
    const area = document.querySelector('.dock-area').getBoundingClientRect();
    let covered = 0;
    document.querySelectorAll('.dock-group').forEach((g) => { const r = g.getBoundingClientRect(); covered += r.width * r.height; });
    const status = document.querySelector('[data-testid=status-bar]').getBoundingClientRect();
    return { ratio: covered / (area.width * area.height), statusVisible: status.bottom <= innerHeight + 1 && status.height > 0, groups: document.querySelectorAll('.dock-group').length };
  });
  let cov = await coverage();
  ok('旧布局自愈无空白洞', cov.ratio > 0.9, JSON.stringify(cov));
  ok('底栏可见', cov.statusVisible);
  ok('无折叠小三角', await page.locator('.dock-collapse').count() === 0);

  // 逐个关面板 → 活动栏重开
  for (const p of ['layers', 'health', 'viewport']) {
    await page.getByTestId(`activity-${p}`).click(); await page.waitForTimeout(250);
    ok(`关 ${p}`, await page.getByTestId(`tab-${p}`).count() === 0);
    cov = await coverage(); ok(`关 ${p} 后无空白洞`, cov.ratio > 0.9, JSON.stringify(cov));
    await page.getByTestId(`activity-${p}`).click(); await page.waitForTimeout(250);
    ok(`活动栏重开 ${p}`, await page.getByTestId(`tab-${p}`).isVisible());
    ok(`活动栏 ${p} 高亮`, (await page.getByTestId(`activity-${p}`).getAttribute('aria-pressed')) === 'true');
  }
  // 全关 → 空占位填满 → 重开
  for (const p of ['layers', 'health', 'viewport']) { await page.getByTestId(`activity-${p}`).click(); await page.waitForTimeout(150); }
  ok('全关空占位', await page.getByTestId('dock-empty').isVisible());
  cov = await coverage(); ok('全关无空白洞', cov.ratio > 0.9 && cov.statusVisible, JSON.stringify(cov));
  await page.screenshot({ path: '/tmp/dock-empty.png' });
  await page.getByTestId('activity-viewport').click(); await page.waitForTimeout(300);
  await page.getByTestId('activity-layers').click(); await page.waitForTimeout(300);

  // 拖缝缩放回归（真实指针）
  const vpBox = () => page.evaluate(() => { const t=document.querySelector('[data-testid=tab-viewport]'); const r=t.closest('.dock-group').getBoundingClientRect(); return {width:r.width,height:r.height}; });
  const before = await vpBox();
  const resizer = page.getByTestId('dock-resizer').first();
  const rb = await resizer.boundingBox();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down(); await page.mouse.move(rb.x - 120, rb.y + rb.height / 2, { steps: 12 }); await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await vpBox();
  ok('拖缝缩放生效', Math.abs(after.width - before.width) > 40, `${before.width}->${after.width}`);
  cov = await coverage(); ok('缩放后无空白洞+底栏', cov.ratio > 0.9 && cov.statusVisible, JSON.stringify(cov));
  // 指针拖拽停靠：layers 页签拖到 viewport 中央合并 → 再拖到右边缘分屏拖出
  const dragTab = async (tab, tx, ty) => {
    const b = await page.getByTestId(tab).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(tx, ty, { steps: 16 });
    const preview = await page.locator('.dock-drop').count();
    await page.mouse.up(); await page.waitForTimeout(350);
    return preview;
  };
  const vp = await page.evaluate(() => { const r = document.querySelector('[data-testid=tab-viewport]').closest('.dock-group').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const prev1 = await dragTab('tab-layers', vp.x + vp.w / 2, vp.y + vp.h / 2);
  ok('拖拽吸附预览出现', prev1 > 0);
  ok('中央合并页签', await page.evaluate(() => document.querySelector('[data-testid=tab-layers]').closest('.dock-group') === document.querySelector('[data-testid=tab-viewport]').closest('.dock-group')));
  cov = await coverage(); ok('合并后无空白洞', cov.ratio > 0.9, JSON.stringify(cov));
  const vp2 = await page.evaluate(() => { const r = document.querySelector('[data-testid=tab-viewport]').closest('.dock-group').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await dragTab('tab-layers', vp2.x + vp2.w - 8, vp2.y + vp2.h / 2);
  ok('右边缘拖出分屏', await page.evaluate(() => document.querySelector('[data-testid=tab-layers]').closest('.dock-group') !== document.querySelector('[data-testid=tab-viewport]').closest('.dock-group')));
  const vp3 = await page.evaluate(() => { const r = document.querySelector('[data-testid=tab-viewport]').closest('.dock-group').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await dragTab('tab-layers', vp3.x + 8, vp3.y + vp3.h / 2);
  ok('左边缘停靠', await page.evaluate(() => {
    const l = document.querySelector('[data-testid=tab-layers]').closest('.dock-group').getBoundingClientRect();
    const v = document.querySelector('[data-testid=tab-viewport]').closest('.dock-group').getBoundingClientRect();
    return l.x < v.x;
  }));
  cov = await coverage(); ok('任意组合后无空白洞+底栏', cov.ratio > 0.9 && cov.statusVisible, JSON.stringify(cov));
  await page.screenshot({ path: '/tmp/dock-panels.png' });
  console.log(`DOCK PANELS E2E ${pass} PASS`);
  await browser.close();
} finally { server.kill(); }
