// Studio 面板：视口/层级/属性/体检/车间/工程库（复用旧资产 PackScene 与导出）
import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Box, Download, Eye, EyeOff, FileUp, FolderOpen, Lock, LockOpen, Plus, Sparkles, Trash2 } from 'lucide-react';
import PackScene from '../components/PackScene';
import { Field, Num, Seg, StatusIcon, Stepper } from '../components/ui';
import { useStore } from '../store';
import { download, encodeShare } from '../share';
import { COMPONENT_LIBRARY, FACES, FACE_LABEL, MATERIAL_META, fmt, money, remapFaceUV, type BusbarMaterial, type Cutout, type Face, type PackComponent } from '../types';
import { LAYER_DEFS, useStudio, type LayerId } from './studioStore';
import { cadState, meshesToStl, onCadState, requestCad, type CadState } from '../cad/cadClient';
import { exportStep } from '../cad/stepClient';

const NO_CUTOUT = new Set(['nameplate']); // 铭牌表面贴装，不开孔
const compCutout = (comp: PackComponent): Cutout => ({
  id: 'cut-' + comp.id, sourceId: comp.id, face: comp.face,
  shape: ['socket', 'vent', 'estop'].includes(comp.kind) ? 'circle' : 'round-rect',
  widthMm: comp.widthMm, heightMm: comp.heightMm, uMm: comp.uMm, vMm: comp.vMm, cornerRadiusMm: 4,
});
/** 组件移动/换面时同步其开孔（无开孔的旧组件补建，铭牌除外） */
const syncCutouts = (cutouts: Cutout[], comp: PackComponent): Cutout[] => {
  if (NO_CUTOUT.has(comp.kind)) return cutouts.filter((c) => c.sourceId !== comp.id && c.id !== comp.cutoutId);
  const hit = cutouts.some((c) => c.sourceId === comp.id || c.id === comp.cutoutId);
  if (!hit) return [...cutouts, compCutout(comp)];
  return cutouts.map((c) => (c.sourceId === comp.id || c.id === comp.cutoutId)
    ? { ...c, face: comp.face, uMm: comp.uMm, vMm: comp.vMm } : c);
};

