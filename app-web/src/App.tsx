// OpenPack Studio 外壳：顶栏(Workspace 页签+Desk)/左工具栏/停靠区/底栏
// 来源说明：引擎/3D/演示/报价等资产复制自 pack-engine（旧版尝试），布局与建构流为新项目重构。
import { useEffect, useMemo, useState } from 'react';
import { BatteryCharging, Box, Check, ClipboardCheck, Command, Factory, FolderOpen, Inbox, Layers, LayoutGrid, MonitorPlay, Moon, MousePointer2, PenLine, Plus, Receipt, Redo2, RotateCcw, Ruler, Save, Search, SlidersHorizontal, Sun, Undo2, X } from 'lucide-react';
import { useStore } from './store';
import { CELL_LIBRARY, fmt, type CellSpec } from './types';
import { parseRefFile } from './importRef';
import { DESKS, LAYER_DEFS, useStudio } from './studio/studioStore';
import { ALL_PANELS, DESK_LAYOUTS, DockView, PANEL_TITLES, closePanel, hasPanel, loadLayouts, openPanel, saveLayouts, type DockNode, type PanelId } from './studio/dock';
import { HealthPanel, LayersPanel, ProjectsPanel, PropertiesPanel, StationPanel, ViewportPanel, WorkshopPanel } from './studio/panels';
import Intake from './screens/Intake';
import Quote from './screens/Quote';
import Demo from './screens/Demo';

function CellPicker() {
  const st = useStudio(); const s = useStore();
  const [q, setQ] = useState(''); const [brand, setBrand] = useState('全部品牌');
  const [form, setForm] = useState('全部封装');
  const [custom, setCustom] = useState({ name: '自定义电芯', d: 32, h: 140, ah: 15, v: 3.2 });
  const brands = ['全部品牌', ...Array.from(new Set(CELL_LIBRARY.map((c) => c.brand ?? '其他')))];
  const list = [...s.customCells, ...CELL_LIBRARY].filter((c) =>
    (brand === '全部品牌' || c.brand === brand) &&
    (form === '全部封装' || (form === '圆柱' ? c.form === 'cylindrical' : c.form === 'prismatic')) &&
    (!q || `${c.brand} ${c.name} ${c.chemistry}`.toLowerCase().includes(q.toLowerCase())));
  if (!st.cellPickerOpen) return null;
  const pick = (c: CellSpec) => { if (st.started) { s.updateInput({ cell: c }); st.setCellPicker(false); } else st.startWithCell(c); };
  return (
    <div className="modal-mask" onClick={() => st.setCellPicker(false)}>
      <div className="modal cell-picker" data-testid="cell-picker" onClick={(e) => e.stopPropagation()}>
        <header><h3>选择电芯</h3><button className="icon-btn" onClick={() => st.setCellPicker(false)}><X size={16} /></button></header>
        <div className="picker-filters">
          <select value={brand} onChange={(e) => setBrand(e.target.value)}>{brands.map((b) => <option key={b}>{b}</option>)}</select>
          <select value={form} onChange={(e) => setForm(e.target.value)}>{['全部封装', '圆柱', '方壳'].map((b) => <option key={b}>{b}</option>)}</select>
          <input placeholder="关键词：32140 / 280Ah / LFP" value={q} onChange={(e) => setQ(e.target.value)} data-testid="cell-search" />
        </div>
        <div className="cell-list">
          {list.map((c) => (
            <button key={c.id} className="cell-row" data-testid={`cell-${c.id}`} onClick={() => pick(c)}>
              <strong>{c.brand} {c.name}{s.customCells.some((x) => x.id === c.id) && <span className="muted sm">（自定义）</span>}</strong>
              <span className="muted sm">{c.form === 'cylindrical' ? `Ø${c.diameterMm}×${c.heightMm}mm` : `${c.widthMm}×${c.depthMm}×${c.heightMm}mm`} · {c.capacityAh}Ah · {c.nominalVoltageV}V · ¥{c.priceCny}</span>
            </button>
          ))}
          {!list.length && <p className="muted sm">没有匹配的电芯，试试手输规格。</p>}
        </div>
        <div className="picker-custom">
          <span className="muted sm">手输规格（圆柱）<br />名称 / 直径mm / 高mm / Ah</span>
          <input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} aria-label="名称" />
          <input type="number" value={custom.d} onChange={(e) => setCustom({ ...custom, d: Number(e.target.value) })} aria-label="直径mm" />
          <input type="number" value={custom.h} onChange={(e) => setCustom({ ...custom, h: Number(e.target.value) })} aria-label="高度mm" />
          <input type="number" value={custom.ah} onChange={(e) => setCustom({ ...custom, ah: Number(e.target.value) })} aria-label="容量Ah" />
          <button className="btn sm primary" onClick={() => { const c: CellSpec = {
            id: 'custom-' + custom.name + '-' + custom.d + 'x' + custom.h, name: custom.name, brand: '自定义', chemistry: 'LFP', form: 'cylindrical',
            diameterMm: custom.d, heightMm: custom.h, capacityAh: custom.ah, nominalVoltageV: custom.v,
            weightG: 300, priceCny: 30, internalResistanceMohm: 2,
          }; s.addCustomCell(c); pick(c); }}>使用并保存到本机</button>
          {!!s.customCells.length && <button className="btn sm" onClick={() => s.customCells.forEach((c) => s.deleteCustomCell(c.id))}>清空自定义</button>}
        </div>
      </div>
    </div>
  );
}

