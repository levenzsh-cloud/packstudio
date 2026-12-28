import { useMemo, useState } from 'react';
import { Bot, Box, Copy, Send, Sparkles } from 'lucide-react';
import { Card, Field } from '../components/ui';
import { useStore } from '../store';
import { money } from '../types';
import { designFallback } from '../engine';

const SCENARIOS = ['叉车配重箱', '电摩/三轮', '移动电源', '户储/小柜', '电动自行车', '改装定制'];
export default function Intake() {
  const { req, setReq, candidates, setInput, setScreen, input, updateInput, refreshCandidates, toastMsg, aiConfig, setAiConfig } = useStore();
  const [aiBusy, setAiBusy] = useState(false);
  const [pendingDiff, setPendingDiff] = useState<string | null>(null);
  const [paste, setPaste] = useState('老板，我叉车要换锂电，48V 大概 200Ah，配重箱就那么大，电机 5kW，先来 10 套，多少钱？');
  const [aiMsg, setAiMsg] = useState<string[]>(['把客户微信原话贴进来，我帮你拆成需求单，缺的项我列追问清单。']);
  const missing = useMemo(() => {
    const list: [string, string][] = [
      ['weightLimit', '重量上限/配重要求（叉车要压得住）'], ['connector', '接口形式与位置（QS8/AS150/接线柱）'], ['delivery', '交期与交付地点'],
    ];
    return list.filter(([k]) => !(req as any)[k]?.trim());
  }, [req]);
  const parseWithLlm = async (): Promise<boolean> => {
    if (!aiConfig.apiKey.trim()) return false;
    setAiBusy(true);
    try {
      const res = await fetch(`${aiConfig.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiConfig.apiKey}` },
        body: JSON.stringify({
          model: aiConfig.model, temperature: 0,
          messages: [
            { role: 'system', content: '你是电池包接单助手。从客户原话抽取需求，只输出 JSON：{"voltage":数字或null,"capacityAh":数字或null,"currentA":数字或null,"quantity":数字或null,"scenario":字符串或null,"missing":["缺项中文"]}。不要计算串并与价格。' },
            { role: 'user', content: paste },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content ?? '';
      const obj = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      const patch: any = {};
      if (obj.voltage) patch.voltage = String(obj.voltage);
      if (obj.capacityAh) patch.capacity = String(obj.capacityAh);
      if (obj.currentA) patch.current = String(obj.currentA);
      if (obj.quantity) patch.quantity = String(obj.quantity);
      if (obj.scenario) patch.scenario = obj.scenario;
      setReq(patch);
      updateInput({ targetVoltageV: Number(patch.voltage ?? req.voltage) || input.targetVoltageV, targetCapacityAh: Number(patch.capacity ?? req.capacity) || input.targetCapacityAh, loadCurrentA: Number(patch.current ?? req.current) || input.loadCurrentA, quantity: Number(patch.quantity ?? req.quantity) || 1 });
      setTimeout(refreshCandidates, 50);
      setAiMsg((m) => [...m, `LLM 已拆单（${aiConfig.model}）：${JSON.stringify(patch)}。缺项：${(obj.missing ?? []).join('、') || '无'}。串并/报价仍由引擎计算。`]);
      return true;
    } catch (e) {
      setAiMsg((m) => [...m, `LLM 调用失败（${e instanceof Error ? e.message : String(e)}），已降级本地规则解析。`]);
      return false;
    } finally { setAiBusy(false); }
  };
  const parsePaste = async () => {
    if (await parseWithLlm()) return;
    const v = paste.match(/(\d+(?:\.\d+)?)\s*V/i)?.[1];
    const ah = paste.match(/(\d+(?:\.\d+)?)\s*Ah/i)?.[1];
    const kw = paste.match(/(\d+(?:\.\d+)?)\s*kW/i)?.[1];
    const qty = paste.match(/(\d+)\s*套/)?.[1];
    const patch: any = {};
    if (v) patch.voltage = v; if (ah) patch.capacity = ah; if (qty) patch.quantity = qty;
    if (kw && v) patch.current = String(Math.round((Number(kw) * 1000) / Number(v)));
    setReq(patch);
    const nv = Number(v ?? req.voltage), nah = Number(ah ?? req.capacity);
    updateInput({ targetVoltageV: nv, targetCapacityAh: nah, loadCurrentA: Number(patch.current ?? req.current) || input.loadCurrentA, quantity: Number(qty ?? req.quantity) || 1 });
    setTimeout(refreshCandidates, 50);
    setAiMsg((m) => [...m, `已拆单：${nv}V / ${nah}Ah${kw ? `，电机 ${kw}kW → 持续电流约 ${patch.current}A` : ''}。还缺 ${missing.length} 项关键参数，正式报价前建议先追问（左侧清单）。候选构型已按新需求反推 ↓`]);
  };
  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    const num = (v: string, lo: number, hi: number, label: string, key: string) => {
      const n = Number(v);
      if (!v.trim() || Number.isNaN(n) || n < lo || n > hi) e[key] = `${label}需在 ${lo}–${hi} 之间`;
    };
    num(req.voltage, 3, 1000, '电压', 'voltage'); num(req.capacity, 1, 2000, '容量', 'capacity');
    num(req.current, 1, 1000, '电流', 'current'); num(req.quantity, 1, 100000, '数量', 'quantity');
    if (!/\d+\D+\d+\D+\d+/.test(req.box)) e.box = '箱体需填长×宽×高，如 490×575×190';
    if (!req.customer.trim()) e.customer = '客户不能为空';
    return e;
  }, [req]);
  const questions = missing.map(([, q], i) => `${i + 1}. ${q}？`).join('\n');
  return (
    <div className="screen-grid intake">
      <div className="col">
        <Card title="需求单" right={<span className="chip">{missing.length ? `${missing.length} 项待确认 · 只能预估` : '可正式报价'}</span>}>
          <div className="form-grid">
            <Field label="客户"><input value={req.customer} onChange={(e) => setReq({ customer: e.target.value })} /></Field>
            <Field label="场景"><select value={req.scenario} onChange={(e) => { setReq({ scenario: e.target.value }); updateInput({ scenario: e.target.value }); }}>{SCENARIOS.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="目标电压 V"><input inputMode="decimal" value={req.voltage} onChange={(e) => setReq({ voltage: e.target.value })} /></Field>
            <Field label="目标容量 Ah"><input inputMode="decimal" value={req.capacity} onChange={(e) => setReq({ capacity: e.target.value })} /></Field>
            <Field label="持续电流 A"><input inputMode="decimal" value={req.current} onChange={(e) => setReq({ current: e.target.value })} /></Field>
            <Field label="箱体内腔 mm"><input value={req.box} onChange={(e) => setReq({ box: e.target.value })} /></Field>
            <Field label="数量（套）"><input inputMode="numeric" value={req.quantity} onChange={(e) => setReq({ quantity: e.target.value })} /></Field>
            <Field label="重量上限/配重"><input placeholder="待客户确认" value={req.weightLimit} onChange={(e) => setReq({ weightLimit: e.target.value })} /></Field>
            <Field label="接口形式/位置"><input placeholder="待客户确认" value={req.connector} onChange={(e) => setReq({ connector: e.target.value })} /></Field>
            <Field label="交期/交付"><input placeholder="待客户确认" value={req.delivery} onChange={(e) => setReq({ delivery: e.target.value })} /></Field>
          </div>
          <Field label="客户原话/备注"><textarea rows={2} value={req.note} onChange={(e) => setReq({ note: e.target.value })} /></Field>
          {Object.values(errors).map((e) => <p key={e} className="field-error">{e}</p>)}
          <button className="btn primary" disabled={Object.keys(errors).length > 0} onClick={() => {
            const box = req.box.match(/(\d+)\D+(\d+)\D+(\d+)/);
            updateInput({
              targetVoltageV: Number(req.voltage) || 48, targetCapacityAh: Number(req.capacity) || 200,
              loadCurrentA: Number(req.current) || 120, quantity: Number(req.quantity) || 1, scenario: req.scenario,
              enclosure: box ? { ...input.enclosure, innerWidthMm: +box[1], innerDepthMm: +box[2], innerHeightMm: +box[3] } : input.enclosure,
            });
            setTimeout(refreshCandidates, 50); toastMsg('需求已同步到设计与候选反推');
          }}>同步需求并反推构型</button>
        </Card>
        <Card title="缺项追问清单" right={<button className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(`王工，为把方案做准，再确认 ${missing.length} 个事：\n${questions}`); toastMsg('追问清单已复制，可粘贴发客户'); }}><Copy size={14} /> 复制发客户</button>}>
          {missing.length === 0 ? <p className="muted">关键项齐全，可出正式报价。</p> :
            <ol className="q-list">{missing.map(([k, q]) => <li key={k}>{q}</li>)}</ol>}
          <p className="muted sm">缺项未确认时报价单自动标注「预估 · 含假设」，不静默当正式价。</p>
        </Card>
      </div>
      <div className="col">
        <Card title="候选构型（需求反推）" right={<span className="chip">Best-fit</span>}>
          <div className="cand-list">
            {candidates.map((c, i) => (
              <article key={c.id} className={`cand ${i === 0 ? 'best' : ''}`}>
                <header><strong>{c.title}</strong>{i === 0 && <span className="chip accent">推荐</span>}</header>
                <p className="muted">{c.note}</p>
                {(() => { const o = designFallback(c.input); return (
                <div className="kv">
                  <span>{c.voltageV}V · {c.capacityAh}Ah · {c.energyKwh}kWh</span>
                  <span>{c.input.series}S{c.input.parallel}P · {o.metrics.cellCount} 颗 · {o.metrics.weightKg}kg</span>
                  <span>包体 {o.metrics.packWidthMm}×{o.metrics.packDepthMm}×{o.metrics.packHeightMm}mm · 最小余量 {Math.min(o.marginsMm.left, o.marginsMm.front).toFixed(0)}mm</span>
                  <span>成本约 {money(c.costCny)} · 售价约 {money(o.metrics.unitPriceCny)}</span><span>{c.fit}</span>
                </div>); })()}
                <div className="row">
                  <button className="btn" onClick={() => { setInput(c.input); toastMsg('已载入候选构型'); }}>载入此构型</button>
                  <button className="btn primary" onClick={() => { setInput(c.input); setScreen('design'); }}><Box size={15} /> 一键进设计 3D</button>
                  <button className="btn" onClick={() => { setInput(c.input); setScreen('quote'); }}>进报价</button>
                </div>
              </article>
            ))}
            {!candidates.length && <p className="muted">反推中…</p>}
          </div>
        </Card>
      </div>
      <aside className="col ai-col">
        <Card title="AI 侧栏" right={<Bot size={16} className="muted" />}>
          <div className="ai-msgs">{aiMsg.map((m, i) => <div key={i} className="ai-msg">{m}</div>)}</div>
          <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="粘贴客户原话" />
          <button className="btn primary full" disabled={aiBusy} onClick={() => void parsePaste()}>
            <Sparkles size={15} /> {aiBusy ? 'LLM 解析中…' : aiConfig.apiKey ? 'LLM 拆成需求单' : '拆成需求单（本地规则）'}</button>
          <details className="ai-config">
            <summary>AI 接口配置（OpenAI 兼容）{aiConfig.apiKey ? ' · 已配置' : ' · 未配置，本地规则降级'}</summary>
            <div className="form-grid">
              <Field label="Base URL"><input value={aiConfig.baseUrl} onChange={(e) => setAiConfig({ ...aiConfig, baseUrl: e.target.value })} /></Field>
              <Field label="模型"><input value={aiConfig.model} onChange={(e) => setAiConfig({ ...aiConfig, model: e.target.value })} /></Field>
              <Field label="API Key（只存本机）"><input type="password" autoComplete="off" value={aiConfig.apiKey} placeholder="sk-…" onChange={(e) => setAiConfig({ ...aiConfig, apiKey: e.target.value })} /></Field>
            </div>
            <p className="muted sm">Key 只存浏览器 localStorage、直连你填的接口；LLM 只理解/解释，几何/电气/报价仍走确定性引擎。改动先 diff 预览、确认才落版。</p>
          </details>
          <div className="row wrap">
            <button className="btn ghost sm" onClick={() => {
              const c = candidates[0];
              setAiMsg((m) => [...m, c ? `为什么推荐：${c.title}，${c.voltageV}V ${c.capacityAh}Ah，成本约 ${money(c.costCny)}；${c.fit}。数字来自引擎反推，非 LLM 估算。` : '候选反推中，稍后再问。']);
            }}>为什么推荐这款电芯？</button>
            <button className="btn ghost sm" onClick={() => setPendingDiff('汇流片材质 → 紫铜（BOM/校核同步重算）')}><Send size={13} /> 换铜汇流片</button>
          </div>
          {pendingDiff && (
            <div className="ref-info"><strong>待确认改动</strong><p>{pendingDiff}</p>
              <div className="row">
                <button className="btn sm primary" onClick={() => { updateInput({ busbar: { ...input.busbar, material: 'copper' } }); setPendingDiff(null); setAiMsg((m) => [...m, '已应用：汇流片换紫铜（撤销可回退）。']); }}>确认应用</button>
                <button className="btn ghost sm" onClick={() => setPendingDiff(null)}>取消</button>
              </div></div>
          )}
          <p className="muted sm">{aiConfig.apiKey ? 'LLM 已配置：自然语言拆单走接口，计算走引擎。' : '未配置 LLM：本地规则解析降级，明示不冒充 AI。'}</p>
        </Card>
      </aside>
    </div>
  );
}
