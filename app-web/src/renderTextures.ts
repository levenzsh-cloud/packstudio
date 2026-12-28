// 程序化贴图（全部自绘 Canvas，无第三方素材/商标）：质感档材质仿真用。
import * as THREE from 'three';
import type { CellSpec } from './types';

function make(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
const rnd = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

/** 圆柱电芯 PVC 套膜：品牌色渐变 + 通用文字 + 极性环（OpenPack 自有文案）。 */
export function cellSleeveTexture(cell: CellSpec, size = 512): THREE.CanvasTexture {
  const model = (cell.name.match(/\d{4,5}/)?.[0]) ?? (cell.form === 'cylindrical' ? 'CELL' : 'PRISM');
  const base = cell.chemistry === 'NCM' ? ['#7a4fa3', '#4a2d70'] : ['#1f7ad1', '#0d4a86'];
  return make(size, size, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, base[1]); g.addColorStop(0.28, base[0]); g.addColorStop(0.52, base[1]);
    g.addColorStop(0.78, base[0]); g.addColorStop(1, base[1]);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    // 极性环：顶部红环 + 白色绝缘带，底部黑环
    c.fillStyle = '#d9534f'; c.fillRect(0, 0, w, h * 0.045);
    c.fillStyle = '#f2f4f7'; c.fillRect(0, h * 0.045, w, h * 0.03);
    c.fillStyle = '#14181f'; c.fillRect(0, h * 0.955, w, h * 0.045);
    // 高光竖条（套膜反光）
    const hg = c.createLinearGradient(0, 0, w, 0);
    hg.addColorStop(0.18, 'rgba(255,255,255,0)'); hg.addColorStop(0.26, 'rgba(255,255,255,.20)');
    hg.addColorStop(0.34, 'rgba(255,255,255,0)'); hg.addColorStop(0.68, 'rgba(255,255,255,0)');
    hg.addColorStop(0.76, 'rgba(255,255,255,.16)'); hg.addColorStop(0.84, 'rgba(255,255,255,0)');
    c.fillStyle = hg; c.fillRect(0, 0, w, h);
    // 两列印刷文字（环绕一周可见）
    for (const x0 of [w * 0.08, w * 0.58]) {
      c.fillStyle = 'rgba(255,255,255,.95)';
      c.font = `700 ${size * 0.062}px sans-serif`; c.fillText('OpenPack', x0, h * 0.24);
      c.font = `600 ${size * 0.05}px sans-serif`; c.fillStyle = 'rgba(255,255,255,.82)';
      c.fillText(`Cell ${model}`, x0, h * 0.33);
      c.font = `${size * 0.042}px sans-serif`;
      c.fillText(`${cell.nominalVoltageV}V · ${cell.capacityAh}Ah`, x0, h * 0.42);
      c.fillText(cell.chemistry, x0, h * 0.5);
      c.font = `700 ${size * 0.07}px sans-serif`; c.fillStyle = '#ffd9d6';
      c.fillText('+', x0, h * 0.16);
      // 通用二维码式方块（装饰，非真实码）
      const r = rnd(model.length * 977 + x0);
      c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(x0, h * 0.6, size * 0.16, size * 0.16);
      c.fillStyle = '#10202f';
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++)
        if (r() > 0.52) c.fillRect(x0 + i * size * 0.02, h * 0.6 + j * size * 0.02, size * 0.018, size * 0.018);
      c.fillStyle = 'rgba(255,255,255,.55)'; c.font = `${size * 0.03}px sans-serif`;
      c.fillText('Li-ion  Made for pack design', x0, h * 0.86);
    }
  });
}

/** 方壳铝壳拉丝。 */
export function brushedTexture(size = 256): THREE.CanvasTexture {
  return make(size, size, (c, w, h) => {
    c.fillStyle = '#c7ced6'; c.fillRect(0, 0, w, h);
    const r = rnd(4242);
    for (let i = 0; i < 900; i++) {
      const y = r() * h; c.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(90,100,112,.16)';
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y + (r() - 0.5) * 2); c.stroke();
    }
    c.fillStyle = 'rgba(70,80,92,.55)'; c.font = `600 ${size * 0.055}px sans-serif`;
    c.fillText('OpenPack Cell', size * 0.08, h * 0.3);
    c.font = `${size * 0.045}px sans-serif`; c.fillText('AL SHELL · LFP', size * 0.08, h * 0.4);
  });
}

