// OpenPack Studio 层级/Desk/Workspace 状态（新项目核心模型）
// 画布驱动：空画布起步，用户逐层添加；层与 DesignInput 字段一一对应，引擎契约不变。
import { create } from 'zustand';
import { useStore } from '../store';
import { CELL_LIBRARY, COMPONENT_LIBRARY, defaultInput, type CellSpec, type DesignInput } from '../types';

export type LayerId = 'cells' | 'bracket' | 'busbar' | 'bms' | 'wrap' | 'enclosure' | 'components';
export interface Layer { id: LayerId; name: string; visible: boolean; locked: boolean }
export const LAYER_DEFS: { id: LayerId; name: string; hint: string }[] = [
  { id: 'cells', name: '电芯阵列', hint: '选电芯后拖拽定规模' },
  { id: 'bracket', name: '支架', hint: '直排/错排定位' },
  { id: 'busbar', name: '汇流片', hint: '自动走线或手绘条带' },
  { id: 'bms', name: '采样线 / BMS', hint: '贴面吸附、线序防错' },
  { id: 'wrap', name: '包覆绝缘', hint: '环氧板/泡棉/外壳' },
  { id: 'enclosure', name: '箱体', hint: '约束/余量/开孔' },
  { id: 'components', name: '组件', hint: '显示屏/接口/提手等' },
];
export type DeskId = 'design' | 'intake' | 'quote' | 'demo' | 'workshop';
export const DESKS: { id: DeskId; name: string }[] = [
  { id: 'design', name: '设计' }, { id: 'intake', name: '接单' }, { id: 'quote', name: '报价' },
  { id: 'demo', name: '演示' }, { id: 'workshop', name: '车间' },
];
export type Tool = 'select' | 'wire' | 'measure';
interface WorkspaceSnap { id: string; name: string; started: boolean; layers: Layer[]; input: DesignInput }
interface StudioState {
  started: boolean; layers: Layer[]; activeLayer: LayerId | null;
  desk: DeskId; tool: Tool; cellPickerOpen: boolean; paletteOpen: boolean;
  workspaces: WorkspaceSnap[]; activeWs: string;
  startWithCell: (cell: CellSpec) => void; startExample: () => void; startFromInput: (i: DesignInput, name?: string) => void;
  addLayer: (id: LayerId) => void; removeLayer: (id: LayerId) => void;
  toggleVisible: (id: LayerId) => void; toggleLocked: (id: LayerId) => void; renameLayer: (id: LayerId, name: string) => void;
  setActiveLayer: (id: LayerId | null) => void; setDesk: (d: DeskId) => void; setTool: (t: Tool) => void;
  setCellPicker: (b: boolean) => void; setPalette: (b: boolean) => void;
  newWorkspace: () => void; switchWorkspace: (id: string) => void; closeWorkspace: (id: string) => void;
}
const emptyInput = (cell: CellSpec): DesignInput => ({
  ...defaultInput(), cell, series: 1, parallel: 1, layers: 1, packs: 1,
  bracket: { enabled: false, wallMm: 1.2, heightMm: 12, pricePerCellCny: 0.85 },
  wrap: { enabled: false, epoxyMm: 1, foamMm: 2, shellMm: 1.5 },
  components: [], cutouts: [], wiring: { removedSegmentIds: [], manualLinks: [] },
  enclosure: { innerWidthMm: 600, innerDepthMm: 600, innerHeightMm: 300, shape: 'rect', extensionWidthMm: 0, extensionDepthMm: 0, plateThicknessMm: 1.5, bendRadiusMm: 2, kFactor: 0.42 },
});
const fullLayers = (): Layer[] => LAYER_DEFS.map((d) => ({ id: d.id, name: d.name, visible: true, locked: false }));
let wsSeq = 1;
export const useStudio = create<StudioState>((set, get) => ({
  started: false, layers: [], activeLayer: null, desk: 'design', tool: 'select',
  cellPickerOpen: false, paletteOpen: false,
  workspaces: [{ id: 'ws-1', name: '方案 1', started: false, layers: [], input: emptyInput(CELL_LIBRARY[0]) }],
  activeWs: 'ws-1',
  startWithCell: (cell) => {
    useStore.getState().setInput(emptyInput(cell));
    useStore.getState().set({ showEnclosure: false, showBusbar: false, showBracket: false, showLeads: false, showCutouts: false, balanceFixed: true });
    set({ started: true, layers: [{ id: 'cells', name: '电芯阵列', visible: true, locked: false }], activeLayer: 'cells', cellPickerOpen: false });
  },
  startExample: () => { useStore.getState().set({ balanceFixed: true }); get().startFromInput(defaultInput()); },
  startFromInput: (input) => {
    useStore.getState().setInput(input);
    useStore.getState().set({ showEnclosure: true, showBusbar: true, showBracket: true, showLeads: true, showCutouts: true });
    set({ started: true, layers: fullLayers(), activeLayer: 'cells', cellPickerOpen: false });
  },
  addLayer: (id) => {
    if (get().layers.some((l) => l.id === id)) { set({ activeLayer: id }); return; }
    const s = useStore.getState(); const input = s.input;
    if (id === 'bracket') { s.updateInput({ bracket: { ...input.bracket, enabled: true } }); s.set({ showBracket: true }); }
    if (id === 'busbar') s.set({ showBusbar: true });
    if (id === 'bms') { if (!input.bms) s.updateInput({ bms: { face: 'back', widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true } }); s.set({ showLeads: true }); }
    if (id === 'wrap') s.updateInput({ wrap: { enabled: true, epoxyMm: input.wrap?.epoxyMm ?? 1, foamMm: input.wrap?.foamMm ?? 2, shellMm: input.wrap?.shellMm ?? 1.5 } });
    if (id === 'enclosure') {
      const m = s.output.metrics;
      s.updateInput({ enclosure: { ...input.enclosure, innerWidthMm: Math.ceil(m.packWidthMm + 16), innerDepthMm: Math.ceil(m.packDepthMm + 16), innerHeightMm: Math.ceil(m.packHeightMm + 24) } });
      s.set({ showEnclosure: true });
    }
    if (id === 'components') {
      if (!input.components?.length) {
        const lib = COMPONENT_LIBRARY[1];
        s.updateInput({ components: [{ ...lib, id: 'comp-' + Date.now().toString(36), uMm: 0, vMm: 0 }] });
      }
      s.set({ showCutouts: true, showEnclosure: true });
      if (!get().layers.some((l) => l.id === 'enclosure')) get().addLayer('enclosure');
    }
    const def = LAYER_DEFS.find((d) => d.id === id)!;
    const order = LAYER_DEFS.map((d) => d.id);
    set({ layers: [...get().layers, { id, name: def.name, visible: true, locked: false }].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)), activeLayer: id });
  },
  removeLayer: (id) => {
    if (id === 'cells') return;
    const s = useStore.getState();
    if (id === 'bracket') s.updateInput({ bracket: { ...s.input.bracket, enabled: false } });
    if (id === 'wrap') s.updateInput({ wrap: { ...(s.input.wrap ?? { epoxyMm: 1, foamMm: 2, shellMm: 1.5 }), enabled: false } });
    if (id === 'components') s.updateInput({ components: [], cutouts: [] });
    set({ layers: get().layers.filter((l) => l.id !== id), activeLayer: 'cells' });
  },
  toggleVisible: (id) => {
    const layers = get().layers.map((l) => l.id === id ? { ...l, visible: !l.visible } : l);
    set({ layers });
    const vis = layers.find((l) => l.id === id)?.visible ?? true;
    const s = useStore.getState();
    if (id === 'cells') s.set({ showCells: vis });
    if (id === 'bracket') s.set({ showBracket: vis });
    if (id === 'busbar') s.set({ showBusbar: vis });
    if (id === 'bms') s.set({ showLeads: vis });
    if (id === 'enclosure') s.set({ showEnclosure: vis });
    if (id === 'components') s.set({ showCutouts: vis });
  },
  toggleLocked: (id) => set({ layers: get().layers.map((l) => l.id === id ? { ...l, locked: !l.locked } : l) }),
  renameLayer: (id, name) => set({ layers: get().layers.map((l) => l.id === id ? { ...l, name } : l) }),
  setActiveLayer: (activeLayer) => set({ activeLayer }),
  setDesk: (desk) => set({ desk }),
  setTool: (tool) => { set({ tool }); useStore.getState().set({ wiringMode: tool === 'wire', measureMode: tool === 'measure' }); },
  setCellPicker: (cellPickerOpen) => set({ cellPickerOpen }),
  setPalette: (paletteOpen) => set({ paletteOpen }),
  newWorkspace: () => {
    const cur = get();
    const snapped = cur.workspaces.map((w) => w.id === cur.activeWs ? { ...w, started: cur.started, layers: cur.layers, input: useStore.getState().input } : w);
    const id = 'ws-' + (++wsSeq + Date.now().toString(36));
    const ws: WorkspaceSnap = { id, name: `方案 ${snapped.length + 1}`, started: false, layers: [], input: emptyInput(CELL_LIBRARY[0]) };
    set({ workspaces: [...snapped, ws], activeWs: id, started: false, layers: [], activeLayer: null, desk: 'design' });
  },
  switchWorkspace: (id) => {
    const cur = get(); if (id === cur.activeWs) return;
    const snapped = cur.workspaces.map((w) => w.id === cur.activeWs ? { ...w, started: cur.started, layers: cur.layers, input: useStore.getState().input } : w);
    const target = snapped.find((w) => w.id === id); if (!target) return;
    useStore.getState().setInput(target.input);
    set({ workspaces: snapped, activeWs: id, started: target.started, layers: target.layers, activeLayer: target.layers[0]?.id ?? null });
  },
  closeWorkspace: (id) => {
    const cur = get(); if (cur.workspaces.length <= 1) return;
    const rest = cur.workspaces.filter((w) => w.id !== id);
    set({ workspaces: rest });
    if (id === cur.activeWs) get().switchWorkspace(rest[0].id);
  },
}));
