// Studio 面板：视口/层级/属性/体检/车间/工程库（复用旧资产 PackScene 与导出）
import { useRef, useState } from 'react';
import JSZip from 'jszip';
import { Box, Download, Eye, EyeOff, FileUp, FolderOpen, Lock, LockOpen, Plus, Sparkles, Trash2 } from 'lucide-react';
import PackScene from '../components/PackScene';
import { Field, Num, Seg, StatusIcon, Stepper } from '../components/ui';
import { useStore } from '../store';
import { download, encodeShare } from '../share';
import { COMPONENT_LIBRARY, FACES, FACE_LABEL, MATERIAL_META, fmt, money, remapFaceUV, type BusbarMaterial, type Cutout, type Face, type PackComponent } from '../types';
import { buildParts, partToStl, partsToStep } from '../export/mesh';
import { holeIssues } from '../domain/domain';
import { LAYER_DEFS, useStudio, type LayerId } from './studioStore';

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
        <span data-testid="shell-mode"><Seg value={s.shellMode} options={[{ v: 'xray', label: '透视' }, { v: 'solid', label: '实体' }]}
          onChange={(v) => s.set({ shellMode: v, ...(v === 'solid' ? { lidClosed: true, showEnclosure: true } : {}) })} /></span>
        <Seg value={s.renderMode} options={[{ v: 'engineering', label: '工程' }, { v: 'showcase', label: '质感' }]}
          onChange={(v) => s.set({ renderMode: v })} />
        {(['iso', 'front', 'back', 'top', 'bottom', 'left', 'right', 'fit'] as const).map((v) => (
          <button key={v} className="btn ghost sm" data-testid={`view-${v}`} onClick={() => s.setView(v)}>{{ iso: '等轴', front: '前', back: '后', top: '顶', bottom: '底', left: '左', right: '右', fit: '适配' }[v]}</button>
        ))}
        <span className="viewcube" data-testid="viewcube" title="ViewCube：点面切换视图">
          {(['top', 'front', 'right'] as const).map((v) => <button key={v} onClick={() => s.setView(v)}>{{ top: '顶', front: '前', right: '右' }[v]}</button>)}
        </span>
        <span className="chip accent" data-testid="sp-summary">{input.series}S{input.parallel}P · {s.output.metrics.cellCount} 支 · {fmt(s.output.metrics.voltageV, 1)}V {fmt(s.output.metrics.capacityAh, 0)}Ah</span>
        {(dragLabel || st.tool === 'wire') && <span className="chip warn-chip wire-status" data-testid="wire-status">{dragLabel ?? '手绘铜排：① 点一颗电芯的端子 A（绿环）→ ② 点空白落拐点（可选）→ ③ 点端子 B 完成 · Esc/右键取消'}</span>}
      </div>
      <div className="display-bar" data-testid="display-bar">
        {([['showNumbers', '编号'], ['showLabels', '标注'], ['showBusbar', '铜排'], ['showCells', '电芯'], ['showBracket', '支架'], ['showCutouts', '开孔'], ['showLeads', '采样线'], ['showEnclosure', '箱体']] as const).map(([k, label]) => (
          <label key={k} className="disp-toggle"><input type="checkbox" data-testid={`display-${k}`} checked={!!s[k]} onChange={(e) => s.set({ [k]: e.target.checked })} />{label}</label>
        ))}
        <label className="disp-toggle">剖切 <input type="range" min={5} max={100} value={s.sectionPct} data-testid="section-slider" style={{ width: 70 }}
          onChange={(e) => s.set({ sectionPct: Number(e.target.value) })} />{s.sectionPct}%</label>
        <button className="btn ghost sm" data-testid="viewport-shot" onClick={() => s.set({ screenshotSeq: s.screenshotSeq + 1 })}>截图</button>
        {s.refInfo && <span className="chip">参考件
          <button className="btn ghost sm" onClick={() => s.set({ refRotate90: !s.refRotate90 })}>旋转90°</button>
          <button className="btn ghost sm" onClick={() => s.set({ refScale: Math.round((s.refScale + 0.1) * 10) / 10 })}>放大</button>
          <button className="btn ghost sm" onClick={() => s.set({ refVisible: !s.refVisible })}>{s.refVisible ? '隐藏' : '显示'}</button></span>}
      </div>
      <div className="viewport-scene">
        <div className="hud5" data-testid="hud">
          <div><span>电芯</span><strong>{s.output.metrics.cellCount} 颗</strong></div>
          <div><span>串并 · 电压</span><strong>{input.series}S{input.parallel}P {fmt(s.output.metrics.voltageV, 1)}V</strong></div>
          <div><span>容量 · 能量</span><strong>{fmt(s.output.metrics.capacityAh, 0)}Ah · {fmt(s.output.metrics.energyKwh, 2)}kWh</strong></div>
          <div><span>包体尺寸</span><strong>{fmt(s.output.metrics.packWidthMm, 0)}×{fmt(s.output.metrics.packDepthMm, 0)}×{fmt(s.output.metrics.packHeightMm, 0)}mm</strong></div>
          <div><span>干涉</span><strong className={s.output.checks.some((c) => c.status === 'fail') ? 'bad' : 'ok'}>{s.output.checks.some((c) => c.status === 'fail') ? '需处理' : '通过'}</strong></div>
        </div>
        <PackScene input={input} output={s.output} explode={0} shellColor={s.shellColor} logoText={s.logoText}
          selectedSegment={s.selectedSegment} onSelectSegment={(id) => s.set({ selectedSegment: id })}
          renderMode={s.renderMode} shellMode={s.shellMode} interactive onDragLabel={setDragLabel}
          selectedCell={s.selectedCell} onSelectCell={(i) => { s.set({ selectedCell: i }); st.setActiveLayer('cells'); }}
          highlightCheck={s.highlightCheck} refInfo={s.refInfo} refVisible={s.refVisible} refRotate90={s.refRotate90} refScale={s.refScale}
          viewPreset={s.viewPreset} showEnclosure={s.showEnclosure} enclosureOpacity={input.enclosure.opacity ?? s.enclosureOpacity} lidOpacity={input.enclosure.lidOpacity} enclosureEdit={s.showEnclosure && s.shellMode !== 'solid'}
          showLabels={s.showLabels && s.shellMode !== 'solid'} showNumbers={s.showNumbers && s.shellMode !== 'solid'} showBusbar={s.showBusbar}
          wiringMode={s.wiringMode} measureMode={s.measureMode} measureCells={s.measureCells}
          selectedCells={s.selectedCells} sectionPct={s.sectionPct} screenshotSeq={s.screenshotSeq}
          showCells={s.showCells} showBracket={s.showBracket} showCutouts={s.showCutouts} showLeads={s.showLeads}
          lidClosed={s.lidClosed} ctrlCells={s.ctrlCells}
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
          <Stepper label="包数" value={input.packs ?? 1} min={1} max={8} onChange={(v) => s.updateInput({ packs: v })} />
          <Field label="起始角"><select data-testid="prop-start-corner" value={input.startCorner ?? 'back-left'} onChange={(e) => s.updateInput({ startCorner: e.target.value as never })}>
            <option value="back-left">后左</option><option value="back-right">后右</option><option value="front-left">前左</option><option value="front-right">前右</option></select></Field>
          <Field label="走向"><Seg value={input.flow ?? 'row-first'} options={[{ v: 'row-first', label: '行优先' }, { v: 'col-first', label: '列优先' }]} onChange={(v) => s.updateInput({ flow: v })} /></Field>
          <label className="disp-toggle"><input type="checkbox" data-testid="prop-terminal-same" checked={!!input.terminalSameSide} onChange={(e) => s.updateInput({ terminalSameSide: e.target.checked })} /> 极柱同侧</label>
          <p className="muted sm">{fmt(s.output.metrics.voltageV, 1)}V · {fmt(s.output.metrics.capacityAh, 0)}Ah · {fmt(s.output.metrics.energyKwh, 2)}kWh · {fmt(s.output.metrics.weightKg, 1)}kg</p>
          {s.selectedCell != null && (() => { const c = s.output.cells.find((x) => x.index === s.selectedCell); if (!c) return null; return <>
            <h4>选中电芯 #{c.label}（串{c.seriesIndex + 1} 并{c.parallelIndex + 1} 层{(c.layerIndex ?? 0) + 1} 包{(c.packIndex ?? 0) + 1} · {c.polarity > 0 ? '正极朝上' : '负极朝上'}）</h4>
            <p className="muted sm">坐标 X{c.xMm} Z{c.zMm} Y{c.yMm}mm</p>
            <Field label="编号（锁定）"><Num value={c.label ?? c.index + 1} onChange={(v) => s.updateInput({ customNumbers: { ...(input.customNumbers ?? {}), [c.index]: Math.max(1, Math.round(v)) } })} /></Field>
            <div className="comp-grid">
              <button className="btn sm" data-testid="prop-flip" onClick={() => { const f = input.flippedCells ?? []; s.updateInput({ flippedCells: f.includes(c.index) ? f.filter((x) => x !== c.index) : [...f, c.index] }); }}>翻转极性</button>
              <button className="btn sm" data-testid="prop-main-pos" onClick={() => s.updateInput({ wiring: { removedSegmentIds: input.wiring?.removedSegmentIds ?? [], manualLinks: input.wiring?.manualLinks ?? [], mainPositiveCell: c.index, mainNegativeCell: input.wiring?.mainNegativeCell } })}>设为总正</button>
              <button className="btn sm" data-testid="prop-main-neg" onClick={() => s.updateInput({ wiring: { removedSegmentIds: input.wiring?.removedSegmentIds ?? [], manualLinks: input.wiring?.manualLinks ?? [], mainNegativeCell: c.index, mainPositiveCell: input.wiring?.mainPositiveCell } })}>设为总负</button>
              <button className="btn sm" data-testid="prop-delete-cell" onClick={() => s.updateInput({ excludedCells: [...(input.excludedCells ?? []), c.index] })}>删除此颗</button>
            </div>
          </>; })()}
          {!!input.excludedCells?.length && <button className="btn sm" onClick={() => s.updateInput({ excludedCells: [] })}>恢复全部电芯（已删 {input.excludedCells.length}）</button>}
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
          {s.selectedSegment && (() => { const seg = s.output.busbarSegments.find((x) => x.id === s.selectedSegment); if (!seg) return null; const ov = input.segmentOverrides?.[seg.id] ?? {};
            const patchOv = (patch: object) => s.updateInput({ segmentOverrides: { ...(input.segmentOverrides ?? {}), [seg.id]: { ...ov, ...patch } } });
            return <>
              <h4>选中铜排 {seg.id}（{seg.currentA}A · 温升 {seg.temperatureRiseC}°C）</h4>
              <Field label="单片材质"><select data-testid="seg-material" value={ov.material ?? input.busbar.material} onChange={(e) => patchOv({ material: e.target.value })}>
                {Object.entries(MATERIAL_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
              <Field label="单片宽"><Num value={ov.widthMm ?? input.busbar.widthMm} suffix="mm" onChange={(v) => patchOv({ widthMm: v })} /></Field>
              <Field label="单片厚"><Num value={ov.thicknessMm ?? input.busbar.thicknessMm} step={0.1} suffix="mm" onChange={(v) => patchOv({ thicknessMm: v })} /></Field>
              <button className="btn sm" data-testid="seg-delete" onClick={() => s.updateInput({ wiring: { removedSegmentIds: [...(input.wiring?.removedSegmentIds ?? []), seg.id], manualLinks: input.wiring?.manualLinks ?? [] } })}>删除此段</button>
            </>; })()}
          {s.measureCells.length === 2 && (() => { const [a, b] = s.measureCells.map((i) => s.output.cells.find((c) => c.index === i)); if (!a || !b) return null;
            const dist = Math.hypot(a.xMm - b.xMm, a.zMm - b.zMm, a.yMm - b.yMm);
            return <p className="sm" data-testid="measure-result">测量 #{a.label}↔#{b.label} 中心距 {dist.toFixed(1)}mm
              <button className="btn ghost sm" onClick={() => s.set({ measureCells: [] })}>清除</button></p>; })()}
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
          <div className="comp-grid">
            <button className="btn sm" data-testid="bms-auto-face" onClick={() => { const pos = s.output.cells.find((c) => c.index === (input.wiring?.mainPositiveCell ?? 0)); const face: Face = !pos ? 'back' : Math.abs(pos.zMm) > Math.abs(pos.xMm) ? (pos.zMm > 0 ? 'front' : 'back') : (pos.xMm > 0 ? 'right' : 'left'); s.updateInput({ bms: { ...input.bms!, face } }); s.toastMsg('BMS 已落到总正同侧面'); }}>自动落最近面</button>
            <button className="btn sm" data-testid="bms-rotate" onClick={() => s.updateInput({ bms: { ...input.bms!, widthMm: input.bms!.heightMm, heightMm: input.bms!.widthMm } })}>旋转 90°</button>
          </div>
          <label className="disp-toggle"><input type="checkbox" checked={input.bms.epoxyPad} onChange={(e) => s.updateInput({ bms: { ...input.bms!, epoxyPad: e.target.checked } })} /> 云母绝缘垫/M3铜柱</label>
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
          <Field label="板厚"><Num value={input.enclosure.plateThicknessMm ?? 1.5} step={0.1} suffix="mm" onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, plateThicknessMm: v } })} /></Field>
          <Field label="折弯半径 r"><Num value={input.enclosure.bendRadiusMm ?? 2} step={0.5} suffix="mm" onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, bendRadiusMm: v } })} /></Field>
          <Field label="K 因子"><Num value={input.enclosure.kFactor ?? 0.42} step={0.01} onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, kFactor: v } })} /></Field>
          <Field label="箱形"><select data-testid="prop-shape" value={input.enclosure.shape} onChange={(e) => s.updateInput({ enclosure: { ...input.enclosure, shape: e.target.value as never, extensionWidthMm: input.enclosure.extensionWidthMm || 180, extensionDepthMm: input.enclosure.extensionDepthMm || 240 } })}>
            <option value="rect">矩形</option><option value="l-shape">L 型扩展仓</option><option value="t-shape">T 型扩展仓</option></select></Field>
          {input.enclosure.shape !== 'rect' && <>
            <Field label="扩展仓宽"><Num value={input.enclosure.extensionWidthMm} suffix="mm" onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, extensionWidthMm: v } })} /></Field>
            <Field label="扩展仓深"><Num value={input.enclosure.extensionDepthMm} suffix="mm" onChange={(v) => s.updateInput({ enclosure: { ...input.enclosure, extensionDepthMm: v } })} /></Field>
          </>}
          <label className="disp-toggle"><input type="checkbox" data-testid="prop-lid-vent" checked={!!input.lidVent?.enabled} onChange={(e) => s.updateInput({ lidVent: { enabled: e.target.checked, shape: input.lidVent?.shape ?? 'circle', sizeMm: input.lidVent?.sizeMm ?? 32 } })} /> 上盖泄压孔</label>
          {input.lidVent?.enabled && <Field label="泄压孔尺寸"><Num value={input.lidVent.sizeMm} suffix="mm" onChange={(v) => s.updateInput({ lidVent: { ...input.lidVent!, sizeMm: v } })} /></Field>}
          <div className="pinout" data-testid="margins6">{(['left', 'right', 'front', 'back', 'top', 'bottom'] as const).map((k) => (
            <span key={k} className="chip" style={s.output.marginsMm[k] < 1 ? { color: 'var(--bad)' } : s.output.marginsMm[k] < 3 ? { color: 'var(--warn)' } : undefined}>
              {{ left: '左', right: '右', front: '前', back: '后', top: '上', bottom: '下' }[k]} {fmt(s.output.marginsMm[k], 0)}mm</span>))}</div>
          <button className="btn sm" data-testid="fit-enclosure" onClick={() => { const m = s.output.metrics; s.updateInput({ enclosure: { ...input.enclosure, innerWidthMm: Math.ceil(m.packWidthMm + input.marginMm * 2), innerDepthMm: Math.ceil(m.packDepthMm + input.marginMm * 2), innerHeightMm: Math.ceil(m.packHeightMm + 16) } }); s.toastMsg('箱体已贴合电芯包'); }}>一键贴合箱体</button>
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
          <h4 style={{ margin: '12px 0 4px' }}>开孔（手动）</h4>
          <div className="comp-grid">
            {([['rect', '矩形孔'], ['round-rect', '圆角孔'], ['circle', '圆孔'], ['polygon', '多边形孔']] as const).map(([shape, label]) => (
              <button key={shape} className="btn sm" data-testid={`cutout-add-${shape}`} onClick={() => {
                const cut: Cutout = { id: 'cut-' + Date.now().toString(36), face: 'front', shape, widthMm: 60, heightMm: 40, uMm: 0, vMm: 0, cornerRadiusMm: 6,
                  points: shape === 'polygon' ? [{ xMm: -30, zMm: -20 }, { xMm: 30, zMm: -20 }, { xMm: 30, zMm: 20 }, { xMm: -10, zMm: 20 }, { xMm: -30, zMm: 0 }] : undefined };
                s.updateInput({ cutouts: [...(input.cutouts ?? []), cut] }); s.set({ selectedCutout: cut.id });
              }}><Plus size={12} /> {label}</button>
            ))}
          </div>
          {(input.cutouts ?? []).map((c) => {
            const bad = holeIssues(input).length > 0;
            return <div key={c.id} className={`layer-row ${s.selectedCutout === c.id ? 'on' : ''}`} data-testid={`cutout-row-${c.id}`}
              style={bad ? { borderColor: 'var(--bad)' } : undefined} onClick={() => s.set({ selectedCutout: c.id })}>
              <span className="layer-name">{c.shape} · {FACE_LABEL[c.face]} · {c.widthMm}×{c.heightMm}{c.sourceId ? ' · 组件联动' : ''}</span>
              <button className="icon-btn" aria-label="删除开孔" onClick={(e) => { e.stopPropagation(); s.updateInput({ cutouts: (input.cutouts ?? []).filter((x) => x.id !== c.id) }); }}><Trash2 size={14} /></button>
            </div>;
          })}
          {(() => { const sel = (input.cutouts ?? []).find((c) => c.id === s.selectedCutout); if (!sel) return null;
            const patchCut = (patch: Partial<Cutout>) => s.updateInput({ cutouts: (input.cutouts ?? []).map((c) => c.id === sel.id ? { ...c, ...patch } : c) });
            return <>
              <Field label="开孔贴面"><select data-testid="cutout-face" value={sel.face} onChange={(e) => patchCut({ face: e.target.value as Face })}>
                {FACES.map((f) => <option key={f} value={f}>{FACE_LABEL[f]}</option>)}</select></Field>
              <Field label="孔宽"><Num value={sel.widthMm} suffix="mm" onChange={(v) => patchCut({ widthMm: v })} /></Field>
              <Field label="孔高"><Num value={sel.heightMm} suffix="mm" onChange={(v) => patchCut({ heightMm: v })} /></Field>
              <Field label="位置 u"><Num value={sel.uMm} suffix="mm" onChange={(v) => patchCut({ uMm: v })} /></Field>
              <Field label="位置 v"><Num value={sel.vMm} suffix="mm" onChange={(v) => patchCut({ vMm: v })} /></Field>
            </>; })()}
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
              <Field label="宽"><Num value={sel.widthMm} suffix="mm" onChange={(v) => patch({ ...sel, widthMm: v })} /></Field>
              <Field label="高"><Num value={sel.heightMm} suffix="mm" onChange={(v) => patch({ ...sel, heightMm: v })} /></Field>
              <Field label="厚"><Num value={sel.depthMm} suffix="mm" onChange={(v) => patch({ ...sel, depthMm: v })} /></Field>
              <div className="comp-grid">
                <button className="btn sm" data-testid="comp-rotate" onClick={() => patch({ ...sel, rotationDeg: ((sel.rotationDeg ?? 0) + 90) % 360 })}>旋转 90°（{sel.rotationDeg ?? 0}°）</button>
                <button className="btn sm" data-testid="comp-reset" onClick={() => patch({ ...sel, uMm: 0, vMm: 0, rotationDeg: 0 })}>重置位置</button>
              </div>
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
      <div className="props" style={{ marginBottom: 10 }}>
        <Field label="负载电流"><Num value={s.input.loadCurrentA} suffix="A" onChange={(v) => s.updateInput({ loadCurrentA: v })} /></Field>
        <p className="muted sm">汇流排材料×厚度损耗对比（当前 {MATERIAL_META[s.input.busbar.material].label} {s.input.busbar.thicknessMm}mm）：
          {[0.1, 0.15, 0.2, 0.3].map((th) => ` ${th}mm→${(s.input.loadCurrentA / (s.input.busbar.widthMm * th)).toFixed(1)}A/mm²`).join(' ·')}</p>
      </div>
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
  const zipAll = async () => {
    const zip = new JSZip();
    const parts = buildParts(s.input, out);
    for (const part of parts) zip.file(`模型/${part.name}.stl`, partToStl(part));
    zip.file('模型/装配.step', partsToStep(parts, s.input.scenario));
    zip.file('说明.txt', `OpenPack 车间包\n件数 ${parts.length} · 单位 mm · 坐标 X=宽 Z=深 Y=高\nSTEP 为面片曲面壳（非 B-rep）\n`);
    zip.file('enclosure.dxf', out.exports.dxf); zip.file('pack.stl', out.exports.stl);
    zip.file('bom.csv', out.exports.bomCsv); zip.file('report.html', out.exports.reportHtml);
    zip.file('busbar-template.html', out.exports.busbarTemplateHtml); zip.file('project.json', out.exports.projectJson);
    download('openpack-workshop.zip', await zip.generateAsync({ type: 'blob' }), 'application/zip');
  };
  return (
    <div className="panel-pad props" data-testid="workshop-panel">
      <h3>车间交付包</h3>
      <button className="btn primary full" onClick={() => void zipAll()}><Download size={15} /> 下载车间包 ZIP</button>
      <button className="btn full" onClick={() => download('enclosure-unfold.dxf', out.exports.dxf, 'application/dxf')}>钣金展开 + 开孔 DXF</button>
      <button className="btn full" data-testid="export-parts" onClick={async () => { const zip = new JSZip(); const parts = buildParts(s.input, out);
        for (const part of parts) zip.file(`${part.name}.stl`, partToStl(part));
        zip.file('说明.txt', `分件 ${parts.length} 件 · 单位 mm · X=宽 Z=深 Y=高`);
        download('openpack-parts.zip', await zip.generateAsync({ type: 'blob' }), 'application/zip'); }}>分件 STL ZIP（真实几何）</button>
      <button className="btn full" data-testid="export-step" onClick={() => download('装配.step', partsToStep(buildParts(s.input, out), s.input.scenario))}>装配 STEP（面片壳）</button>
      <button className="btn full" onClick={() => download('pack.stl', out.exports.stl)}>合并 STL</button>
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
      <button className="btn sm full" onClick={() => download('openpack-project.json', JSON.stringify({ app: 'openpack-studio', version: 2, input: s.input, layers: st.layers, view: { shellMode: s.shellMode, renderMode: s.renderMode }, customCells: s.customCells, savedAt: Date.now() }, null, 2), 'application/json')}>导出工程 JSON v2（兼容旧版导入）</button>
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
      <button className="btn sm full" data-testid="share-readonly" onClick={() => {
        const url = location.origin + location.pathname + '#p=' + encodeShare(s.input, { shellColor: s.shellColor, logoText: s.logoText, readonly: true });
        void navigator.clipboard?.writeText(url); s.toastMsg('只读链接已复制（不含成本单价）');
      }}>复制只读链接（给客户）</button>
      {s.projects.map((p) => (
        <div key={p.id} className="layer-row" onClick={() => st.startFromInput(p.input)}>
          <span className="layer-name">{p.name}<br /><span className="muted sm">{new Date(p.savedAt).toLocaleString('zh-CN')}</span></span>
          <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); const n = prompt('改名', p.name); if (n) s.renameProject(p.id, n); }}>改名</button>
          <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); s.copyProject(p.id); }}>复制</button>
          <button className="icon-btn" aria-label="删除工程" onClick={(e) => { e.stopPropagation(); s.deleteProject(p.id); }}><Trash2 size={14} /></button>
        </div>
      ))}
      {!s.projects.length && <p className="muted sm">工程库为空，保存后出现在这里（本地存储）。</p>}
    </div>
  );
}

