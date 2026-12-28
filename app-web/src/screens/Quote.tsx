import { useRef, useState } from 'react';
import JSZip from 'jszip';
import { Download, FileArchive, Printer } from 'lucide-react';
import { Card } from '../components/ui';
import { download } from '../share';
import { useStore } from '../store';
import { money, normInput } from '../types';

export default function Quote() {
  const s = useStore();
  const { output } = s;
  const input = normInput(s.input);
  const bom = output.bom.map((b) => ({ ...b, source: s.bomSource[b.name] ?? b.source }));
  const owned = bom.filter((b) => b.source === 'owned'), purchase = bom.filter((b) => b.source === 'purchase');
  const unchecked = output.quote.missingItems.filter((i) => !s.missingChecked[i]);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [marginFloor, setMarginFloor] = useState(() => Number(localStorage.getItem('packengine.marginFloor') ?? 15));
  const [pdfBusy, setPdfBusy] = useState(false);
  const assemblySheet = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>装配单 ${input.series}S${input.parallel}P</title>
<style>body{font-family:sans-serif;margin:24px;line-height:1.7}h1{font-size:20px}li{margin:4px 0}.warn{color:#b91c1c}</style></head><body>
<h1>装配单 · ${input.scenario} ${input.series}S${input.parallel}P</h1>
<p>${input.cell.name} 共 ${output.metrics.cellCount} 颗 · ${output.metrics.voltageV}V ${output.metrics.capacityAh}Ah · 包体 ${output.metrics.packWidthMm}×${output.metrics.packDepthMm}×${output.metrics.packHeightMm}mm</p>
<ol>
<li>按接线示意图逐颗入支架，核对编号与极性（红正蓝负），错一颗整串报废。</li>
<li>点焊/锁付汇流片（${input.busbar.widthMm}×${input.busbar.thicknessMm}mm），先并联排后串联片，绝缘垫齐全。</li>
<li>采样线按 B0→B${input.series} 顺序接，插 BMS 前万用表逐 pin 核对应测电压（见 pinout 表），电压须单调递增。</li>
<li>总正/总负引出，绝缘耐压与内阻抽测，BMS 参数按 ${input.series}S ${input.loadCurrentA}A 写入。</li>
<li>合箱前拍照留档，贴一物一码标签，记录电芯批次与装配人。</li>
</ol>
<p class="warn">校核未全过项：${output.checks.filter((c) => c.status !== 'pass').map((c) => c.title).join('、') || '无'}。未过项未处理不得出厂。</p>
</body></html>`;
  const exportPdf = async () => {
    if (!sheetRef.current) return;
    setPdfBusy(true);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
      const canvas = await html2canvas(sheetRef.current, { scale: 2, backgroundColor: '#ffffff' });
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
      const w = 190, h = (canvas.height / canvas.width) * w;
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 10, 10, w, Math.min(h, 277));
      pdf.save(`报价单-${input.series}S${input.parallel}P.pdf`);
      s.toastMsg('报价单 PDF 已生成下载');
    } catch (e) { s.toastMsg(`PDF 生成失败：${e instanceof Error ? e.message : String(e)}`); }
    finally { setPdfBusy(false); }
  };
  const workshopZip = async () => {
    const zip = new JSZip();
    const failed = output.checks.filter((c) => c.status !== 'pass');
    zip.file('说明.txt', `OpenPack 出车间包\n方案：${input.scenario} ${input.series}S${input.parallel}P ${output.metrics.voltageV}V ${output.metrics.capacityAh}Ah\n引擎：${output.engineVersion}（TypeScript 引擎）\n校核未全过项：\n${failed.length ? failed.map((c) => `- [${c.status}] ${c.title}：${c.detail}`).join('\n') : '无'}\n报价未含项：${unchecked.join('、') || '无'}`);
    zip.file('工程报告.html', output.exports.reportHtml);
    zip.file('接线示意图.svg', output.wiring.svg);
    zip.file('汇流排1比1纸样.html', output.exports.busbarTemplateHtml);
    zip.file('排布展开.dxf', output.exports.dxf);
    zip.file('支架参考.stl', output.exports.stl);
    zip.file('BOM.csv', output.exports.bomCsv);
    zip.file('工程.json', output.exports.projectJson);
    zip.file('装配单.html', assemblySheet);
    // 分件导出：支架/层间隔板/元器件各一份 STL（盒体近似，车间核对尺寸）
    const boxStl = (name: string, w: number, d: number, h: number) =>
      `solid ${name}\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 ${h}\n   vertex ${w} 0 ${h}\n   vertex ${w} ${d} ${h}\n  endloop\n endfacet\n facet normal 0 0 -1\n  outer loop\n   vertex 0 0 0\n   vertex ${w} ${d} 0\n   vertex ${w} 0 0\n  endloop\n endfacet\nendsolid ${name}\n`;
    zip.file('分件/电芯支架.stl', output.exports.stl);
    if (input.layers > 1) zip.file('分件/层间隔板.stl', boxStl('separator', output.metrics.packWidthMm - 10, output.metrics.packDepthMm - 10, 3));
    input.components.forEach((c, i) => zip.file(`分件/${String(i + 1).padStart(2, '0')}-${c.label}.stl`, boxStl(c.kind, c.widthMm, c.heightMm, c.depthMm)));
    if (input.bms) zip.file('分件/BMS保护板.stl', boxStl('bms', input.bms.widthMm, input.bms.heightMm, input.bms.thicknessMm));
    const blob = await zip.generateAsync({ type: 'blob' });
    download(`出车间包-${input.series}S${input.parallel}P.zip`, blob);
    s.toastMsg('出车间包 ZIP 已生成下载');
  };
  const bomTable = (rows: typeof bom, title: string) => (
    <Card title={title} right={<span className="chip">{money(rows.reduce((a, b) => a + b.amountCny, 0))}</span>}>
      <table className="tbl"><thead><tr><th>物料</th><th>规格</th><th>数量</th><th>单价</th><th>金额</th><th>来源</th></tr></thead>
        <tbody>{rows.map((b) => (
          <tr key={b.name}><td>{b.name}</td><td className="muted">{b.spec}</td><td>{b.quantity}{b.unit}</td>
            <td><input type="number" value={b.unitPriceCny} data-testid={`price-${b.name}`} style={{ width: 76 }} aria-label={`${b.name}单价`}
              onChange={(e) => { const v = Number(e.target.value); const ov = { ...(input.priceOverrides ?? {}), [b.name]: v };
                try { localStorage.setItem('openpack.prices.v1', JSON.stringify(ov)); } catch { /* ignore */ }
                s.updateInput({ priceOverrides: ov }); }} /></td><td>{money(b.amountCny)}</td>
            <td><button className="chip btn-chip" title="点击切换自有/需采购"
              onClick={() => s.set({ bomSource: { ...s.bomSource, [b.name]: b.source === 'owned' ? 'purchase' : 'owned' } })}>
              {b.source === 'owned' ? '自有' : '需采购'}</button></td></tr>
        ))}</tbody></table>
    </Card>
  );
  return (
    <div className="screen-grid quote">
      <div className="col wide">
        {bomTable(owned, 'BOM · 自有物料（库存/自产）')}
        {bomTable(purchase, 'BOM · 需采购')}
        <p className="muted sm">设计改材质/排法/串并，BOM 实时同步；点来源 chip 可切换自有/需采购。成本含 6% 损耗辅料：{money(output.metrics.costCny)}</p>
      </div>
      <div className="col">
        <Card title="防漏项清单（逐项过目）">
          {output.quote.missingItems.map((item) => (
            <label key={item} className="check-row">
              <input type="checkbox" checked={!!s.missingChecked[item]}
                onChange={(e) => s.set({ missingChecked: { ...s.missingChecked, [item]: e.target.checked } })} />
              {item}{s.missingChecked[item] ? '（已确认计入/不含）' : '（未确认）'}
            </label>
          ))}
          {unchecked.length > 0 && <p className="warn-text">报价单将标注未含项：{unchecked.join('、')}</p>}
        </Card>
        <Card title="阶梯价" right={<label className="muted sm">毛利红线 <input className="inline-num" type="number" min={0} max={80} value={marginFloor}
          onChange={(e) => { const v = Number(e.target.value) || 0; setMarginFloor(v); localStorage.setItem('packengine.marginFloor', String(v)); }} />%</label>}>
          <table className="tbl"><thead><tr><th>数量</th><th>单价</th><th>总价</th><th>毛利</th></tr></thead>
            <tbody>{output.quote.tiers.map((t) => (
              <tr key={t.quantity} className={t.quantity === input.quantity ? 'hl' : ''}>
                <td>{t.quantity} 套</td><td>{money(t.unitPriceCny)}</td><td>{money(t.totalCny)}</td><td className={t.marginPct < marginFloor ? 'bad' : ''}>{t.marginPct}%{t.marginPct < marginFloor ? ' ⚠低于红线' : ''}</td></tr>
            ))}</tbody></table>
        </Card>
        <div className="row wrap">
          <button className="btn primary" onClick={workshopZip}><FileArchive size={15} /> 出车间包 ZIP</button>
          <button className="btn" onClick={() => download('BOM.csv', output.exports.bomCsv, 'text/csv;charset=utf-8')}><Download size={15} /> BOM.csv</button>
          <button className="btn" onClick={() => download('接线示意图.svg', output.wiring.svg, 'image/svg+xml')}><Download size={15} /> 接线图</button>
          <button className="btn" disabled={pdfBusy} onClick={() => void exportPdf()}><Printer size={15} /> {pdfBusy ? '生成 PDF…' : '报价单 PDF'}</button>
          <button className="btn" onClick={() => download('装配单.html', assemblySheet, 'text/html;charset=utf-8')}><Download size={15} /> 装配单</button>
        </div>
      </div>
      <div className="col">
        <Card title="报价单预览" right={<button className="btn ghost sm" onClick={() => window.print()}><Printer size={14} /> 打印</button>}>
          <div className="quote-sheet" ref={sheetRef}>
            <h2>{input.scenario}锂电池包报价单</h2>
            <p className="muted">客户：{s.req.customer} · 有效期 7 天（电芯价变动自动标记过期风险）</p>
            <table className="tbl"><tbody>
              <tr><td>规格</td><td>{output.metrics.voltageV}V {output.metrics.capacityAh}Ah · {output.metrics.energyKwh}kWh</td></tr>
              <tr><td>电芯</td><td>{input.cell.name} · {input.series}S{input.parallel}P 共 {output.metrics.cellCount} 颗</td></tr>
              <tr><td>外形/重量</td><td>{output.metrics.packWidthMm}×{output.metrics.packDepthMm}×{output.metrics.packHeightMm}mm · {output.metrics.weightKg}kg</td></tr>
              <tr><td>持续电流</td><td>{input.loadCurrentA}A（含 BMS）</td></tr>
              <tr><td>数量/单价</td><td>{input.quantity} 套 · {money(output.quote.tiers.find((t) => t.quantity >= input.quantity)?.unitPriceCny ?? output.metrics.unitPriceCny)}/套</td></tr>
            </tbody></table>
            {unchecked.length > 0 && <p className="warn-text">未含项：{unchecked.join('、')}（确认后更新报价）</p>}
            <p className="muted sm">{s.req.weightLimit && s.req.connector && s.req.delivery ? '正式报价' : '预估报价：需求单尚有缺项，含假设标注'} · 引擎 {output.engineVersion}</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
