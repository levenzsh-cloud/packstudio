// Manifold-3D Worker：CSG 规格 → 实体网格（懒加载，588KB WASM 不进首屏）
import Module from 'manifold-3d';
import type { CadSpec, Prim } from './spec';

type ManifoldT = Awaited<ReturnType<typeof Module>>;
let wasmP: Promise<ManifoldT> | null = null;
const load = () => (wasmP ??= (async () => { const w = await Module(); w.setup(); return w; })());

function primSolid(w: ManifoldT, p: Prim) {
  const { Manifold } = w;
  if (p.kind === 'box') {
    let m = Manifold.cube(p.size, true);
    if (p.rotYDeg) m = m.rotate([0, p.rotYDeg, 0]);
    return m.translate(p.at);
  }
  if (p.kind === 'cyl') {
    let m = Manifold.cylinder(p.h, p.r, p.r, p.seg ?? 24, true); // 轴向 z
    if (p.axis === 'y') m = m.rotate([90, 0, 0]);
    else if (p.axis === 'x') m = m.rotate([0, 90, 0]);
    return m.translate(p.at);
  }
  // 圆角棱柱：十字盒 + 四角圆柱 union
  const { w: pw, d: pd, h, r } = p;
  const parts = [
    Manifold.cube([pw - 2 * r, h, pd], true),
    Manifold.cube([pw, h, pd - 2 * r], true),
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    parts.push(Manifold.cylinder(h, r, r, 20, true).rotate([90, 0, 0])
      .translate([sx * (pw / 2 - r), 0, sz * (pd / 2 - r)]));
  return Manifold.union(parts).translate(p.at);
}

export interface CadMesh { id: string; label: string; positions: Float32Array; index: Uint32Array; tris: number; volumeMm3: number }

/** 平板类（支架孔板/汇流片）：2D CrossSection 布尔后拉伸，比 3D union 快一个量级 */
function plateSolid(w: ManifoldT, part: CadSpec['parts'][number]) {
  const { Manifold, CrossSection } = w;
  const plate = part.add.find((p) => p.kind === 'rprism');
  if (plate?.kind === 'rprism' && part.add.length === 1) {
    // 圆角矩形轮廓：十字矩形 + 四角圆
    const r = plate.r;
    let profile = CrossSection.union([
      CrossSection.square([plate.w - 2 * r, plate.d], true),
      CrossSection.square([plate.w, plate.d - 2 * r], true),
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) =>
        CrossSection.circle(r, 12).translate([sx * (plate.w / 2 - r), sz * (plate.d / 2 - r)]))),
    ]);
    const holes = part.sub.map((s) => s.kind === 'cyl'
      ? CrossSection.circle(s.r, 12).translate([s.at[0] - plate.at[0], s.at[2] - plate.at[2]])
      : s.kind === 'box' ? CrossSection.square([s.size[0], s.size[2]], true).translate([s.at[0] - plate.at[0], s.at[2] - plate.at[2]])
      : null).filter(Boolean);
    if (holes.length) profile = profile.subtract(CrossSection.union(holes as never[]));
    // CrossSection 在 XY，拉伸 z 后 rotate x90 → y 向上（z→y, y→-z 需镜像修正：先 scale y -1）
    return profile.extrude(plate.h).rotate([-90, 0, 0]).scale([1, 1, -1])
      .translate([plate.at[0], plate.at[1] - plate.h / 2, plate.at[2]]);
  }
  if (part.id === 'busbar' && part.add.length) {
    const th = part.add[0].kind === 'box' ? part.add[0].size[1] : part.add[0].kind === 'cyl' ? part.add[0].h : 1;
    const yBase = part.add[0].at[1] - th / 2;
    const shapes = part.add.map((p) => {
      if (p.kind === 'cyl') return CrossSection.circle(p.r, 12).translate([p.at[0], -p.at[2]]);
      if (p.kind === 'box') {
        let cs = CrossSection.square([p.size[0], p.size[2]], true);
        if (p.rotYDeg) cs = cs.rotate(p.rotYDeg);
        return cs.translate([p.at[0], -p.at[2]]);
      }
      return null;
    }).filter(Boolean);
    const profile = CrossSection.union(shapes as never[]);
    return profile.extrude(th).rotate([-90, 0, 0]).translate([0, yBase, 0]);
  }
  return null;
}

async function build(spec: CadSpec): Promise<CadMesh[]> {
  const w = await load();
  const { Manifold } = w;
  const out: CadMesh[] = [];
  for (const part of spec.parts) {
    const t0 = performance.now();
    const plate = plateSolid(w, part);
    let solid = plate ?? Manifold.union(part.add.map((p) => primSolid(w, p)));
    if (!plate && part.sub.length) solid = solid.subtract(Manifold.union(part.sub.map((p) => primSolid(w, p))));
    const mesh = solid.getMesh();
    const numProp = mesh.numProp;
    const vertCount = mesh.vertProperties.length / numProp;
    const positions = new Float32Array(vertCount * 3);
    for (let i = 0; i < vertCount; i++) {
      positions[i * 3] = mesh.vertProperties[i * numProp];
      positions[i * 3 + 1] = mesh.vertProperties[i * numProp + 1];
      positions[i * 3 + 2] = mesh.vertProperties[i * numProp + 2];
    }
    out.push({
      id: part.id, label: part.label, positions,
      index: new Uint32Array(mesh.triVerts), tris: mesh.triVerts.length / 3,
      volumeMm3: Math.round(solid.volume()),
    });
    console.debug(`[cad] ${part.id} ${Math.round(performance.now() - t0)}ms tris=${mesh.triVerts.length / 3}`);
    solid.delete();
  }
  return out;
}

self.onmessage = async (e: MessageEvent<{ seq: number; spec: CadSpec }>) => {
  const { seq, spec } = e.data;
  const t0 = performance.now();
  try {
    const meshes = await build(spec);
    const transfer = meshes.flatMap((m) => [m.positions.buffer, m.index.buffer]);
    (self as unknown as Worker).postMessage(
      { seq, ok: true, meshes, ms: Math.round(performance.now() - t0) }, transfer as Transferable[]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ seq, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
