// STEP 参考件解析实测：node scripts/step-import-test.mjs <file.step>
// 用 occt-import-js 真解析，输出零件/网格/三角面/外廓/耗时。客户文件只作输入，不落盘几何。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../app-web/package.json', import.meta.url));
const occtimportjs = require('occt-import-js');

const path = process.argv[2];
if (!path) { console.error('usage: node scripts/step-import-test.mjs <file.step>'); process.exit(2); }
const buf = readFileSync(path);
const t0 = Date.now();
const occt = await occtimportjs();
const tInit = Date.now() - t0;
const t1 = Date.now();
const result = occt.ReadStepFile(new Uint8Array(buf), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 });
const tParse = Date.now() - t1;
if (!result.success) { console.error('PARSE FAILED'); process.exit(1); }
let tris = 0;
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
const parts = [];
for (const mesh of result.meshes) {
  const pos = mesh.attributes.position.array;
  const idx = mesh.index.array;
  tris += idx.length / 3;
  const pmin = [Infinity, Infinity, Infinity], pmax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) {
    const v = pos[i + a];
    if (v < pmin[a]) pmin[a] = v; if (v > pmax[a]) pmax[a] = v;
    if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
  }
  parts.push({ name: mesh.name || '(unnamed)', size: pmax.map((v, a) => Math.round((v - pmin[a]) * 10) / 10), tris: idx.length / 3 });
}
const size = max.map((v, a) => Math.round((v - min[a]) * 10) / 10);
// 疑似电芯阵列：相同外廓（±0.5mm）的零件分组
const groups = new Map();
for (const p of parts) { const k = p.size.map((v) => Math.round(v * 2) / 2).join('x'); groups.set(k, (groups.get(k) ?? 0) + 1); }
const repeated = [...groups.entries()].filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1]);
console.log(JSON.stringify({
  fileBytes: buf.length, initMs: tInit, parseMs: tParse,
  meshes: result.meshes.length, triangles: tris,
  overallSizeMm: size, rootName: result.root?.name ?? '',
  repeatedSizeGroups: repeated.map(([k, n]) => ({ sizeMm: k, count: n })),
  largestParts: [...parts].sort((a, b) => b.tris - a.tris).slice(0, 5),
}, null, 2));