/** 箱体喷塑颗粒（浅灰噪声，靠材质 color 染色）。 */
export function powderTexture(size = 256): THREE.CanvasTexture {
  return make(size, size, (c, w, h) => {
    c.fillStyle = '#e8eaec'; c.fillRect(0, 0, w, h);
    const r = rnd(1357);
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.5)' : 'rgba(60,66,74,.28)';
      c.fillRect(r() * w, r() * h, 1.4, 1.4);
    }
  });
}

/** BMS PCB：绿板 + 走线 + 焊盘 + 丝印。 */
export function pcbTexture(size = 512): THREE.CanvasTexture {
  return make(size, size * 0.62, (c, w, h) => {
    c.fillStyle = '#14532d'; c.fillRect(0, 0, w, h);
    const r = rnd(777);
    c.strokeStyle = 'rgba(74,222,128,.4)'; c.lineWidth = 2;
    for (let i = 0; i < 46; i++) {
      let x = r() * w, y = r() * h; c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 3; k++) { if (r() > 0.5) x += (r() - 0.5) * w * 0.4; else y += (r() - 0.5) * h * 0.4; c.lineTo(x, y); }
      c.stroke();
    }
    for (let i = 0; i < 90; i++) {
      c.fillStyle = r() > 0.4 ? '#d8b25a' : '#c9ced6';
      c.beginPath(); c.arc(r() * w, r() * h, 2.6, 0, Math.PI * 2); c.fill();
    }
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.6;
    for (let i = 0; i < 7; i++) c.strokeRect(w * (0.06 + i * 0.13), h * 0.14, w * 0.1, h * 0.3);
    c.fillStyle = '#fff'; c.font = `700 ${size * 0.052}px sans-serif`;
    c.fillText('BMS', w * 0.05, h * 0.82);
    c.font = `${size * 0.034}px sans-serif`; c.fillText('OpenPack · balance + protection', w * 0.05, h * 0.92);
  });
}

/** 镍带/汇流片焊点纹理（浅底 + 焊点圆，靠 color 染色）。 */
export function weldTexture(size = 256): THREE.CanvasTexture {
  return make(size, size, (c, w, h) => {
    c.fillStyle = '#f0f1f3'; c.fillRect(0, 0, w, h);
    const r = rnd(99);
    for (let i = 0; i < 500; i++) { c.fillStyle = 'rgba(120,128,138,.12)'; c.fillRect(r() * w, r() * h, 2, 1); }
    for (const fx of [0.22, 0.5, 0.78]) for (const fy of [0.3, 0.7]) {
      const g = c.createRadialGradient(w * fx, h * fy, 1, w * fx, h * fy, size * 0.055);
      g.addColorStop(0, 'rgba(70,76,84,.85)'); g.addColorStop(0.6, 'rgba(140,148,158,.5)'); g.addColorStop(1, 'rgba(140,148,158,0)');
      c.fillStyle = g; c.beginPath(); c.arc(w * fx, h * fy, size * 0.055, 0, Math.PI * 2); c.fill();
    }
  });
}