/** 工作站主线（对齐 3dpack 截图）：一条主线 checklist + 预设 */
export function StationPanel() {
  const s = useStore(); const st = useStudio(); const input = s.input;
  const [presetName, setPresetName] = useState('');
  const [groups, setGroups] = useState<string[]>(['enclosure', 'cell', 'layout', 'busbar', 'components']);
  const has = (id: string) => st.layers.some((l) => l.id === id);
  const steps: { label: string; done: boolean; act: () => void; hint?: string }[] = [
    { label: '箱体约束', done: has('enclosure'), hint: `内腔 ${input.enclosure.innerWidthMm}×${input.enclosure.innerDepthMm}×${input.enclosure.innerHeightMm}mm`, act: () => { if (!has('enclosure')) st.addLayer('enclosure'); st.setActiveLayer('enclosure'); } },
    { label: '选电芯', done: st.started, hint: `${input.cell.brand ?? ''} ${input.cell.name}`, act: () => st.setCellPicker(true) },
    { label: '排布与编号', done: st.started, hint: `${input.series}S${input.parallel}P · ${s.output.metrics.cellCount} 颗`, act: () => st.setActiveLayer('cells') },
    { label: '走线与保护', done: has('busbar') && has('bms'), act: () => { if (!has('busbar')) st.addLayer('busbar'); if (!has('bms')) st.addLayer('bms'); st.setActiveLayer('busbar'); } },
    { label: '包板贴棉合箱', done: has('wrap') && has('enclosure'), act: () => { if (!has('wrap')) st.addLayer('wrap'); if (!has('enclosure')) st.addLayer('enclosure'); s.set({ shellMode: 'solid', lidClosed: true }); } },
    { label: '出图', done: false, hint: 'DXF / 分件 STL / STEP / 车间包', act: () => st.setDesk('workshop') },
  ];
  return (
    <div className="panel-pad" data-testid="station-panel">
      <h3>工作站</h3>
      <p className="muted sm">一条主线：箱体 → 电芯 → 排布 → 走线 → 合箱 → 出图</p>
      {steps.map((step, i) => (
        <button key={step.label} className="check-row" data-testid={`station-step-${i}`} onClick={step.act}>
          <span className={step.done ? 'ok' : 'muted'}>{step.done ? '✓' : i + 1}</span>
          <span><strong>{step.label}</strong>{step.hint && <><br /><span className="muted sm">{step.hint}</span></>}</span>
        </button>
      ))}
      <h3 style={{ marginTop: 16 }}>预设</h3>
      <div className="pinout">
        {([['enclosure', '箱体'], ['cell', '电芯'], ['layout', '排布'], ['busbar', '走线'], ['components', '开孔·组件']] as const).map(([g, label]) => (
          <label key={g} className="disp-toggle"><input type="checkbox" checked={groups.includes(g)}
            onChange={(e) => setGroups(e.target.checked ? [...groups, g] : groups.filter((x) => x !== g))} />{label}</label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <input placeholder="预设名" value={presetName} data-testid="preset-name" onChange={(e) => setPresetName(e.target.value)} style={{ flex: 1 }} />
        <button className="btn sm primary" data-testid="preset-save" onClick={() => { if (presetName) { s.savePreset(presetName, groups); setPresetName(''); s.toastMsg('预设已保存'); } }}>存预设</button>
      </div>
      {s.presets.map((p) => (
        <div key={p.id} className="layer-row" data-testid={`preset-${p.id}`}>
          <span className="layer-name">{p.name}<br /><span className="muted sm">{p.group} · {p.groups.join('/')}</span></span>
          <button className="btn ghost sm" onClick={() => { s.applyPreset(p); s.toastMsg(`已应用预设「${p.name}」`); }}>应用</button>
          <button className="icon-btn" aria-label="删除预设" onClick={() => s.deletePreset(p.id)}><Trash2 size={14} /></button>
        </div>
      ))}
      {!s.presets.length && <p className="muted sm">暂无预设，勾选参数组后存当前方案。</p>}
      <p className="muted sm">当前 {s.output.metrics.cellCount} 芯 · {input.series}S{input.parallel}P</p>
    </div>
  );
}
