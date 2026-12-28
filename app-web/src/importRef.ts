// 参考件导入：STEP 走 occt-import-js Worker 真解析；STL/GLB 本地解析。
// 返回统计 + 合并几何（供 3D 半透明叠加），几何只存内存不落盘。
export interface RefPart { name: string; sizeMm: [number, number, number]; tris: number }
export interface RefGeometry { positions: Float32Array; index: Uint32Array | null; center: [number, number, number] }
export interface RefInfo {
  name: string; kind: string; sizeMm: [number, number, number] | null; detail: string;
  meshes?: number; triangles?: number; parts?: RefPart[]; parseMs?: number;
  repeatedGroups?: { sizeMm: string; count: number }[];
  geometry?: RefGeometry;
}

function repeatedGroups(parts: RefPart[]) {
  const groups = new Map<string, number>();
  for (const p of parts) {
    const k = p.sizeMm.map((v) => Math.round(v * 2) / 2).join('×');
    groups.set(k, (groups.get(k) ?? 0) + 1);
  }
  return [...groups.entries()].filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1])
    .map(([sizeMm, count]) => ({ sizeMm, count }));
}
function bounds(pos: ArrayLike<number>) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) {
    const v = pos[i + a];
    if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
  }
  return {
    sizeMm: max.map((v, a) => Math.round((v - min[a]) * 10) / 10) as [number, number, number],
    center: min.map((v, a) => (v + max[a]) / 2) as [number, number, number],
  };
}

let worker: Worker | null = null;
function parseStepInWorker(buf: ArrayBuffer): Promise<any> {
  return new Promise((resolve, reject) => {
    try {
      worker ??= new Worker(new URL('./occtWorker.ts', import.meta.url), { type: 'module' });
    } catch (e) { reject(e); return; }
    const w = worker;
    const onMsg = (e: MessageEvent) => { cleanup(); resolve(e.data); };
    const onErr = (e: ErrorEvent) => { cleanup(); worker = null; reject(new Error(e.message || 'Worker 加载失败')); };
    const cleanup = () => { w.removeEventListener('message', onMsg); w.removeEventListener('error', onErr); };
    w.addEventListener('message', onMsg); w.addEventListener('error', onErr);
    w.postMessage({ buffer: buf }, [buf]);
  });
}

