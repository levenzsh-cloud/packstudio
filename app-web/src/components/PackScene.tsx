import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { benchTexture, brushedRoughTexture, brushedTexture, cellSleeveTexture, gradientTexture, holePlateTexture, meterTexture, nameplateTexture, noiseBumpTexture, pcbTexture, powderTexture, radialTexture, weldTexture } from '../renderTextures';
import { MATERIAL_META, normInput, type DesignInput, type DesignOutput, type Face } from '../types';
import type { RefInfo } from '../importRef';
import type { ViewPreset } from '../store';
import { cadOff, onCadState, requestCad, type CadState } from '../cad/cadClient';
import { clampDelta, normalizeScreenDir, screenDeltaMm, screenStepCount, snapFaceCoord, snapMm, type Vec2 } from '../dragMath';

const EMPTY_ARR: never[] = [];
const EMPTY_OFFSET = { x: 0, y: 0, z: 0 };
const EMPTY_FLIP = { x: false, y: false, z: false };
const SERIES_COLORS = ['#7fa8c9', '#8fc1a9', '#c9a87f', '#b48fc1', '#c97f8a', '#7fc4c9', '#a9c97f', '#c9c47f'];
interface Props {
  input: DesignInput; output: DesignOutput; explode: number; shellColor: string; logoText: string;
  selectedSegment: string | null; onSelectSegment: (id: string) => void;
  selectedCell?: number | null; onSelectCell?: (i: number) => void;
  highlightCheck?: string | null;
  refInfo?: RefInfo | null; refVisible?: boolean; refRotate90?: boolean; refScale?: number;
  interactive?: boolean;
  onArrayDrag?: (axis: 'x' | 'z' | 'y', count: number) => void;
  onDragLabel?: (label: string | null) => void;
  viewPreset?: { name: ViewPreset; seq: number };
  showEnclosure?: boolean; enclosureOpacity?: number; lidOpacity?: number; enclosureEdit?: boolean;
  showLabels?: boolean; showNumbers?: boolean; showBusbar?: boolean;
  wiringMode?: boolean; measureMode?: boolean; measureCells?: number[];
  onMeasureCell?: (i: number) => void;
  selectedCells?: number[]; onBoxSelect?: (ids: number[]) => void; onToggleCellSelect?: (i: number) => void;
  sectionPct?: number; screenshotSeq?: number;
  onFaceDrag?: (dim: 'width' | 'depth' | 'height', valueMm: number) => void;
  onCornerDrag?: (cols: number, rows: number) => void;
  onDeleteSegment?: (id: string) => void;
  onManualLink?: (from: number, to: number, waypoints?: { xMm: number; zMm: number; yMm?: number }[], dims?: { widthMm: number; thicknessMm: number }) => void;
  handWidthMm?: number; handThicknessMm?: number;
  selectedComponent?: string | null; onSelectComponent?: (id: string | null) => void;
  onComponentMove?: (id: string, face: Face, uMm: number, vMm: number) => void;
  selectedCutout?: string | null; onSelectCutout?: (id: string | null) => void;
  onCutoutMove?: (id: string, uMm: number, vMm: number) => void;
  onCutoutVertex?: (id: string, vertexIndex: number, uMm: number, vMm: number) => void;
  onLayerOffset?: (layer: number, xMm: number, zMm: number) => void;
  lidClosed?: boolean;
  onCellMove?: (index: number, dxMm: number, dzMm: number) => void;
  ctrlCells?: number[]; onCtrlCell?: (i: number) => void;
  onBmsMove?: (face: Face, uMm: number, vMm: number) => void;
  showCells?: boolean; showBracket?: boolean; showCutouts?: boolean; showLeads?: boolean;
  refOffset?: { x: number; y: number; z: number }; refFlip?: { x: boolean; y: boolean; z: boolean };
  autoRotate?: boolean; autoRotateSpeed?: number; numberStyle?: 'plain' | 'c'; showGravity?: boolean;
  renderMode?: 'engineering' | 'showcase';
  storyT?: number | null;
  cadEnabled?: boolean; // WASM 实体 CAD（Manifold）替换箱体/盖板/支架/汇流片盒子模型
  pins?: { id: string; x: number; y: number; z: number; nx: number; ny: number; nz: number; text: string }[];
  pinMode?: boolean; onPin?: (pin: { x: number; y: number; z: number; nx: number; ny: number; nz: number }) => void; // 演示叙事时间轴 0..8（整数=步， 小数=步内进度），null=非演示
}

const spriteTexCache = new Map<string, THREE.CanvasTexture>();
function textSprite(text: string, scale = 1, fg = '#ffd166'): THREE.Sprite {
  const key = text + '|' + fg;
  let tex = spriteTexCache.get(key);
  if (!tex) {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 80;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(10,14,20,.82)'; ctx.beginPath(); ctx.roundRect(4, 10, 312, 60, 12); ctx.fill();
    ctx.fillStyle = fg; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 160, 42);
    tex = new THREE.CanvasTexture(canvas);
    if (spriteTexCache.size > 600) spriteTexCache.clear();
    spriteTexCache.set(key, tex);
  }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(120 * scale, 30 * scale, 1);
  return sp;
}

