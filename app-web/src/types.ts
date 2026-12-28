export type Arrangement = 'straight' | 'staggered';
export type BusbarMaterial = 'copper' | 'nickel' | 'nickel-plated-steel' | 'copper-nickel' | 'aluminum';
export type CheckStatus = 'pass' | 'warn' | 'fail';
export interface CellSpec { id: string; name: string; brand?: string; chemistry: string; form: 'cylindrical' | 'prismatic'; diameterMm?: number; widthMm?: number; depthMm?: number; heightMm: number; capacityAh: number; nominalVoltageV: number; weightG: number; priceCny: number; internalResistanceMohm: number; capacitanceF?: number; terminalShape?: 'round' | 'square'; terminalPitchMm?: number; terminalWidthMm?: number; terminalHeightMm?: number; terminalBossMm?: number; terminalEdgeMm?: number; ventWidthMm?: number; ventLengthMm?: number; ventBossMm?: number; ventOffsetUMm?: number; ventOffsetVMm?: number; }
export type StartCorner = 'back-left' | 'back-right' | 'front-left' | 'front-right';
export type FlowDir = 'row-first' | 'col-first';
export type Face = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
export const FACES: Face[] = ['front', 'back', 'left', 'right', 'top', 'bottom'];
export const FACE_LABEL: Record<Face, string> = { front: '前面', back: '后面', left: '左面', right: '右面', top: '顶面', bottom: '底面' };
/** 各贴面的 u/v 方向尺寸（mm），与 PackScene facePoint / engine faceSize 口径一致 */
export const faceDims = (face: Face, enc: { innerWidthMm: number; innerDepthMm: number; innerHeightMm: number }): [number, number] =>
  face === 'front' || face === 'back' ? [enc.innerWidthMm, enc.innerHeightMm]
  : face === 'left' || face === 'right' ? [enc.innerDepthMm, enc.innerHeightMm]
  : [enc.innerWidthMm, enc.innerDepthMm];