export function ViewportPanel() {
  const s = useStore(); const st = useStudio();
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const [cad, setCad] = useState<CadState>(cadState());
  useEffect(() => onCadState(setCad), []);
  const input = s.input;
  if (!st.started) {
    return (
      <div className="empty-canvas" data-testid="empty-canvas">
        <img src={s.theme === 'dark' ? '/logo-dark.svg' : '/logo-light.svg'} alt="OpenPack" width={72} />
        <h2>从一块空桌面开始</h2>
        <p className="muted">选一颗电芯放上画布，拖拽定规模，再一层层叠加支架、汇流片、BMS、包覆与箱体。</p>
        <div className="empty-actions">
          <button className="btn primary" data-testid="empty-pick-cell" onClick={() => st.setCellPicker(true)}><Box size={16} /> 选择电芯</button>
          <button className="btn" onClick={() => document.getElementById('studio-import')?.click()}><FileUp size={16} /> 导入工程 / STEP</button>
          <button className="btn" data-testid="empty-example" onClick={() => st.startExample()}><Sparkles size={16} /> 打开示例</button>
        </div>
      </div>
    );
  }
  return (
    <div className="viewport">
      <div className="viewport-bar">
        <Seg value={s.renderMode} options={[{ v: 'engineering', label: '工程' }, { v: 'showcase', label: '质感' }]}
          onChange={(v) => s.set({ renderMode: v })} />
        {(['iso', 'front', 'top', 'left', 'right', 'fit'] as const).map((v) => (
          <button key={v} className="btn ghost sm" onClick={() => s.setView(v)}>{{ iso: '等轴', front: '前', top: '顶', left: '左', right: '右', fit: '适配' }[v]}</button>
        ))}
        <button className={`btn sm ${s.cadEnabled ? 'primary' : ''}`} data-testid="cad-toggle"
          title="WASM 参数化实体（Manifold CSG）：箱体/盖板/支架/汇流片真实实体，懒加载"
          onClick={() => s.set({ cadEnabled: !s.cadEnabled })}>实体 CAD</button>
        <button className={`btn sm ${s.pinMode ? 'primary' : ''}`} data-testid="pin-toggle"
          title="Pin-to-Edit：点 3D 表面锚定批注（坐标+法线）"
          onClick={() => s.set({ pinMode: !s.pinMode })}>批注 Pin</button>
        {s.cadEnabled && <span className="chip" data-testid="cad-status">{
          cad.status === 'loading' ? '实体生成中…' : cad.status === 'ready'
            ? `实体就绪 ${cad.meshes.length} 件 · ${cad.meshes.reduce((a, m) => a + m.tris, 0)} 三角面${cad.ms ? ` · ${cad.ms}ms` : ''}`
            : cad.status === 'error' ? `实体失败（已回退盒子）：${cad.error}` : '实体待生成'}</span>}
        {s.pinMode && <span className="chip warn-chip" data-testid="pin-status">点任意表面落批注锚点</span>}
        <span className="chip accent" data-testid="sp-summary">{input.series}S{input.parallel}P · {s.output.metrics.cellCount} 支 · {fmt(s.output.metrics.voltageV, 1)}V {fmt(s.output.metrics.capacityAh, 0)}Ah</span>
        {(dragLabel || st.tool === 'wire') && <span className="chip warn-chip wire-status" data-testid="wire-status">{dragLabel ?? '手绘铜排：① 点一颗电芯的端子 A（绿环）→ ② 点空白落拐点（可选）→ ③ 点端子 B 完成 · Esc/右键取消'}</span>}
      </div>
      <div className="viewport-scene">
        <PackScene input={input} output={s.output} explode={0} shellColor={s.shellColor} logoText={s.logoText}
          selectedSegment={s.selectedSegment} onSelectSegment={(id) => s.set({ selectedSegment: id })}
          renderMode={s.renderMode} interactive onDragLabel={setDragLabel}
          selectedCell={s.selectedCell} onSelectCell={(i) => { s.set({ selectedCell: i }); st.setActiveLayer('cells'); }}
          highlightCheck={s.highlightCheck} refInfo={s.refInfo} refVisible={s.refVisible} refRotate90={s.refRotate90} refScale={s.refScale}
          viewPreset={s.viewPreset} showEnclosure={s.showEnclosure} enclosureOpacity={input.enclosure.opacity ?? s.enclosureOpacity} lidOpacity={input.enclosure.lidOpacity} enclosureEdit={s.showEnclosure}
          showLabels={s.showLabels} showNumbers={s.showNumbers} showBusbar={s.showBusbar}
          wiringMode={s.wiringMode} measureMode={s.measureMode} measureCells={s.measureCells}
          selectedCells={s.selectedCells} sectionPct={s.sectionPct} screenshotSeq={s.screenshotSeq}
          showCells={s.showCells} showBracket={s.showBracket} showCutouts={s.showCutouts} showLeads={s.showLeads}
          lidClosed={s.lidClosed} ctrlCells={s.ctrlCells}
          cadEnabled={s.cadEnabled} pins={s.pins} pinMode={s.pinMode}
          onPin={(pin) => {
            const pins = [...s.pins, { ...pin, id: Date.now().toString(36), text: `批注 ${s.pins.length + 1}` }];
            localStorage.setItem('openpack.pins.v1', JSON.stringify(pins));
            s.set({ pins, pinMode: false }); s.toastMsg('批注已锚定（坐标+法线已记录）');
          }}
          onMeasureCell={(i) => s.set({ measureCells: s.measureCells.length >= 2 ? [i] : [...s.measureCells, i] })}
          onBoxSelect={(ids) => s.set({ selectedCells: ids })}
          onToggleCellSelect={(i) => s.set({ selectedCells: s.selectedCells.includes(i) ? s.selectedCells.filter((x) => x !== i) : [...s.selectedCells, i] })}
          onCtrlCell={(i) => s.set({ ctrlCells: s.ctrlCells.includes(i) ? s.ctrlCells.filter((x) => x !== i) : [...s.ctrlCells, i] })}
          onArrayDrag={(axis, count) => {
            if (axis === 'x') s.updateInput({ parallel: Math.max(1, Math.min(40, count)) });
            else if (axis === 'z') s.updateInput({ series: Math.max(1, Math.min(32, count)) });
            else s.updateInput({ layers: Math.max(1, Math.min(6, count)) });
          }}
          onCornerDrag={(cols, rows) => s.updateInput({ parallel: Math.min(40, cols), series: Math.min(32, rows) })}
          onFaceDrag={(dim, value) => {
            const key = dim === 'width' ? 'innerWidthMm' : dim === 'depth' ? 'innerDepthMm' : 'innerHeightMm';
            s.updateInput({ enclosure: { ...input.enclosure, [key]: value } });
          }}
          onDeleteSegment={(id) => s.updateInput({ wiring: { removedSegmentIds: [...(input.wiring?.removedSegmentIds ?? []), id], manualLinks: input.wiring?.manualLinks ?? [] } })}
          onManualLink={(from, to, waypoints, dims) => { s.updateInput({ wiring: { removedSegmentIds: input.wiring?.removedSegmentIds ?? [], manualLinks: [...(input.wiring?.manualLinks ?? []), { fromCell: from, toCell: to, waypoints, widthMm: dims?.widthMm, thicknessMm: dims?.thicknessMm }] } }); s.toastMsg(`手绘铜排已落线：#${from + 1} → #${to + 1}，已进校核与 BOM`); }}
          handWidthMm={input.busbar.widthMm} handThicknessMm={input.busbar.thicknessMm}
          selectedComponent={s.selectedComponent} onSelectComponent={(id) => { s.set({ selectedComponent: id }); if (id) st.setActiveLayer('components'); }}
          onComponentMove={(id, face, uMm, vMm) => {
            const comps = (input.components ?? []).map((c) => c.id === id ? { ...c, face, uMm, vMm } : c);
            const moved = comps.find((c) => c.id === id);
            s.updateInput({ components: comps, cutouts: moved ? syncCutouts(input.cutouts ?? [], moved) : input.cutouts });
          }}
          selectedCutout={s.selectedCutout} onSelectCutout={(id) => s.set({ selectedCutout: id })}
          onCutoutMove={(id, uMm, vMm) => s.updateInput({ cutouts: (input.cutouts ?? []).map((c) => c.id === id ? { ...c, uMm, vMm } : c) })}
          onCutoutVertex={(id, vi, uMm, vMm) => s.updateInput({ cutouts: (input.cutouts ?? []).map((c) => c.id === id && c.points ? { ...c, points: c.points.map((p, i) => i === vi ? { ...p, xMm: uMm, zMm: vMm } : p) } : c) })}
          onCellMove={(index, dxMm, dzMm) => s.updateInput({ cellOffsets: { ...(input.cellOffsets ?? {}), [index]: { xMm: dxMm, zMm: dzMm } } })}
          onBmsMove={(face, uMm, vMm) => input.bms && s.updateInput({ bms: { ...input.bms, face, uMm, vMm } })}
          onLayerOffset={(layer, xMm, zMm) => {
            const arr = [...(input.layerOffsets ?? [])]; arr[layer] = { xMm, zMm };
            s.updateInput({ layerOffsets: arr });
          }}
        />
      </div>
    </div>
  );
}

