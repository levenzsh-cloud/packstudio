import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, Film, Link2, Pause, Play, Repeat, UserCheck } from 'lucide-react';
import { download } from '../share';
import PackScene from '../components/PackScene';
import { Card, Field, Seg } from '../components/ui';
import { designFallback } from '../engine';
import { encodeShare } from '../share';
import { useStore } from '../store';
import { MATERIAL_META, money, type DesignInput } from '../types';

const STEP_SECONDS = 2.4; // 每步时长（1× 速度）

export default function Demo() {
  const s = useStore();
  const { input, output } = s;
  const m = output.metrics;
  // 叙事时间轴 t∈[0,8)：整数=步，小数=步内进度；默认停在英雄步整包
  const [t, setT] = useState(7.6);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(true);
  const [mode, setMode] = useState<'story' | 'explode'>('story');
  const [confirmName, setConfirmName] = useState('');
  const [recording, setRecording] = useState(false);
  const [withSpec, setWithSpec] = useState(true);
  const [showAnnot, setShowAnnot] = useState(true);
  const [demoRender, setDemoRender] = useState<'engineering' | 'showcase'>('showcase'); // 演示屏默认质感档
  const tRef = useRef(t); tRef.current = t;
  const step = Math.max(0, Math.min(7, Math.floor(t)));

  const busMat = MATERIAL_META[input.busbar.material];
  const steps = useMemo(() => [
    { title: '箱体', spec: `钣金喷塑 · 内腔 ${input.enclosure.innerWidthMm}×${input.enclosure.innerDepthMm}×${input.enclosure.innerHeightMm}mm`,
      sub: `先定箱体：内腔 ${input.enclosure.innerWidthMm}×${input.enclosure.innerDepthMm}×${input.enclosure.innerHeightMm}mm，余量自动校核。` },
    { title: '支架', spec: input.bracket.enabled ? `${input.arrangement === 'straight' ? '直排' : '错排'}支架 · 壁厚 ${input.bracket.wallMm}mm` : '无支架方案',
      sub: input.bracket.enabled ? '支架定位每一颗电芯，间距与膨胀预留一次到位。' : '本方案未启用支架，电芯靠包覆固定。' },
    { title: '电芯阵列', spec: `${input.series}S${input.parallel}P · ${m.cellCount} 支 ${input.cell.name}`,
      sub: `${m.cellCount} 支电芯逐组落位，${input.series} 串 ${input.parallel} 并，极性自动交替。` },
    { title: '汇流片', spec: `${busMat.label} ${input.busbar.widthMm}×${input.busbar.thicknessMm}mm · 载流逐段校核`,
      sub: `${busMat.label}汇流片按串并顺序连接，每段电流与温升都算过。` },
    { title: '采样线 / BMS', spec: `保护板贴${{ back: '后壁', front: '前壁', left: '左壁', right: '右壁', top: '顶面', bottom: '底面' }[input.bms?.face ?? 'back']} · ${output.balanceLeads.length} 路采样`,
      sub: `采样线按线序收拢进 BMS，${output.balanceLeads.length} 路电压逐点可查，防接错。` },
    { title: '包覆绝缘', spec: input.wrap?.enabled ? `环氧板 ${input.wrap.epoxyMm}mm · 泡棉 ${input.wrap.foamMm}mm · 外壳 ${input.wrap.shellMm}mm` : '未启用包覆',
      sub: '环氧绝缘板盖住端子面，泡棉缓冲，外壳包覆防短路。' },
    { title: '箱盖合盖', spec: '密封条 · 快拆螺栓 · 配件开孔对位',
      sub: '箱盖落下合箱，显示屏与接口开孔一次对位。' },
    { title: '整包交付', spec: `${m.voltageV}V · ${m.capacityAh}Ah · ${m.energyKwh}kWh · ${m.weightKg}kg`,
      sub: `整包 ${m.voltageV}V ${m.capacityAh}Ah，共 ${m.energyKwh}kWh，报价 ${money(m.unitPriceCny)}/台。` },
  ], [input, m, busMat, output.balanceLeads.length]);
  const cur = steps[step];

  // 播放时钟
  useEffect(() => {
    if (!playing || mode !== 'story') return;
    let raf = 0; let last = performance.now(); let lastUi = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      let next = tRef.current + dt * speed / STEP_SECONDS;
      if (next >= 8) {
        if (loop) next = next % 8;
        else { next = 7.999; setPlaying(false); }
      }
      tRef.current = next;
      // UI 状态 10Hz 节流：3D 叙事读 ref 每帧平滑，React 不必 60fps 重渲染
      if (now - lastUi > 100) { lastUi = now; setT(next); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, loop, mode]);

  const playStory = () => {
    setMode('story');
    if (!playing && tRef.current >= 7) setT(0); // 英雄步点播放 = 从头装配
    setPlaying(!playing);
  };
  const gotoStep = (i: number) => { setMode('story'); setPlaying(false); setT(Math.max(0, Math.min(7, i)) + 0.62); };

  // 合成画布：WebGL 画面 + 标注卡 + 字幕 + 进度（录制/PNG 共用，所见即所得）
  const drawComposite = (ctx: CanvasRenderingContext2D, W: number, H: number, tt: number) => {
    const gl = document.querySelector<HTMLCanvasElement>('.scene-host canvas');
    ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, W, H);
    if (gl) {
      const scale = Math.max(W / gl.width, H / gl.height);
      const dw = gl.width * scale, dh = gl.height * scale;
      ctx.drawImage(gl, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }
    const st = steps[Math.min(7, Math.floor(tt))];
    const cardX = W - 430, cardY = 90 + Math.min(7, Math.floor(tt)) * 34;
    ctx.fillStyle = 'rgba(16,21,30,.88)';
    ctx.beginPath(); ctx.roundRect(cardX, cardY, 380, 104, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(120,140,170,.5)'; ctx.stroke();
    ctx.fillStyle = '#f5b83d'; ctx.beginPath(); ctx.arc(cardX - 44, cardY + 52, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(245,184,61,.8)'; ctx.beginPath(); ctx.moveTo(cardX - 37, cardY + 52); ctx.lineTo(cardX, cardY + 52); ctx.stroke();
    ctx.fillStyle = '#e6ebf2'; ctx.font = '700 34px sans-serif'; ctx.fillText(st.title, cardX + 26, cardY + 48);
    ctx.fillStyle = '#9fb0c3'; ctx.font = '24px sans-serif';
    ctx.fillText(st.spec.length > 30 ? st.spec.slice(0, 30) + '…' : st.spec, cardX + 26, cardY + 86);
    // 字幕条
    ctx.fillStyle = 'rgba(8,11,16,.82)';
    ctx.beginPath(); ctx.roundRect(60, H - 128, W - 120, 56, 12); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '600 27px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(st.sub, W / 2, H - 92); ctx.textAlign = 'left';
    // 进度
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(60, H - 48, W - 120, 6);
    ctx.fillStyle = '#3ecf6e'; ctx.fillRect(60, H - 48, (W - 120) * tt / 8, 6);
    if (withSpec && Math.floor(tt) >= 7) {
      ctx.fillStyle = 'rgba(16,21,30,.9)';
      ctx.beginPath(); ctx.roundRect(60, 70, 400, 196, 16); ctx.fill();
      ctx.fillStyle = '#e6ebf2'; ctx.font = '700 32px sans-serif';
      ctx.fillText(`${input.series}S${input.parallel}P · ${m.voltageV}V ${m.capacityAh}Ah`, 90, 122);
      ctx.fillStyle = '#9fb0c3'; ctx.font = '25px sans-serif';
      ctx.fillText(`能量 ${m.energyKwh}kWh · 重量 ${m.weightKg}kg`, 90, 166);
      ctx.fillText(`外形 ${m.packWidthMm}×${m.packDepthMm}×${m.packHeightMm}mm`, 90, 204);
      ctx.fillText(`售价 ${money(m.unitPriceCny)}/台`, 90, 242);
    }
  };

  const exportWebm = async () => {
    if (typeof MediaRecorder === 'undefined') { s.toastMsg('当前浏览器不支持 MediaRecorder，无法导出 webm'); return; }
    setRecording(true); setPlaying(false); setMode('story');
    const W = 1280, H = 720;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const stream = canvas.captureStream(30);
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((x) => MediaRecorder.isTypeSupported(x)) ?? '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise<void>((resolve) => { rec.onstop = () => resolve(); });
    rec.start(200);
    const totalMs = STEP_SECONDS * 8 * 1000 / speed;
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const tt = Math.min(7.999, (now - t0) / totalMs * 8);
        setT(tt);
        drawComposite(ctx, W, H, tt);
        if (tt < 7.99) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    await new Promise((r) => setTimeout(r, 300));
    rec.stop(); await done;
    download(`装配演示-${input.series}S${input.parallel}P.webm`, new Blob(chunks, { type: 'video/webm' }));
    setRecording(false);
    s.toastMsg('演示 webm 已导出（含标注卡与字幕）');
  };

  const exportPng = () => {
    const W = 1600, H = 1000;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    drawComposite(canvas.getContext('2d')!, W, H, tRef.current);
    canvas.toBlob((blob) => {
      if (blob) { download(`演示截图-${input.series}S${input.parallel}P.png`, blob); s.toastMsg('演示 PNG 已导出'); }
    }, 'image/png');
  };

  const compareInput: DesignInput = useMemo(() => ({ ...input, arrangement: s.compareArrangement }), [input, s.compareArrangement]);
  const compareOut = useMemo(() => designFallback(compareInput, { balanceFixed: s.balanceFixed }), [compareInput, s.balanceFixed]);
  const shareUrl = `${location.origin}${location.pathname}#p=${encodeShare(input, { shellColor: s.shellColor, logoText: s.logoText })}`;
  const rows: [string, string, string][] = [
    ['排法', input.arrangement === 'straight' ? '直排' : '错排', s.compareArrangement === 'straight' ? '直排' : '错排'],
    ['外形 mm', `${m.packWidthMm}×${m.packDepthMm}`, `${compareOut.metrics.packWidthMm}×${compareOut.metrics.packDepthMm}`],
    ['重量', `${m.weightKg}kg`, `${compareOut.metrics.weightKg}kg`],
    ['成本', money(m.costCny), money(compareOut.metrics.costCny)],
    ['售价', money(m.unitPriceCny), money(compareOut.metrics.unitPriceCny)],
    ['箱体余量', `${Math.min(output.marginsMm.left, output.marginsMm.front).toFixed(0)}mm`, `${Math.min(compareOut.marginsMm.left, compareOut.marginsMm.front).toFixed(0)}mm`],
  ];
  return (
    <div className="screen-grid demo">
      <div className="col wide">
        <div className="canvas-wrap tall demo-stage">
          <PackScene input={input} output={output} explode={mode === 'explode' ? s.explode : 0}
            shellColor={s.shellColor} logoText={s.logoText}
            renderMode={demoRender} enclosureOpacity={input.enclosure.opacity ?? 0.16} lidOpacity={input.enclosure.lidOpacity}
            storyT={mode === 'story' ? t : null}
            selectedSegment={s.selectedSegment} onSelectSegment={(id) => s.set({ selectedSegment: id })} />
          {/* 右侧标注卡（引线圆点对齐高保真原型） */}
          {mode === 'story' && showAnnot && (
            <div className="demo-annot" style={{ top: `${Math.min(46, 10 + step * 5)}%` }} data-testid="demo-annot">
              <span className="demo-annot-dot" />
              <strong data-testid="demo-step-title">{step + 1}/8 · {cur.title}</strong>
              <span>{cur.spec}</span>
            </div>
          )}
          {mode === 'story' && step === 7 && withSpec && (
            <div className="demo-spec" data-testid="demo-spec">
              <strong>{input.series}S{input.parallel}P · {m.voltageV}V {m.capacityAh}Ah</strong>
              <span>能量 {m.energyKwh}kWh · 重量 {m.weightKg}kg</span>
              <span>外形 {m.packWidthMm}×{m.packDepthMm}×{m.packHeightMm}mm · 售价 {money(m.unitPriceCny)}/台</span>
            </div>
          )}
          {mode === 'story' && <div className="demo-subtitle" data-testid="demo-subtitle">{cur.sub}</div>}
          <div className="explode-bar demo-controls">
            <button className="btn sm primary" data-testid="demo-play" onClick={playStory}>
              {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? '暂停' : '播放装配演示'}
            </button>
            <button className={`btn sm ${showAnnot ? 'primary' : ''}`} data-testid="demo-annot-toggle" onClick={() => setShowAnnot(!showAnnot)}>标注</button>
            <button className="btn sm" data-testid="demo-prev" aria-label="上一步" onClick={() => gotoStep(step - 1)}><ChevronLeft size={14} /></button>
            <button className="btn sm" data-testid="demo-next" aria-label="下一步" onClick={() => gotoStep(step + 1)}><ChevronRight size={14} /></button>
            <input type="range" min={0} max={7.999} step={0.01} value={t} aria-label="演示进度" data-testid="demo-scrub"
              onChange={(e) => { setMode('story'); setPlaying(false); setT(Number(e.target.value)); }} />
            <Seg value={String(speed)} onChange={(v) => setSpeed(Number(v))}
              options={[{ v: '0.5', label: '0.5×' }, { v: '1', label: '1×' }, { v: '2', label: '2×' }]} />
            <button className={`btn sm ${loop ? 'primary' : ''}`} title="循环播放" onClick={() => setLoop(!loop)}>
              <Repeat size={13} /> 循环</button>
            <button className="btn sm" disabled={recording} onClick={() => void exportWebm()}>
              <Film size={14} /> {recording ? '录制中…' : '导出 webm'}</button>
            <button className="btn sm" onClick={exportPng}><Camera size={14} /> PNG</button>
          </div>
        </div>
        <div className="row wrap demo-steps">
          {steps.map((st, i) => (
            <button key={st.title} className={`tool-btn ${mode === 'story' && step === i ? 'on' : ''}`}
              onClick={() => gotoStep(i)}>{i + 1} {st.title}</button>
          ))}
          <span className="chip">爆炸视图</span>
          <input type="range" min={0} max={1} step={0.01} value={s.explode} aria-label="爆炸程度" style={{ width: 160 }}
            onChange={(e) => { setMode('explode'); setPlaying(false); s.set({ explode: Number(e.target.value) }); }} />
          <span>{Math.round(s.explode * 100)}%</span>
          <label className="check-row sm"><input type="checkbox" checked={withSpec}
            onChange={(e) => setWithSpec(e.target.checked)} /> 截图带规格卡</label>
          <Seg value={demoRender} onChange={(v) => setDemoRender(v as 'engineering' | 'showcase')}
            options={[{ v: 'showcase', label: '质感' }, { v: 'engineering', label: '工程' }]} />
        </div>
        <Card title="双方案对比" right={
          <Seg value={s.compareArrangement} onChange={(v) => s.set({ compareArrangement: v })}
            options={[{ v: 'straight', label: '对比直排' }, { v: 'staggered', label: '对比错排' }]} />}>
          <table className="tbl"><thead><tr><th>项</th><th>当前方案</th><th>对比方案</th></tr></thead>
            <tbody>{rows.map(([k, a, b]) => <tr key={k}><td>{k}</td><td>{a}</td><td className={a !== b ? 'diff' : ''}>{b}</td></tr>)}</tbody></table>
          <p className="muted sm">对比方案与当前方案同电芯/串并/材质，仅排法不同；设计屏改材质后此处同步。</p>
        </Card>
      </div>
      <div className="col">
        <Card title="外壳与品牌">
          <Field label="外壳颜色"><span className="row">
            <input type="color" value={s.shellColor} onChange={(e) => s.set({ shellColor: e.target.value })} />
            {['#2f6f4f', '#274b73', '#8a3324', '#3a3f47', '#c8a028'].map((c) => (
              <button key={c} className="color-dot" style={{ background: c }} aria-label={`外壳色 ${c}`} onClick={() => s.set({ shellColor: c })} />
            ))}</span></Field>
          <Field label="LOGO 文字"><input value={s.logoText} onChange={(e) => s.set({ logoText: e.target.value })} /></Field>
        </Card>
        <Card title="分享给客户">
          <p className="muted">方案压进链接（#p=），微信发一条对方打开即还原，不登录、不经服务器。</p>
          <input readOnly value={shareUrl} onFocus={(e) => e.target.select()} aria-label="分享链接" />
          <button className="btn primary full" onClick={async () => {
            history.replaceState(null, '', shareUrl);
            try { await navigator.clipboard.writeText(shareUrl); s.toastMsg('分享链接已复制'); }
            catch { s.toastMsg('已写入地址栏，请手动复制'); }
          }}><Link2 size={15} /> 复制分享链接</button>
        </Card>
        <Card title="客户确认记录">
          <div className="row">
            <input placeholder="确认人姓名" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
            <button className="btn" onClick={() => {
              if (!confirmName.trim()) { s.toastMsg('请填确认人姓名'); return; }
              s.set({ confirmations: [{ name: confirmName.trim(), at: new Date().toLocaleString('zh-CN'), version: `${input.series}S${input.parallel}P ${m.voltageV}V${m.capacityAh}Ah` }, ...s.confirmations] });
              setConfirmName(''); s.toastMsg('已记录客户确认（本地留痕）');
            }}><UserCheck size={15} /> 确认此版</button>
          </div>
          <ul className="confirm-list">
            {s.confirmations.map((c, i) => <li key={i}><strong>{c.name}</strong> · {c.version}<span>{c.at}</span></li>)}
            {!s.confirmations.length && <li className="muted">暂无确认记录。确认后改版应生成新版本并提示差异。</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