/** 换面时按相对位置映射 u/v（保持在面上的比例位置），并钳制到组件不越界 */
export const remapFaceUV = (uMm: number, vMm: number, from: Face, to: Face,
  enc: { innerWidthMm: number; innerDepthMm: number; innerHeightMm: number }, wMm = 0, hMm = 0): { uMm: number; vMm: number } => {
  const [fw, fh] = faceDims(from, enc); const [tw, th] = faceDims(to, enc);
  const clamp = (v: number, size: number, item: number) => {
    const lim = Math.max(0, size / 2 - item / 2);
    return Math.round(Math.max(-lim, Math.min(lim, v)) * 10) / 10;
  };
  return { uMm: clamp(fw ? uMm / fw * tw : 0, tw, wMm), vMm: clamp(fh ? vMm / fh * th : 0, th, hMm) };
};
export interface Waypoint { xMm: number; zMm: number; yMm?: number }
export interface PackComponent { id: string; kind: string; label: string; widthMm: number; heightMm: number; depthMm: number; face: Face; uMm: number; vMm: number; priceCny: number; rotationDeg?: number; cutoutId?: string }
export interface Cutout { id: string; face: Face; shape: 'rect' | 'round-rect' | 'circle' | 'polygon'; widthMm: number; heightMm: number; uMm: number; vMm: number; cornerRadiusMm: number; points?: Waypoint[]; sourceId?: string }
export interface ManualLink { fromCell: number; toCell: number; waypoints?: Waypoint[]; widthMm?: number; thicknessMm?: number }
export interface SegmentOverride { material?: BusbarMaterial; widthMm?: number; thicknessMm?: number }
export interface WiringOverrides { removedSegmentIds: string[]; manualLinks: ManualLink[]; mainPositiveCell?: number | null; mainNegativeCell?: number | null }
export const COMPONENT_LIBRARY: Omit<PackComponent, 'id' | 'uMm' | 'vMm'>[] = [
  { kind: 'connector', label: '高压接插件', widthMm: 46, heightMm: 38, depthMm: 30, face: 'front', priceCny: 58 },
  { kind: 'display', label: '显示屏', widthMm: 72, heightMm: 48, depthMm: 14, face: 'front', priceCny: 86 },
  { kind: 'fuse', label: '熔断器', widthMm: 58, heightMm: 24, depthMm: 22, face: 'top', priceCny: 24 },
  { kind: 'vent', label: '泄压阀', widthMm: 42, heightMm: 42, depthMm: 16, face: 'top', priceCny: 18 },
  { kind: 'breaker', label: '断路器', widthMm: 54, heightMm: 66, depthMm: 48, face: 'front', priceCny: 72 },
  { kind: 'estop', label: '急停开关', widthMm: 40, heightMm: 40, depthMm: 34, face: 'front', priceCny: 36 },
  { kind: 'socket', label: '圆形接口', widthMm: 42, heightMm: 42, depthMm: 26, face: 'front', priceCny: 46 },
  { kind: 'nameplate', label: '铭牌', widthMm: 90, heightMm: 36, depthMm: 2, face: 'front', priceCny: 12 },
  { kind: 'voltmeter', label: '电压表', widthMm: 56, heightMm: 36, depthMm: 18, face: 'front', priceCny: 42 },
  { kind: 'handle-slot', label: '提手槽', widthMm: 110, heightMm: 28, depthMm: 18, face: 'top', priceCny: 22 },
];
export interface DesignInput {
  schemaVersion: 1; scenario: string; targetVoltageV: number; targetCapacityAh: number; loadCurrentA: number; quantity: number;
  enclosure: { innerWidthMm: number; innerDepthMm: number; innerHeightMm: number; shape: 'rect' | 'l-shape' | 't-shape'; extensionWidthMm: number; extensionDepthMm: number; plateThicknessMm?: number; bendRadiusMm?: number; kFactor?: number; opacity?: number; lidOpacity?: number };
  cell: CellSpec; series: number; parallel: number; arrangement: Arrangement; cellGapMm: number;
  busbar: { material: BusbarMaterial; widthMm: number; thicknessMm: number };
  bracket: { enabled: boolean; wallMm: number; heightMm: number; pricePerCellCny: number };
  marginMm: number;
  layers?: number; packs?: number; startCorner?: StartCorner; flow?: FlowDir; terminalSameSide?: boolean;
  customNumbers?: Record<string, number>; excludedCells?: number[];
  wiring?: WiringOverrides; components?: PackComponent[]; cutouts?: Cutout[];
  wrap?: { enabled: boolean; epoxyMm: number; foamMm: number; shellMm: number };
  bms?: { face: Face; widthMm: number; heightMm: number; thicknessMm: number; uMm: number; vMm: number; epoxyPad: boolean };
  lidVent?: { enabled: boolean; shape: 'circle' | 'square'; sizeMm: number };
  flippedCells?: number[]; layerOffsets?: { xMm: number; zMm: number }[];
  segmentOverrides?: Record<string, SegmentOverride>; cellOffsets?: Record<string, Waypoint>;
  priceOverrides?: Record<string, number>; // BOM 单价覆盖（按名称存本机/方案）
}
export const normInput = (i: DesignInput): Required<Pick<DesignInput, 'layers' | 'packs' | 'startCorner' | 'flow' | 'terminalSameSide' | 'customNumbers' | 'excludedCells' | 'wiring' | 'components' | 'cutouts' | 'wrap' | 'flippedCells' | 'layerOffsets' | 'segmentOverrides' | 'cellOffsets'>> & DesignInput => ({
  ...i,
  layers: Math.max(1, i.layers ?? 1), packs: Math.max(1, i.packs ?? 1),
  startCorner: i.startCorner ?? 'back-left', flow: i.flow ?? 'row-first',
  terminalSameSide: i.terminalSameSide ?? false,
  customNumbers: i.customNumbers ?? {}, excludedCells: i.excludedCells ?? [],
  wiring: { removedSegmentIds: [], manualLinks: [], ...(i.wiring ?? {}) },
  components: i.components ?? [], cutouts: i.cutouts ?? [],
  wrap: i.wrap ?? { enabled: true, epoxyMm: 1, foamMm: 2, shellMm: 1.5 },
  flippedCells: i.flippedCells ?? [], layerOffsets: i.layerOffsets ?? [], segmentOverrides: i.segmentOverrides ?? {}, cellOffsets: i.cellOffsets ?? {},
});
export interface CellPos { index: number; seriesIndex: number; parallelIndex: number; xMm: number; zMm: number; yMm: number; polarity: 1 | -1; layerIndex?: number; packIndex?: number; label?: number }
export interface BusbarSegment { waypoints?: Waypoint[]; id: string; fromCell: number; toCell: number; kind: 'series' | 'parallel' | 'main-positive' | 'main-negative'; lengthMm: number; currentA: number; voltageDropMv: number; temperatureRiseC: number; status: CheckStatus }
export interface Check { id: string; category: 'assembly' | 'structure' | 'electrical' | 'wiring' | 'drawing' | 'safety'; status: CheckStatus; title: string; detail: string; fix?: string }
export interface BomItem { name: string; spec: string; quantity: number; unit: string; unitPriceCny: number; amountCny: number; source: 'owned' | 'purchase' }
export interface DesignOutput {
  schemaVersion: 1; engineVersion: string; ok: boolean; cells: CellPos[];
  metrics: { cellCount: number; voltageV: number; capacityAh: number; energyKwh: number; packWidthMm: number; packDepthMm: number; packHeightMm: number; weightKg: number; costCny: number; unitPriceCny: number; layers?: number; packs?: number; rows?: number; cols?: number };
  marginsMm: { left: number; right: number; front: number; back: number; top: number; bottom: number };
  busbarSegments: BusbarSegment[];
  balanceLeads: { pin: number; label: string; cellIndex: number; expectedVoltageV: number }[];
  checks: Check[]; bom: BomItem[];
  quote: { tiers: { quantity: number; unitPriceCny: number; totalCny: number; marginPct: number }[]; missingItems: string[] };
  wiring: { svg: string };
  exports: { dxf: string; stl: string; bomCsv: string; reportHtml: string; busbarTemplateHtml: string; projectJson: string };
}
export interface Candidate { id: string; title: string; note: string; input: DesignInput; voltageV: number; capacityAh: number; energyKwh: number; costCny: number; fit: string }
export const MATERIAL_META: Record<BusbarMaterial, { label: string; color: string; resistivity: number; density: number; pricePerKg: number; ampPerMm2: number }> = {
  copper: { label: '紫铜', color: '#c47b4a', resistivity: 1.72e-8, density: 8960, pricePerKg: 78, ampPerMm2: 6 },
  nickel: { label: '纯镍', color: '#c9ced6', resistivity: 6.99e-8, density: 8900, pricePerKg: 165, ampPerMm2: 3.2 },
  'nickel-plated-steel': { label: '镀镍钢', color: '#9aa3ad', resistivity: 1.4e-7, density: 7850, pricePerKg: 28, ampPerMm2: 2.2 },
  'copper-nickel': { label: '铜镍复合', color: '#d8a06a', resistivity: 3.2e-8, density: 8920, pricePerKg: 112, ampPerMm2: 4.6 },
  aluminum: { label: '铝排', color: '#d7dde3', resistivity: 2.82e-8, density: 2700, pricePerKg: 32, ampPerMm2: 4 },
};
export const CELL_LIBRARY: CellSpec[] = [
  { id: 'lfp-32140-15', name: '32140 磷酸铁锂 15Ah', brand: '国轩', chemistry: 'LFP', form: 'cylindrical', diameterMm: 32, heightMm: 140, capacityAh: 15, nominalVoltageV: 3.2, weightG: 290, priceCny: 28, internalResistanceMohm: 2.2 },
  { id: 'lfp-33140-15', name: '33140 磷酸铁锂 15Ah', brand: '亿纬', chemistry: 'LFP', form: 'cylindrical', diameterMm: 33, heightMm: 140, capacityAh: 15, nominalVoltageV: 3.2, weightG: 305, priceCny: 29.5, internalResistanceMohm: 2.0 },
  { id: 'lfp-26700-4', name: '26700 磷酸铁锂 4Ah', brand: '力神', chemistry: 'LFP', form: 'cylindrical', diameterMm: 26, heightMm: 70, capacityAh: 4, nominalVoltageV: 3.2, weightG: 82, priceCny: 9.8, internalResistanceMohm: 6 },
  { id: 'ncm-21700-5', name: '21700 三元 5Ah', brand: '三星', chemistry: 'NCM', form: 'cylindrical', diameterMm: 21, heightMm: 70, capacityAh: 5, nominalVoltageV: 3.6, weightG: 70, priceCny: 12.5, internalResistanceMohm: 14 },
  { id: 'ncm-18650-3', name: '18650 三元 3Ah', brand: '松下', chemistry: 'NCM', form: 'cylindrical', diameterMm: 18, heightMm: 65, capacityAh: 3, nominalVoltageV: 3.6, weightG: 45, priceCny: 7.2, internalResistanceMohm: 22 },
  { id: 'lfp-prism-100', name: '方壳磷酸铁锂 100Ah', brand: '宁德时代', chemistry: 'LFP', form: 'prismatic', widthMm: 160, depthMm: 50, heightMm: 118, capacityAh: 100, nominalVoltageV: 3.2, weightG: 1950, priceCny: 185, internalResistanceMohm: 0.4 },
  { id: 'lfp-prism-280', name: '方壳磷酸铁锂 280Ah', brand: '宁德时代', chemistry: 'LFP', form: 'prismatic', widthMm: 174, depthMm: 72, heightMm: 207, capacityAh: 280, nominalVoltageV: 3.2, weightG: 5420, priceCny: 495, internalResistanceMohm: 0.25 },
  { id: 'lfp-prism-86-catl', name: '方壳磷酸铁锂 86Ah', brand: '宁德时代', chemistry: 'LFP', form: 'prismatic', widthMm: 220, depthMm: 29, heightMm: 135, capacityAh: 86, nominalVoltageV: 3.2, weightG: 1650, priceCny: 168, internalResistanceMohm: 0.5 },
  { id: 'lfp-prism-100-calb', name: '方壳磷酸铁锂 100Ah', brand: '中创新航', chemistry: 'LFP', form: 'prismatic', widthMm: 160, depthMm: 50, heightMm: 118, capacityAh: 100, nominalVoltageV: 3.2, weightG: 1920, priceCny: 182, internalResistanceMohm: 0.4 },
  { id: 'lfp-prism-105-eve', name: '方壳磷酸铁锂 105Ah', brand: '亿纬', chemistry: 'LFP', form: 'prismatic', widthMm: 130, depthMm: 36, heightMm: 200, capacityAh: 105, nominalVoltageV: 3.2, weightG: 1980, priceCny: 190, internalResistanceMohm: 0.4 },
  { id: 'lfp-prism-72-lishen', name: '方壳磷酸铁锂 72Ah', brand: '力神', chemistry: 'LFP', form: 'prismatic', widthMm: 148, depthMm: 27, heightMm: 132, capacityAh: 72, nominalVoltageV: 3.2, weightG: 1380, priceCny: 132, internalResistanceMohm: 0.6 },
  { id: 'lfp-prism-280-envision', name: '方壳磷酸铁锂 280Ah', brand: '远景', chemistry: 'LFP', form: 'prismatic', widthMm: 174, depthMm: 72, heightMm: 207, capacityAh: 280, nominalVoltageV: 3.2, weightG: 5400, priceCny: 492, internalResistanceMohm: 0.25 },
  { id: 'ncm-prism-93-farasis', name: '方壳三元 93Ah', brand: '孚能', chemistry: 'NCM', form: 'prismatic', widthMm: 148, depthMm: 27, heightMm: 102, capacityAh: 93, nominalVoltageV: 3.65, weightG: 1650, priceCny: 310, internalResistanceMohm: 0.5 },
  { id: 'lfp-prism-100-sunwoda', name: '方壳磷酸铁锂 100Ah', brand: '欣旺达', chemistry: 'LFP', form: 'prismatic', widthMm: 160, depthMm: 50, heightMm: 118, capacityAh: 100, nominalVoltageV: 3.2, weightG: 1940, priceCny: 184, internalResistanceMohm: 0.4 },
  { id: 'lfp-prism-100-rept', name: '方壳磷酸铁锂 100Ah', brand: '瑞浦', chemistry: 'LFP', form: 'prismatic', widthMm: 160, depthMm: 50, heightMm: 118, capacityAh: 100, nominalVoltageV: 3.2, weightG: 1930, priceCny: 180, internalResistanceMohm: 0.42 },
  { id: 'lfp-blade-byd', name: '刀片磷酸铁锂 138Ah（方壳近似）', brand: '比亚迪', chemistry: 'LFP', form: 'prismatic', widthMm: 960, depthMm: 14, heightMm: 90, capacityAh: 138, nominalVoltageV: 3.2, weightG: 2650, priceCny: 290, internalResistanceMohm: 0.3 },
  { id: 'lfp-prism-100-svolt', name: '方壳磷酸铁锂 100Ah', brand: '蜂巢', chemistry: 'LFP', form: 'prismatic', widthMm: 160, depthMm: 50, heightMm: 118, capacityAh: 100, nominalVoltageV: 3.2, weightG: 1955, priceCny: 186, internalResistanceMohm: 0.4 },
  { id: 'lfp-33140-greatpower', name: '33140 磷酸铁锂 15Ah', brand: '鹏辉', chemistry: 'LFP', form: 'cylindrical', diameterMm: 33, heightMm: 140, capacityAh: 15, nominalVoltageV: 3.2, weightG: 308, priceCny: 29, internalResistanceMohm: 2.1 },
  { id: 'lfp-prism-100-ze', name: '方壳磷酸铁锂 100Ah', brand: '正力', chemistry: 'LFP', form: 'prismatic', widthMm: 160, depthMm: 50, heightMm: 118, capacityAh: 100, nominalVoltageV: 3.2, weightG: 1945, priceCny: 183, internalResistanceMohm: 0.4 },
];
export const defaultInput = (): DesignInput => ({
  schemaVersion: 1, scenario: '叉车配重箱', targetVoltageV: 48, targetCapacityAh: 200, loadCurrentA: 120, quantity: 10,
  enclosure: { innerWidthMm: 490, innerDepthMm: 575, innerHeightMm: 190, shape: 'rect', extensionWidthMm: 0, extensionDepthMm: 0, plateThicknessMm: 1.5, bendRadiusMm: 2, kFactor: 0.42 },
  cell: CELL_LIBRARY[0], series: 16, parallel: 13, arrangement: 'straight', cellGapMm: 1.2,
  busbar: { material: 'copper-nickel', widthMm: 30, thicknessMm: 1.5 },
  bracket: { enabled: true, wallMm: 1.2, heightMm: 12, pricePerCellCny: 0.85 },
  marginMm: 8,
  layers: 1, packs: 1, startCorner: 'back-left', flow: 'row-first', terminalSameSide: false,
  customNumbers: {}, excludedCells: [], wiring: { removedSegmentIds: [], manualLinks: [] },
  components: [], cutouts: [], wrap: { enabled: true, epoxyMm: 1, foamMm: 2, shellMm: 1.5 },
  bms: { face: 'back', widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true },
  lidVent: { enabled: false, shape: 'circle', sizeMm: 32 },
});
export const fmt = (n: number, d = 1) => n.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
export const money = (n: number) => '¥' + n.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