export function LayersPanel() {
  const st = useStudio();
  const missing = LAYER_DEFS.filter((d) => !st.layers.some((l) => l.id === d.id));
  return (
    <div className="panel-pad" data-testid="layers-panel">
      {!st.started && <p className="muted sm">还没有层。先在画布上选一颗电芯。</p>}
      {st.layers.map((l) => (
        <div key={l.id} className={`layer-row ${st.activeLayer === l.id ? 'on' : ''}`} data-testid={`layer-${l.id}`}
          onClick={() => st.setActiveLayer(l.id)}>
          <span className="layer-name" onDoubleClick={() => { const n = prompt('重命名层', l.name); if (n) st.renameLayer(l.id, n); }}>{l.name}</span>
          <button className="icon-btn" aria-label="显隐" onClick={(e) => { e.stopPropagation(); st.toggleVisible(l.id); }}>{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
          <button className="icon-btn" aria-label="锁定" onClick={(e) => { e.stopPropagation(); st.toggleLocked(l.id); }}>{l.locked ? <Lock size={14} /> : <LockOpen size={14} />}</button>
          {l.id !== 'cells' && <button className="icon-btn" aria-label="删除层" onClick={(e) => { e.stopPropagation(); st.removeLayer(l.id); }}><Trash2 size={14} /></button>}
        </div>
      ))}
      {st.started && missing.length > 0 && (
        <div className="add-layer">
          <p className="muted sm">添加层</p>
          {missing.map((d) => (
            <button key={d.id} className="btn sm full" data-testid={`add-layer-${d.id}`} onClick={() => st.addLayer(d.id as LayerId)}>
              <Plus size={14} /> {d.name}<span className="muted sm">{d.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PropertiesPanel() {
  const s = useStore(); const st = useStudio(); const input = s.input;
  if (!st.started) return <div className="panel-pad muted sm">选中层或对象后，这里只显示它的参数。</div>;
  const layer = st.activeLayer ?? 'cells';
  const locked = st.layers.find((l) => l.id === layer)?.locked;
  return (
    <div className="panel-pad props" data-testid="properties-panel">
      <h3>{LAYER_DEFS.find((d) => d.id === layer)?.name}{locked ? '（已锁定）' : ''}</h3>
      <fieldset disabled={!!locked} className="props-fields">
        {layer === 'cells' && <>
          <p className="sm">{input.cell.brand} {input.cell.name}</p>
          <button className="btn sm" onClick={() => st.setCellPicker(true)}>更换电芯</button>
          <Stepper label="串联 S" value={input.series} min={1} max={32} onChange={(v) => s.updateInput({ series: v })} />
          <Stepper label="并联 P" value={input.parallel} min={1} max={40} onChange={(v) => s.updateInput({ parallel: v })} />
          <Stepper label="层数" value={input.layers ?? 1} min={1} max={6} onChange={(v) => s.updateInput({ layers: v })} />
          <Field label="排布"><Seg value={input.arrangement} options={[{ v: 'straight', label: '直排' }, { v: 'staggered', label: '错排' }]} onChange={(v) => s.updateInput({ arrangement: v })} /></Field>
          <Field label="电芯间距"><Num value={input.cellGapMm} step={0.1} suffix="mm" onChange={(v) => s.updateInput({ cellGapMm: v })} /></Field>
          <p className="muted sm">{fmt(s.output.metrics.voltageV, 1)}V · {fmt(s.output.metrics.capacityAh, 0)}Ah · {fmt(s.output.metrics.energyKwh, 2)}kWh · {fmt(s.output.metrics.weightKg, 1)}kg</p>
        </>}
        {layer === 'bracket' && <>
          <Field label="壁厚"><Num value={input.bracket.wallMm} step={0.1} suffix="mm" onChange={(v) => s.updateInput({ bracket: { ...input.bracket, wallMm: v } })} /></Field>
          <Field label="高度"><Num value={input.bracket.heightMm} suffix="mm" onChange={(v) => s.updateInput({ bracket: { ...input.bracket, heightMm: v } })} /></Field>
          <Field label="单价/支"><Num value={input.bracket.pricePerCellCny} step={0.05} suffix="¥" onChange={(v) => s.updateInput({ bracket: { ...input.bracket, pricePerCellCny: v } })} /></Field>
          <p className="muted sm">{input.arrangement === 'straight' ? '直排' : '错排'}支架，孔位对齐阵列；自有库存可在报价面板标「自有」。</p>
        </>}
        {layer === 'busbar' && <>
          <Field label="材质"><select value={input.busbar.material} onChange={(e) => s.updateInput({ busbar: { ...input.busbar, material: e.target.value as BusbarMaterial } })}>
            {Object.entries(MATERIAL_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
          <Field label="宽度"><Num value={input.busbar.widthMm} suffix="mm" onChange={(v) => s.updateInput({ busbar: { ...input.busbar, widthMm: v } })} /></Field>
          <Field label="厚度"><Num value={input.busbar.thicknessMm} step={0.1} suffix="mm" onChange={(v) => s.updateInput({ busbar: { ...input.busbar, thicknessMm: v } })} /></Field>
          <button className={st.tool === 'wire' ? 'btn sm' : 'btn primary sm'} data-testid="tool-wire" onClick={() => { const entering = st.tool !== 'wire'; st.setTool(entering ? 'wire' : 'select'); if (entering) s.setView('iso'); }}>
            {st.tool === 'wire' ? '退出手绘' : '手绘铜排（点端子 A→拐点→端子 B）'}</button>
          <button className="btn sm" onClick={() => s.updateInput({ wiring: { removedSegmentIds: [], manualLinks: [] } })}>恢复自动走线</button>
          <p className="muted sm" data-testid="manual-count">手绘段 {(input.wiring?.manualLinks ?? []).length} 条，与自动走线同等进载流校核与 BOM。</p>
          {(input.wiring?.manualLinks ?? []).map((l, i) => (
            <div key={i} className="layer-row"><span className="layer-name">手绘 #{l.fromCell + 1} → #{l.toCell + 1}{l.waypoints?.length ? ` · ${l.waypoints.length} 拐点` : ''} · {l.widthMm ?? input.busbar.widthMm}×{l.thicknessMm ?? input.busbar.thicknessMm}mm</span>
              <button className="icon-btn" aria-label="删除手绘段" onClick={() => s.updateInput({ wiring: { removedSegmentIds: input.wiring?.removedSegmentIds ?? [], manualLinks: (input.wiring?.manualLinks ?? []).filter((_, j) => j !== i) } })}><Trash2 size={14} /></button></div>
          ))}
        </>}
        {layer === 'bms' && input.bms && <>
          <Field label="贴面"><select value={input.bms.face} onChange={(e) => s.updateInput({ bms: { ...input.bms!, face: e.target.value as Face } })}>
            {FACES.map((f) => <option key={f} value={f}>{FACE_LABEL[f]}</option>)}</select></Field>
          <Field label="宽"><Num value={input.bms.widthMm} suffix="mm" onChange={(v) => s.updateInput({ bms: { ...input.bms!, widthMm: v } })} /></Field>
          <Field label="高"><Num value={input.bms.heightMm} suffix="mm" onChange={(v) => s.updateInput({ bms: { ...input.bms!, heightMm: v } })} /></Field>
          <p className="muted sm">{s.output.balanceLeads.length} 路采样，线序按串号生成；3D 里拖 BMS 自动吸附最近面。</p>
          <div className="pinout">{s.output.balanceLeads.slice(0, 18).map((l) => <span key={l.pin} className="chip">{l.label} {fmt(l.expectedVoltageV, 1)}V</span>)}</div>
        </>}
        {layer === 'wrap' && input.wrap && <>
          <Field label="环氧板"><Num value={input.wrap.epoxyMm} step={0.5} suffix="mm" onChange={(v) => s.updateInput({ wrap: { ...input.wrap!, epoxyMm: v } })} /></Field>
          <Field label="泡棉"><Num value={input.wrap.foamMm} step={0.5} suffix="mm" onChange={(v) => s.updateInput({ wrap: { ...input.wrap!, foamMm: v } })} /></Field>
          <Field label="外壳"><Num value={input.wrap.shellMm} step={0.5} suffix="mm" onChange={(v) => s.updateInput({ wrap: { ...input.wrap!, shellMm: v } })} /></Field>
        </>}
        {layer === 'enclosure' && <>
          <Field label="内宽 X"><Num value={input.enclosure.innerWidthMm} suffix="mm" onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, innerWidthMm: v } })} /></Field>
          <Field label="内深 Z"><Num value={input.enclosure.innerDepthMm} suffix="mm" onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, innerDepthMm: v } })} /></Field>
          <Field label="内高 Y"><Num value={input.enclosure.innerHeightMm} suffix="mm" onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, innerHeightMm: v } })} /></Field>
          <Field label={`箱体透明度 ${Math.round((input.enclosure.opacity ?? 0.16) * 100)}%`}>
            <input type="range" min={0} max={100} step={1} data-testid="enclosure-opacity" style={{ width: '100%' }}
              value={Math.round((input.enclosure.opacity ?? 0.16) * 100)}
              onChange={(e) => s.updateInput({ enclosure: { ...input.enclosure, opacity: Number(e.target.value) / 100 } })} /></Field>
          <Field label={`盖板透明度 ${Math.round((input.enclosure.lidOpacity ?? 0.2) * 100)}%`}>
            <input type="range" min={0} max={100} step={1} data-testid="lid-opacity" style={{ width: '100%' }}
              value={Math.round((input.enclosure.lidOpacity ?? 0.2) * 100)}
              onChange={(e) => s.updateInput({ enclosure: { ...input.enclosure, lidOpacity: Number(e.target.value) / 100 } })} /></Field>
          <p className="muted sm">0% 全透明看内部，100% 实心；工程/质感双档生效，随方案保存。</p>
          <p className="muted sm">余量 左{fmt(s.output.marginsMm.left, 0)} 右{fmt(s.output.marginsMm.right, 0)} 前{fmt(s.output.marginsMm.front, 0)} 后{fmt(s.output.marginsMm.back, 0)} 顶{fmt(s.output.marginsMm.top, 0)}mm；拖箱面也可改尺寸。</p>
          <button className="btn sm" onClick={() => s.set({ lidClosed: !s.lidClosed })}>{s.lidClosed ? '开盖' : '合盖'}</button>
        </>}
        {layer === 'components' && <>
          <div className="comp-grid">
            {COMPONENT_LIBRARY.map((c) => (
              <button key={c.kind} className="btn sm" data-testid={`add-comp-${c.kind}`} onClick={() => {
                const comp: PackComponent = { ...c, id: 'comp-' + Date.now().toString(36) + c.kind, uMm: 0, vMm: 0 };
                if (!NO_CUTOUT.has(comp.kind)) comp.cutoutId = 'cut-' + comp.id;
                s.updateInput({ components: [...(input.components ?? []), comp], cutouts: syncCutouts(input.cutouts ?? [], comp) });
                s.set({ selectedComponent: comp.id });
              }}>
                <Plus size={12} /> {c.label}</button>
            ))}
          </div>
          {(input.components ?? []).map((c) => (
            <div key={c.id} className={`layer-row ${s.selectedComponent === c.id ? 'on' : ''}`} data-testid={`comp-row-${c.id}`} onClick={() => s.set({ selectedComponent: c.id })}>
              <span className="layer-name">{c.label} · {FACE_LABEL[c.face]}</span>
              <button className="icon-btn" aria-label="删除组件" onClick={(e) => { e.stopPropagation(); s.updateInput({ components: (input.components ?? []).filter((x) => x.id !== c.id), cutouts: (input.cutouts ?? []).filter((x) => x.sourceId !== c.id && x.id !== c.cutoutId) }); }}><Trash2 size={14} /></button>
            </div>
          ))}
          {(() => {
            const sel = (input.components ?? []).find((c) => c.id === s.selectedComponent);
            if (!sel) return <p className="muted sm">点选一个组件可改贴面与位置；3D 里拖组件也可吸附换面，开孔随组件同步进 DXF。</p>;
            const patch = (next: PackComponent) => s.updateInput({
              components: (input.components ?? []).map((c) => c.id === sel.id ? next : c),
              cutouts: syncCutouts(input.cutouts ?? [], next),
            });
            return <>
              <h4 style={{ margin: '10px 0 4px' }}>{sel.label} · {FACE_LABEL[sel.face]}</h4>
              <Field label="贴面"><select data-testid="comp-face-select" value={sel.face} onChange={(e) => {
                const face = e.target.value as Face;
                const rot = Math.round((sel.rotationDeg ?? 0) / 90) % 2 !== 0;
                const { uMm, vMm } = remapFaceUV(sel.uMm, sel.vMm, sel.face, face, input.enclosure, rot ? sel.heightMm : sel.widthMm, rot ? sel.widthMm : sel.heightMm);
                patch({ ...sel, face, uMm, vMm, cutoutId: NO_CUTOUT.has(sel.kind) ? sel.cutoutId : (sel.cutoutId ?? 'cut-' + sel.id) });
              }}>{FACES.map((f) => <option key={f} value={f}>{FACE_LABEL[f]}</option>)}</select></Field>
              <Field label="水平位置 u"><Num value={sel.uMm} suffix="mm" onChange={(v) => patch({ ...sel, uMm: v })} /></Field>
              <Field label="竖直位置 v"><Num value={sel.vMm} suffix="mm" onChange={(v) => patch({ ...sel, vMm: v })} /></Field>
              <p className="muted sm">换面按相对位置映射并钳制不越界，朝向自动{NO_CUTOUT.has(sel.kind) ? '；铭牌表面贴装不开孔' : '，开孔跟随换面'}。</p>
            </>;
          })()}
        </>}
      </fieldset>
    </div>
  );
}

