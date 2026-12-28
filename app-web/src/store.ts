import { create } from 'zustand';
import { design, reverse, type EngineMode } from './engineClient';
import { designFallback } from './engine';
import { decodeShare, loadProjects, saveProjects, type SavedProject } from './share';
import type { RefInfo } from './importRef';
import { defaultInput, type Candidate, type CellSpec, type DesignInput, type DesignOutput } from './types';

export interface Preset { id: string; name: string; group?: string; groups: string[]; input: DesignInput }
export type ViewPreset = 'iso' | 'front' | 'back' | 'top' | 'bottom' | 'left' | 'right' | 'fit';
export interface AiConfig { baseUrl: string; apiKey: string; model: string }
const loadJson = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; } };

export type Screen = 'intake' | 'design' | 'quote' | 'demo';
export interface Requirement { customer: string; scenario: string; voltage: string; capacity: string; current: string; box: string; quantity: string; weightLimit: string; connector: string; delivery: string; note: string }
interface State {
  screen: Screen; theme: 'dark' | 'light';
  input: DesignInput; output: DesignOutput; engineMode: EngineMode; candidates: Candidate[];
  req: Requirement; balanceFixed: boolean;
  selectedSegment: string | null; view2d: boolean; explode: number; shellColor: string; logoText: string;
  compareArrangement: 'straight' | 'staggered'; missingChecked: Record<string, boolean>; bomSource: Record<string, 'owned' | 'purchase'>;
  healthOpen: boolean; paletteOpen: boolean; drawerOpen: boolean; projects: SavedProject[];
  confirmations: { name: string; at: string; version: string }[]; refInfo: RefInfo | null; toast: string;
  selectedCell: number | null; highlightCheck: string | null; refVisible: boolean; refRotate90: boolean;
  history: DesignInput[]; future: DesignInput[]; customCells: CellSpec[]; presets: Preset[]; aiConfig: AiConfig;
  viewPreset: { name: ViewPreset; seq: number }; showEnclosure: boolean; enclosureOpacity: number;
  showLabels: boolean; showNumbers: boolean; showBusbar: boolean;
  wiringMode: boolean; measureMode: boolean; measureCells: number[]; selectedCells: number[];
  sectionPct: number; reverseOpen: boolean; importSeq: number; screenshotSeq: number; refScale: number;
  selectedComponent: string | null; selectedCutout: string | null; lidClosed: boolean;
  showCells: boolean; showBracket: boolean; showCutouts: boolean; showLeads: boolean;
  refOffset: { x: number; y: number; z: number }; refFlip: { x: boolean; y: boolean; z: boolean };
  ctrlCells: number[]; shellMode: 'xray' | 'solid'; readonly: boolean; restored: boolean; renderMode: 'engineering' | 'showcase'; fontScale: number; buildMode: 'manual' | 'array'; autoRotate: boolean; autoRotateSpeed: number; numberStyle: 'plain' | 'c'; showGravity: boolean; lastSavedAt: string | null;
  setScreen: (s: Screen) => void; toggleTheme: () => void;
  updateInput: (patch: Partial<DesignInput>) => void; setInput: (i: DesignInput) => void;
  setReq: (patch: Partial<Requirement>) => void; refreshCandidates: () => void;
  set: (patch: Partial<State>) => void; toastMsg: (t: string) => void;
  saveProject: (name: string) => void; deleteProject: (id: string) => void; renameProject: (id: string, name: string) => void; copyProject: (id: string) => void;
  undo: () => void; redo: () => void; setView: (v: ViewPreset) => void; addCustomCell: (c: CellSpec) => void; deleteCustomCell: (id: string) => void;
  savePreset: (name: string, groups: string[], group?: string) => void; importPreset: (p: Preset) => void; deletePresets: (ids: string[]) => void; applyPreset: (p: Preset) => void; deletePreset: (id: string) => void;
  setAiConfig: (c: AiConfig) => void;
}
const shared = typeof location !== 'undefined' ? decodeShare(location.hash) : null;
const autosaved = (() => { try { const o = JSON.parse(localStorage.getItem('openpack.autosave.v1') ?? ''); return o?.cell ? o as DesignInput : null; } catch { return null; } })();
const initInput = shared?.input ?? autosaved ?? defaultInput();
let seq = 0;
export const useStore = create<State>((set, get) => {
  const recompute = (input: DesignInput) => {
    // 纯 TS 引擎同步计算
    set({ output: designFallback(input, { balanceFixed: get().balanceFixed }) });
    const my = ++seq;
    design(input, get().balanceFixed).then(({ output, mode }) => { if (my === seq) set({ output, engineMode: mode }); });
  };
  return {
    screen: shared ? 'demo' : 'intake', theme: 'light',
    input: initInput, output: designFallback(initInput), engineMode: 'ts', candidates: [],
    req: { customer: '叉车维修厂 · 王工', scenario: '叉车配重箱', voltage: '48', capacity: '200', current: '120', box: '490×575×190', quantity: '10', weightLimit: '', connector: '', delivery: '', note: '配重箱位置，重量要够压得住，冬天也要能启动' },
    balanceFixed: false, selectedSegment: null, view2d: false, explode: 0,
    shellColor: shared?.shellColor ?? '#2f6f4f', logoText: shared?.logoText ?? '客户 LOGO',
    compareArrangement: 'staggered', missingChecked: {}, bomSource: {},
    healthOpen: false, paletteOpen: false, drawerOpen: false, projects: loadProjects(),
    confirmations: [], refInfo: null, toast: '',
    selectedCell: null, highlightCheck: null, refVisible: true, refRotate90: false,
    history: [], future: [], viewPreset: { name: 'iso', seq: 0 }, showEnclosure: true, enclosureOpacity: 0.16,
    showLabels: true, showNumbers: true, showBusbar: true, wiringMode: false, measureMode: false,
    measureCells: [], selectedCells: [], sectionPct: 100, reverseOpen: false, importSeq: 0, screenshotSeq: 0, refScale: 1,
    selectedComponent: null, selectedCutout: null, lidClosed: true,
  showCells: true, showBracket: true, showCutouts: true, showLeads: true,
  refOffset: { x: 0, y: 0, z: 0 }, refFlip: { x: false, y: false, z: false },
  ctrlCells: [], shellMode: 'xray', readonly: !!shared?.readonly, restored: !!autosaved && !shared, renderMode: 'engineering', fontScale: 1, buildMode: 'array', autoRotate: false, autoRotateSpeed: 1, numberStyle: 'plain', showGravity: false, lastSavedAt: null,
    customCells: loadJson('packengine.customCells.v1', []),
    presets: loadJson('packengine.presets.v1', []),
    aiConfig: loadJson('packengine.aiConfig.v1', { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' }),
    setScreen: (screen) => set({ screen }),
    toggleTheme: () => { const theme = get().theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = theme; set({ theme }); },
    updateInput: (patch) => { if (get().readonly) { get().toastMsg('只读分享：点「存到我的工程」后可编辑'); return; } const input = { ...get().input, ...patch }; const now = new Date(); try { localStorage.setItem('openpack.autosave.v1', JSON.stringify(input)); } catch { /* ignore */ } set({ input, history: [...get().history.slice(-59), get().input], future: [], lastSavedAt: now.toLocaleTimeString('zh-CN', { hour12: false }) }); recompute(input); },
    setInput: (input) => { set({ input, history: [...get().history.slice(-59), get().input], future: [] }); recompute(input); },
    undo: () => { const h = get().history; if (!h.length) { get().toastMsg('没有可撤销的改动'); return; } const input = h[h.length - 1]; set({ input, history: h.slice(0, -1), future: [get().input, ...get().future] }); recompute(input); get().toastMsg('已撤销上一步'); },
    redo: () => { const f = get().future; if (!f.length) { get().toastMsg('没有可重做的改动'); return; } const input = f[0]; set({ input, future: f.slice(1), history: [...get().history, get().input] }); recompute(input); get().toastMsg('已重做'); },
    setView: (name) => set({ viewPreset: { name, seq: get().viewPreset.seq + 1 }, view2d: false }),
    addCustomCell: (c) => { const list = [...get().customCells.filter((x) => x.id !== c.id), c].slice(-40); localStorage.setItem('packengine.customCells.v1', JSON.stringify(list)); set({ customCells: list }); },
    deleteCustomCell: (id) => { const list = get().customCells.filter((x) => x.id !== id); localStorage.setItem('packengine.customCells.v1', JSON.stringify(list)); set({ customCells: list }); },
    savePreset: (name, groups, group) => { const list = [{ id: Date.now().toString(36), name, group: group || '默认分组', groups, input: get().input }, ...get().presets]; localStorage.setItem('packengine.presets.v1', JSON.stringify(list)); set({ presets: list }); },
    importPreset: (p) => { if (!p?.input?.cell) return; const list = [{ ...p, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }, ...get().presets]; localStorage.setItem('packengine.presets.v1', JSON.stringify(list)); set({ presets: list }); },
    applyPreset: (p) => {
      const cur = get().input, src = p.input, next: DesignInput = { ...cur };
      if (p.groups.includes('enclosure')) next.enclosure = src.enclosure;
      if (p.groups.includes('cell')) next.cell = src.cell;
      if (p.groups.includes('layout')) { next.series = src.series; next.parallel = src.parallel; next.arrangement = src.arrangement; next.cellGapMm = src.cellGapMm; }
      if (p.groups.includes('busbar')) next.busbar = src.busbar;
      if (p.groups.includes('bracket')) next.bracket = src.bracket;
      if (p.groups.includes('layout')) { next.layers = src.layers; next.packs = src.packs; next.startCorner = src.startCorner; next.flow = src.flow; next.terminalSameSide = src.terminalSameSide; }
      if (p.groups.includes('components')) { next.components = src.components; next.cutouts = src.cutouts; next.wrap = src.wrap; next.bms = src.bms; }
      if (p.groups.includes('target')) { next.targetVoltageV = src.targetVoltageV; next.targetCapacityAh = src.targetCapacityAh; next.loadCurrentA = src.loadCurrentA; next.quantity = src.quantity; next.scenario = src.scenario; }
      get().setInput(next);
    },
    deletePreset: (id) => { const list = get().presets.filter((x) => x.id !== id); localStorage.setItem('packengine.presets.v1', JSON.stringify(list)); set({ presets: list }); },
    deletePresets: (ids) => { const list = get().presets.filter((x) => !ids.includes(x.id)); localStorage.setItem('packengine.presets.v1', JSON.stringify(list)); set({ presets: list }); },
    setAiConfig: (aiConfig) => { localStorage.setItem('packengine.aiConfig.v1', JSON.stringify(aiConfig)); set({ aiConfig }); },
    setReq: (patch) => set({ req: { ...get().req, ...patch } }),
    refreshCandidates: () => { reverse(get().input).then((candidates) => set({ candidates })); },
    set: (patch) => {
      set(patch as Partial<State>);
      if ('balanceFixed' in patch) recompute(get().input);
    },
    toastMsg: (toast) => { set({ toast }); setTimeout(() => { if (get().toast === toast) set({ toast: '' }); }, 2600); },
    saveProject: (name) => {
      const list = [{ id: Date.now().toString(36), name, savedAt: Date.now(), input: get().input }, ...get().projects];
      saveProjects(list); set({ projects: list });
    },
    deleteProject: (id) => { const list = get().projects.filter((p) => p.id !== id); saveProjects(list); set({ projects: list }); },
    renameProject: (id, name) => { const list = get().projects.map((p) => p.id === id ? { ...p, name } : p); saveProjects(list); set({ projects: list }); },
    copyProject: (id) => { const src = get().projects.find((p) => p.id === id); if (!src) return; const list = [{ ...src, id: Date.now().toString(36), name: src.name + ' 副本', savedAt: Date.now() }, ...get().projects]; saveProjects(list); set({ projects: list }); },
  };
});
// 首屏候选构型
useStore.getState().refreshCandidates();
design(initInput, false).then(({ output, mode }) => useStore.setState({ output, engineMode: mode }));