/** 支架/环氧盖板孔板：单孔 tile，repeat=列×行，alphaTest 镂空。 */
export function holePlateTexture(kind: 'bracket' | 'epoxy', prismatic: boolean, size = 128): THREE.CanvasTexture {
  const tex = make(size, size, (c, w, h) => {
    c.fillStyle = kind === 'bracket' ? '#262b33' : '#c9a86a'; c.fillRect(0, 0, w, h);
    if (kind === 'bracket') { // 哑光塑料微噪
      const r = rnd(31);
      for (let i = 0; i < 500; i++) { c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(r() * w, r() * h, 1.5, 1.5); }
    }
    c.strokeStyle = kind === 'bracket' ? 'rgba(255,255,255,.14)' : 'rgba(120,80,20,.35)';
    c.lineWidth = 3; c.strokeRect(1.5, 1.5, w - 3, h - 3);
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    if (prismatic) c.roundRect(w * 0.14, h * 0.2, w * 0.72, h * 0.6, 8);
    else c.arc(w / 2, h / 2, w * 0.4, 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = kind === 'bracket' ? 'rgba(0,0,0,.6)' : 'rgba(120,80,20,.6)'; c.lineWidth = 4;
    c.beginPath();
    if (prismatic) c.roundRect(w * 0.14, h * 0.2, w * 0.72, h * 0.6, 8);
    else c.arc(w / 2, h / 2, w * 0.4, 0, Math.PI * 2);
    c.stroke();
  });
  return tex;
}

/** 地面径向暗影/辉光（接触阴影感）。 */
export function radialTexture(inner: string, outer: string, size = 256): THREE.CanvasTexture {
  const tex = make(size, size, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    g.addColorStop(0, inner); g.addColorStop(1, outer);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** 铭牌：拉丝铝 + 印刷参数（通用文案）。 */
export function nameplateTexture(label: string, size = 512): THREE.CanvasTexture {
  return make(size, size * 0.42, (c, w, h) => {
    c.fillStyle = '#d5dae0'; c.fillRect(0, 0, w, h);
    const r = rnd(5150);
    for (let i = 0; i < 400; i++) { c.strokeStyle = 'rgba(120,128,138,.18)'; const y = r() * h; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.strokeStyle = '#5a6470'; c.lineWidth = 4; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#1c2530'; c.font = `700 ${size * 0.07}px sans-serif`;
    c.fillText(label || 'OpenPack', 36, h * 0.42);
    c.font = `${size * 0.045}px sans-serif`; c.fillStyle = '#43505e';
    c.fillText('Li-ion Battery Pack · IP54', 36, h * 0.68);
    c.fillText('SN OP-2026-0001', 36, h * 0.88);
    // 条码（自绘竖条）
    let bx = w * 0.68; const br = rnd(777);
    c.fillStyle = '#141a22';
    while (bx < w * 0.94) { const bw = 2 + br() * 7; if (br() > 0.35) c.fillRect(bx, h * 0.18, bw, h * 0.58); bx += bw + 2 + br() * 4; }
  });
}

/** 电压表/显示屏界面：数码读数 + 电量条（自绘 UI）。 */
export function meterTexture(kind: 'voltmeter' | 'display', size = 384): THREE.CanvasTexture {
  return make(size, size * 0.66, (c, w, h) => {
    c.fillStyle = '#06121e'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#38bdf8'; c.font = `700 ${size * 0.2}px monospace`;
    c.fillText(kind === 'voltmeter' ? '51.2' : '98%', w * 0.1, h * 0.52);
    c.font = `${size * 0.07}px sans-serif`; c.fillStyle = '#7dd3fc';
    c.fillText(kind === 'voltmeter' ? 'V  DC' : 'SOC · 195Ah', w * 0.12, h * 0.74);
    c.fillStyle = 'rgba(56,189,248,.25)'; c.fillRect(w * 0.1, h * 0.84, w * 0.8, h * 0.07);
    c.fillStyle = '#3ecf6e'; c.fillRect(w * 0.1, h * 0.84, w * 0.72, h * 0.07);
  });
}

/** 粗糙度/凹凸噪声图（灰度，linear 空间）：喷塑/磨砂表面微观起伏。 */
export function noiseBumpTexture(size = 256, contrast = 0.5): THREE.CanvasTexture {
  const tex = make(size, size, (c, w, h) => {
    c.fillStyle = '#808080'; c.fillRect(0, 0, w, h);
    const r = rnd(2468);
    for (let i = 0; i < 14000; i++) {
      const v = 128 + (r() - 0.5) * 255 * contrast;
      c.fillStyle = `rgb(${v|0},${v|0},${v|0})`;
      c.fillRect(r() * w, r() * h, 1.6, 1.6);
    }
  });
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
/** 拉丝粗糙度图：水平细纹（方壳/铭牌各向异性感）。 */
export function brushedRoughTexture(size = 256): THREE.CanvasTexture {
  const tex = make(size, size, (c, w, h) => {
    c.fillStyle = '#5a5a5a'; c.fillRect(0, 0, w, h);
    const r = rnd(8642);
    for (let i = 0; i < 1600; i++) {
      const v = 60 + r() * 90;
      c.strokeStyle = `rgb(${v|0},${v|0},${v|0})`;
      const y = r() * h; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y + (r() - 0.5) * 1.5); c.stroke();
    }
  });
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
/** 工作台面：深灰哑光 + 细微划痕（场景参照，模型不漂浮）。 */
export function benchTexture(size = 512): THREE.CanvasTexture {
  return make(size, size, (c, w, h) => {
    c.fillStyle = '#4b525c'; c.fillRect(0, 0, w, h);
    const r = rnd(1123);
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.14)';
      c.fillRect(r() * w, r() * h, 1.6, 1.6);
    }
    for (let i = 0; i < 60; i++) {
      c.strokeStyle = 'rgba(200,210,220,.07)'; c.lineWidth = 1;
      const x = r() * w, y = r() * h;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 160, y + (r() - 0.5) * 30); c.stroke();
    }
  });
}
/** 背景竖向渐变（质感档影棚感）。 */
export function gradientTexture(top: string, mid: string, bottom: string): THREE.CanvasTexture {
  const tex = make(16, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(1, bottom);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