export function HealthPanel() {
  const s = useStore(); const st = useStudio();
  if (!st.started) return <div className="panel-pad muted sm">建构开始后，每加一层这里实时增量体检。</div>;
  const checks = s.output.checks;
  const bad = checks.filter((c) => c.status === 'fail').length;
  const warn = checks.filter((c) => c.status === 'warn').length;
  return (
    <div className="panel-pad" data-testid="health-panel">
      <p className="sm"><strong>{bad ? `${bad} 项不通过` : warn ? `${warn} 项警告` : '全部通过'}</strong>
        <span className="muted"> · 筛查口径，不替代人工复核与型式试验</span></p>
      {checks.map((c) => (
        <button key={c.id} className={`check-row ${s.highlightCheck === c.id ? 'check-sel' : ''}`} onClick={() => s.set({ highlightCheck: s.highlightCheck === c.id ? null : c.id })}>
          <StatusIcon s={c.status} /><span><strong>{c.title}</strong><br /><span className="muted sm">{c.detail}{c.fix ? ` · ${c.fix}` : ''}</span></span>
        </button>
      ))}
    </div>
  );
}

export function WorkshopPanel() {
  const s = useStore(); const out = s.output;
  const [cad, setCad] = useState<CadState>(cadState());
  const [stepBusy, setStepBusy] = useState('');
  useEffect(() => onCadState(setCad), []);
  const ensureCad = async () => {
    if (cadState().status === 'ready') return cadState().meshes;
    requestCad(s.input, out);
    return new Promise<import('../cad/manifoldWorker').CadMesh[]>((resolve, reject) => {
      const off = onCadState((st) => {
        if (st.status === 'ready') { off(); resolve(st.meshes); }
        else if (st.status === 'error') { off(); reject(new Error(st.error)); }
      });
      setTimeout(() => { off(); reject(new Error('实体生成超时')); }, 60000);
    });
  };
  const stepAll = async () => {
    setStepBusy('STEP 生成中（Replicad 懒加载，支架孔阵列约需十余秒）…');
    try {
      const r = await exportStep(s.input, out, true);
      download(`openpack-${s.input.series}S${s.input.parallel}P.step`, r.text, 'application/step');
      s.toastMsg(`STEP AP242 已导出 ${(r.bytes / 1024).toFixed(0)}KB · 回读包络 ${r.readback ? r.readback.bounds.map((b) => b.map((v) => Math.round(v)).join(',')).join(' → ') : '未验'}`);
      setStepBusy(`STEP 完成：${r.parts.join('、')} · ${(r.bytes / 1048576).toFixed(2)}MB · ${r.ms}ms · AP242=${r.ap242}`);
    } catch (e) { setStepBusy(`STEP 失败：${e instanceof Error ? e.message : String(e)}`); }
  };
  const stlCad = async () => {
    try { download('openpack-cad.stl', meshesToStl(await ensureCad()), 'model/stl'); s.toastMsg('实体 STL 已导出'); }
    catch (e) { s.toastMsg(`STL 失败：${e instanceof Error ? e.message : String(e)}`); }
  };
  const zipAll = async () => {
    const zip = new JSZip();
    zip.file('enclosure.dxf', out.exports.dxf); zip.file('pack.stl', out.exports.stl);
    try {
      const meshes = await ensureCad();
      zip.file('cad/openpack-cad.stl', meshesToStl(meshes));
      for (const m of meshes) zip.file(`cad/${m.id}-${m.label}.stl`, meshesToStl([m]));
      const r = await exportStep(s.input, out, false);
      zip.file(`cad/openpack-${s.input.series}S${s.input.parallel}P.step`, r.text);
    } catch { zip.file('cad/实体生成失败.txt', 'WASM 实体生成失败，车间包其余文件不受影响'); }
    zip.file('bom.csv', out.exports.bomCsv); zip.file('report.html', out.exports.reportHtml);
    zip.file('busbar-template.html', out.exports.busbarTemplateHtml); zip.file('project.json', out.exports.projectJson);
    download('openpack-workshop.zip', await zip.generateAsync({ type: 'blob' }), 'application/zip');
  };
  return (
    <div className="panel-pad props" data-testid="workshop-panel">
      <h3>车间交付包</h3>
      <button className="btn primary full" onClick={() => void zipAll()}><Download size={15} /> 下载车间包 ZIP</button>
      <button className="btn full" onClick={() => download('enclosure-unfold.dxf', out.exports.dxf, 'application/dxf')}>钣金展开 + 开孔 DXF</button>
      <button className="btn full" onClick={() => download('pack.stl', out.exports.stl)}>3D 模型 STL</button>
      <button className="btn full" data-testid="export-step" disabled={stepBusy.startsWith('STEP 生成')} onClick={() => void stepAll()}>实体 STEP AP242（箱体/盖板/支架/汇流片）</button>
      <button className="btn full" data-testid="export-cad-stl" onClick={() => void stlCad()}>实体 STL（Manifold CSG）</button>
      {stepBusy && <p className="muted sm" data-testid="step-status">{stepBusy}</p>}
      <p className="muted sm">实体状态：{cad.status}{cad.status === 'ready' ? ` · ${cad.meshes.map((m) => `${m.label} ${m.tris} 面`).join('、')}` : ''}</p>
      {s.pins.length > 0 && <>
        <h3 style={{ marginTop: 14 }}>批注 Pin（{s.pins.length}）</h3>
        {s.pins.map((pin) => (
          <div key={pin.id} className="layer-row">
            <input className="layer-name" value={pin.text} aria-label="批注文字"
              onChange={(e) => { const pins = s.pins.map((x) => x.id === pin.id ? { ...x, text: e.target.value } : x); localStorage.setItem('openpack.pins.v1', JSON.stringify(pins)); s.set({ pins }); }} />
            <span className="muted sm">[{pin.x.toFixed(0)},{pin.y.toFixed(0)},{pin.z.toFixed(0)}] n[{pin.nx.toFixed(2)},{pin.ny.toFixed(2)},{pin.nz.toFixed(2)}]</span>
            <button className="icon-btn" aria-label="删除批注" onClick={() => { const pins = s.pins.filter((x) => x.id !== pin.id); localStorage.setItem('openpack.pins.v1', JSON.stringify(pins)); s.set({ pins }); }}><Trash2 size={14} /></button>
          </div>
        ))}
      </>}
      <button className="btn full" onClick={() => download('bom.csv', out.exports.bomCsv, 'text/csv')}>BOM CSV</button>
      <button className="btn full" onClick={() => download('busbar-template.html', out.exports.busbarTemplateHtml, 'text/html')}>汇流片 1:1 纸样</button>
      <button className="btn full" onClick={() => download('report.html', out.exports.reportHtml, 'text/html')}>设计报告</button>
      <h3 style={{ marginTop: 14 }}>接线图</h3>
      <div className="wiring-svg" dangerouslySetInnerHTML={{ __html: out.wiring.svg }} />
      <p className="muted sm">单台成本 {money(out.metrics.costCny)} · 报价 {money(out.metrics.unitPriceCny)}/台</p>
    </div>
  );
}