export default function PackScene(props: Props) {
  const { input: rawInput, output, explode, shellColor, logoText, selectedSegment, selectedCell = null,
    highlightCheck = null, refInfo = null, refVisible = true, refRotate90 = false, refScale = 1,
    interactive = false, viewPreset, showEnclosure = true, enclosureOpacity = 0.16, lidOpacity, enclosureEdit = false,
    showLabels = true, showNumbers = true, showBusbar = true, wiringMode = false, measureMode = false,
    measureCells = EMPTY_ARR, selectedCells = EMPTY_ARR, sectionPct = 100, screenshotSeq = 0,
    selectedComponent = null, selectedCutout = null, lidClosed = true,
    ctrlCells = EMPTY_ARR, showCells = true, showBracket = true, showCutouts = true, showLeads = true,
    refOffset = EMPTY_OFFSET, refFlip = EMPTY_FLIP,
    autoRotate = false, autoRotateSpeed = 1, numberStyle = 'plain', showGravity = false,
    renderMode = 'engineering' } = props;
  const show = renderMode === 'showcase';
  const input = normInput(rawInput);
  // effect 依赖用内容 key 而非对象引用：父组件每次渲染 normInput() 都是新对象，
  // 若依赖引用，拖拽中 setDragLabel 重渲染会重建场景、丢失 drag 状态（拖不动根因）。
  const inputKey = JSON.stringify(rawInput);
  const hostRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const groupsRef = useRef<Record<string, THREE.Group>>({});
  const shellMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const lidMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const logoMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const cb = useRef(props); cb.current = props;
  const cameraRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const viewSeqRef = useRef(0);
  const shotSeqRef = useRef(0);
  const prevCellsRef = useRef<{ x: number; z: number }[] | null>(null);
  const prevSpanRef = useRef(0);
  const [cad, setCad] = useState<CadState>({ status: 'off', meshes: [], ms: 0, key: '' });
  useEffect(() => onCadState(setCad), []);
  useEffect(() => {
    if (props.cadEnabled) requestCad(rawInput, output); else cadOff();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.cadEnabled, inputKey, output]);
  const cadReady = !!props.cadEnabled && cad.status === 'ready' && cad.meshes.length > 0;

  useEffect(() => {
    const host = hostRef.current; if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    const heavy = output.cells.length > 700;
    renderer.setPixelRatio(Math.min(devicePixelRatio, show ? (heavy ? 1.5 : 2) : 1.75));
    renderer.localClippingEnabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = show ? 1.12 : 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (show) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const W = output.metrics.packWidthMm, D = output.metrics.packDepthMm, H = output.metrics.packHeightMm;
    const span = Math.max(W, D, H, 200);
    const camera = new THREE.PerspectiveCamera(show ? 35 : 42, 1, 1, 16000); // 质感档长焦压缩透视
    // 取景自动适配：按包络球 + 视口宽高比算距离（修旧版偏近填满画面）
    const fitDist = () => {
      const aspect = Math.max(0.6, (host.clientWidth || 900) / (host.clientHeight || 560));
      const vFov = THREE.MathUtils.degToRad(camera.fov / 2);
      const hFov = Math.atan(Math.tan(vFov) * aspect);
      const radius = 0.5 * Math.hypot(W, D, H);
      return radius / Math.sin(Math.min(vFov, hFov)) * 1.06;
    };
    const sph = (azDeg: number, polDeg: number, distF = 1) => {
      const az = THREE.MathUtils.degToRad(azDeg), pol = THREE.MathUtils.degToRad(polDeg), d = fitDist() * distF;
      return new THREE.Vector3(d * Math.sin(pol) * Math.sin(az), H * 0.42 + d * Math.cos(pol), d * Math.sin(pol) * Math.cos(az));
    };
    if (cameraRef.current && cb.current.storyT == null) {
      camera.position.copy(cameraRef.current.pos);
      // 包络大幅变化（改 S/P/层数）时按比例缩放相机距离，避免画面被填满/缩成一点
      const prev = prevSpanRef.current;
      if (prev > 0 && (span / prev > 1.22 || span / prev < 0.82)) {
        const t = cameraRef.current.target;
        camera.position.sub(t).multiplyScalar(span / prev).add(new THREE.Vector3(0, H * 0.42, 0));
        cameraRef.current = { pos: camera.position.clone(), target: new THREE.Vector3(0, H * 0.42, 0) };
      }
    } else camera.position.copy(sph(-38, 56, 1.02));
    prevSpanRef.current = span;
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(cb.current.storyT == null && cameraRef.current ? cameraRef.current.target : new THREE.Vector3(0, H * 0.42, 0));
    controls.enableDamping = true; controls.autoRotate = autoRotate; controls.autoRotateSpeed = autoRotateSpeed;
    if (wiringMode) { controls.enableRotate = false; renderer.domElement.style.cursor = 'crosshair'; } // 接线手绘时不抢旋转
    controls.minPolarAngle = 0;            // 360°：可转到正上方
    controls.maxPolarAngle = Math.PI;      // 360°：可转到底部看底面
    controls.addEventListener('change', () => { cameraRef.current = { pos: camera.position.clone(), target: controls.target.clone() }; });
    // 视图预设（等轴/前/后/顶/底/左/右/适配）
    if (viewPreset && viewPreset.seq !== viewSeqRef.current) {
      viewSeqRef.current = viewPreset.seq;
      const dist = fitDist() * 1.04, cy = H * 0.42;
      const isoPos = sph(-38, 56, 1.02);
      const pos: Record<ViewPreset, [number, number, number]> = {
        iso: [isoPos.x, isoPos.y, isoPos.z], fit: [isoPos.x, isoPos.y, isoPos.z],
        front: [0, cy, dist], back: [0, cy, -dist], right: [dist, cy, 0], left: [-dist, cy, 0],
        top: [0.01, dist, 0.01], bottom: [0.01, -dist, 0.01],
      };
      camera.position.set(...pos[viewPreset.name]);
      controls.target.set(0, cy, 0);
      cameraRef.current = { pos: camera.position.clone(), target: controls.target.clone() };
    }
    // IBL 环境光（RoomEnvironment 程序化，无外部 HDR 素材）
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = show ? 0.55 : 0.22;
    if (show) { scene.background = gradientTexture('#4a5568', '#2a323e', '#171d26'); scene.fog = new THREE.Fog(0x141a22, span * 4.2, span * 9); }
    scene.add(new THREE.AmbientLight(0xffffff, show ? 0.25 : 0.8));
    const sun = new THREE.DirectionalLight(0xfff2e0, show ? 2.4 : 1.6);
    sun.position.set(span * 0.9, span * 1.5, span * 0.7);
    if (show) {
      sun.castShadow = true;
      const shadowSize = output.cells.length > 120 ? 1024 : 2048;
      sun.shadow.mapSize.set(shadowSize, shadowSize);
      sun.shadow.camera.left = -span; sun.shadow.camera.right = span;
      sun.shadow.camera.top = span; sun.shadow.camera.bottom = -span;
      sun.shadow.camera.far = span * 5; sun.shadow.bias = -0.0004; sun.shadow.radius = 4;
    }
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xbcd3ff, 0.55); fill.position.set(-span, span * 0.4, -span); scene.add(fill);
    const rim = new THREE.DirectionalLight(0x9fd8ff, show ? 0.9 : 0.3); rim.position.set(-span * 0.6, span * 0.8, span); scene.add(rim);
    const grid = new THREE.GridHelper(span * 2.6, 26, 0x3a4356, 0x232a38); grid.position.y = -18;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = show ? 0.32 : 0.9;
    scene.add(grid);
    if (show) {
      // 工作台参照：哑光台面 + 低清真反射（Reflector 512，>700 芯降级关反射）
      const bench = new THREE.Mesh(new RoundedBoxGeometry(span * 2.45, 26, span * 2.45, 2, 8),
        new THREE.MeshStandardMaterial({ map: benchTexture(512), roughness: 0.82, metalness: 0.08, bumpMap: noiseBumpTexture(256, 0.35), bumpScale: 0.6 }));
      bench.material.map!.repeat.set(3, 3);
      bench.position.y = -32; bench.receiveShadow = true; scene.add(bench);
      if (!heavy && output.cells.length <= 320) {
        const mirror = new Reflector(new THREE.CircleGeometry(span * 1.55, 48), {
          textureWidth: 256, textureHeight: 256, color: 0x505860,
        });
        mirror.rotation.x = -Math.PI / 2; mirror.position.y = -18.6; scene.add(mirror);
        const mute = new THREE.Mesh(new THREE.CircleGeometry(span * 1.55, 48),
          new THREE.MeshStandardMaterial({ color: 0x232a33, transparent: true, opacity: 0.78, roughness: 0.9 }));
        mute.rotation.x = -Math.PI / 2; mute.position.y = -18.4; mute.receiveShadow = true; scene.add(mute);
      }
      // 地面：阴影接收 + 径向辉光/接触暗影
      const ground = new THREE.Mesh(new THREE.CircleGeometry(span * 1.9, 48),
        new THREE.ShadowMaterial({ opacity: 0.38 }));
      ground.rotation.x = -Math.PI / 2; ground.position.y = -17.5; ground.receiveShadow = true; scene.add(ground);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(span * 3.4, span * 3.4),
        new THREE.MeshBasicMaterial({ map: radialTexture('rgba(90,140,190,.20)', 'rgba(90,140,190,0)'), transparent: true, depthWrite: false }));
      glow.rotation.x = -Math.PI / 2; glow.position.y = -18.5; scene.add(glow);
      const contact = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.45, D * 1.45),
        new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,.5)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
      contact.rotation.x = -Math.PI / 2; contact.position.y = -17; scene.add(contact);
    }
    if (showGravity && output.cells.length) {
      const gx = output.cells.reduce((a, c) => a + c.xMm, 0) / output.cells.length;
      const gz = output.cells.reduce((a, c) => a + c.zMm, 0) / output.cells.length;
      const gy = output.cells.reduce((a, c) => a + c.yMm, 0) / output.cells.length + 40;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(14, 18, 14),
        new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0x886600, roughness: 0.4 }));
      ball.position.set(gx, gy, gz); scene.add(ball);
      const lab = textSprite('重心', 0.7, '#ffd166'); lab.position.set(gx, gy + 44, gz); scene.add(lab);
    }
    // 剖切面（sectionPct<100 时从前向后推进）
    const clipPlane = sectionPct < 100
      ? new THREE.Plane(new THREE.Vector3(0, 0, -1), (sectionPct / 100) * (D + 80) - D / 2)
      : null;
    const clip = <T extends THREE.Material>(m: T): T => { if (clipPlane) m.clippingPlanes = [clipPlane]; return m; };

    const root = new THREE.Group(); scene.add(root);
    const groups: Record<string, THREE.Group> = {};
    for (const name of ['bottom', 'cells', 'bracketTop', 'busbar', 'bms', 'lid', 'shell', 'arrows', 'ref', 'ghost', 'labels', 'parts', 'leads', 'wrap', 'guides']) {
      groups[name] = new THREE.Group(); root.add(groups[name]);
    }
    groupsRef.current = groups;
    const cellD = input.cell.diameterMm ?? input.cell.widthMm ?? 32;
    const cellDep = input.cell.form === 'prismatic' ? (input.cell.depthMm ?? 50) : cellD;
    const cellH = input.cell.heightMm;
    const topY = (input.layers - 1) * (cellH + 14) + cellH;

    // 电芯（多层/多包，yMm 为层底面）
    const cellGeo = input.cell.form === 'cylindrical'
      ? new THREE.CylinderGeometry(cellD / 2, cellD / 2, cellH, show ? 28 : 20)
      : show ? new RoundedBoxGeometry(cellD, cellH, cellDep, 2, Math.min(5, cellDep * 0.14))
      : new THREE.BoxGeometry(cellD, cellH, cellDep);
    const texSize = heavy ? 256 : 512;
    const cellMat = show
      ? (input.cell.form === 'cylindrical'
        ? [clip(new THREE.MeshPhysicalMaterial({ map: cellSleeveTexture(input.cell, texSize), roughness: 0.42, metalness: 0.02, clearcoat: 0.55, clearcoatRoughness: 0.32, bumpMap: noiseBumpTexture(256, 0.18), bumpScale: 0.25 })),
           clip(new THREE.MeshStandardMaterial({ color: 0xd7dde3, roughness: 0.32, metalness: 0.85 })),
           clip(new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6, metalness: 0.4 }))]
        : clip(new THREE.MeshStandardMaterial({ map: brushedTexture(texSize), roughness: 0.9, roughnessMap: brushedRoughTexture(256), metalness: 0.82, bumpMap: noiseBumpTexture(256, 0.12), bumpScale: 0.15 })))
      : clip(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.25 }));
    const inst = new THREE.InstancedMesh(cellGeo, cellMat, Math.max(1, output.cells.length));
    if (show) { inst.castShadow = true; inst.receiveShadow = true; }
    const squareTerm = input.cell.terminalShape === 'square' || input.cell.form === 'prismatic';
    const capGeo = squareTerm
      ? new THREE.BoxGeometry(cellD * 0.42, 3, cellDep * 0.42)
      : new THREE.CylinderGeometry(cellD * 0.22, cellD * 0.22, 3, 14);
    const capInst = new THREE.InstancedMesh(capGeo,
      new THREE.MeshStandardMaterial(show ? { color: 0xe8edf2, roughness: 0.26, metalness: 0.92 } : { roughness: 0.3, metalness: 0.8 }),
      Math.max(1, output.cells.length));
    if (show) capInst.castShadow = true;
    // 质感档细节：圆柱绝缘垫圈 / 方壳双端子+泄压阀（InstancedMesh 复用，1000 颗不增 draw call 量级）
    const ringInst = show && input.cell.form === 'cylindrical'
      ? new THREE.InstancedMesh(new THREE.CylinderGeometry(cellD * 0.34, cellD * 0.34, 2.2, 18),
        new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 }), Math.max(1, output.cells.length)) : null;
    const termGeo = new RoundedBoxGeometry(Math.min(34, cellD * 0.2), 7, Math.min(26, cellDep * 0.42), 2, 2.5);
    const termPos = show && input.cell.form === 'prismatic'
      ? new THREE.InstancedMesh(termGeo, new THREE.MeshStandardMaterial({ color: 0xdfe5ea, roughness: 0.28, metalness: 0.92 }), Math.max(1, output.cells.length)) : null;
    const termNeg = termPos
      ? new THREE.InstancedMesh(termGeo, new THREE.MeshStandardMaterial({ color: 0xc47b4a, roughness: 0.3, metalness: 0.92 }), Math.max(1, output.cells.length)) : null;
    const m4 = new THREE.Matrix4(); const col = new THREE.Color();
    const selSet = new Set(selectedCells);
    output.cells.forEach((c, i) => {
      m4.makeTranslation(c.xMm, c.yMm + cellH / 2, c.zMm); inst.setMatrixAt(i, m4);
      const hl = ctrlCells.includes(c.index) || measureCells.includes(c.index) ? '#ff8c42'
        : selectedCell === c.index || selSet.has(c.index) ? '#ffd166' : null;
      if (show) {
        // 贴图自带品牌色，instance color 只做同串微差 + 高亮
        const tint = 0.9 + (c.seriesIndex % 5) * 0.035;
        inst.setColorAt(i, hl ? col.set(hl) : col.setRGB(tint, tint, Math.min(1, tint + 0.03)));
      } else inst.setColorAt(i, col.set(hl ?? SERIES_COLORS[c.seriesIndex % SERIES_COLORS.length]));
      if (show && input.cell.form === 'prismatic') {
        // capInst 复用为泄压阀（顶盖中央薄片）
        m4.makeTranslation(c.xMm, c.yMm + cellH + 1.2, c.zMm); capInst.setMatrixAt(i, m4);
        capInst.setColorAt(i, col.set('#9aa5b1'));
        const off = cellD * 0.3;
        m4.makeTranslation(c.xMm - off, c.yMm + cellH + 3.5, c.zMm); termPos!.setMatrixAt(i, m4);
        m4.makeTranslation(c.xMm + off, c.yMm + cellH + 3.5, c.zMm); termNeg!.setMatrixAt(i, m4);
      } else {
        m4.makeTranslation(c.xMm, c.yMm + cellH + (show ? 3.2 : 1.5), c.zMm); capInst.setMatrixAt(i, m4);
        capInst.setColorAt(i, col.set(show ? '#e8edf2' : c.polarity > 0 ? '#d9534f' : '#4a6fd9'));
        if (ringInst) {
          m4.makeTranslation(c.xMm, c.yMm + cellH + 1.1, c.zMm); ringInst.setMatrixAt(i, m4);
          ringInst.setColorAt(i, col.set(c.polarity > 0 ? '#d9534f' : '#33549e'));
        }
      }
    });
    inst.count = output.cells.length; capInst.count = output.cells.length;
    if (ringInst) ringInst.count = output.cells.length;
    if (termPos) termPos.count = output.cells.length;
    if (termNeg) termNeg.count = output.cells.length;
    groups.cells.visible = showCells;
    groups.cells.add(inst, capInst);
    if (ringInst) groups.cells.add(ringInst);
    if (termPos) groups.cells.add(termPos);
    if (termNeg) groups.cells.add(termNeg);
    // 编号牌（顶层，限 300 颗防卡）
    if (showNumbers && interactive && output.cells.length <= 240) {
      const topCells = output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1).slice(0, 240);
      const labelScale = Math.min(0.32, (cellD * 0.85) / 120);
      for (const c of topCells) {
        const sp = textSprite(numberStyle === 'c' ? `C${String(c.label ?? c.index + 1).padStart(3, '0')}` : String(c.label ?? c.index + 1), labelScale, '#e6ebf2');
        sp.position.set(c.xMm, c.yMm + cellH + 10, c.zMm);
        groups.labels.add(sp);
      }
    }
    // 支架底板/顶框 + 层间隔板
    groups.bracketTop.visible = showBracket; groups.bottom.visible = showBracket;
    if (input.bracket.enabled && showBracket) {
      const plateMat = clip(new THREE.MeshStandardMaterial({ color: show ? 0x333943 : 0x2b2f36, roughness: 0.9, metalness: 0.02 }));
      const bottom = new THREE.Mesh(new THREE.BoxGeometry(W - 6, input.bracket.heightMm, D - 6), plateMat);
      bottom.position.y = -input.bracket.heightMm / 2; groups.bottom.add(bottom);
      const t = 10, bh = input.bracket.heightMm;
      const mkEdge = (w: number, d: number, x: number, z: number, y: number) => {
        const e = new THREE.Mesh(new THREE.BoxGeometry(w, bh, d), plateMat); e.position.set(x, y, z); groups.bracketTop.add(e);
      };
      mkEdge(W - 6, t, 0, -(D - 6) / 2 + t / 2, topY - bh / 2); mkEdge(W - 6, t, 0, (D - 6) / 2 - t / 2, topY - bh / 2);
      mkEdge(t, D - 6, -(W - 6) / 2 + t / 2, 0, topY - bh / 2); mkEdge(t, D - 6, (W - 6) / 2 - t / 2, 0, topY - bh / 2);
      if (show) {
        // 支架上盖孔板（镂空贴图，孔位按列×行 repeat 对齐阵列）
        const cols = Math.max(1, output.metrics.cols ?? input.parallel);
        const rows = Math.max(1, output.metrics.rows ?? input.series);
        const holeTex = holePlateTexture('bracket', input.cell.form === 'prismatic');
        holeTex.repeat.set(cols, rows);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(
          cols * (cellD + input.cellGapMm), 3.5,
          rows * (input.arrangement === 'staggered' && input.cell.form === 'cylindrical'
            ? (cellD + input.cellGapMm) * 0.866 : cellDep + input.cellGapMm)),
          clip(new THREE.MeshStandardMaterial({ map: holeTex, alphaTest: 0.45, roughness: 0.88, metalness: 0.02, side: THREE.DoubleSide })));
        plate.position.y = topY - input.bracket.heightMm * 0.45;
        plate.castShadow = true; plate.receiveShadow = true;
        groups.bracketTop.add(plate);
      }
      for (let l = 1; l < input.layers; l++) {
        const sep = new THREE.Mesh(new THREE.BoxGeometry(W - 10, 3, D - 10),
          clip(new THREE.MeshStandardMaterial({ color: 0x8a6d3b, roughness: 0.7, transparent: true, opacity: 0.85 })));
        sep.position.y = l * (cellH + 14) - 7; groups.parts.add(sep);
      }
    }
    // 包覆三层（环氧/泡棉/外壳线框盒）
    if (input.wrap.enabled) {
      const layersDef: [number, number][] = [[input.wrap.epoxyMm, 0xd9a441], [input.wrap.foamMm, 0x9aa3ad], [input.wrap.shellMm, 0x5b7a99]];
      let acc = 0;
      for (const [th, color] of layersDef) {
        acc += th;
        const box = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(W - (input.marginMm + (input.wrap.epoxyMm + input.wrap.foamMm + input.wrap.shellMm) - acc) * 2 + 4, H, D - (input.marginMm + (input.wrap.epoxyMm + input.wrap.foamMm + input.wrap.shellMm) - acc) * 2 + 4)),
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }));
        box.position.y = H / 2 - 6; groups.wrap.add(box);
      }
      if (show) {
        // 环氧绝缘盖板（半透明琥珀 + 端子镂空）+ 泡棉边框
        const cols = Math.max(1, output.metrics.cols ?? input.parallel);
        const rows = Math.max(1, output.metrics.rows ?? input.series);
        const epTex = holePlateTexture('epoxy', input.cell.form === 'prismatic');
        epTex.repeat.set(cols, rows);
        const epoxy = new THREE.Mesh(new THREE.BoxGeometry(
          cols * (cellD + input.cellGapMm), 2.4,
          rows * (input.arrangement === 'staggered' && input.cell.form === 'cylindrical'
            ? (cellD + input.cellGapMm) * 0.866 : cellDep + input.cellGapMm)),
          clip(new THREE.MeshStandardMaterial({ map: epTex, transparent: true, opacity: 0.62, roughness: 0.42, metalness: 0.05, side: THREE.DoubleSide, depthWrite: false })));
        epoxy.position.y = topY + 9; groups.wrap.add(epoxy);
        const foamMat = clip(new THREE.MeshStandardMaterial({ color: 0x454c57, roughness: 0.96 }));
        const ft = 9;
        for (const [w, d, x, z] of [[W, ft, 0, -D / 2 + ft / 2], [W, ft, 0, D / 2 - ft / 2],
          [ft, D, -W / 2 + ft / 2, 0], [ft, D, W / 2 - ft / 2, 0]] as const) {
          const f = new THREE.Mesh(new THREE.BoxGeometry(w, Math.max(8, H * 0.5), d), foamMat);
          f.position.set(x, H * 0.28, z); groups.wrap.add(f);
        }
      }
    }

    // 汇流片：自动段 InstancedMesh 一次绘制（1000 芯不卡），手绘段真实条带+圆角弯折
    const meta = MATERIAL_META[input.busbar.material];
    const busbarMeshes: THREE.Object3D[] = [];
    const weldTex = show ? weldTexture(128) : undefined;
    const cellMap = new Map(output.cells.map((c) => [c.index, c]));
    const segDims = (segId: string) => {
      const ov = input.segmentOverrides[segId];
      const link = segId.startsWith('manual-') ? input.wiring.manualLinks[Number(segId.slice(7))] : undefined;
      return {
        w: ov?.widthMm ?? link?.widthMm ?? input.busbar.widthMm,
        t: ov?.thicknessMm ?? link?.thicknessMm ?? input.busbar.thicknessMm,
        color: ov?.material ? MATERIAL_META[ov.material].color : meta.color,
      };
    };
    if (showBusbar) {
      type StripXf = { pos: THREE.Vector3; rotY: number; rotZ: number; len: number; thick: number; wid: number; color: string; segId: string };
      const strips: StripXf[] = [];
      const manualMat = clip(new THREE.MeshStandardMaterial({
        color: '#e8a33c', roughness: show ? 0.3 : 0.38, metalness: 0.92, map: weldTex,
        emissive: 0x2a1a00,
      }));
      for (const seg of output.busbarSegments) {
        const a = cellMap.get(seg.fromCell), b = cellMap.get(seg.toCell);
        if (!a || !b) continue;
        const isMain = seg.kind === 'main-positive' || seg.kind === 'main-negative';
        if (isMain) {
          const t = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 16, 16),
            new THREE.MeshStandardMaterial({ color: seg.kind === 'main-positive' ? 0xd9534f : 0x4a6fd9, roughness: 0.35, metalness: 0.7 }));
          t.position.set(a.xMm, a.yMm + cellH + 12, a.zMm); t.userData.segmentId = seg.id;
          groups.busbar.add(t); busbarMeshes.push(t);
          const lab = textSprite(seg.kind === 'main-positive' ? '总+' : '总−', 0.7, seg.kind === 'main-positive' ? '#ff9a94' : '#9ab8ff');
          lab.position.set(a.xMm, a.yMm + cellH + 44, a.zMm); groups.labels.add(lab);
          continue;
        }
        const dims = segDims(seg.id);
        const manual = seg.id.startsWith('manual-');
        if (manual) {
          // 手绘铜排：真实宽度条带，端点吸附端子中心，拐点圆角盘，跨层斜拉插值高度
          const yA = a.yMm + cellH + 13, yB = b.yMm + cellH + 13; // 抬到环氧板之上，手绘条带不被盖住
          const pts = [{ x: a.xMm, y: yA, z: a.zMm },
            ...(seg.waypoints ?? []).map((wp, wi, arr) => ({
              x: wp.xMm, z: wp.zMm,
              y: wp.yMm != null ? wp.yMm + cellH + 13 : yA + (yB - yA) * (wi + 1) / (arr.length + 1),
            })),
            { x: b.xMm, y: yB, z: b.zMm }];
          const mat = selectedSegment === seg.id
            ? manualMat.clone() : manualMat;
          if (selectedSegment === seg.id) (mat as THREE.MeshStandardMaterial).emissive.set(0x883311);
          for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[i], p1 = pts[i + 1];
            const dx = p1.x - p0.x, dz = p1.z - p0.z, dy = p1.y - p0.y;
            const len = Math.max(8, Math.hypot(dx, dz));
            const strip = new THREE.Mesh(
              new THREE.BoxGeometry(len + dims.w * 0.5, Math.max(1.4, dims.t * 2), dims.w), mat);
            strip.position.set((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2);
            strip.rotation.order = 'YXZ';
            strip.rotation.y = -Math.atan2(dz, dx);
            strip.rotation.z = Math.atan2(dy, len);
            strip.userData.segmentId = seg.id;
            if (show) strip.receiveShadow = true;
            groups.busbar.add(strip); busbarMeshes.push(strip);
          }
          // 圆角弯折盘（拐点+两端，半径=条宽/2）
          for (const pt of pts) {
            const disc = new THREE.Mesh(
              new THREE.CylinderGeometry(dims.w / 2, dims.w / 2, Math.max(1.4, dims.t * 2), 20), mat);
            disc.position.set(pt.x, pt.y, pt.z);
            disc.userData.segmentId = seg.id;
            groups.busbar.add(disc); busbarMeshes.push(disc);
          }
          continue;
        }
        const dx = b.xMm - a.xMm, dz = b.zMm - a.zMm, dy = b.yMm - a.yMm;
        const len = Math.max(10, Math.hypot(dx, dz));
        const raised = seg.kind === 'series' && Math.abs(dz) > 1 ? 26 : 0;
        strips.push({
          pos: new THREE.Vector3((a.xMm + b.xMm) / 2, Math.max(a.yMm, b.yMm) + cellH + 4 + raised, (a.zMm + b.zMm) / 2),
          rotY: -Math.atan2(dz, dx), rotZ: Math.abs(dy) > 1 ? Math.atan2(dy, len) : 0,
          len: len + cellD * 0.55, thick: Math.max(1.2, dims.t * 2), wid: dims.w,
          color: selectedSegment === seg.id ? '#ffd166' : dims.color, segId: seg.id,
        });
        if (raised) for (const c of [a, b]) strips.push({
          pos: new THREE.Vector3(c.xMm, c.yMm + cellH + 4 + raised / 2, c.zMm),
          rotY: 0, rotZ: 0, len: dims.w * 0.7, thick: raised, wid: 2,
          color: dims.color, segId: seg.id,
        });
      }
      if (strips.length) {
        const instStrip = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1, 1, 1),
          clip(new THREE.MeshStandardMaterial({ roughness: show ? 0.28 : 0.38, metalness: 0.94, map: weldTex })),
          strips.length);
        const q = new THREE.Quaternion(); const e = new THREE.Euler(); const sc = new THREE.Vector3();
        strips.forEach((st, i) => {
          e.set(0, st.rotY, st.rotZ, 'YXZ'); q.setFromEuler(e);
          sc.set(st.len, st.thick, st.wid);
          m4.compose(st.pos, q, sc); instStrip.setMatrixAt(i, m4);
          instStrip.setColorAt(i, col.set(st.color));
        });
        instStrip.userData.segIds = strips.map((st) => st.segId);
        if (show) instStrip.receiveShadow = true;
        groups.busbar.add(instStrip); busbarMeshes.push(instStrip);
      }
      // 采样线汇到 BMS + 主回路红黑线缆
      const bmsPos = facePoint(input.bms?.face ?? 'back', input.bms?.uMm ?? 0, input.bms?.vMm ?? 0, input, H);
      const leadPts: THREE.Vector3[] = [];
      output.balanceLeads.forEach((lead) => {
        const c = cellMap.get(lead.cellIndex); if (!c) return;
        leadPts.push(new THREE.Vector3(c.xMm, c.yMm + cellH + 6, c.zMm), bmsPos.clone());
      });
      if (showLeads && show) {
        // 采样线束：彩色细线带垂度，先收拢到线束点再进 BMS
        const palette = [0xe05252, 0xe8b13c, 0x3ecf6e, 0x4a90d9, 0xb48fc1, 0x38bdf8, 0xf5f5f5, 0xff8c42];
        const bundle = bmsPos.clone(); bundle.y += 64;
        output.balanceLeads.forEach((lead, li) => {
          const c = cellMap.get(lead.cellIndex); if (!c) return;
          const from = new THREE.Vector3(c.xMm, c.yMm + cellH + 8, c.zMm);
          const sag = from.clone().lerp(bundle, 0.45); sag.y += 30 - Math.min(18, from.distanceTo(bundle) * 0.03);
          const curve = new THREE.CatmullRomCurve3([from, sag, bundle.clone(),
            bmsPos.clone().add(new THREE.Vector3(-40 + li * 6, 14, 0))]);
          const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 1.7, 6),
            new THREE.MeshStandardMaterial({ color: highlightCheck === 'wir-1' ? 0xff4444 : palette[li % palette.length], roughness: 0.62 }));
          groups.leads.add(tube);
        });
      } else if (showLeads) groups.leads.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(leadPts),
        new THREE.LineBasicMaterial({ color: highlightCheck === 'wir-1' ? 0xff4444 : 0xe8b13c, transparent: true, opacity: 0.5 })));
      for (const [segId, color] of [['main-positive', 0xd9534f], ['main-negative', 0x22262e]] as const) {
        const seg = output.busbarSegments.find((s) => s.id === segId);
        const c = seg ? cellMap.get(seg.fromCell) : undefined;
        if (!c) continue;
        const from = new THREE.Vector3(c.xMm, c.yMm + cellH + 18, c.zMm);
        const mid = from.clone().lerp(bmsPos, 0.5); mid.y += show ? 26 : 46; // 质感档带垂度
        const curve = new THREE.QuadraticBezierCurve3(from, mid, bmsPos.clone());
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, show ? 5.5 : 4.5, 10),
          new THREE.MeshStandardMaterial({ color, roughness: show ? 0.68 : 0.55 }));
        groups.leads.add(tube);
      }
    }

    // BMS（贴面位置可调）+ 环氧/云母垫 + 元器件 + 开孔轮廓
    {
      const bms = input.bms ?? { face: 'back' as Face, widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true };
      const pos = facePoint(bms.face, bms.uMm, bms.vMm, input, H);
      const pcb = new THREE.Mesh(show ? new RoundedBoxGeometry(bms.widthMm, bms.thicknessMm, bms.heightMm, 2, 3) : new THREE.BoxGeometry(bms.widthMm, bms.thicknessMm, bms.heightMm),
        clip(new THREE.MeshStandardMaterial(show
          ? { map: pcbTexture(heavy ? 256 : 512), roughness: 0.52, metalness: 0.08 }
          : { color: 0x1d6b3c, roughness: 0.6 })));
      if (show) { pcb.castShadow = true; pcb.receiveShadow = true; }
      orientToFace(pcb, bms.face); pcb.position.copy(pos); pcb.userData.bmsDrag = true; groups.bms.add(pcb); (window as unknown as { __bmsMesh?: THREE.Mesh }).__bmsMesh = pcb;
      if (bms.epoxyPad) {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(bms.widthMm + 8, 2.5, bms.heightMm + 8),
          new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.85 }));
        orientToFace(pad, bms.face);
        pad.position.copy(pos).add(faceNormal(bms.face).multiplyScalar(-(bms.thicknessMm / 2 + 2)));
        groups.bms.add(pad);
      }
      {
        const [uAxis, vAxis] = faceAxes(bms.face);
        const nAxis = faceNormal(bms.face);
        const at = (u: number, v: number, n: number) => pos.clone()
          .addScaledVector(uAxis, u).addScaledVector(vAxis, v).addScaledVector(nAxis, n);
        const chipMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.45 });
        for (let i = 0; i < 6; i++) {
          const chip = new THREE.Mesh(new THREE.BoxGeometry(16 + (i % 3) * 7, 6, 13), chipMat);
          orientToFace(chip, bms.face);
          chip.position.copy(at(-bms.widthMm / 2 + 22 + i * (bms.widthMm / 6),
            (i % 2 ? 1 : -1) * bms.heightMm / 5, bms.thicknessMm / 2 + 3));
          
          groups.bms.add(chip);
        }
        if (show) {
          // 采样排线座（白色）+ 电解电容 + MOS 散热片
          const conn = new THREE.Mesh(new THREE.BoxGeometry(bms.widthMm * 0.42, 8, 12),
            new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.5 }));
          orientToFace(conn, bms.face);
          conn.position.copy(at(0, bms.heightMm / 2 - 12, bms.thicknessMm / 2 + 4));
          groups.bms.add(conn);
          for (let i = 0; i < 3; i++) {
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 16, 14),
              new THREE.MeshStandardMaterial({ color: 0x24304a, roughness: 0.4, metalness: 0.3 }));
            cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nAxis);
            cap.position.copy(at(-bms.widthMm / 2 + 24 + i * 22, -bms.heightMm / 2 + 18, bms.thicknessMm / 2 + 8));
            groups.bms.add(cap);
          }
          const sink = new THREE.Mesh(new THREE.BoxGeometry(bms.widthMm * 0.5, 5, 20),
            new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 0.35, metalness: 0.85 }));
          orientToFace(sink, bms.face);
          sink.position.copy(at(bms.widthMm * 0.16, -bms.heightMm / 2 + 16, bms.thicknessMm / 2 + 3));
          groups.bms.add(sink);
        }
      }
    }
    // 组件（选中高亮+可拖）与开孔（轮廓线+选中顶点）
    const compMeshes = new Map<string, THREE.Object3D>();
    const cutLoops = new Map<string, THREE.Object3D>();
    const pickMeshes: THREE.Mesh[] = [];
    const bmsPick = (window as unknown as { __bmsMesh?: THREE.Mesh }).__bmsMesh;
    if (bmsPick) pickMeshes.push(bmsPick);
    const faceBasis = (face: Face) => {
      const n = faceNormal(face);
      const u = face === 'front' ? new THREE.Vector3(1, 0, 0) : face === 'back' ? new THREE.Vector3(-1, 0, 0)
        : face === 'right' ? new THREE.Vector3(0, 0, -1) : face === 'left' ? new THREE.Vector3(0, 0, 1)
        : new THREE.Vector3(1, 0, 0);
      const v = new THREE.Vector3().crossVectors(n, u);
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, v, n));
    };
    for (const comp of input.components) {
      const pos = facePoint(comp.face, comp.uMm, comp.vMm, input, H);
      const rot90 = Math.round((comp.rotationDeg ?? 0) / 90) % 2 !== 0;
      const w = rot90 ? comp.heightMm : comp.widthMm, h = rot90 ? comp.widthMm : comp.heightMm;
      const dep = comp.depthMm;
      const sel = selectedComponent === comp.id;
      const grp = new THREE.Group();
      grp.position.copy(pos); grp.quaternion.copy(faceBasis(comp.face));
      const M = {
        dark: clip(new THREE.MeshStandardMaterial({ color: sel ? 0x2f6fb3 : 0x232a34, roughness: 0.55, metalness: 0.25, emissive: sel ? 0x1c4d7a : 0x000000 })),
        black: clip(new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.6, metalness: 0.15 })),
        metal: clip(new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 0.32, metalness: 0.88 })),
        orange: clip(new THREE.MeshStandardMaterial({ color: 0xe86a17, roughness: 0.5, metalness: 0.1 })),
        red: clip(new THREE.MeshStandardMaterial({ color: 0xc62f2f, roughness: 0.42, metalness: 0.1 })),
        yellow: clip(new THREE.MeshStandardMaterial({ color: 0xf5b83d, roughness: 0.5 })),
        rubber: clip(new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.92 })),
      };
      const box = (bw: number, bh: number, bd: number, mat: THREE.Material, x = 0, y = 0, z = 0, round = 0) => {
        const mesh = new THREE.Mesh(round > 0 ? new RoundedBoxGeometry(bw, bh, bd, 2, round) : new THREE.BoxGeometry(bw, bh, bd), mat);
        mesh.position.set(x, y, z); if (show) mesh.castShadow = true;
        grp.add(mesh); return mesh;
      };
      const cylZ = (r: number, len: number, mat: THREE.Material, x = 0, y = 0, z = 0, segN = 24) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, segN), mat);
        mesh.rotation.x = Math.PI / 2; mesh.position.set(x, y, z);
        if (show) mesh.castShadow = true;
        grp.add(mesh); return mesh;
      };
      let body: THREE.Mesh;
      switch (comp.kind) {
        case 'display': case 'voltmeter': {
          body = box(w, h, dep, M.black, 0, 0, 0, 3);
          const scr = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.84, h * 0.74),
            new THREE.MeshStandardMaterial({ map: meterTexture(comp.kind), emissive: 0xffffff, emissiveMap: meterTexture(comp.kind), emissiveIntensity: 0.55, roughness: 0.25 }));
          scr.position.z = dep / 2 + 0.6; grp.add(scr);
          for (let i = 0; i < 3; i++) cylZ(2.6, 2.4, M.metal, -w * 0.22 + i * w * 0.22, -h / 2 + 5, dep / 2 + 1, 12);
          break;
        }
        case 'socket': { // 圆形接口：法兰+螺纹环+插孔针
          body = cylZ(w / 2, dep * 0.55, M.dark, 0, 0, -dep * 0.2, 32);
          cylZ(w * 0.4, dep * 0.5, M.metal, 0, 0, dep * 0.22, 32);
          cylZ(w * 0.3, 2, M.black, 0, 0, dep * 0.48, 28);
          for (const [px, py] of [[-0.13, 0.1], [0.13, 0.1], [0, -0.15]] as const)
            cylZ(2.2, 5, M.metal, w * px, h * py, dep * 0.5, 10);
          for (let i = 0; i < 4; i++) {
            const ang = i * Math.PI / 2 + Math.PI / 4;
            cylZ(2.4, 3, M.metal, Math.cos(ang) * w * 0.42, Math.sin(ang) * h * 0.42, dep * 0.1, 10);
          }
          break;
        }
        case 'connector': { // 高压接插件：橙色壳体+锁扣+线缆尾套
          body = box(w, h, dep, M.orange, 0, 0, 0, 4);
          box(w * 0.72, h * 0.6, 6, M.black, 0, 0, dep / 2 + 2, 2);
          box(w * 0.4, 7, dep * 0.7, M.dark, 0, h / 2 + 2, 0, 2);
          cylZ(Math.min(w, h) * 0.2, 14, M.rubber, 0, 0, -dep / 2 - 5, 18);
          break;
        }
        case 'nameplate': {
          body = box(w, h, Math.max(2, dep), M.metal, 0, 0, 0, 1.5);
          const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.96, h * 0.92),
            new THREE.MeshStandardMaterial({ map: nameplateTexture(comp.label), roughness: 0.38, metalness: 0.55 }));
          face.position.z = Math.max(2, dep) / 2 + 0.5; grp.add(face);
          for (const sx of [-1, 1]) for (const sy of [-1, 1])
            cylZ(2, 2.4, M.dark, sx * (w / 2 - 6), sy * (h / 2 - 6), Math.max(2, dep) / 2 + 0.8, 10);
          break;
        }
        case 'handle-slot': { // 提手槽：凹槽框+横杆
          body = box(w, h, dep * 0.6, M.black, 0, 0, -dep * 0.15, 5);
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, w * 0.78, 14), M.rubber);
          bar.rotation.z = Math.PI / 2; bar.position.z = dep * 0.28; grp.add(bar);
          for (const sx of [-1, 1]) box(9, h * 0.7, dep * 0.55, M.dark, sx * w * 0.42, 0, dep * 0.1, 2);
          break;
        }
        case 'vent': { // 泄压阀：圆盖+格栅
          body = cylZ(w / 2, dep * 0.6, M.dark, 0, 0, 0, 32);
          for (let i = -2; i <= 2; i++) box(w * 0.72, 3.2, 3, M.black, 0, i * h * 0.15, dep * 0.32);
          cylZ(4, 4, M.metal, 0, 0, dep * 0.36, 12);
          break;
        }
        case 'breaker': {
          body = box(w, h, dep, M.dark, 0, 0, 0, 3);
          const lever = box(w * 0.24, h * 0.42, 10, M.red, 0, h * 0.08, dep / 2 + 4, 2);
          lever.rotation.x = -0.28;
          box(w * 0.6, h * 0.16, 2, M.yellow, 0, -h * 0.34, dep / 2 + 1);
          break;
        }
        case 'estop': {
          body = box(w, h, dep * 0.5, M.yellow, 0, 0, -dep * 0.2, 3);
          cylZ(w * 0.3, dep * 0.4, M.black, 0, 0, dep * 0.15, 24);
          const mush = new THREE.Mesh(new THREE.SphereGeometry(w * 0.34, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.red);
          mush.rotation.x = Math.PI / 2; mush.position.z = dep * 0.3; grp.add(mush);
          break;
        }
        case 'fuse': {
          body = box(w, h, dep, M.dark, 0, 0, 0, 3);
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.26, h * 0.26, w * 0.62, 16),
            new THREE.MeshStandardMaterial({ color: 0xdfe9f2, transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0.1 }));
          tube.rotation.z = Math.PI / 2; tube.position.z = dep / 2 + 3; grp.add(tube);
          for (const sx of [-1, 1]) {
            const capEnd = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.3, h * 0.3, 8, 16), M.metal);
            capEnd.rotation.z = Math.PI / 2; capEnd.position.set(sx * w * 0.36, 0, dep / 2 + 3); grp.add(capEnd);
          }
          break;
        }
        default: {
          body = box(w, h, dep, M.dark, 0, 0, 0, 3);
          box(w * 0.8, h * 0.62, 3, M.black, 0, 0, dep / 2 + 1, 2);
        }
      }
      body.userData.componentId = comp.id;
      groups.parts.add(grp); compMeshes.set(comp.id, grp); pickMeshes.push(body);
      const sp = textSprite(comp.label, 0.55, sel ? '#ffd166' : '#cfe3ff');
      sp.position.copy(pos).add(new THREE.Vector3(0, h / 2 + 22, 0)); groups.labels.add(sp);
    }
    for (const cut of input.cutouts) {
      const pos = facePoint(cut.face, cut.uMm, cut.vMm, input, H);
      const sel = selectedCutout === cut.id;
      const pts: THREE.Vector3[] = [];
      if (cut.points?.length) {
        for (const pt of cut.points) pts.push(new THREE.Vector3(pt.xMm, 0, pt.zMm));
        pts.push(pts[0].clone());
      } else if (cut.shape === 'circle') {
        for (let i = 0; i <= 36; i++) pts.push(new THREE.Vector3(Math.cos(i / 36 * Math.PI * 2) * cut.widthMm / 2, 0, Math.sin(i / 36 * Math.PI * 2) * cut.heightMm / 2));
      } else if (cut.shape === 'polygon') {
        for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3(Math.cos(i * Math.PI / 3) * cut.widthMm / 2, 0, Math.sin(i * Math.PI / 3) * cut.heightMm / 2));
      } else {
        const w = cut.widthMm / 2, h = cut.heightMm / 2;
        pts.push(new THREE.Vector3(-w, 0, -h), new THREE.Vector3(w, 0, -h), new THREE.Vector3(w, 0, h), new THREE.Vector3(-w, 0, h), new THREE.Vector3(-w, 0, -h));
      }
      const loop = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: sel ? 0xffd166 : 0x4a90d9 }));
      orientToFace(loop as unknown as THREE.Mesh, cut.face);
      loop.position.copy(pos).add(faceNormal(cut.face).multiplyScalar(3));
      loop.userData.cutoutId = cut.id;
      loop.visible = showCutouts; groups.parts.add(loop); cutLoops.set(cut.id, loop);
      if (show) { // 开孔真实凹陷：深色内腔面 + 内壁边框（非线框示意）
        const shape = new THREE.Shape();
        if (cut.shape === 'circle') shape.absarc(0, 0, cut.widthMm / 2, 0, Math.PI * 2);
        else if (cut.points?.length) { cut.points.forEach((pt, i) => i ? shape.lineTo(pt.xMm, pt.zMm) : shape.moveTo(pt.xMm, pt.zMm)); shape.closePath(); }
        else { const w = cut.widthMm / 2, h = cut.heightMm / 2; shape.moveTo(-w, -h); shape.lineTo(w, -h); shape.lineTo(w, h); shape.lineTo(-w, h); shape.closePath(); }
        const cavity = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24),
          new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 0.95, metalness: 0.05 }));
        orientToFace(cavity, cut.face);
        cavity.position.copy(pos).add(faceNormal(cut.face).multiplyScalar(1.2));
        cavity.visible = showCutouts; groups.parts.add(cavity);
        const rim2 = new THREE.Line(loop.geometry, new THREE.LineBasicMaterial({ color: 0x39424f }));
        orientToFace(rim2 as unknown as THREE.Mesh, cut.face);
        rim2.position.copy(pos).add(faceNormal(cut.face).multiplyScalar(2.2));
        rim2.visible = showCutouts; groups.parts.add(rim2);
      }
      // 开孔拾取代理（不可见盒，板面拖动入口）
      const proxy = new THREE.Mesh(new THREE.BoxGeometry(Math.max(30, cut.widthMm), 26, Math.max(30, cut.heightMm)),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
      orientToFace(proxy, cut.face);
      proxy.position.copy(loop.position); proxy.userData.cutoutId = cut.id;
      groups.parts.add(proxy); pickMeshes.push(proxy);
      if (sel) {
        const sp = textSprite(`开孔 ${cut.shape === 'polygon' ? '多边形' : cut.shape} ${Math.round(cut.widthMm)}×${Math.round(cut.heightMm)}`, 0.6, '#ffd166');
        sp.position.copy(pos).add(new THREE.Vector3(0, cut.heightMm / 2 + 24, 0)); groups.labels.add(sp);
      }
    }

    (window as unknown as { __openpackScene?: () => unknown }).__openpackScene = () => ({
      renderMode, storyT: cb.current.storyT ?? null,
      shellOpacity: shellMatRef.current?.opacity ?? null,
      lidOpacity: lidMatRef.current?.opacity ?? null,
      components: [...compMeshes.entries()].map(([id, o]) => ({ id, x: o.position.x, y: o.position.y, z: o.position.z })),
      cutouts: input.cutouts.map((c) => ({ id: c.id, face: c.face, uMm: c.uMm, vMm: c.vMm, sourceId: c.sourceId ?? null })),
    });
    // 箱体约束盒 + 箱盖 + 泄压孔 + L/T 扩展仓 + LOGO
    const enc = input.enclosure;
    const shellMat = clip(new THREE.MeshStandardMaterial({
      color: highlightCheck === 'str-1' ? '#e05252' : shellColor, transparent: true,
      opacity: highlightCheck === 'str-1' ? 0.34 : enclosureOpacity,
      roughness: show ? 0.62 : 0.25, metalness: show ? 0.18 : 0.4,
      map: show ? powderTexture(256) : undefined, bumpMap: show ? noiseBumpTexture(256, 0.55) : undefined, bumpScale: 0.9,
      side: THREE.DoubleSide, depthWrite: enclosureOpacity > 0.9,
    }));
    if (show) shellMat.map!.repeat.set(6, 3);
    shellMatRef.current = shellMat;
    const shell = new THREE.Mesh(show
      ? new RoundedBoxGeometry(enc.innerWidthMm, enc.innerHeightMm, enc.innerDepthMm, 3, Math.min(12, enc.innerHeightMm * 0.06))
      : new THREE.BoxGeometry(enc.innerWidthMm, enc.innerHeightMm, enc.innerDepthMm), shellMat);
    if (show) shell.receiveShadow = true;
    shell.position.y = enc.innerHeightMm / 2 - 8; shell.visible = showEnclosure; shell.name = 'shellMesh'; groups.shell.add(shell);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(shell.geometry),
      new THREE.LineBasicMaterial({ color: 0x8fa3bf, transparent: true, opacity: 0.75 }));
    edges.name = 'shellEdges'; edges.position.copy(shell.position); edges.visible = showEnclosure; groups.shell.add(edges);
    if (enc.shape !== 'rect' && (enc.extensionWidthMm ?? 0) > 0) {
      const ew = enc.extensionWidthMm, ed = enc.extensionDepthMm || enc.innerDepthMm * 0.55;
      const ext = new THREE.Mesh(new THREE.BoxGeometry(ew, enc.innerHeightMm, ed), shellMat);
      ext.position.set(enc.innerWidthMm / 2 + ew / 2, enc.innerHeightMm / 2 - 8,
        enc.shape === 'l-shape' ? -enc.innerDepthMm / 2 + ed / 2 : 0);
      ext.visible = showEnclosure; groups.shell.add(ext);
      const extEdges = new THREE.LineSegments(new THREE.EdgesGeometry(ext.geometry),
        new THREE.LineBasicMaterial({ color: 0x8fa3bf, transparent: true, opacity: 0.75 }));
      extEdges.position.copy(ext.position); extEdges.visible = showEnclosure; groups.shell.add(extEdges);
    }
    const lidAsm = new THREE.Group();
    lidAsm.position.y = lidClosed ? 0 : 130;
    lidAsm.visible = showEnclosure;
    groups.lid.add(lidAsm);
    const lidMat = clip(new THREE.MeshStandardMaterial({
      color: shellColor, transparent: true, opacity: lidOpacity ?? (show ? (interactive ? 0.2 : 0.98) : 0.55),
      depthWrite: (lidOpacity ?? 0) > 0.9,
      roughness: show ? 0.58 : 0.4, metalness: show ? 0.2 : 0.5,
      map: show ? powderTexture(256) : undefined, bumpMap: show ? noiseBumpTexture(256, 0.55) : undefined, bumpScale: 0.9,
    }));
    lidMatRef.current = lidMat;
    const lid = new THREE.Mesh(show
      ? new RoundedBoxGeometry(enc.innerWidthMm + 14, 12, enc.innerDepthMm + 14, 3, 7)
      : new THREE.BoxGeometry(enc.innerWidthMm + 8, 10, enc.innerDepthMm + 8), lidMat);
    if (show) { lid.castShadow = true; lid.receiveShadow = true; lidMat.map!.repeat.set(6, 6); }
    lid.position.y = enc.innerHeightMm + 4; lid.name = 'lidMesh'; lidAsm.add(lid);
    if (show) {
      const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2e343d, roughness: 0.5, metalness: 0.55 });
      const screwMat = new THREE.MeshStandardMaterial({ color: 0xc9d1da, roughness: 0.3, metalness: 0.9 });
      const LW = enc.innerWidthMm + 14, LD = enc.innerDepthMm + 14, lidY = enc.innerHeightMm + 4;
      // 翻边裙（折弯边）+ 密封条
      for (const [w, d, x, z] of [[LW, 5, 0, -LD / 2 + 2.5], [LW, 5, 0, LD / 2 - 2.5],
        [5, LD, -LW / 2 + 2.5, 0], [5, LD, LW / 2 - 2.5, 0]] as const) {
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(w, 26, d), lidMat);
        skirt.position.set(x, lidY - 16, z); skirt.castShadow = true; lidAsm.add(skirt);
        const seal = new THREE.Mesh(new THREE.BoxGeometry(w === LW ? LW - 10 : 7, 5, d === LD ? LD - 10 : 7),
          new THREE.MeshStandardMaterial({ color: 0x171b21, roughness: 0.95 }));
        seal.position.set(x * 0.985, lidY - 30, z * 0.985); lidAsm.add(seal);
      }
      // 盖板螺丝（沿边均布，十字槽用深色小盒示意）
      const screwPts: [number, number][] = [];
      const nx = Math.max(2, Math.round(LW / 150)), nz = Math.max(2, Math.round(LD / 150));
      for (let i = 0; i <= nx; i++) { screwPts.push([-LW / 2 + 22 + (LW - 44) * i / nx, -LD / 2 + 20]); screwPts.push([-LW / 2 + 22 + (LW - 44) * i / nx, LD / 2 - 20]); }
      for (let i = 1; i < nz; i++) { screwPts.push([-LW / 2 + 20, -LD / 2 + 22 + (LD - 44) * i / nz]); screwPts.push([LW / 2 - 20, -LD / 2 + 22 + (LD - 44) * i / nz]); }
      const screwInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(5.5, 5.5, 4.5, 14), screwMat, screwPts.length);
      screwPts.forEach(([x, z], i) => { m4.makeTranslation(x, lidY + 7, z); screwInst.setMatrixAt(i, m4); });
      lidAsm.add(screwInst);
      // 提手：双支座 + 弯管握把
      const handleSpan = Math.min(230, LW * 0.42);
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new RoundedBoxGeometry(22, 20, 30, 2, 4), darkMetal);
        post.position.set(sx * handleSpan / 2, lidY + 15, 0); post.castShadow = true; lidAsm.add(post);
      }
      const gripCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-handleSpan / 2, lidY + 22, 0),
        new THREE.Vector3(-handleSpan / 2 + 14, lidY + 52, 0),
        new THREE.Vector3(0, lidY + 58, 0),
        new THREE.Vector3(handleSpan / 2 - 14, lidY + 52, 0),
        new THREE.Vector3(handleSpan / 2, lidY + 22, 0),
      ]);
      const grip = new THREE.Mesh(new THREE.TubeGeometry(gripCurve, 28, 8, 12),
        new THREE.MeshStandardMaterial({ color: 0x22272f, roughness: 0.72, metalness: 0.2 }));
      grip.castShadow = true; lidAsm.add(grip);
      // 箱体包角 + 脚垫
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const corner = new THREE.Mesh(new RoundedBoxGeometry(18, enc.innerHeightMm * 0.96, 18, 2, 6), darkMetal);
        corner.position.set(sx * (enc.innerWidthMm / 2 - 4), enc.innerHeightMm / 2 - 8, sz * (enc.innerDepthMm / 2 - 4));
        corner.visible = showEnclosure; groups.shell.add(corner);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(17, 20, 12, 16),
          new THREE.MeshStandardMaterial({ color: 0x171b21, roughness: 0.95 }));
        foot.position.set(sx * (enc.innerWidthMm / 2 - 42), -20, sz * (enc.innerDepthMm / 2 - 42));
        foot.visible = showEnclosure; groups.shell.add(foot);
      }
    }
    if (input.lidVent?.enabled) {
      const vent = input.lidVent.shape === 'circle'
        ? new THREE.Mesh(new THREE.CylinderGeometry(input.lidVent.sizeMm / 2, input.lidVent.sizeMm / 2, 14, 24),
          new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.6 }))
        : new THREE.Mesh(new THREE.BoxGeometry(input.lidVent.sizeMm, 14, input.lidVent.sizeMm),
          new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.6 }));
      vent.position.y = enc.innerHeightMm + 4; lidAsm.add(vent);
    }
    const logoMat = new THREE.MeshBasicMaterial({ transparent: true });
    logoMatRef.current = logoMat;
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(260, W * 0.6), 64), logoMat);
    logo.position.set(0, H * 0.45, enc.innerDepthMm / 2 + 2); groups.shell.add(logo);

    // 尺寸标注：三向尺寸线 + 文字牌
    if (showLabels && interactive) {
      const dimMat = new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85 });
      const dim = (a: THREE.Vector3, b: THREE.Vector3, text: string) => {
        groups.labels.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), dimMat));
        const sp = textSprite(text, 0.85);
        sp.position.copy(a.clone().lerp(b, 0.5)).add(new THREE.Vector3(0, 20, 0));
        groups.labels.add(sp);
      };
      const y0 = -26;
      dim(new THREE.Vector3(-enc.innerWidthMm / 2, y0, enc.innerDepthMm / 2 + 34), new THREE.Vector3(enc.innerWidthMm / 2, y0, enc.innerDepthMm / 2 + 34), `内宽 W ${Math.round(enc.innerWidthMm)}`);
      dim(new THREE.Vector3(enc.innerWidthMm / 2 + 44, y0, -enc.innerDepthMm / 2), new THREE.Vector3(enc.innerWidthMm / 2 + 44, y0, enc.innerDepthMm / 2), `内深 D ${Math.round(enc.innerDepthMm)}`);
      dim(new THREE.Vector3(enc.innerWidthMm / 2 + 44, 0, enc.innerDepthMm / 2 + 34), new THREE.Vector3(enc.innerWidthMm / 2 + 44, enc.innerHeightMm, enc.innerDepthMm / 2 + 34), `内高 H ${Math.round(enc.innerHeightMm)}`);
    }
    // 测量连线
    if (measureCells.length === 2) {
      const a = cellMap.get(measureCells[0]), b = cellMap.get(measureCells[1]);
      if (a && b) {
        const pa = new THREE.Vector3(a.xMm, a.yMm + cellH / 2, a.zMm), pb = new THREE.Vector3(b.xMm, b.yMm + cellH / 2, b.zMm);
        groups.labels.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([pa, pb]),
          new THREE.LineBasicMaterial({ color: 0xff8c42 })));
        const dist = pa.distanceTo(pb);
        const sp = textSprite(`中心距 ${dist.toFixed(1)}mm`, 0.9, '#ffb27a');
        sp.position.copy(pa.clone().lerp(pb, 0.5)).add(new THREE.Vector3(0, 34, 0));
        groups.labels.add(sp);
      }
    }

    // 参考件叠加（缩放可调）
    if (refInfo?.geometry && refVisible) {
      const g = refInfo.geometry;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
      if (g.index) geo.setIndex(new THREE.BufferAttribute(g.index, 1));
      geo.computeVertexNormals();
      const refMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.28, roughness: 0.5, metalness: 0.1,
        side: THREE.DoubleSide, depthWrite: false,
      }));
      const holder = new THREE.Group();
      if (refInfo.kind !== 'GLB' && refInfo.kind !== 'GLTF') refMesh.rotation.x = -Math.PI / 2;
      holder.add(refMesh); holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(holder);
      const c = box.getCenter(new THREE.Vector3());
      holder.position.set(-c.x * refScale + refOffset.x, -box.min.y * refScale + refOffset.y, -c.z * refScale + refOffset.z);
      holder.scale.set(refScale * (refFlip.x ? -1 : 1), refScale * (refFlip.y ? -1 : 1), refScale * (refFlip.z ? -1 : 1));
      if (refRotate90) holder.rotation.y = Math.PI / 2;
      groups.ref.add(holder);
    }

    // WASM 实体 CAD 网格（Manifold CSG）：就绪时替换盒子模型，失败/生成中保留盒子不白屏
    if (cadReady) {
      const cadGroup = new THREE.Group(); cadGroup.name = 'cadGroup';
      const cadMats: Record<string, THREE.MeshStandardMaterial> = {
        enclosure: (() => { const m = shellMat.clone(); m.side = THREE.FrontSide; clip(m); return m; })(),
        lid: (() => { const m = lidMat.clone(); m.side = THREE.FrontSide; clip(m); return m; })(),
        'bracket-top': clip(new THREE.MeshStandardMaterial({ color: 0x2e333b, roughness: 0.82, metalness: 0.05, bumpMap: show ? noiseBumpTexture(256, 0.3) : undefined, bumpScale: 0.4 })),
        'bracket-bottom': clip(new THREE.MeshStandardMaterial({ color: 0x2e333b, roughness: 0.82, metalness: 0.05 })),
        busbar: clip(new THREE.MeshStandardMaterial({ color: meta.color, roughness: show ? 0.26 : 0.36, metalness: 0.95, map: show ? weldTexture(128) : undefined })),
      };
      for (const m of cad.meshes) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(m.index, 1));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, cadMats[m.id] ?? cadMats.enclosure);
        mesh.name = 'cad-' + m.id;
        if (show) { mesh.castShadow = m.id !== 'bracket-top' && m.id !== 'bracket-bottom'; mesh.receiveShadow = true; }
        if (m.id === 'lid') { mesh.position.y = lidClosed ? 0 : 130; mesh.visible = showEnclosure; }
        if (m.id === 'enclosure') mesh.visible = showEnclosure;
        if (m.id === 'busbar') { // 显示放大厚度（STEP/STL 保持真实厚度）
          const yBase = (input.layers - 1) * (cellH + 14) + cellH + 4;
          mesh.scale.y = 2.2; mesh.position.y = -yBase * 1.2;
        }
        cadGroup.add(mesh);
      }
      root.add(cadGroup);
      // 隐藏被替换的盒子模型（保留提手/螺丝/包角/脚垫等细节件）
      const shellMesh = groups.shell.getObjectByName('shellMesh'); if (shellMesh) shellMesh.visible = false;
      const shellEdges = groups.shell.getObjectByName('shellEdges'); if (shellEdges) shellEdges.visible = false;
      groups.lid.traverse((o) => { if (o.name === 'lidMesh') o.visible = false; });
      groups.bottom.visible = false; groups.bracketTop.visible = false;
      groups.busbar.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.segmentId && !String(o.userData.segmentId).startsWith('main')) o.visible = false; });
    }
    // Pin-to-Edit 锚定批注：球标 + 引线 + 文字牌，锚点随场景重建保持
    for (const pin of props.pins ?? []) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(7, 18, 14),
        new THREE.MeshStandardMaterial({ color: 0x6f49ca, emissive: 0x2a1660, roughness: 0.35 }));
      ball.position.set(pin.x, pin.y, pin.z); ball.name = 'pin-' + pin.id;
      const tip = new THREE.Vector3(pin.x + pin.nx * 64, pin.y + pin.ny * 64 + 26, pin.z + pin.nz * 64);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([ball.position.clone(), tip]),
        new THREE.LineBasicMaterial({ color: 0x6f49ca }));
      const sp = textSprite(pin.text || '批注', 0.72, '#cbb8ff'); sp.position.copy(tip).add(new THREE.Vector3(0, 18, 0));
      groups.labels.add(ball, line, sp);
    }
    // 手柄：拖箭头（绿±X/蓝±Z/红+Y）+ 琥珀角点 + 箱体拖面（绿）
    // 每个手柄带不可见大命中代理（约 3-6 倍视觉尺寸），射线只测代理，
    // 且优先于电芯/箱体（点选逻辑在 pointerup，拖拽在 capture 阶段拦截）。
    const handleMeshes: THREE.Mesh[] = [];
    const proxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    type HandleMeta = {
      kind: 'arrow' | 'corner' | 'face' | 'comp-axis' | 'cut-vertex' | 'layer' | 'cell-move';
      axis?: 'x' | 'z' | 'y'; sign?: number;
      sx?: number; sz?: number; dim?: 'width' | 'depth' | 'height';
      compId?: string; cutoutId?: string; vertexIndex?: number; layer?: number; cellIndex?: number;
      dirWorld: THREE.Vector3; origin: THREE.Vector3; grp: THREE.Object3D;
      mats: THREE.MeshStandardMaterial[]; baseEmissive: number;
    };
    const addProxy = (geo: THREE.BufferGeometry, meta: HandleMeta, parent: THREE.Object3D, pos?: THREE.Vector3) => {
      const proxy = new THREE.Mesh(geo, proxyMat);
      if (pos) proxy.position.copy(pos);
      proxy.userData.handle = meta;
      parent.add(proxy); handleMeshes.push(proxy);
      return proxy;
    };
    const arrow = (dir: THREE.Vector3, origin: THREE.Vector3, color: number, axis: 'x' | 'z' | 'y', sign: number) => {
      const grp = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.3 });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 62, 10), mat); shaft.position.y = 31;
      const head = new THREE.Mesh(new THREE.ConeGeometry(15, 34, 14), mat); head.position.y = 78;
      grp.add(shaft, head); grp.position.copy(origin);
      grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      const meta: HandleMeta = { kind: 'arrow', axis, sign, dirWorld: dir.clone().normalize(), origin: origin.clone(), grp, mats: [mat], baseEmissive: 0.3 };
      addProxy(new THREE.CylinderGeometry(30, 30, 130, 8), meta, grp, new THREE.Vector3(0, 48, 0));
      addProxy(new THREE.SphereGeometry(34, 10, 8), meta, grp, new THREE.Vector3(0, 82, 0));
      groups.arrows.add(grp);
    };
    if (interactive && !wiringMode && !measureMode) {
      arrow(new THREE.Vector3(1, 0, 0), new THREE.Vector3(W / 2 + 8, cellH / 2, 0), 0x3ecf6e, 'x', 1);
      arrow(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-W / 2 - 8, cellH / 2, 0), 0x3ecf6e, 'x', -1);
      arrow(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, cellH / 2, D / 2 + 8), 0x4a90d9, 'z', 1);
      arrow(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, cellH / 2, -D / 2 - 8), 0x4a90d9, 'z', -1);
      arrow(new THREE.Vector3(0, 1, 0), new THREE.Vector3(W / 2 + 8, topY + 8, D / 2 + 8), 0xe05252, 'y', 1);
      // 角点手柄（包顶四角琥珀方块）
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        const mat = new THREE.MeshStandardMaterial({ color: 0xf5b83d, roughness: 0.35, emissive: 0xf5b83d, emissiveIntensity: 0.35 });
        const corner = new THREE.Mesh(new THREE.BoxGeometry(22, 22, 22), mat);
        corner.position.set(sx * (W / 2 - 4), topY + 14, sz * (D / 2 - 4));
        groups.arrows.add(corner);
        addProxy(new THREE.BoxGeometry(64, 64, 64),
          { kind: 'corner', sx, sz, dirWorld: new THREE.Vector3(sx, 0, sz).normalize(), origin: corner.position.clone(), grp: corner, mats: [mat], baseEmissive: 0.35 },
          groups.arrows, corner.position.clone());
      }
      if (enclosureEdit && showEnclosure) {
        const faceHandle = (pos: THREE.Vector3, dim: 'width' | 'depth' | 'height', sign: number) => {
          const mat = new THREE.MeshStandardMaterial({ color: 0x3ecf6e, roughness: 0.3, emissive: 0x3ecf6e, emissiveIntensity: 0.45 });
          const h = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), mat);
          h.position.copy(pos); groups.arrows.add(h);
          const dirWorld = dim === 'width' ? new THREE.Vector3(sign, 0, 0)
            : dim === 'depth' ? new THREE.Vector3(0, 0, sign) : new THREE.Vector3(0, 1, 0);
          addProxy(new THREE.SphereGeometry(38, 10, 8),
            { kind: 'face', dim, sign, dirWorld, origin: pos.clone(), grp: h, mats: [mat], baseEmissive: 0.45 },
            groups.arrows, pos.clone());
        };
        faceHandle(new THREE.Vector3(enc.innerWidthMm / 2, enc.innerHeightMm / 2, 0), 'width', 1);
        faceHandle(new THREE.Vector3(-enc.innerWidthMm / 2, enc.innerHeightMm / 2, 0), 'width', -1);
        faceHandle(new THREE.Vector3(0, enc.innerHeightMm / 2, enc.innerDepthMm / 2), 'depth', 1);
        faceHandle(new THREE.Vector3(0, enc.innerHeightMm / 2, -enc.innerDepthMm / 2), 'depth', -1);
        faceHandle(new THREE.Vector3(0, enc.innerHeightMm, 0), 'height', 1);
      }
      // 选中组件 XYZ 三向箭头（视频同款：红 X / 绿 Y / 蓝 Z）
      const selComp = input.components.find((c) => c.id === selectedComponent);
      if (selComp) {
        const origin = facePoint(selComp.face, selComp.uMm, selComp.vMm, input, H)
          .addScaledVector(faceNormal(selComp.face), selComp.depthMm / 2 + 6);
        const axes: ['x' | 'y' | 'z', THREE.Vector3, number][] = [
          ['x', new THREE.Vector3(1, 0, 0), 0xe05252],
          ['y', new THREE.Vector3(0, 1, 0), 0x3ecf6e],
          ['z', new THREE.Vector3(0, 0, 1), 0x4a90d9],
        ];
        for (const [axis, dir, color] of axes) {
          const grp = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, emissive: color, emissiveIntensity: 0.45 });
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 74, 10), mat); shaft.position.y = 37;
          const head = new THREE.Mesh(new THREE.ConeGeometry(11, 26, 14), mat); head.position.y = 86;
          grp.add(shaft, head); grp.position.copy(origin);
          grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          const meta: HandleMeta = { kind: 'comp-axis', axis, compId: selComp.id, dirWorld: dir.clone(), origin: origin.clone(), grp, mats: [mat], baseEmissive: 0.45 };
          addProxy(new THREE.CylinderGeometry(24, 24, 130, 8), meta, grp, new THREE.Vector3(0, 52, 0));
          groups.arrows.add(grp);
        }
      }
      // 选中多边形开孔顶点手柄
      const selCut = input.cutouts.find((c) => c.id === selectedCutout);
      if (selCut?.points?.length) {
        const center = facePoint(selCut.face, selCut.uMm, selCut.vMm, input, H);
        const [uAxis, vAxis] = faceAxes(selCut.face);
        selCut.points.forEach((pt, vi) => {
          const pos = center.clone().addScaledVector(uAxis, pt.xMm).addScaledVector(vAxis, pt.zMm)
            .addScaledVector(faceNormal(selCut.face), 8);
          const mat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.3, emissive: 0xffd166, emissiveIntensity: 0.6 });
          const dot = new THREE.Mesh(new THREE.SphereGeometry(8, 14, 10), mat);
          dot.position.copy(pos); groups.arrows.add(dot);
          addProxy(new THREE.SphereGeometry(26, 10, 8),
            { kind: 'cut-vertex', cutoutId: selCut.id, vertexIndex: vi, dirWorld: uAxis.clone(), origin: pos.clone(), grp: dot, mats: [mat], baseEmissive: 0.6 },
            groups.arrows, pos.clone());
        });
      }
      // 选中单颗电芯：红箭头拖动自由移动（吸附半节距，视频红箭头移单颗）
      const selCellObj = selectedCell !== null ? output.cells.find((c) => c.index === selectedCell) : undefined;
      if (selCellObj) {
        const origin = new THREE.Vector3(selCellObj.xMm, selCellObj.yMm + cellH + 26, selCellObj.zMm);
        const grp = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: 0xe05252, roughness: 0.35, emissive: 0xe05252, emissiveIntensity: 0.55 });
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 58, 10), mat); shaft.position.y = 29;
        const head = new THREE.Mesh(new THREE.ConeGeometry(13, 30, 14), mat); head.position.y = 72;
        grp.add(shaft, head); grp.position.copy(origin);
        grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));
        const meta: HandleMeta = { kind: 'cell-move', cellIndex: selCellObj.index, dirWorld: new THREE.Vector3(1, 0, 0), origin: origin.clone(), grp, mats: [mat], baseEmissive: 0.55 };
        addProxy(new THREE.CylinderGeometry(30, 30, 130, 8), meta, grp, new THREE.Vector3(0, 44, 0));
        groups.arrows.add(grp);
        const lab = textSprite(`#${selCellObj.label ?? selCellObj.index + 1} 拖红箭头移单颗`, 0.6, '#ffb27a');
        lab.position.copy(origin).add(new THREE.Vector3(0, 42, 0)); groups.labels.add(lab);
      }
      // 上层整体横移大箭头（layers>1：拖 X/Z 错开上层）
      if (input.layers > 1) {
        const topOff = input.layerOffsets[input.layers - 1] ?? { xMm: 0, zMm: 0 };
        const origin = new THREE.Vector3(topOff.xMm, topY + 64, topOff.zMm);
        const axes: ['x' | 'z', THREE.Vector3, number][] = [
          ['x', new THREE.Vector3(1, 0, 0), 0xe05252],
          ['z', new THREE.Vector3(0, 0, 1), 0x4a90d9],
        ];
        for (const [axis, dir, color] of axes) {
          const grp = new THREE.Group();
          const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, emissive: color, emissiveIntensity: 0.5 });
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 110, 10), mat); shaft.position.y = 55;
          const head = new THREE.Mesh(new THREE.ConeGeometry(17, 38, 14), mat); head.position.y = 128;
          grp.add(shaft, head); grp.position.copy(origin);
          grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          const meta: HandleMeta = { kind: 'layer', axis, layer: input.layers - 1, dirWorld: dir.clone(), origin: origin.clone(), grp, mats: [mat], baseEmissive: 0.5 };
          addProxy(new THREE.CylinderGeometry(34, 34, 180, 8), meta, grp, new THREE.Vector3(0, 72, 0));
          groups.arrows.add(grp);
        }
        const lab = textSprite(`上层横移 ${Math.round(topOff.xMm)},${Math.round(topOff.zMm)}`, 0.7, '#ffd166');
        lab.position.copy(origin).add(new THREE.Vector3(0, 40, 0)); groups.labels.add(lab);
      }
    }

    // 交互：拖拽手柄 / 点选 / 接线 / 测量 / 框选
    const ray = new THREE.Raycaster(); const ptr = new THREE.Vector2(); let downAt = 0; let downPos = { x: 0, y: 0 };
    const pitchX = cellD + input.cellGapMm;
    const pitchZ = input.arrangement === 'staggered' && input.cell.form === 'cylindrical' ? pitchX * 0.866 : cellDep + input.cellGapMm;
    type Drag =
      | { kind: 'arrow'; axis: 'x' | 'z' | 'y'; sign: number; count: number; meta: HandleMeta; startX: number; startY: number; dir2d: Vec2 }
      | { kind: 'corner'; sx: number; sz: number; cols: number; rows: number; meta: HandleMeta; startX: number; startY: number; dirX2d: Vec2; dirZ2d: Vec2 }
      | { kind: 'face'; dim: 'width' | 'depth' | 'height'; sign: number; startVal: number; value: number; meta: HandleMeta; startX: number; startY: number; dir2d: Vec2; mmPerPx: number }
      | { kind: 'comp'; id: string; face: Face; startU: number; startV: number; u: number; v: number; moved: boolean; startX: number; startY: number; plane: THREE.Plane; startPt: THREE.Vector3 }
      | { kind: 'comp-axis'; id: string; axis: 'x' | 'y' | 'z'; face: Face; startU: number; startV: number; u: number; v: number; normalDelta: number; meta: HandleMeta; startX: number; startY: number; dir2d: Vec2; mmPerPx: number }
      | { kind: 'cutout'; id: string; face: Face; startU: number; startV: number; u: number; v: number; moved: boolean; startX: number; startY: number; plane: THREE.Plane; startPt: THREE.Vector3 }
      | { kind: 'cut-vertex'; id: string; vertexIndex: number; face: Face; startU: number; startV: number; u: number; v: number; meta: HandleMeta; plane: THREE.Plane; startPt: THREE.Vector3; startX: number; startY: number }
      | { kind: 'cell-move'; index: number; dx: number; dz: number; meta: HandleMeta; plane: THREE.Plane; startPt: THREE.Vector3; startX: number; startY: number }
      | { kind: 'bms'; face: Face; startU: number; startV: number; u: number; v: number; moved: boolean; startX: number; startY: number; plane: THREE.Plane; startPt: THREE.Vector3 }
      | { kind: 'layer'; layer: number; axis: 'x' | 'z'; startOff: { xMm: number; zMm: number }; off: { xMm: number; zMm: number }; meta: HandleMeta; startX: number; startY: number; dir2d: Vec2; mmPerPx: number };
    let drag: Drag | null = null;
    let boxStart: { x: number; y: number } | null = null;
    let wireFrom: number | null = null;
    // 手绘模式：端子大命中代理（透明球）+ 绿环标记，编号牌/箭头隐藏，端子不再被遮
    let terminalPick: THREE.InstancedMesh | null = null;
    if (wiringMode && interactive) {
      groups.labels.visible = false; groups.arrows.visible = false;
      groups.busbar.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && 'opacity' in m) { m.transparent = true; m.opacity = Math.min(m.opacity ?? 1, 0.38); } });
      const n = Math.min(output.cells.length, 1200);
      terminalPick = new THREE.InstancedMesh(
        new THREE.SphereGeometry(Math.max(11, cellD * 0.38), 10, 8),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }), n);
      const rings = new THREE.InstancedMesh(
        new THREE.TorusGeometry(Math.max(9, cellD * 0.34), 1.8, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x2fae5f }), n);
      const m4t = new THREE.Matrix4(); const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
      output.cells.slice(0, n).forEach((c, i) => {
        m4t.makeTranslation(c.xMm, c.yMm + cellH + 14, c.zMm); terminalPick!.setMatrixAt(i, m4t);
        m4t.compose(new THREE.Vector3(c.xMm, c.yMm + cellH + 15, c.zMm), q, new THREE.Vector3(1, 1, 1)); rings.setMatrixAt(i, m4t);
      });
      scene.add(terminalPick, rings);
    }
    let wireWaypoints: { xMm: number; zMm: number; yMm?: number }[] = [];
    let hovered: HandleMeta | null = null;
    const setPtr = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ptr.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ptr, camera);
    };
    // 世界方向 → 屏幕单位方向（拖动量按屏幕像素换算，与节距/视角缩放无关）
    const screenDir = (origin: THREE.Vector3, dirWorld: THREE.Vector3): Vec2 => {
      const rect = renderer.domElement.getBoundingClientRect();
      const a = origin.clone().project(camera);
      const b = origin.clone().addScaledVector(dirWorld, 100).project(camera);
      return normalizeScreenDir({ x: (b.x - a.x) * rect.width / 2, y: -(b.y - a.y) * rect.height / 2 });
    };
    const mmPerPxAt = (origin: THREE.Vector3) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const dist = camera.position.distanceTo(origin);
      return (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, rect.height);
    };
    const faceSize = (face: Face): [number, number] => face === 'front' || face === 'back'
      ? [enc.innerWidthMm, enc.innerHeightMm]
      : face === 'left' || face === 'right' ? [enc.innerDepthMm, enc.innerHeightMm]
      : [enc.innerWidthMm, enc.innerDepthMm];
    const planeOfFace = (face: Face, u: number, v: number) => {
      const n = faceNormal(face);
      return new THREE.Plane().setFromNormalAndCoplanarPoint(n, facePoint(face, u, v, input, H));
    };
    const rayPlane = (e: PointerEvent, plane: THREE.Plane) => {
      setPtr(e);
      const pt = new THREE.Vector3();
      return ray.ray.intersectPlane(plane, pt) ? pt : null;
    };
    const snapUV = (face: Face, u: number, v: number, halfW: number, halfH: number) => {
      const [fw, fh] = faceSize(face);
      const su = snapFaceCoord(u, Math.max(0, fw / 2 - halfW));
      const sv = snapFaceCoord(v, Math.max(0, fh / 2 - halfH));
      // 对齐线（吸附到中线时画贯穿线）
      clearGhost();
      const lineMat = new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9 });
      const [uAxis, vAxis] = faceAxes(face);
      const center = facePoint(face, 0, 0, input, H).addScaledVector(faceNormal(face), 6);
      if (su.value === 0 && su.snapped) {
        groups.ghost.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(
          [center.clone().addScaledVector(vAxis, -fh / 2), center.clone().addScaledVector(vAxis, fh / 2)]), lineMat));
      }
      if (sv.value === 0 && sv.snapped) {
        groups.ghost.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(
          [center.clone().addScaledVector(uAxis, -fw / 2), center.clone().addScaledVector(uAxis, fw / 2)]), lineMat));
      }
      return { u: su.value, v: sv.value, snapped: su.snapped || sv.snapped };
    };
    const setHover = (meta: HandleMeta | null) => {
      if (hovered === meta) return;
      if (hovered) hovered.mats.forEach((m) => { m.emissiveIntensity = hovered!.baseEmissive; });
      hovered = meta;
      if (hovered) hovered.mats.forEach((m) => { m.emissiveIntensity = 0.95; });
      renderer.domElement.style.cursor = drag ? 'grabbing' : hovered ? 'grab' : '';
    };
    const clearGhost = () => { groups.ghost.clear(); };
    const ghostMat = new THREE.MeshStandardMaterial({ color: 0xffd166, transparent: true, opacity: 0.45, roughness: 0.5 });
    const ghostRemoveMat = new THREE.MeshStandardMaterial({ color: 0xe05252, transparent: true, opacity: 0.55, roughness: 0.5 });
    const drawGhostCells = (positions: [number, number, number][], remove = false) => {
      clearGhost();
      if (!positions.length) return;
      const ghost = new THREE.InstancedMesh(cellGeo, remove ? ghostRemoveMat : ghostMat, positions.length);
      const gm = new THREE.Matrix4();
      positions.forEach((pos, i) => { gm.makeTranslation(pos[0], pos[1], pos[2]); ghost.setMatrixAt(i, gm); });
      groups.ghost.add(ghost);
    };
    const endDrag = (apply: boolean) => {
      if (!drag) return;
      const d = drag; drag = null; controls.enabled = true; clearGhost();
      if ('meta' in d) d.meta.grp.position.copy(d.meta.origin); // 箭头跟随位移复位（应用后场景重建）
      renderer.domElement.style.cursor = hovered ? 'grab' : '';
      cb.current.onDragLabel?.(null);
      if (!apply) return;
      if (d.kind === 'arrow' && d.count !== 0) cb.current.onArrayDrag?.(d.axis, d.count);
      else if (d.kind === 'corner') cb.current.onCornerDrag?.(d.cols, d.rows);
      else if (d.kind === 'face' && d.value !== d.startVal) cb.current.onFaceDrag?.(d.dim, d.value);
      else if (d.kind === 'comp') { cb.current.onSelectComponent?.(d.id); cb.current.onSelectCutout?.(null); if (d.moved) cb.current.onComponentMove?.(d.id, d.face, d.u, d.v); }
      else if (d.kind === 'comp-axis') {
        // 法线向拖过阈值 = 换到该方向的面（吸附表面）；否则面内挪位
        const comp = input.components.find((c) => c.id === d.id);
        const axisVec = d.axis === 'x' ? new THREE.Vector3(1, 0, 0) : d.axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
        if (comp && Math.abs(d.normalDelta) > 55 && Math.abs(axisVec.dot(faceNormal(d.face))) > 0.9) {
          const dir = axisVec.multiplyScalar(Math.sign(d.normalDelta));
          const faces: Face[] = ['front', 'back', 'left', 'right', 'top', 'bottom'];
          const target = faces.reduce((best, f) => (faceNormal(f).dot(dir) > faceNormal(best).dot(dir) ? f : best), d.face);
          if (target !== d.face) cb.current.onComponentMove?.(d.id, target, 0, 0);
          else if (d.u !== d.startU || d.v !== d.startV) cb.current.onComponentMove?.(d.id, d.face, d.u, d.v);
        } else if (d.u !== d.startU || d.v !== d.startV) cb.current.onComponentMove?.(d.id, d.face, d.u, d.v);
      }
      else if (d.kind === 'cutout') { cb.current.onSelectCutout?.(d.id); cb.current.onSelectComponent?.(null); if (d.moved) cb.current.onCutoutMove?.(d.id, d.u, d.v); }
      else if (d.kind === 'cut-vertex' && (d.u !== d.startU || d.v !== d.startV)) cb.current.onCutoutVertex?.(d.id, d.vertexIndex, d.u, d.v);
      else if (d.kind === 'cell-move' && (d.dx !== 0 || d.dz !== 0)) cb.current.onCellMove?.(d.index, d.dx, d.dz);
      else if (d.kind === 'bms' && d.moved) {
        // 靠近吸附表面：松手按当前位置归一化距离选最近面
        const pos = facePoint(d.face, d.u, d.v, input, H);
        const nx = Math.abs(pos.x) / (enc.innerWidthMm / 2), nz = Math.abs(pos.z) / (enc.innerDepthMm / 2);
        const ny = Math.abs(pos.y - enc.innerHeightMm / 2) / (enc.innerHeightMm / 2);
        let face: Face = d.face;
        if (nx >= nz && nx >= ny && nx > 0.72) face = pos.x > 0 ? 'right' : 'left';
        else if (nz >= nx && nz >= ny && nz > 0.72) face = pos.z > 0 ? 'front' : 'back';
        else if (ny > 0.72) face = pos.y > enc.innerHeightMm / 2 ? 'top' : 'bottom';
        cb.current.onBmsMove?.(face, face === d.face ? d.u : 0, face === d.face ? d.v : 0);
      }
      else if (d.kind === 'layer' && (d.off.xMm !== d.startOff.xMm || d.off.zMm !== d.startOff.zMm)) cb.current.onLayerOffset?.(d.layer, d.off.xMm, d.off.zMm);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { endDrag(false); wireFrom = null; wireWaypoints = []; clearGhost(); cb.current.onDragLabel?.(null); } };
    addEventListener('keydown', onKey);
    // pointerdown 在 host 上 capture 拦截：OrbitControls 在 canvas 上先注册，
    // 同元素监听按注册顺序执行、capture 无效；祖先 capture 才能在它之前截获手柄拖拽。
    const onDown = (e: PointerEvent) => {
      downAt = Date.now(); downPos = { x: e.clientX, y: e.clientY };
      if (!interactive || e.button !== 0) return;
      if (e.ctrlKey || e.metaKey) return; // Ctrl 多选点选不进拖拽手柄
      if (e.shiftKey && !wiringMode && !measureMode) {
        boxStart = { x: e.clientX, y: e.clientY };
        controls.enabled = false;
        e.stopPropagation(); e.preventDefault();
        return;
      }
      setPtr(e);
      const handleHit = (wiringMode || measureMode) ? undefined : ray.intersectObjects(handleMeshes)[0];
      const pickHit = (!wiringMode && !measureMode) ? ray.intersectObjects(pickMeshes)[0] : undefined;
      // 组件/开孔/BMS 本体与手柄代理重叠时按射线距离取近者，避免箱体拖面手柄抢组件拖动
      const handleKind = handleHit?.object.userData.handle?.kind as string | undefined;
      const hit = pickHit && (!handleHit || handleKind === 'face' || handleKind === 'corner'
        || pickHit.distance < handleHit.distance - 60) ? undefined : handleHit;
      if (!hit) {
        // 组件/开孔本体拖动（接线/测量模式下不抢）
        if (!wiringMode && !measureMode) {
          const pick = ray.intersectObjects(pickMeshes)[0];
          if (pick) {
            e.stopPropagation(); e.preventDefault(); controls.enabled = false;
            renderer.domElement.style.cursor = 'grabbing';
            if (pick.object.userData.componentId) {
              const comp = input.components.find((c) => c.id === pick.object.userData.componentId)!;
              // 不在 pointerdown 选中：选中态进 effect 依赖会重建场景杀死本次拖拽，松手再选
              const plane = planeOfFace(comp.face, comp.uMm, comp.vMm);
              drag = { kind: 'comp', id: comp.id, face: comp.face, startU: comp.uMm, startV: comp.vMm,
                u: comp.uMm, v: comp.vMm, moved: false, startX: e.clientX, startY: e.clientY,
                plane, startPt: rayPlane(e, plane) ?? new THREE.Vector3() };
              cb.current.onDragLabel?.(`${comp.label}：拖动挪位（吸附中线/贴边），XYZ 箭头微调`);
            } else if (pick.object.userData.bmsDrag) {
              const bms = input.bms ?? { face: 'back' as Face, uMm: 0, vMm: 0 };
              const plane = planeOfFace(bms.face, bms.uMm, bms.vMm);
              drag = { kind: 'bms', face: bms.face, startU: bms.uMm, startV: bms.vMm, u: bms.uMm, v: bms.vMm,
                moved: false, startX: e.clientX, startY: e.clientY, plane, startPt: rayPlane(e, plane) ?? new THREE.Vector3() };
              cb.current.onDragLabel?.('保护板：拖动移动，靠近箱壁松手吸附最近面（环氧垫跟随）');
            } else if (pick.object.userData.cutoutId) {
              const cut = input.cutouts.find((c) => c.id === pick.object.userData.cutoutId)!;
              // 同上：松手再选中
              const plane = planeOfFace(cut.face, cut.uMm, cut.vMm);
              drag = { kind: 'cutout', id: cut.id, face: cut.face, startU: cut.uMm, startV: cut.vMm,
                u: cut.uMm, v: cut.vMm, moved: false, startX: e.clientX, startY: e.clientY,
                plane, startPt: rayPlane(e, plane) ?? new THREE.Vector3() };
              cb.current.onDragLabel?.('开孔：板面内拖动改 u/v（吸附中线/贴边）');
            }
          }
        }
        return;
      }
      const meta = hit.object.userData.handle as HandleMeta;
      e.stopPropagation(); e.preventDefault();
      controls.enabled = false;
      setHover(meta);
      renderer.domElement.style.cursor = 'grabbing';
      const base = { meta, startX: e.clientX, startY: e.clientY };
      if (meta.kind === 'arrow') {
        drag = { kind: 'arrow', axis: meta.axis!, sign: meta.sign!, count: 0, dir2d: screenDir(meta.origin, meta.dirWorld), ...base };
      } else if (meta.kind === 'corner') {
        drag = { kind: 'corner', sx: meta.sx!, sz: meta.sz!,
          cols: output.metrics.cols ?? input.parallel, rows: output.metrics.rows ?? input.series,
          dirX2d: screenDir(meta.origin, new THREE.Vector3(meta.sx!, 0, 0)),
          dirZ2d: screenDir(meta.origin, new THREE.Vector3(0, 0, meta.sz!)), ...base };
      } else if (meta.kind === 'comp-axis') {
        const comp = input.components.find((c) => c.id === meta.compId)!;
        drag = { kind: 'comp-axis', id: comp.id, axis: meta.axis!, face: comp.face,
          startU: comp.uMm, startV: comp.vMm, u: comp.uMm, v: comp.vMm, normalDelta: 0,
          dir2d: screenDir(meta.origin, meta.dirWorld), mmPerPx: mmPerPxAt(meta.origin), ...base };
      } else if (meta.kind === 'cut-vertex') {
        const cut = input.cutouts.find((c) => c.id === meta.cutoutId)!;
        const pt = cut.points![meta.vertexIndex!];
        const plane = planeOfFace(cut.face, cut.uMm, cut.vMm);
        drag = { kind: 'cut-vertex', id: cut.id, vertexIndex: meta.vertexIndex!, face: cut.face,
          startU: pt.xMm, startV: pt.zMm, u: pt.xMm, v: pt.zMm, meta,
          plane, startPt: rayPlane(e, plane) ?? new THREE.Vector3(), startX: e.clientX, startY: e.clientY };
      } else if (meta.kind === 'cell-move') {
        const c = output.cells.find((x) => x.index === meta.cellIndex)!;
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(c.yMm + cellH));
        drag = { kind: 'cell-move', index: meta.cellIndex!, dx: 0, dz: 0, meta, plane,
          startPt: rayPlane(e, plane) ?? new THREE.Vector3(), startX: e.clientX, startY: e.clientY };
      } else if (meta.kind === 'layer') {
        const off = input.layerOffsets[meta.layer!] ?? { xMm: 0, zMm: 0 };
        drag = { kind: 'layer', layer: meta.layer!, axis: meta.axis as 'x' | 'z',
          startOff: { ...off }, off: { ...off },
          dir2d: screenDir(meta.origin, meta.dirWorld), mmPerPx: mmPerPxAt(meta.origin), ...base };
      } else {
        const startVal = meta.dim === 'width' ? enc.innerWidthMm : meta.dim === 'depth' ? enc.innerDepthMm : enc.innerHeightMm;
        drag = { kind: 'face', dim: meta.dim!, sign: meta.sign!, startVal, value: startVal,
          dir2d: screenDir(meta.origin, meta.dirWorld), mmPerPx: mmPerPxAt(meta.origin), ...base };
      }
      cb.current.onDragLabel?.(meta.kind === 'arrow' ? '拖动增减数量（向外增、向内减）…'
        : meta.kind === 'corner' ? '拖动改行列…'
        : meta.kind === 'comp-axis' ? `拖 ${meta.axis!.toUpperCase()} 轴挪组件（法线向大拖换面）…`
        : meta.kind === 'cut-vertex' ? '拖顶点改开孔轮廓…'
        : meta.kind === 'cell-move' ? '拖红箭头移动单颗（吸附半节距，走线跟随）…'
        : meta.kind === 'layer' ? '拖上层整体横移错开…'
        : '拖动改箱体内尺寸（5mm 吸附）…');
    };
    const onMove = (e: PointerEvent) => {
      if (boxStart && boxRef.current && hostRef.current) {
        const hostRect = hostRef.current.getBoundingClientRect();
        const x = Math.min(boxStart.x, e.clientX) - hostRect.left, y = Math.min(boxStart.y, e.clientY) - hostRect.top;
        Object.assign(boxRef.current.style, {
          display: 'block', left: `${x}px`, top: `${y}px`,
          width: `${Math.abs(e.clientX - boxStart.x)}px`, height: `${Math.abs(e.clientY - boxStart.y)}px`,
        });
        return;
      }
      if (!drag) {
        // 手绘铜排预览：真实宽度条带（非细线）+ 圆角弯折盘 + 端点吸附端子中心
        if (wiringMode && wireFrom !== null && e.target === renderer.domElement) {
          const a = cellMap.get(wireFrom);
          const pt = rayPlane(e, new THREE.Plane(new THREE.Vector3(0, 1, 0), -(a ? a.yMm + cellH + 8 : topY + 8)));
          if (a && pt) {
            clearGhost();
            const hw = cb.current.handWidthMm ?? input.busbar.widthMm;
            const ht = cb.current.handThicknessMm ?? input.busbar.thicknessMm;
            // 端点吸附：52mm 内最近端子中心
            let snap: typeof a | null = null; let snapD = Math.max(10, Math.min(26, Math.min(pitchX, pitchZ) * 0.45));
            for (const c of output.cells) {
              if (c.index === wireFrom) continue;
              const d = Math.hypot(c.xMm - pt.x, c.zMm - pt.z);
              if (d < snapD) { snapD = d; snap = c; }
            }
            const end = snap
              ? new THREE.Vector3(snap.xMm, snap.yMm + cellH + 13, snap.zMm)
              : new THREE.Vector3(pt.x, a.yMm + cellH + 13, pt.z);
            const pts = [new THREE.Vector3(a.xMm, a.yMm + cellH + 13, a.zMm),
              ...wireWaypoints.map((w) => new THREE.Vector3(w.xMm, (w.yMm ?? a.yMm) + cellH + 13, w.zMm)),
              end];
            const ribbonMat = new THREE.MeshStandardMaterial({
              color: 0xe8a33c, roughness: 0.32, metalness: 0.9, transparent: true, opacity: 0.88,
              emissive: 0x664400, emissiveIntensity: 0.55,
            });
            for (let i = 0; i < pts.length - 1; i++) {
              const p0 = pts[i], p1 = pts[i + 1];
              const dx = p1.x - p0.x, dz = p1.z - p0.z, dy = p1.y - p0.y;
              const len = Math.max(6, Math.hypot(dx, dz));
              const strip = new THREE.Mesh(new THREE.BoxGeometry(len + hw * 0.5, Math.max(1.4, ht * 2), hw), ribbonMat);
              strip.position.copy(p0).lerp(p1, 0.5);
              strip.rotation.order = 'YXZ';
              strip.rotation.y = -Math.atan2(dz, dx);
              strip.rotation.z = Math.atan2(dy, len);
              groups.ghost.add(strip);
            }
            for (const q of pts) {
              const disc = new THREE.Mesh(new THREE.CylinderGeometry(hw / 2, hw / 2, Math.max(1.4, ht * 2), 20), ribbonMat);
              disc.position.copy(q); groups.ghost.add(disc);
            }
            if (snap) {
              const ring = new THREE.Mesh(new THREE.TorusGeometry(cellD * 0.62, 2.4, 8, 32),
                new THREE.MeshBasicMaterial({ color: 0x3ecf6e }));
              ring.rotation.x = Math.PI / 2;
              ring.position.set(snap.xMm, snap.yMm + cellH + 10, snap.zMm);
              groups.ghost.add(ring);
            }
            const len = pts.reduce((acc, q, i) => (i ? acc + q.distanceTo(pts[i - 1]) : acc), 0);
            (window as unknown as { __openpackWirePreview?: () => unknown }).__openpackWirePreview = () => ({
              widthMm: hw, thicknessMm: ht, snappedCell: snap?.index ?? null,
              fromCell: wireFrom, waypoints: wireWaypoints.length, lengthMm: Math.round(len),
            });
            cb.current.onDragLabel?.(`手绘铜排 ${hw}×${ht}mm：已落 ${wireWaypoints.length} 拐点 · 约 ${Math.round(len)}mm${snap ? ` · 已吸附端子 #${snap.label ?? snap.index + 1}（点击完成）` : ' · 点空白落拐点，靠近端子自动吸附'}，Esc 取消`);
          }
        }
        // hover 高亮 + grab 光标（仅画布内、无拖拽时）
        if (interactive && e.target === renderer.domElement) {
          setPtr(e);
          const hit = ray.intersectObjects(handleMeshes)[0];
          setHover(hit ? (hit.object.userData.handle as HandleMeta) : null);
        }
        return;
      }
      const dxPx = e.clientX - drag.startX, dyPx = e.clientY - drag.startY;
      if (drag.kind === 'arrow') {
        const raw = screenStepCount(dxPx, dyPx, drag.dir2d);
        const cur = drag.axis === 'x' ? input.parallel : drag.axis === 'z' ? input.series : input.layers;
        const max = drag.axis === 'x' ? 40 : drag.axis === 'z' ? 32 : 6;
        drag.count = clampDelta(cur, Math.max(-12, Math.min(12, raw)), 1, max);
        const pitch = drag.axis === 'x' ? pitchX : drag.axis === 'z' ? pitchZ : cellH + 14;
        // 箭头跟随拖动量伸长/回缩，给出即时反馈
        drag.meta.grp.position.copy(drag.meta.origin).addScaledVector(drag.meta.dirWorld, drag.count * Math.min(pitch, 46));
        const positions: [number, number, number][] = [];
        const topCells = output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1 && (c.packIndex ?? 0) === 0);
        if (drag.count > 0) {
          if (drag.axis === 'x') for (let n = 1; n <= drag.count; n++)
            for (const c of topCells.filter((c) => c.parallelIndex === input.parallel - 1))
              positions.push([c.xMm + drag.sign * pitchX * n, c.yMm + cellH / 2, c.zMm]);
          else if (drag.axis === 'z') for (let n = 1; n <= drag.count; n++)
            for (const c of topCells.filter((c) => c.seriesIndex === input.series - 1))
              positions.push([c.xMm, c.yMm + cellH / 2, c.zMm + drag.sign * pitchZ * n]);
          else for (let n = 1; n <= drag.count; n++)
            for (const c of output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1))
              positions.push([c.xMm, c.yMm + (cellH + 14) * n + cellH / 2, c.zMm]);
        } else if (drag.count < 0) {
          // 负向：红色幽灵盖住将被移除的末列/末排/顶层
          const k = -drag.count;
          const doomed = drag.axis === 'x' ? topCells.filter((c) => c.parallelIndex >= input.parallel - k)
            : drag.axis === 'z' ? topCells.filter((c) => c.seriesIndex >= input.series - k)
            : output.cells.filter((c) => (c.layerIndex ?? 0) >= input.layers - k);
          for (const c of doomed) positions.push([c.xMm, c.yMm + cellH / 2, c.zMm]);
        }
        drawGhostCells(positions.slice(0, 800), drag.count < 0);
        const mm = Math.round(Math.abs(drag.count) * pitch);
        const unit = drag.axis === 'x' ? '列' : drag.axis === 'z' ? '排' : '层';
        const target = drag.axis === 'x' ? `${cur + drag.count}P` : drag.axis === 'z' ? `${cur + drag.count}S` : `${cur + drag.count} 层`;
        cb.current.onDragLabel?.(drag.count === 0 ? '松手取消（Esc 取消）'
          : `${drag.count > 0 ? '+' : '−'}${Math.abs(drag.count)} ${unit}　${mm}mm → ${target}（松手${drag.count > 0 ? '成排' : '移除'}）`);
      } else if (drag.kind === 'corner') {
        const baseCols = output.metrics.cols ?? input.parallel, baseRows = output.metrics.rows ?? input.series;
        drag.cols = Math.max(1, Math.min(40, baseCols + screenStepCount(dxPx, dyPx, drag.dirX2d)));
        drag.rows = Math.max(1, Math.min(40, baseRows + screenStepCount(dxPx, dyPx, drag.dirZ2d)));
        const positions: [number, number, number][] = [];
        for (let rI = 0; rI < drag.rows; rI++) for (let cI = 0; cI < drag.cols; cI++)
          positions.push([(cI - (drag.cols - 1) / 2) * pitchX, cellH / 2, (rI - (drag.rows - 1) / 2) * pitchZ]);
        drawGhostCells(positions.slice(0, 800));
        cb.current.onDragLabel?.(`${drag.cols} 列 × ${drag.rows} 行 = ${drag.cols * drag.rows} 颗（松手按节距重排）`);
      } else if (drag.kind === 'face') {
        const deltaMm = screenDeltaMm(dxPx, dyPx, drag.dir2d, drag.mmPerPx) * (drag.dim === 'height' ? 1 : 2);
        drag.value = snapMm(drag.startVal + deltaMm);
        drag.meta.grp.position.copy(drag.meta.origin).addScaledVector(drag.meta.dirWorld, (drag.value - drag.startVal) / (drag.dim === 'height' ? 1 : 2));
        cb.current.onDragLabel?.(`${drag.dim === 'width' ? '内宽' : drag.dim === 'depth' ? '内深' : '内高'} → ${drag.value}mm（松手应用，撤销可回退）`);
      } else if (drag.kind === 'comp' || drag.kind === 'cutout') {
        const pt = rayPlane(e, drag.plane); if (!pt) return;
        const [uAxis, vAxis] = faceAxes(drag.face);
        const delta = pt.clone().sub(drag.startPt);
        const dragId = drag.id;
        const comp = drag.kind === 'comp' ? input.components.find((c) => c.id === dragId) : undefined;
        const cut = drag.kind === 'cutout' ? input.cutouts.find((c) => c.id === dragId) : undefined;
        const rot = comp ? Math.round((comp.rotationDeg ?? 0) / 90) % 2 !== 0 : false;
        const halfW = comp ? (rot ? comp.heightMm : comp.widthMm) / 2 : (cut!.widthMm) / 2;
        const halfH = comp ? (rot ? comp.widthMm : comp.heightMm) / 2 : (cut!.heightMm) / 2;
        const snapped = snapUV(drag.face, drag.startU + delta.dot(uAxis), drag.startV + delta.dot(vAxis), halfW, halfH);
        drag.u = snapped.u; drag.v = snapped.v;
        drag.moved = Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) > 4;
        const obj = drag.kind === 'comp' ? compMeshes.get(dragId) : cutLoops.get(dragId);
        if (obj) {
          const pos = facePoint(drag.face, drag.u, drag.v, input, H);
          obj.position.copy(drag.kind === 'cutout' ? pos.addScaledVector(faceNormal(drag.face), 3) : pos);
        }
        // 关联开孔跟随预览
        if (comp?.cutoutId) {
          const loop = cutLoops.get(comp.cutoutId);
          if (loop) loop.position.copy(facePoint(drag.face, drag.u, drag.v, input, H).addScaledVector(faceNormal(drag.face), 3));
        }
        cb.current.onDragLabel?.(`${drag.kind === 'comp' ? comp!.label : '开孔'} u ${Math.round(drag.u)} / v ${Math.round(drag.v)}mm${snapped.snapped ? ' · 已吸附' : ''}（松手应用）`);
      } else if (drag.kind === 'comp-axis') {
        const compAxisId = drag.id; const comp = input.components.find((c) => c.id === compAxisId)!;
        const deltaMm = screenDeltaMm(dxPx, dyPx, drag.dir2d, drag.mmPerPx);
        const axisVec = drag.axis === 'x' ? new THREE.Vector3(1, 0, 0) : drag.axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
        const [uAxis, vAxis] = faceAxes(drag.face);
        drag.normalDelta = deltaMm * axisVec.dot(faceNormal(drag.face));
        const rot = Math.round((comp.rotationDeg ?? 0) / 90) % 2 !== 0;
        const snapped = snapUV(drag.face,
          drag.startU + deltaMm * axisVec.dot(uAxis),
          drag.startV + deltaMm * axisVec.dot(vAxis),
          (rot ? comp.heightMm : comp.widthMm) / 2, (rot ? comp.widthMm : comp.heightMm) / 2);
        drag.u = snapped.u; drag.v = snapped.v;
        const obj = compMeshes.get(compAxisId);
        if (obj) obj.position.copy(facePoint(drag.face, drag.u, drag.v, input, H));
        drag.meta.grp.position.copy(drag.meta.origin).addScaledVector(drag.meta.dirWorld, deltaMm);
        cb.current.onDragLabel?.(`${comp.label} ${drag.axis.toUpperCase()} 轴 → u ${Math.round(drag.u)} / v ${Math.round(drag.v)}mm${Math.abs(drag.normalDelta) > 55 ? ' · 松手换面' : ''}`);
      } else if (drag.kind === 'cut-vertex') {
        const pt = rayPlane(e, drag.plane); if (!pt) return;
        const [uAxis, vAxis] = faceAxes(drag.face);
        const delta = pt.clone().sub(drag.startPt);
        drag.u = Math.round(drag.startU + delta.dot(uAxis));
        drag.v = Math.round(drag.startV + delta.dot(vAxis));
        drag.meta.grp.position.copy(drag.meta.origin).addScaledVector(uAxis, drag.u - drag.startU).addScaledVector(vAxis, drag.v - drag.startV);
        cb.current.onDragLabel?.(`顶点 ${drag.vertexIndex + 1} → (${drag.u}, ${drag.v})mm（松手应用）`);
      } else if (drag.kind === 'cell-move') {
        const pt = rayPlane(e, drag.plane); if (!pt) return;
        const delta = pt.clone().sub(drag.startPt);
        const snapX = pitchX / 2, snapZ = pitchZ / 2;
        drag.dx = Math.round(delta.x / snapX) * snapX;
        drag.dz = Math.round(delta.z / snapZ) * snapZ;
        const moveIdx = drag.index; const c = output.cells.find((x) => x.index === moveIdx)!;
        drawGhostCells([[c.xMm + drag.dx, c.yMm + cellH / 2, c.zMm + drag.dz]]);
        drag.meta.grp.position.copy(drag.meta.origin).add(new THREE.Vector3(drag.dx, 0, drag.dz));
        cb.current.onDragLabel?.(`单颗 #${c.label ?? c.index + 1} 偏移 Δx ${Math.round(drag.dx)} / Δz ${Math.round(drag.dz)}mm（吸附半节距；编号顺序不变，走线长度联动，松手应用）`);
      } else if (drag.kind === 'bms') {
        const pt = rayPlane(e, drag.plane); if (!pt) return;
        const [uAxis, vAxis] = faceAxes(drag.face);
        const delta = pt.clone().sub(drag.startPt);
        const bms = input.bms;
        const snapped = snapUV(drag.face, drag.startU + delta.dot(uAxis), drag.startV + delta.dot(vAxis),
          (bms?.widthMm ?? 150) / 2, (bms?.heightMm ?? 92) / 2);
        drag.u = snapped.u; drag.v = snapped.v;
        drag.moved = Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) > 4;
        if (bmsPick) bmsPick.position.copy(facePoint(drag.face, drag.u, drag.v, input, H));
        cb.current.onDragLabel?.(`保护板 u ${Math.round(drag.u)} / v ${Math.round(drag.v)}mm${snapped.snapped ? ' · 已吸附' : ''}（松手吸附最近面）`);
      } else if (drag.kind === 'layer') {
        const deltaMm = Math.round(screenDeltaMm(dxPx, dyPx, drag.dir2d, drag.mmPerPx));
        drag.off = drag.axis === 'x'
          ? { xMm: drag.startOff.xMm + deltaMm, zMm: drag.startOff.zMm }
          : { xMm: drag.startOff.xMm, zMm: drag.startOff.zMm + deltaMm };
        drag.meta.grp.position.copy(drag.meta.origin).addScaledVector(drag.meta.dirWorld, deltaMm);
        // 上层幽灵轮廓
        clearGhost();
        const ghostBox = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(W, cellH, D)),
          new THREE.LineBasicMaterial({ color: 0xffd166 }));
        ghostBox.position.set(drag.off.xMm, (input.layers - 1) * (cellH + 14) + cellH / 2, drag.off.zMm);
        groups.ghost.add(ghostBox);
        cb.current.onDragLabel?.(`上层横移 x ${Math.round(drag.off.xMm)} / z ${Math.round(drag.off.zMm)}mm（余量/干涉同步校核，松手应用）`);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (e.button !== 0) return; // 右键只取消手绘，不落点
      if (boxStart) {
        const x1 = Math.min(boxStart.x, e.clientX), x2 = Math.max(boxStart.x, e.clientX);
        const y1 = Math.min(boxStart.y, e.clientY), y2 = Math.max(boxStart.y, e.clientY);
        boxStart = null; controls.enabled = true;
        if (boxRef.current) boxRef.current.style.display = 'none';
        const rect = renderer.domElement.getBoundingClientRect();
        const ids: number[] = [];
        const v = new THREE.Vector3();
        output.cells.forEach((c) => {
          v.set(c.xMm, c.yMm + cellH / 2, c.zMm).project(camera);
          const sx = rect.left + (v.x + 1) / 2 * rect.width, sy = rect.top + (1 - v.y) / 2 * rect.height;
          if (sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2) ids.push(c.index);
        });
        cb.current.onBoxSelect?.(ids);
        return;
      }
      if (drag) { endDrag(true); return; }
      if (Date.now() - downAt > 900 || Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 7 || !interactive || e.target !== renderer.domElement) return;
      setPtr(e);
      if (cb.current.pinMode) {
        const hit = ray.intersectObjects([groups.cells, groups.shell, groups.lid, groups.bracketTop, groups.busbar, root], true)
          .find((h) => (h.object as THREE.Mesh).isMesh && h.face && h.object.visible);
        if (hit?.face) {
          const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
          cb.current.onPin?.({ x: hit.point.x, y: hit.point.y, z: hit.point.z, nx: n.x, ny: n.y, nz: n.z });
        }
        return;
      }
      const segHit = ray.intersectObjects(busbarMeshes)[0];
      const segHitId = segHit
        ? (segHit.object.userData.segmentId as string | undefined)
          ?? (segHit.instanceId !== undefined ? (segHit.object.userData.segIds as string[] | undefined)?.[segHit.instanceId] : undefined)
        : undefined;
      const cellHit = (terminalPick ? ray.intersectObject(terminalPick)[0] : undefined) ?? ray.intersectObject(inst)[0];
      const cellIndex = cellHit?.instanceId !== undefined ? output.cells[cellHit.instanceId]?.index : undefined;
      if (measureMode) {
        if (cellIndex !== undefined) cb.current.onMeasureCell?.(cellIndex);
        return;
      }
      if (wiringMode) {
        const dims = { widthMm: cb.current.handWidthMm ?? input.busbar.widthMm,
          thicknessMm: cb.current.handThicknessMm ?? input.busbar.thicknessMm };
        if (cellIndex !== undefined) {
          if (wireFrom === null) {
            wireFrom = cellIndex; wireWaypoints = [];
            cb.current.onDragLabel?.(`手绘铜排 ${dims.widthMm}×${dims.thicknessMm}mm：端子 A #${cellMap.get(cellIndex)?.label ?? cellIndex + 1} 已吸附 · 移动预览条带，点空白落拐点，点电芯 B 完成`);
          } else if (cellIndex !== wireFrom) {
            cb.current.onManualLink?.(wireFrom, cellIndex, wireWaypoints, dims);
            wireFrom = null; wireWaypoints = []; clearGhost(); cb.current.onDragLabel?.(null);
          }
          return;
        }
        if (wireFrom !== null) {
          // 点空白落拐点；靠近端子（按节距吸附半径）直接吸附完成
          const aCell = cellMap.get(wireFrom);
          const pt = rayPlane(e, new THREE.Plane(new THREE.Vector3(0, 1, 0), -(aCell ? aCell.yMm + cellH + 8 : topY + 8)));
          if (pt) {
            let snap: typeof aCell | null = null; let snapD = Math.max(10, Math.min(26, Math.min(pitchX, pitchZ) * 0.45));
            for (const c of output.cells) {
              if (c.index === wireFrom) continue;
              const d = Math.hypot(c.xMm - pt.x, c.zMm - pt.z);
              if (d < snapD) { snapD = d; snap = c; }
            }
            if (snap) {
              cb.current.onManualLink?.(wireFrom, snap.index, wireWaypoints, dims);
              wireFrom = null; wireWaypoints = []; clearGhost(); cb.current.onDragLabel?.(null);
              return;
            }
            wireWaypoints = [...wireWaypoints, { xMm: Math.round(pt.x), zMm: Math.round(pt.z), yMm: aCell?.yMm }];
            cb.current.onDragLabel?.(`已落拐点 ${wireWaypoints.length}（${Math.round(pt.x)}, ${Math.round(pt.z)}）圆角弯折 · 继续落点或点电芯 B 完成，Esc 取消`);
          }
          return;
        }
        if (segHitId) {
          if (e.altKey) { cb.current.onDeleteSegment?.(segHitId); return; }
          // 从已有连接片中段引出：以该段一端为 A、中点为首拐点继续手绘
          const seg = output.busbarSegments.find((x) => x.id === segHitId);
          const sa = seg ? cellMap.get(seg.fromCell) : undefined;
          const sb = seg ? cellMap.get(seg.toCell) : undefined;
          if (seg && sa && sb && !seg.id.startsWith('main-')) {
            wireFrom = seg.fromCell;
            wireWaypoints = [{ xMm: Math.round((sa.xMm + sb.xMm) / 2), zMm: Math.round((sa.zMm + sb.zMm) / 2), yMm: sa.yMm }];
            cb.current.onDragLabel?.(`从连接片 ${seg.id} 中段引出：移动预览条带，点电芯 B 完成（Alt+点连接片删除单段）`);
          }
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && cellIndex !== undefined) { cb.current.onCtrlCell?.(cellIndex); return; }
      if (e.shiftKey && cellIndex !== undefined) { cb.current.onToggleCellSelect?.(cellIndex); return; }
      if (segHitId) { cb.current.onSelectSegment(segHitId); return; }
      if (cellIndex !== undefined) { cb.current.onSelectCell?.(cellIndex); return; }
      cb.current.onSelectComponent?.(null); cb.current.onSelectCutout?.(null);
    };
    // e2e 钩子：返回各手柄当前屏幕坐标与方向，供自动化拖拽定位
    (window as unknown as { __openpackHandles?: () => unknown }).__openpackHandles = () => {
      const rect = renderer.domElement.getBoundingClientRect();
      const seen = new Set<HandleMeta>(); const out: Record<string, unknown>[] = [];
      for (const m of handleMeshes) {
        const meta = m.userData.handle as HandleMeta;
        if (seen.has(meta)) continue; seen.add(meta);
        const tip = meta.origin.clone().addScaledVector(meta.dirWorld, meta.kind === 'arrow' ? 78 : 0).project(camera);
        out.push({ kind: meta.kind, axis: meta.axis, sign: meta.sign, dim: meta.dim,
          compId: meta.compId, cutoutId: meta.cutoutId, vertexIndex: meta.vertexIndex, layer: meta.layer, cellIndex: meta.cellIndex,
          x: rect.left + (tip.x + 1) / 2 * rect.width, y: rect.top + (1 - tip.y) / 2 * rect.height,
          dir: screenDir(meta.origin, meta.dirWorld) });
      }
      for (const [id, obj] of compMeshes) {
        const v = obj.position.clone().project(camera);
        out.push({ kind: 'component', compId: id,
          x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height,
          dir: screenDir(obj.position, faceNormal(input.components.find((c) => c.id === id)?.face ?? 'front')) });
      }
      for (const [id, obj] of cutLoops) {
        const v = obj.position.clone().project(camera);
        out.push({ kind: 'cutout', cutoutId: id,
          x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height,
          dir: { x: 1, y: 0 } });
      }
      if (bmsPick) {
        const v = bmsPick.position.clone().project(camera);
        out.push({ kind: 'bms', x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height, dir: { x: 1, y: 0 } });
      }
      for (const c of output.cells.slice(0, 400)) {
        const v = new THREE.Vector3(c.xMm, c.yMm + cellH, c.zMm).project(camera);
        out.push({ kind: 'cell', cellIndex: c.index,
          x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height,
          dir: { x: 1, y: 0 } });
      }
      return out;
    };
    const onDbl = (e: MouseEvent) => {
      if (!wiringMode || wireFrom === null) return;
      const pt = rayPlane(e as unknown as PointerEvent, new THREE.Plane(new THREE.Vector3(0, 1, 0), -(topY + 8)));
      if (!pt) return;
      let best: number | null = null, bestD = 1e9;
      for (const c of output.cells) {
        if (c.index === wireFrom) continue;
        const d = Math.hypot(c.xMm - pt.x, c.zMm - pt.z);
        if (d < bestD) { bestD = d; best = c.index; }
      }
      if (best !== null) {
        cb.current.onManualLink?.(wireFrom, best, wireWaypoints, { widthMm: cb.current.handWidthMm ?? input.busbar.widthMm, thicknessMm: cb.current.handThicknessMm ?? input.busbar.thicknessMm });
        wireFrom = null; wireWaypoints = []; clearGhost(); cb.current.onDragLabel?.(null);
      }
    };
    const onCtx = (e: MouseEvent) => { if (wiringMode) { e.preventDefault(); wireFrom = null; wireWaypoints = []; clearGhost(); cb.current.onDragLabel?.('手绘已取消：点端子 A 重新开始，Esc/右键取消'); } };
    host.addEventListener('contextmenu', onCtx);
    host.addEventListener('dblclick', onDbl);
    host.addEventListener('pointerdown', onDown, true);
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);

    // 爆炸轴向引导虚线（四角竖线，explode>0 时显形）
    {
      const guideMat = new THREE.LineDashedMaterial({ color: 0xe8b13c, dashSize: 14, gapSize: 10, transparent: true, opacity: 0.75 });
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sx * W * 0.42, -10, sz * D * 0.42),
          new THREE.Vector3(sx * W * 0.42, topY + 300, sz * D * 0.42)]), guideMat);
        line.computeLineDistances(); groups.guides.add(line);
      }
      groups.guides.visible = false;
    }
    // ---- 演示叙事时间轴：8 步装配（箱体→支架→电芯→汇流片→采样/BMS→包覆→合盖→英雄）----
    const storyGroups: THREE.Group[][] = [
      [groups.shell], [groups.bottom, groups.bracketTop], [groups.cells], [groups.busbar],
      [groups.bms, groups.leads], [groups.wrap], [groups.lid, groups.parts],
    ];
    const storyLift = [-46, 130, 0, 96, 74, 116, 170];
    const baseColors = new Map<THREE.Material, THREE.Color>();
    const dimGroup = (grp: THREE.Group, f: number) => {
      grp.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const mat of mats) {
          const m = mat as THREE.MeshStandardMaterial;
          if (!m.color) continue;
          if (!baseColors.has(m)) baseColors.set(m, m.color.clone());
          m.color.copy(baseColors.get(m)!).multiplyScalar(f);
        }
      });
    };
    const easeOutBack = (t: number) => { const c = 1.35; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
    const easeInOut = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const bmsAz = { back: 148, front: -32, left: -118, right: 62, top: -32, bottom: -32 }[input.bms?.face ?? 'back'];
    const storyViews: [number, number, number][] = [ // [方位角, 极角, 距离系数]
      [-34, 60, 1.14], [-24, 47, 1.06], [-38, 52, 1.0], [-18, 36, 0.96],
      [bmsAz, 54, 1.02], [-46, 50, 1.06], [-32, 57, 1.1], [-38, 59, 1.16],
    ];
    let manualCam = false; let lastStep = -1; let wasStory = false; let cellsDropped = false; let lastStoryT = -999;
    controls.addEventListener('start', () => { manualCam = true; });
    const setCellY = (i: number, yOff: number) => {
      const c = output.cells[i];
      m4.makeTranslation(c.xMm, c.yMm + cellH / 2 + yOff, c.zMm); inst.setMatrixAt(i, m4);
      const capY = show && input.cell.form === 'prismatic' ? cellH + 1.2 : cellH + (show ? 3.2 : 1.5);
      m4.makeTranslation(c.xMm, c.yMm + capY + yOff, c.zMm); capInst.setMatrixAt(i, m4);
      if (ringInst) { m4.makeTranslation(c.xMm, c.yMm + cellH + 1.1 + yOff, c.zMm); ringInst.setMatrixAt(i, m4); }
      if (termPos && termNeg) {
        const off = cellD * 0.3;
        m4.makeTranslation(c.xMm - off, c.yMm + cellH + 3.5 + yOff, c.zMm); termPos.setMatrixAt(i, m4);
        m4.makeTranslation(c.xMm + off, c.yMm + cellH + 3.5 + yOff, c.zMm); termNeg.setMatrixAt(i, m4);
      }
    };
    const applyStory = (t: number) => {
      const tc = Math.max(0, Math.min(7.999, t));
      const step = Math.floor(tc), frac = tc - step;
      if (step !== lastStep) { manualCam = false; lastStep = step; }
      groups.arrows.visible = false; groups.labels.visible = false; groups.guides.visible = false;
      storyGroups.forEach((grps, i) => {
        const visible = step >= 7 || i <= step;
        const incoming = i === step && step < 7;
        const f = step >= 7 ? 1 : incoming ? 0.35 + 0.65 * Math.min(1, frac * 1.6) : 0.42;
        for (const g of grps) {
          g.visible = visible;
          g.position.y = incoming ? (1 - easeOutBack(Math.min(1, frac * 1.15))) * storyLift[i] : 0;
          if (i !== 0) dimGroup(g, f); // 箱体靠透明度叙事，不压色
        }
      });
      // 箱体透明度叙事：开场显形 → 装配期退为线框感 → 合盖后转实心产品态
      if (shellMatRef.current) {
        const op = step === 0 ? 0.2 + 0.5 * frac : step < 6 ? 0.13 : step === 6 ? 0.13 + 0.55 * frac : 0.96;
        shellMatRef.current.opacity = show ? op : Math.min(op, 0.3);
        shellMatRef.current.depthWrite = op > 0.9;
      }
      // 电芯逐组落位（按串序波浪下降，轻微回弹）
      if (step === 2) {
        cellsDropped = true;
        const n = Math.max(1, output.cells.length);
        output.cells.forEach((c, i) => {
          const order = (c.seriesIndex * input.parallel + c.parallelIndex) / n;
          const p = Math.max(0, Math.min(1, frac * 1.7 - order * 0.7));
          setCellY(i, (1 - easeOutBack(p)) * 170);
        });
        inst.instanceMatrix.needsUpdate = true; capInst.instanceMatrix.needsUpdate = true;
        if (ringInst) ringInst.instanceMatrix.needsUpdate = true;
        if (termPos) termPos.instanceMatrix.needsUpdate = true;
        if (termNeg) termNeg.instanceMatrix.needsUpdate = true;
      } else if (cellsDropped) {
        cellsDropped = false;
        output.cells.forEach((_, i) => setCellY(i, 0));
        inst.instanceMatrix.needsUpdate = true; capInst.instanceMatrix.needsUpdate = true;
        if (ringInst) ringInst.instanceMatrix.needsUpdate = true;
        if (termPos) termPos.instanceMatrix.needsUpdate = true;
        if (termNeg) termNeg.instanceMatrix.needsUpdate = true;
      }
      // 相机运镜：步内前 55% 平滑到该步最佳角度后停住；英雄步缓慢环绕
      if (!manualCam) {
        const cur = storyViews[step];
        const move = easeInOut(Math.min(1, frac / 0.55));
        const from = step === 0 ? storyViews[0] : storyViews[step - 1];
        let az = from[0] + (cur[0] - from[0]) * move;
        if (step === 7) az += frac * 18;
        const pol = from[1] + (cur[1] - from[1]) * move;
        const distF = from[2] + (cur[2] - from[2]) * move;
        const targetPos = sph(az, pol, distF);
        camera.position.lerp(targetPos, 0.14);
        controls.target.lerp(new THREE.Vector3(0, H * 0.42, 0), 0.14);
        cameraRef.current = { pos: camera.position.clone(), target: controls.target.clone() };
      }
      (window as unknown as { __openpackScene?: () => unknown }).__openpackScene = () => ({
        renderMode, storyT: cb.current.storyT ?? null, step,
        visible: storyGroups.map((grps) => grps.some((g) => g.visible)),
        shellOpacity: shellMatRef.current?.opacity ?? null,
      });
    };
    const resetStory = () => {
      storyGroups.forEach((grps) => grps.forEach((g) => { g.visible = true; g.position.y = 0; dimGroup(g, 1); }));
      groups.cells.visible = showCells; groups.bracketTop.visible = showBracket; groups.bottom.visible = showBracket;
      groups.labels.visible = true;
      if (shellMatRef.current) { const op = cb.current.enclosureOpacity ?? 0.16; shellMatRef.current.opacity = op; shellMatRef.current.depthWrite = op > 0.9; }
      if (cellsDropped) { cellsDropped = false; output.cells.forEach((_, i) => setCellY(i, 0)); inst.instanceMatrix.needsUpdate = true; capInst.instanceMatrix.needsUpdate = true; }
    };

    const resize = () => {
      const w = host.clientWidth || 600, h = host.clientHeight || 420;
      renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(host);
    const prev = prevCellsRef.current;
    const animFrom = prev && prev.length === output.cells.length ? prev : null;
    const animStart = performance.now();
    prevCellsRef.current = output.cells.map((c) => ({ x: c.xMm, z: c.zMm }));
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (animFrom) {
        const t = Math.min(1, (performance.now() - animStart) / 340);
        if (t < 1) {
          const ease = 1 - Math.pow(1 - t, 3);
          output.cells.forEach((c, i) => {
            const x = animFrom[i].x + (c.xMm - animFrom[i].x) * ease;
            const z = animFrom[i].z + (c.zMm - animFrom[i].z) * ease;
            m4.makeTranslation(x, c.yMm + cellH / 2, z); inst.setMatrixAt(i, m4);
            m4.makeTranslation(x, c.yMm + cellH + 1.5, z); capInst.setMatrixAt(i, m4);
          });
          inst.instanceMatrix.needsUpdate = true; capInst.instanceMatrix.needsUpdate = true;
        }
      }
      const storyT = cb.current.storyT;
      // 暂停/scrub 静止时跳过叙事重算（dim 遍历+落位矩阵），避免主线程空转
      if (storyT != null) {
        wasStory = true;
        if (Math.abs(storyT - lastStoryT) > 0.0004) { lastStoryT = storyT; applyStory(storyT); }
      } else if (wasStory) { wasStory = false; lastStoryT = -999; resetStory(); }
      if (storyT == null) groups.guides.visible = (cb.current.explode ?? 0) > 0.02;
      controls.update(); renderer.render(scene, camera);
      if (screenshotSeq && screenshotSeq !== shotSeqRef.current) {
        shotSeqRef.current = screenshotSeq;
        const w = host.clientWidth || 600, h = host.clientHeight || 420;
        renderer.setPixelRatio(2); renderer.setSize(w, h);
        renderer.render(scene, camera);
        renderer.domElement.toBlob((blob) => {
          if (!blob) return;
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = 'pack-3d.png'; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        }, 'image/png');
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); resize();
      }
    };
    loop();
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose();
      host.removeEventListener('pointerdown', onDown, true);
      host.removeEventListener('dblclick', onDbl);
      host.removeEventListener('contextmenu', onCtx);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      removeEventListener('keydown', onKey);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh; mesh.geometry?.dispose?.();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
      });
      renderer.dispose(); host.removeChild(renderer.domElement);
    };
    // shellColor/logoText/explode 增量更新，避免重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey, output, selectedSegment, selectedCell, highlightCheck, refInfo, refVisible, refRotate90, refScale,
    interactive, viewPreset, showEnclosure, enclosureEdit, showLabels, showNumbers, showBusbar,
    wiringMode, measureMode, measureCells, selectedCells, sectionPct, screenshotSeq, selectedComponent, selectedCutout, lidClosed,
    ctrlCells, showCells, showBracket, showCutouts, showLeads, JSON.stringify(refOffset), JSON.stringify(refFlip),
    autoRotate, autoRotateSpeed, numberStyle, showGravity, renderMode, cadReady, cad.key, JSON.stringify(props.pins ?? [])]);

  useEffect(() => {
    const g = groupsRef.current; if (!g.lid || props.storyT != null) return;
    const e = explode;
    // 分步时序：前 45% 抬盖 → 中段分层 → 后段合箱（演示屏播放走此曲线）
    const lidLift = Math.min(1, e / 0.45), layerLift = Math.max(0, Math.min(1, (e - 0.3) / 0.4));
    g.lid.position.y = lidLift * 200; g.bms.position.y = layerLift * 150; g.busbar.position.y = layerLift * 100;
    if (g.leads) g.leads.position.y = layerLift * 150;
    if (g.wrap) g.wrap.position.y = layerLift * 76;
    g.bracketTop.position.y = layerLift * 52; g.bottom.position.y = -layerLift * 46;
    if (e >= 0.05) g.arrows.visible = false;
  }, [explode, inputKey, output]);

  useEffect(() => { // 透明度增量更新：拖滑杆不重建场景
    if (props.storyT != null) return; // 演示叙事自己管箱体透明度
    if (shellMatRef.current) { shellMatRef.current.opacity = enclosureOpacity; shellMatRef.current.depthWrite = enclosureOpacity > 0.9; }
    if (lidMatRef.current && lidOpacity != null) { lidMatRef.current.opacity = lidOpacity; lidMatRef.current.depthWrite = lidOpacity > 0.9; }
  }, [enclosureOpacity, lidOpacity, inputKey, output, props.storyT]);

  useEffect(() => {
    if (shellMatRef.current) shellMatRef.current.color.set(shellColor);
    const lid = groupsRef.current.lid?.getObjectByName('lidMesh') as THREE.Mesh | undefined;
    if (lid) (lid.material as THREE.MeshStandardMaterial).color.set(shellColor);
    if (logoMatRef.current) {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, 512, 128);
      ctx.fillStyle = 'rgba(28,37,48,.88)'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(logoText || 'LOGO', 256, 66);
      const tex = new THREE.CanvasTexture(canvas);
      logoMatRef.current.map?.dispose(); logoMatRef.current.map = tex; logoMatRef.current.needsUpdate = true;
    }
  }, [shellColor, logoText, inputKey, output]);

  return (
    <div ref={hostRef} className={`scene-host ${renderMode === 'showcase' ? 'showcase' : ''}`} aria-label="3D 电池包画布，可 360° 旋转、滚轮缩放、拖箭头增减电芯">
      <div ref={boxRef} className="box-select" style={{ display: 'none' }} />
    </div>
  );
}

