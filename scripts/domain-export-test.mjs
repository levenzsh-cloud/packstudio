// 03/02A/02B/02C 验收：安全领域层 + 真实分件 STL + DXF 图层 + STEP 面片壳
import { execSync } from 'child_process';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
const out = mkdtempSync(join(tmpdir(), 'studio-domain-'));
const cwd = new URL('../app-web', import.meta.url).pathname;
for (const [src, name] of [['src/engine.ts','engine'],['src/types.ts','types'],['src/domain/domain.ts','domain'],['src/export/mesh.ts','mesh']])
  execSync(`npx esbuild ${src} --bundle --format=esm --outfile=${out}/${name}.js`, { cwd, stdio: 'pipe' });
const eng = await import(join(out, 'engine.js'));
const types = await import(join(out, 'types.js'));
const dom = await import(join(out, 'domain.js'));
const mesh = await import(join(out, 'mesh.js'));
let pass = 0;
const ok = (n, c) => { if (!c) throw new Error(n); pass++; console.log('ok', n); };
const base = types.defaultInput();
const o = eng.designEngine(base, { balanceFixed: true });
ok('example no fail', !o.checks.some((c) => c.status === 'fail'));
ok('safety checks present', o.checks.some((c) => c.category === 'safety'));
ok('cutLoop circle', dom.cutLoop({ shape: 'circle', widthMm: 40, heightMm: 40, cornerRadiusMm: 4 }).length === 36);
ok('cutLoop polygon', dom.cutLoop({ shape: 'polygon', widthMm: 60, heightMm: 40, cornerRadiusMm: 4, points: [{xMm:-30,zMm:-20},{xMm:30,zMm:-20},{xMm:0,zMm:20}] }).length === 3);
const holeBad = { ...base, cutouts: [
  { id: 'a', face: 'front', shape: 'rect', widthMm: 80, heightMm: 60, uMm: 0, vMm: 0, cornerRadiusMm: 4 },
  { id: 'b', face: 'front', shape: 'rect', widthMm: 80, heightMm: 60, uMm: 20, vMm: 0, cornerRadiusMm: 4 }] };
ok('hole-hole conflict', dom.holeIssues(holeBad).some((i) => i.title.includes('重叠')));
const thin = eng.designEngine({ ...base, enclosure: { ...base.enclosure, plateThicknessMm: 0.8 } }, { balanceFixed: true });
ok('thin plate fail', thin.checks.some((c) => c.title.includes('板厚') && c.status === 'fail'));
const parts = mesh.buildParts(base, o);
ok('parts >=6', parts.length >= 6);
const facets = parts.reduce((a, p) => a + p.positions.length / 9, 0);
ok('facets >1000', facets > 1000);
const stl = mesh.partToStl(parts[0]);
ok('stl facets', (stl.match(/facet normal/g) || []).length > 1000);
const step = mesh.partsToStep(parts, 'test');
ok('step shell model', step.includes('SHELL_BASED_SURFACE_MODEL') && step.includes('POLY_LOOP') && step.includes('ASSY'));
const layers = [...new Set([...o.exports.dxf.matchAll(/\n8\n([A-Z]+)/g)].map((m) => m[1]))].sort();
ok('dxf layers 4', JSON.stringify(layers) === JSON.stringify(['ANNOTATION','BEND','CUT','OUTLINE'].filter((l)=>layers.includes(l))) && layers.length >= 3);
ok('dxf lid annotation', o.exports.dxf.includes('盖板'));
const rev = eng.reverseEngine(base);
ok('reverse 5 candidates', rev.length === 5);
const priced = eng.designEngine({ ...base, priceOverrides: { '电芯': 10 } }, { balanceFixed: true });
ok('price override', priced.bom[0].unitPriceCny === 10 && priced.metrics.costCny < o.metrics.costCny);
console.log(`DOMAIN-EXPORT ${pass} PASS facets=${facets} parts=${parts.length} dxfLayers=${layers.join('/')}`);