export function ProjectsPanel() {
  const s = useStore(); const st = useStudio();
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="panel-pad" data-testid="projects-panel">
      <button className="btn sm full" onClick={() => { const n = prompt('工程名', s.input.scenario); if (n) { s.saveProject(n); s.toastMsg('已保存到工程库'); } }}>
        <FolderOpen size={14} /> 保存当前工程</button>
      <button className="btn sm full" onClick={() => download('openpack-project.json', JSON.stringify(s.input, null, 2), 'application/json')}>导出方案 JSON（兼容旧版）</button>
      <button className="btn sm full" onClick={() => fileRef.current?.click()}>导入方案 JSON</button>
      <input ref={fileRef} type="file" accept=".json" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        try { const obj = JSON.parse(await f.text()); const input = obj.input ?? obj; if (input?.cell) { st.startFromInput(input); s.toastMsg('已导入方案'); } }
        catch { s.toastMsg('JSON 解析失败'); }
      }} />
      <button className="btn sm full" onClick={() => {
        const url = location.origin + location.pathname + '#p=' + encodeShare(s.input, { shellColor: s.shellColor, logoText: s.logoText });
        void navigator.clipboard?.writeText(url); s.toastMsg('分享链接已复制');
      }}>复制分享链接</button>
      {s.projects.map((p) => (
        <div key={p.id} className="layer-row" onClick={() => st.startFromInput(p.input)}>
          <span className="layer-name">{p.name}<br /><span className="muted sm">{new Date(p.savedAt).toLocaleString('zh-CN')}</span></span>
          <button className="icon-btn" aria-label="删除工程" onClick={(e) => { e.stopPropagation(); s.deleteProject(p.id); }}><Trash2 size={14} /></button>
        </div>
      ))}
      {!s.projects.length && <p className="muted sm">工程库为空，保存后出现在这里（本地存储）。</p>}
    </div>
  );
}