function faceAxes(face: Face): [THREE.Vector3, THREE.Vector3] {
  // u/v 轴与 facePoint 坐标约定一致
  switch (face) {
    case 'front': case 'back': return [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)];
    case 'left': case 'right': return [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)];
    default: return [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)];
  }
}
function faceNormal(face: Face): THREE.Vector3 {
  return { front: new THREE.Vector3(0, 0, 1), back: new THREE.Vector3(0, 0, -1),
    left: new THREE.Vector3(-1, 0, 0), right: new THREE.Vector3(1, 0, 0),
    top: new THREE.Vector3(0, 1, 0), bottom: new THREE.Vector3(0, -1, 0) }[face];
}
function facePoint(face: Face, u: number, v: number, input: DesignInput, packH: number): THREE.Vector3 {
  const enc = input.enclosure, cy = enc.innerHeightMm / 2 - 8;
  switch (face) {
    case 'front': return new THREE.Vector3(u, cy + v, enc.innerDepthMm / 2 - 16);
    case 'back': return new THREE.Vector3(u, cy + v, -enc.innerDepthMm / 2 + 16);
    case 'left': return new THREE.Vector3(-enc.innerWidthMm / 2 + 16, cy + v, u);
    case 'right': return new THREE.Vector3(enc.innerWidthMm / 2 - 16, cy + v, u);
    case 'top': return new THREE.Vector3(u, packH + 16, v);
    case 'bottom': return new THREE.Vector3(u, -22, v);
  }
}
function orientToFace(obj: THREE.Object3D, face: Face) {
  if (face === 'front' || face === 'back') obj.rotation.x = Math.PI / 2;
  else if (face === 'left' || face === 'right') { obj.rotation.z = Math.PI / 2; obj.rotation.y = Math.PI / 2; }
}