function Palette() {
  const st = useStudio(); const s = useStore();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const cmds = useMemo(() => [
    { label: '选择电芯', run: () => st.setCellPicker(true) },
    { label: '打开示例', run: () => st.startExample() },
    ...DESKS.map((d) => ({ label: `切换到${d.name} Desk`, run: () => st.setDesk(d.id) })),
    ...LAYER_DEFS.filter((d) => d.id !== 'cells').map((d) => ({ label: `添加${d.name}层`, run: () => st.addLayer(d.id) })),
    { label: '手绘铜排工具', run: () => st.setTool('wire') },
    { label: '测量工具', run: () => st.setTool('measure') },
    { label: '撤销', run: () => s.undo() }, { label: '重做', run: () => s.redo() },
    { label: '保存工程', run: () => s.saveProject(s.input.scenario) },
    { label: '实体模式', run: () => s.set({ shellMode: 'solid', lidClosed: true }) },
    { label: '透视模式', run: () => s.set({ shellMode: 'xray' }) },
    { label: '底视图', run: () => s.setView('bottom') },
    { label: '故障演示（采样线序错误）', run: () => { s.set({ balanceFixed: false }); s.toastMsg('故障演示：体检 wir-1 应报 fail'); } },
  ], [st, s]);
  if (!st.paletteOpen) return null;
  const list = cmds.filter((c) => !q || c.label.includes(q));
  return (
    <div className="modal-mask top" onClick={() => st.setPalette(false)}>
      <div className="modal palette" data-testid="palette" onClick={(e) => e.stopPropagation()}>
        <input autoFocus placeholder="搜索命令、电芯、层…（↑↓ 选择，回车执行）" value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((v) => Math.min(list.length - 1, v + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((v) => Math.max(0, v - 1)); }
            else if (e.key === 'Enter' && list[sel]) { list[sel].run(); st.setPalette(false); }
          }} />
        {list.map((c, i) => <button key={c.label} className={`cell-row ${i === sel ? 'palette-sel' : ''}`}
          onMouseEnter={() => setSel(i)} onClick={() => { c.run(); st.setPalette(false); }}>{c.label}</button>)}
        {!list.length && <p className="muted sm">没有匹配命令</p>}
      </div>
    </div>
  );
}