export async function parseRefFile(file: File): Promise<RefInfo> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const buf = await file.arrayBuffer();
  if (ext === 'step' || ext === 'stp') {
    try {
      const r = await parseStepInWorker(buf);
      if (!r.ok) return { name: file.name, kind: 'STEP', sizeMm: null, detail: r.error };
      const groups = repeatedGroups(r.parts);
      const arrayHint = groups.length
        ? `疑似阵列件：${groups.map((g) => `${g.sizeMm}mm ×${g.count}`).join('；')}。` : '';
      return {
        name: file.name, kind: 'STEP', sizeMm: r.sizeMm, meshes: r.meshes, triangles: r.triangles,
        parts: r.parts, parseMs: r.parseMs, repeatedGroups: groups,
        geometry: { positions: r.positions, index: r.index, center: r.center },
        detail: `occt 真解析：${r.meshes} 个零件/网格，${r.triangles.toLocaleString()} 三角面，外廓 ${r.sizeMm.join(' × ')} mm，耗时 ${(r.parseMs / 1000).toFixed(1)}s。${arrayHint}`,
      };
    } catch (e) {
      return { name: file.name, kind: 'STEP', sizeMm: null, detail: `STEP 解析失败：${e instanceof Error ? e.message : String(e)}` };
    }
  }
  if (ext === 'stl') {
    const view = new DataView(buf);
    const isBinary = buf.byteLength > 84 && 84 + view.getUint32(80, true) * 50 === buf.byteLength;
    const verts: number[] = [];
    if (isBinary) {
      const tris = view.getUint32(80, true);
      for (let i = 0; i < tris; i++) { const o = 84 + i * 50 + 12; for (let v = 0; v < 9; v++) verts.push(view.getFloat32(o + v * 4, true)); }
    } else {
      const text = new TextDecoder().decode(buf);
      for (const m of text.matchAll(/vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g)) verts.push(+m[1], +m[2], +m[3]);
    }
    if (!verts.length) return { name: file.name, kind: 'STL', sizeMm: null, detail: '解析失败：无顶点数据' };
    const positions = new Float32Array(verts);
    const { sizeMm, center } = bounds(positions);
    const tris = positions.length / 9;
    return {
      name: file.name, kind: 'STL', sizeMm, triangles: tris, meshes: 1,
      geometry: { positions, index: null, center },
      detail: `${tris.toLocaleString()} 个三角面，外廓 ${sizeMm.join(' × ')} mm（按文件单位=mm）`,
    };
  }
  if (ext === 'glb' || ext === 'gltf') {
    try {
      let json: any; let bin: ArrayBuffer | null = null;
      if (ext === 'glb') {
        const view = new DataView(buf);
        const jsonLen = view.getUint32(12, true);
        json = JSON.parse(new TextDecoder().decode(buf.slice(20, 20 + jsonLen)));
        const binOff = 20 + jsonLen;
        if (binOff + 8 <= buf.byteLength) bin = buf.slice(binOff + 8, binOff + 8 + view.getUint32(binOff, true));
      } else json = JSON.parse(new TextDecoder().decode(buf));
      const allPos: number[] = []; const allIdx: number[] = []; let meshes = 0;
      const readAccessor = (idx: number): number[] => {
        const acc = json.accessors[idx]; const bv = json.bufferViews[acc.bufferView];
        if (!bin) return [];
        const compSize = { 5126: 4, 5123: 2, 5125: 4, 5121: 1 }[acc.componentType as number] ?? 4;
        const nComp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type as string] ?? 1;
        const stride = bv.byteStride ?? compSize * nComp;
        const view = new DataView(bin, (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0));
        const out: number[] = [];
        for (let i = 0; i < acc.count; i++) for (let c = 0; c < nComp; c++) {
          const o = i * stride + c * compSize;
          out.push(acc.componentType === 5126 ? view.getFloat32(o, true)
            : acc.componentType === 5125 ? view.getUint32(o, true)
            : acc.componentType === 5123 ? view.getUint16(o, true) : view.getUint8(o));
        }
        return out;
      };
      for (const mesh of json.meshes ?? []) for (const prim of mesh.primitives ?? []) {
        const pos = readAccessor(prim.attributes.POSITION);
        if (!pos.length) continue;
        meshes++;
        const base = allPos.length / 3;
        for (let i = 0; i < pos.length; i++) allPos.push(pos[i] * 1000); // glTF 米→mm
        if (prim.indices !== undefined) readAccessor(prim.indices).forEach((i) => allIdx.push(i + base));
        else for (let i = 0; i < pos.length / 3; i++) allIdx.push(base + i);
      }
      if (!allPos.length) return { name: file.name, kind: ext.toUpperCase(), sizeMm: null, detail: '解析失败：无网格（gltf 外部 bin 不支持，请用 GLB）' };
      const positions = new Float32Array(allPos);
      const { sizeMm, center } = bounds(positions);
      return {
        name: file.name, kind: ext.toUpperCase(), sizeMm, meshes, triangles: allIdx.length / 3,
        geometry: { positions, index: new Uint32Array(allIdx), center },
        detail: `${meshes} 个网格，${(allIdx.length / 3).toLocaleString()} 三角面，外廓约 ${sizeMm.join(' × ')} mm（米→mm，未计节点变换）`,
      };
    } catch { return { name: file.name, kind: ext.toUpperCase(), sizeMm: null, detail: '解析失败：文件结构异常' }; }
  }
  return { name: file.name, kind: ext.toUpperCase(), sizeMm: null, detail: '不支持的格式，请导入 STEP / STL / GLB' };
}
