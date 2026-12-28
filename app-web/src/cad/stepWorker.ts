// Replicad/OpenCASCADE Worker：CSG 规格 → STEP AP242（22MB WASM 仅导出时懒加载，不进首屏）
// 坐标映射：本项目 y 向上 → OCCT z 向上（x→x, z→y, y→z）
import wasmUrl from 'replicad-opencascadejs/wasm?url';
import type { CadPart, CadSpec, Prim } from './spec';

let ready: Promise<typeof import('replicad')> | null = null;
function load() {
  ready ??= (async () => {
    const [{ default: opencascade }, replicad] = await Promise.all([
      import('replicad-opencascadejs'), import('replicad'),
    ]);
    const oc = await (opencascade as (o: object) => Promise<unknown>)({
      locateFile: (p: string) => (p.endsWith('.wasm') ? wasmUrl : p),
    });
    replicad.setOC(oc as never);
    return replicad;
  })();
  return ready;
}

type Rep = Awaited<ReturnType<typeof load>>;
type Shape = ReturnType<Rep['makeCylinder']>;

function primShape(rep: Rep, p: Prim): Shape {
  if (p.kind === 'rprism') {
    return rep.drawRoundedRectangle(p.w, p.d, p.r).sketchOnPlane('XY', p.at[1] - p.h / 2)
      .extrude(p.h).translate(p.at[0], p.at[2], 0) as Shape;
  }
  if (p.kind === 'cyl') {
    const dir: [number, number, number] = p.axis === 'y' ? [0, 0, 1] : p.axis === 'z' ? [0, 1, 0] : [1, 0, 0];
    const origin: [number, number, number] = p.axis === 'y'
      ? [p.at[0], p.at[2], p.at[1] - p.h / 2]
      : p.axis === 'z' ? [p.at[0], p.at[2] - p.h / 2, p.at[1]]
      : [p.at[0] - p.h / 2, p.at[2], p.at[1]];
    return rep.makeCylinder(p.r, p.h, origin, dir) as Shape;
  }
  // box：size [sx, sy(高), sz]，rotY 为绕竖轴
  let s = rep.drawRoundedRectangle(p.size[0], p.size[2], 0.01)
    .sketchOnPlane('XY', p.at[1] - p.size[1] / 2).extrude(p.size[1]) as Shape;
  if (p.rotYDeg) s = s.rotate(-p.rotYDeg, [0, 0, 0], [0, 0, 1]) as Shape;
  return s.translate(p.at[0], p.at[2], 0) as Shape;
}

/** 平板类零件（支架/汇流片）：2D 轮廓布尔后一次拉伸，避免 200+ 次 3D 布尔（43s→14s） */
function plateShape(rep: Rep, part: CadPart): Shape | null {
  const plate = part.add.find((p) => p.kind === 'rprism');
  if (plate?.kind === 'rprism' && part.add.length === 1) {
    let profile = rep.drawRoundedRectangle(plate.w, plate.d, plate.r);
    for (const s of part.sub) {
      if (s.kind === 'cyl' && s.axis === 'y') profile = profile.cut(rep.drawCircle(s.r).translate(s.at[0] - plate.at[0], s.at[2] - plate.at[2]));
      else if (s.kind === 'box') profile = profile.cut(rep.drawRoundedRectangle(s.size[0], s.size[2], 0.01).translate(s.at[0] - plate.at[0], s.at[2] - plate.at[2]));
      else return null;
    }
    return profile.sketchOnPlane('XY', plate.at[1] - plate.h / 2).extrude(plate.h)
      .translate(plate.at[0], plate.at[2], 0) as Shape;
  }
  if (part.id === 'busbar' && part.add.length) {
    // 同厚条带+端盘 2D union 后拉伸
    const th = part.add[0].kind === 'box' ? part.add[0].size[1] : part.add[0].kind === 'cyl' ? part.add[0].h : 1;
    const yBase = (part.add[0].at[1]) - th / 2;
    let profile: ReturnType<Rep['drawCircle']> | null = null;
    for (const p of part.add) {
      let d: ReturnType<Rep['drawCircle']>;
      if (p.kind === 'cyl') d = rep.drawCircle(p.r).translate(p.at[0], p.at[2]) as typeof d;
      else if (p.kind === 'box') {
        d = rep.drawRoundedRectangle(p.size[0], p.size[2], Math.min(2, p.size[2] / 2 - 0.1)) as typeof d;
        if (p.rotYDeg) d = d.rotate(-p.rotYDeg) as typeof d;
        d = d.translate(p.at[0], p.at[2]) as typeof d;
      } else return null;
      profile = profile ? profile.fuse(d) as typeof profile : d;
    }
    return profile!.sketchOnPlane('XY', yBase).extrude(th) as Shape;
  }
  return null;
}

const plateCache = new Map<string, { shape: Shape; y: number }>();
function partShape(rep: Rep, part: CadPart): Shape {
  // 支架上盖/底板同轮廓：只建一次，克隆平移（208 孔布尔是最贵一步）
  const platePrim = part.add.find((p) => p.kind === 'rprism');
  if (platePrim?.kind === 'rprism' && part.add.length === 1 && part.sub.length > 8) {
    const sig = JSON.stringify([platePrim.w, platePrim.d, platePrim.r, platePrim.h,
      part.sub.map((x) => x.kind === 'cyl' ? [x.r, x.at[0] - platePrim.at[0], x.at[2] - platePrim.at[2]] : x.kind)]);
    const hit = plateCache.get(sig);
    if (hit) return hit.shape.clone().translate(0, 0, platePrim.at[1] - hit.y) as Shape;
    const built = plateShape(rep, part)!;
    plateCache.set(sig, { shape: built, y: platePrim.at[1] });
    return built;
  }
  if (part.id === 'busbar') return rep.makeCompound(part.add.map((p) => primShape(rep, p))) as Shape;
  const plate = plateShape(rep, part);
  if (plate) return plate;
  let solid = primShape(rep, part.add[0]);
  for (const p of part.add.slice(1)) solid = solid.fuse(primShape(rep, p), { simplify: false }) as Shape;
  if (part.sub.length) {
    const tool = rep.makeCompound(part.sub.map((p) => primShape(rep, p)));
    solid = solid.cut(tool as Shape, { simplify: false }) as Shape;
  }
  return solid;
}

self.onmessage = async (e: MessageEvent<{ spec: CadSpec; verify: boolean }>) => {
  const t0 = performance.now();
  try {
    const rep = await load();
    const shapes = e.data.spec.parts.map((part) => {
      const t = performance.now();
      const shape = partShape(rep, part);
      console.debug(`[step] ${part.id} ${Math.round(performance.now() - t)}ms`);
      return { shape, name: `${part.id}-${part.label}`, color: '#8a94a3' };
    });
    const blob = rep.exportSTEP(shapes as never, { unit: 'mm' });
    const text = await blob.text();
    let readback: { bounds: number[][]; ms: number } | null = null;
    if (e.data.verify) {
      const t = performance.now();
      const back = await rep.importSTEP(new Blob([text]));
      readback = { bounds: back.boundingBox.bounds as number[][], ms: Math.round(performance.now() - t) };
    }
    (self as unknown as Worker).postMessage({
      ok: true, text, bytes: text.length, ap242: text.includes('AP242'),
      ms: Math.round(performance.now() - t0), readback,
      parts: shapes.map((s) => s.name),
    });
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