export default function App() {
  const s = useStore(); const st = useStudio();
  const [layouts, setLayouts] = useState(loadLayouts);
  const [viewMenu, setViewMenu] = useState(false);
  useEffect(() => {
    if (!viewMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.view-menu-wrap')) setViewMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setViewMenu(false); };
    window.addEventListener('pointerdown', close); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc); };
  }, [viewMenu]);
  const layout = layouts[st.desk];
  const setLayout = (next: DockNode) => { const all = { ...layouts, [st.desk]: next }; setLayouts(all); saveLayouts(all); };
  const renderPanel = (p: PanelId) => {
    switch (p) {
      case 'viewport': return <ViewportPanel />;
      case 'layers': return <LayersPanel />;
      case 'properties': return <PropertiesPanel />;
      case 'health': return <HealthPanel />;
      case 'intake': return <div className="panel-scroll"><Intake /></div>;
      case 'quote': return <div className="panel-scroll"><Quote /></div>;
      case 'demo': return <div className="panel-scroll demo-panel"><Demo /></div>;
      case 'workshop': return <WorkshopPanel />;
      case 'projects': return <ProjectsPanel />;
      case 'station': return <StationPanel />;
    }
  };
  useEffect(() => {
    if (s.screen === 'design') st.setDesk('design');
    else if (s.screen === 'quote') st.setDesk('quote');
    else if (s.screen === 'demo') st.setDesk('demo');
  }, [s.screen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); st.setPalette(true); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); s.saveProject(s.input.scenario); s.toastMsg('已保存工程（Ctrl+S）'); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === 'Tab') { e.preventDefault(); const i = st.workspaces.findIndex((w) => w.id === st.activeWs); st.switchWorkspace(st.workspaces[(i + 1) % st.workspaces.length].id); }
      else if (!typing && e.key.toLowerCase() === 'v') st.setTool('select');
      else if (!typing && e.key.toLowerCase() === 'w') st.setTool('wire');
      else if (!typing && e.key.toLowerCase() === 'm') st.setTool('measure');
      else if (!typing && /^[1-5]$/.test(e.key)) st.setDesk(DESKS[Number(e.key) - 1].id);
      else if (e.key === 'Escape') { st.setPalette(false); st.setCellPicker(false); st.setTool('select'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [st, s]);
  const m = s.output.metrics;
  const bad = s.output.checks.filter((c) => c.status === 'fail').length;
  const warnN = s.output.checks.filter((c) => c.status === 'warn').length;
  return (
    <div className="studio">
      <header className="studio-top">
        <div className="brand">
          <img src={s.theme === 'dark' ? '/logo-dark.svg' : '/logo-light.svg'} alt="" width={30} height={30} />
          <div><strong>OpenPack Studio</strong><span>排芯 · 空画布逐层建构</span></div>
        </div>
        <nav className="ws-tabs" data-testid="ws-tabs">
          {st.workspaces.map((w) => (
            <span key={w.id} className={`ws-tab ${w.id === st.activeWs ? 'on' : ''}`} onClick={() => st.switchWorkspace(w.id)}>
              {w.name}
              {st.workspaces.length > 1 && <button className="dock-x" aria-label="关闭方案" onClick={(e) => { e.stopPropagation(); st.closeWorkspace(w.id); }}><X size={11} /></button>}
            </span>
          ))}
          <button className="icon-btn" data-testid="ws-new" aria-label="新方案" onClick={() => st.newWorkspace()}><Plus size={15} /></button>
        </nav>
        <nav className="desk-tabs" data-testid="desk-tabs">
          {DESKS.map((d, i) => (
            <button key={d.id} className={st.desk === d.id ? 'on' : ''} data-testid={`desk-${d.id}`}
              onClick={() => st.setDesk(d.id)} title={`${d.name} Desk（快捷键 ${i + 1}）`}>{d.name}</button>
          ))}
        </nav>
        <div className="top-actions">
          <span className="view-menu-wrap">
            <button className="btn ghost sm" data-testid="view-menu-btn" onClick={() => setViewMenu(!viewMenu)}><LayoutGrid size={14} /> 视图</button>
            {viewMenu && (
              <div className="view-menu" data-testid="view-menu">
                {ALL_PANELS.map((p) => {
                  const on = hasPanel(layout, p);
                  return (
                    <button key={p} className="view-menu-item" data-testid={`view-toggle-${p}`}
                      onClick={() => setLayout(on ? closePanel(layout, p) : openPanel(layout, p))}>
                      <span className="view-check">{on && <Check size={13} />}</span>{PANEL_TITLES[p]}
                    </button>
                  );
                })}
                <div className="view-menu-sep" />
                <button className="view-menu-item" data-testid="view-reset"
                  onClick={() => { setLayout(structuredClone(DESK_LAYOUTS[st.desk])); setViewMenu(false); }}>
                  <span className="view-check"><RotateCcw size={13} /></span>重置布局
                </button>
              </div>
            )}
          </span>
          <button className="btn ghost sm" onClick={() => st.setPalette(true)}><Command size={14} /> ⌘K</button>
          <button className="btn ghost sm" onClick={s.undo} disabled={!s.history.length} aria-label="撤销" title="撤销 (Ctrl+Z)"><Undo2 size={15} /></button>
          <button className="btn ghost sm" onClick={s.redo} disabled={!s.future.length} aria-label="重做" title="重做 (Ctrl+Shift+Z)"><Redo2 size={15} /></button>
          <button className="btn ghost sm" onClick={() => { s.saveProject(s.input.scenario); s.toastMsg('已保存工程'); }}><Save size={14} /> 保存</button>
          <button className="btn ghost sm" onClick={s.toggleTheme} aria-label="主题">{s.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
        </div>
      </header>
      <div className="studio-main">
        <aside className="tool-rail">
          <button className={st.tool === 'select' ? 'on' : ''} title="选择 (V)" onClick={() => st.setTool('select')}><MousePointer2 size={17} /></button>
          <button className={st.tool === 'wire' ? 'on' : ''} title="手绘铜排 (W)" data-testid="rail-wire" onClick={() => st.setTool('wire')}><PenLine size={17} /></button>
          <button className={st.tool === 'measure' ? 'on' : ''} title="测量 (M)" onClick={() => st.setTool('measure')}><Ruler size={17} /></button>
          <button title="选择电芯" onClick={() => st.setCellPicker(true)}><BatteryCharging size={17} /></button>
          <button title="命令搜索 (⌘K)" onClick={() => st.setPalette(true)}><Search size={17} /></button>
          <div className="rail-sep" />
          {([
            ['viewport', Box], ['layers', Layers], ['properties', SlidersHorizontal], ['health', ClipboardCheck],
            ['station', ClipboardCheck], ['intake', Inbox], ['quote', Receipt], ['demo', MonitorPlay], ['workshop', Factory], ['projects', FolderOpen],
          ] as [PanelId, typeof Box][]).map(([p, Icon]) => {
            const on = hasPanel(layout, p);
            return (
              <button key={p} className={on ? 'on' : ''} data-testid={`activity-${p}`}
                title={`${on ? '关闭' : '打开'}${PANEL_TITLES[p]}面板`} aria-pressed={on}
                onClick={() => setLayout(on ? closePanel(layout, p) : openPanel(layout, p))}>
                <Icon size={17} />
              </button>
            );
          })}
        </aside>
        <main className="dock-area">
          <DockView node={layout} root={layout} renderPanel={renderPanel} onChange={setLayout} />
        </main>
      </div>
      {s.readonly && <div className="readonly-bar" data-testid="readonly-bar">客户只读分享（可旋转查看，不可改参数）
        <button className="btn sm primary" onClick={() => { s.set({ readonly: false }); s.saveProject(s.input.scenario + '（只读副本）'); s.toastMsg('已存到我的工程，可编辑'); }}>存到我的工程</button></div>}
      <footer className="studio-status" data-testid="status-bar">
        <span className={bad ? 'bad' : warnN ? 'warn' : 'ok'}>{st.started ? (bad ? `${bad} 项体检不通过` : warnN ? `体检通过 · ${warnN} 项警告` : '无干涉 · 体检通过') : '空画布'}</span>
        {st.started && <span>{m.cellCount} 支 · 外形 {fmt(m.packWidthMm, 0)}×{fmt(m.packDepthMm, 0)}×{fmt(m.packHeightMm, 0)}mm · {fmt(m.energyKwh, 2)}kWh</span>}
        <span>引擎：TypeScript</span>
        {s.restored && <span>已恢复上次编辑</span>}{s.lastSavedAt && <span>已自动保存 {s.lastSavedAt}</span>}
        <span className="muted">拖面板页签可停靠/合并 · 左侧活动栏开关面板</span>
      </footer>
      <input id="studio-import" type="file" accept=".json,.step,.stp,.stl" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        if (f.name.toLowerCase().endsWith('.json')) {
          try { const obj = JSON.parse(await f.text()); const input = obj.input ?? obj; if (input?.cell) st.startFromInput(input); } catch { s.toastMsg('JSON 解析失败'); }
        } else {
          s.toastMsg('正在解析参考模型…');
          try { const info = await parseRefFile(f); s.set({ refInfo: info }); if (!st.started) st.startExample(); s.toastMsg(`已导入参考模型 ${info.parts?.length ?? 0} 个零件`); }
          catch { s.toastMsg('参考模型解析失败'); }
        }
        e.target.value = '';
      }} />
      <CellPicker />
      <Palette />
      {s.toast && <div className="toast">{s.toast}</div>}
    </div>
  );
}
