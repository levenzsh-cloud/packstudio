// CAD 客户端：防抖重生成 + 缓存 + 状态订阅；失败回退盒子模型（调用方保留旧渲染）
import { buildCadSpec, type CadSpec } from './spec';
import type { CadMesh } from './manifoldWorker';
import type { DesignInput, DesignOutput } from '../types';

export type CadStatus = 'off' | 'loading' | 'ready' | 'error';
export interface CadState { status: CadStatus; meshes: CadMesh[]; ms: number; error?: string; key: string }

let worker: Worker | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const cache = new Map<string, CadMesh[]>();
const listeners = new Set<(s: CadState) => void>();
let state: CadState = { status: 'off', meshes: [], ms: 0, key: '' };

const emit = (s: CadState) => { state = s; listeners.forEach((f) => f(s)); (window as unknown as { __openpackCad?: unknown }).__openpackCad = { status: s.status, parts: s.meshes.map((m) => ({ id: m.id, tris: m.tris, volumeMm3: m.volumeMm3 })), ms: s.ms, error: s.error ?? null }; };
export const cadState = () => state;
export const onCadState = (f: (s: CadState) => void) => { listeners.add(f); f(state); return () => { listeners.delete(f); }; };

function ensureWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./manifoldWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ seq: number; ok: boolean; meshes?: CadMesh[]; ms?: number; error?: string }>) => {
      const { seq: s, ok, meshes, ms, error } = e.data;
      if (s !== seq) return; // 过期结果丢弃
      if (ok && meshes) {
        cache.set(state.key, meshes);
        if (cache.size > 6) cache.delete(cache.keys().next().value as string);
        emit({ status: 'ready', meshes, ms: ms ?? 0, key: state.key });
      } else emit({ ...state, status: 'error', error: error ?? 'CAD 生成失败' });
    };
    worker.onerror = (e) => emit({ ...state, status: 'error', error: e.message || 'CAD Worker 错误' });
  }
  return worker;
}

/** 请求生成（防抖 350ms）；同 key 命中缓存立即返回 */
export function requestCad(input: DesignInput, output: DesignOutput) {
  const spec: CadSpec = buildCadSpec(input, output);
  if (spec.key === state.key && state.status === 'ready') return;
  const hit = cache.get(spec.key);
  if (hit) { emit({ status: 'ready', meshes: hit, ms: 0, key: spec.key }); return; }
  if (timer) clearTimeout(timer);
  emit({ ...state, status: 'loading', key: spec.key });
  timer = setTimeout(() => {
    const my = ++seq;
    try { ensureWorker().postMessage({ seq: my, spec }); }
    catch (err) { emit({ ...state, status: 'error', error: err instanceof Error ? err.message : String(err) }); }
  }, 350);
}
export function cadOff() { if (timer) clearTimeout(timer); seq++; emit({ status: 'off', meshes: [], ms: 0, key: '' }); }

/** 实体网格 → 二进制 STL（车间包/单件导出） */
export function meshesToStl(meshes: CadMesh[]): Blob {
  let tris = 0; for (const m of meshes) tris += m.tris;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris, true);
  let off = 84;
  for (const m of meshes) {
    const p = m.positions, idx = m.index;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      dv.setFloat32(off, nx, true); dv.setFloat32(off + 4, ny, true); dv.setFloat32(off + 8, nz, true);
      [a, b, c].forEach((v, k) => {
        dv.setFloat32(off + 12 + k * 12, p[v], true);
        dv.setFloat32(off + 16 + k * 12, p[v + 1], true);
        dv.setFloat32(off + 20 + k * 12, p[v + 2], true);
      });
      off += 50;
    }
  }
  return new Blob([buf], { type: 'model/stl' });
}
