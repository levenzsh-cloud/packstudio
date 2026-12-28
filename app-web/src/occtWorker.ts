// occt-import-js Worker：STEP 真解析在后台线程（12MB 客户文件实测约 25s，不能冻 UI）
// 动态 import，occt JS+WASM 不进主包；解析后回传统计 + 合并几何（transferable）
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';

interface OcctMesh { name: string; attributes: { position: { array: number[] } }; index: { array: number[] } }
interface OcctResult { success: boolean; root?: { name: string }; meshes: OcctMesh[] }

let occtPromise: Promise<{ ReadStepFile: (buf: Uint8Array, params: unknown) => OcctResult }> | null = null;
function loadOcct() {
  if (!occtPromise) {
    occtPromise = (async () => {
      const mod: any = await import('occt-import-js');
      const factory = mod.default ?? mod;
      return factory({ locateFile: (path: string) => (path.endsWith('.wasm') ? wasmUrl : path) });
    })();
  }
  return occtPromise;
}

self.onmessage = async (e: MessageEvent<{ buffer: ArrayBuffer }>) => {
  const t0 = performance.now();
  try {
    const occt = await loadOcct();
    const result = occt.ReadStepFile(new Uint8Array(e.data.buffer), {
      linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5,
    });
    if (!result.success) { (self as any).postMessage({ ok: false, error: 'occt 解析失败：文件可能损坏或非 STEP 实体' }); return; }
    let triangles = 0, vertTotal = 0, idxTotal = 0;
    for (const m of result.meshes) { triangles += m.index.array.length / 3; vertTotal += m.attributes.position.array.length; idxTotal += m.index.array.length; }
    const positions = new Float32Array(vertTotal);
    const index = new Uint32Array(idxTotal);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const parts: { name: string; sizeMm: [number, number, number]; tris: number }[] = [];
    let vOff = 0, iOff = 0;
    for (const m of result.meshes) {
      const pos = m.attributes.position.array, idx = m.index.array;
      positions.set(pos, vOff);
      const base = vOff / 3;
      for (let i = 0; i < idx.length; i++) index[iOff + i] = idx[i] + base;
      const pmin = [Infinity, Infinity, Infinity], pmax = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) {
        const v = pos[i + a];
        if (v < pmin[a]) pmin[a] = v; if (v > pmax[a]) pmax[a] = v;
        if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
      }
      parts.push({ name: m.name || '(未命名零件)', sizeMm: pmax.map((v, a) => Math.round((v - pmin[a]) * 10) / 10) as [number, number, number], tris: idx.length / 3 });
      vOff += pos.length; iOff += idx.length;
    }
    const sizeMm = max.map((v, a) => Math.round((v - min[a]) * 10) / 10) as [number, number, number];
    const center = min.map((v, a) => (v + max[a]) / 2) as [number, number, number];
    (self as any).postMessage(
      { ok: true, meshes: result.meshes.length, triangles, sizeMm, center, parts, parseMs: Math.round(performance.now() - t0), positions, index },
      [positions.buffer, index.buffer],
    );
  } catch (err) {
    (self as any).postMessage({ ok: false, error: `occt 加载/解析异常：${err instanceof Error ? err.message : String(err)}` });
  }
};
