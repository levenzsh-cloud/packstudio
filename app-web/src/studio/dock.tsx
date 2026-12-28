// 自研轻量停靠布局：面板拖拽/吸附预览/tab 合并/尺寸拖动/折叠/持久化（Opentern Desk 范式）
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { DeskId } from './studioStore';

export type PanelId = 'viewport' | 'layers' | 'properties' | 'health' | 'station' | 'intake' | 'quote' | 'demo' | 'workshop' | 'projects';
export const PANEL_TITLES: Record<PanelId, string> = {
  viewport: '3D 视口', layers: '层级', properties: '属性', health: '体检',
  station: '工作站', intake: '接单反推', quote: '报价', demo: '演示', workshop: '车间交付', projects: '工程库',
};
export type DockNode =
  | { type: 'tabs'; id: string; panels: PanelId[]; active: PanelId; }
  | { type: 'row' | 'col'; sizes: number[]; children: DockNode[] };
const tabs = (panels: PanelId[], active = panels[0]): DockNode => ({ type: 'tabs', id: 'g-' + panels.join('-'), panels, active });
export const DESK_LAYOUTS: Record<DeskId, DockNode> = {
  design: { type: 'row', sizes: [17, 58, 25], children: [
    { type: 'col', sizes: [62, 38], children: [tabs(['layers']), tabs(['projects'])] },
    tabs(['viewport']),
    { type: 'col', sizes: [62, 38], children: [tabs(['properties', 'station']), tabs(['health'])] },
  ] },
  intake: { type: 'row', sizes: [42, 38, 20], children: [tabs(['intake']), tabs(['viewport']), tabs(['health', 'properties'])] },
  quote: { type: 'row', sizes: [52, 30, 18], children: [tabs(['quote']), tabs(['viewport']), tabs(['health'])] },
  demo: { type: 'row', sizes: [78, 22], children: [tabs(['demo']), tabs(['properties', 'health'])] },
  workshop: { type: 'row', sizes: [46, 34, 20], children: [tabs(['workshop']), tabs(['viewport']), tabs(['health', 'layers'])] },
};
const KEY = 'openpack-studio.layouts.v1';
const KNOWN = new Set(Object.keys(PANEL_TITLES));
/** 布局自愈：剥离旧版 collapsed、去重/未知面板、尺寸归一、空组剪除；损坏回退预置。 */
export function sanitizeLayout(node: unknown, fallback: DockNode): DockNode {
  const seen = new Set<string>();
  const walk = (n: any): DockNode | null => {
    if (!n || typeof n !== 'object') return null;
    if (n.type === 'tabs') {
      const panels = (Array.isArray(n.panels) ? n.panels : []).filter((x: any) => KNOWN.has(x) && !seen.has(x) && seen.add(x));
      if (!panels.length) return null;
      return { type: 'tabs', id: typeof n.id === 'string' && n.id ? n.id : 'g-' + panels.join('-'), panels, active: panels.includes(n.active) ? n.active : panels[0] };
    }
    if (n.type === 'row' || n.type === 'col') {
      const kids = (Array.isArray(n.children) ? n.children : []).map(walk).filter(Boolean) as DockNode[];
      if (!kids.length) return null;
      if (kids.length === 1) return kids[0];
      let sizes = kids.map((_, i) => { const v = Number(n.sizes?.[i]); return Number.isFinite(v) && v > 0 ? v : 100 / kids.length; });
      const sum = sizes.reduce((a, b) => a + b, 0); sizes = sizes.map((v) => Math.max(8, v / sum * 100));
      const s2 = sizes.reduce((a, b) => a + b, 0); sizes = sizes.map((v) => v / s2 * 100);
      return { type: n.type, sizes, children: kids };
    }
    return null;
  };
  return walk(node) ?? structuredClone(fallback);
}
export function loadLayouts(): Record<DeskId, DockNode> {
  let raw: any = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? ''); } catch { /* ignore */ }
  const out = {} as Record<DeskId, DockNode>;
  (Object.keys(DESK_LAYOUTS) as DeskId[]).forEach((d) => { out[d] = sanitizeLayout(raw?.[d], DESK_LAYOUTS[d]); });
  return out;
}
export function saveLayouts(l: Record<DeskId, DockNode>) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* ignore */ } }

function prune(node: DockNode): DockNode | null {
  if (node.type === 'tabs') return node.panels.length ? node : null;
  const kids = node.children.map(prune).filter(Boolean) as DockNode[];
  if (!kids.length) return null;
  if (kids.length === 1) return kids[0];
  return { ...node, children: kids, sizes: kids.map((_, i) => node.sizes[i] ?? 100 / kids.length) };
}
function removePanel(node: DockNode, panel: PanelId): DockNode | null {
  if (node.type === 'tabs') {
    const panels = node.panels.filter((p) => p !== panel);
    return panels.length ? { ...node, panels, active: panels.includes(node.active) ? node.active : panels[0] } : null;
  }
  return prune({ ...node, children: node.children.map((c) => removePanel(c, panel)).filter(Boolean) as DockNode[] });
}
type Zone = 'center' | 'left' | 'right' | 'top' | 'bottom';
function insertPanel(node: DockNode, targetId: string, panel: PanelId, zone: Zone): DockNode {
  if (node.type === 'tabs') {
    if (node.id !== targetId) return node;
    if (zone === 'center') return { ...node, panels: [...node.panels, panel], active: panel };
    const dir = zone === 'left' || zone === 'right' ? 'row' : 'col';
    const fresh = tabs([panel]);
    const first = zone === 'left' || zone === 'top';
    return { type: dir, sizes: first ? [28, 72] : [72, 28], children: first ? [fresh, node] : [node, fresh] };
  }
  return { ...node, children: node.children.map((c) => insertPanel(c, targetId, panel, zone)) };
}
export function movePanel(root: DockNode, panel: PanelId, targetId: string, zone: Zone): DockNode {
  const removed = removePanel(root, panel);
  if (!removed) return tabs([panel]);
  return prune(insertPanel(removed, targetId, panel, zone)) ?? tabs([panel]);
}
export function closePanel(root: DockNode, panel: PanelId): DockNode {
  // 全关时保留空组占位填满工作区（编辑器空状态），可从活动栏/视图菜单重开
  return removePanel(root, panel) ?? { type: 'tabs', id: 'g-empty', panels: [], active: 'viewport' };
}
export function hasPanel(node: DockNode, panel: PanelId): boolean {
  return node.type === 'tabs' ? node.panels.includes(panel) : node.children.some((c) => hasPanel(c, panel));
}
/** 重开已关闭面板：回到默认侧位（右侧新列；根为单组时并入页签）。 */
export function openPanel(root: DockNode, panel: PanelId): DockNode {
  if (hasPanel(root, panel)) return root;
  if (root.type === 'tabs' && !root.panels.length) return { ...root, id: 'g-' + panel, panels: [panel], active: panel };
  return { type: 'row', sizes: [74, 26], children: [root, tabs([panel])] };
}
export const ALL_PANELS = Object.keys(PANEL_TITLES) as PanelId[];
export function setActive(root: DockNode, groupId: string, panel: PanelId): DockNode {
  if (root.type === 'tabs') return root.id === groupId ? { ...root, active: panel } : root;
  return { ...root, children: root.children.map((c) => setActive(c, groupId, panel)) };
}
export function resizeSplit(root: DockNode, path: number[], index: number, deltaPct: number): DockNode {
  if (!path.length && root.type !== 'tabs') {
    const sizes = [...root.sizes];
    const move = Math.max(-sizes[index] + 8, Math.min(sizes[index + 1] - 8, deltaPct));
    sizes[index] += move; sizes[index + 1] -= move;
    return { ...root, sizes };
  }
  if (root.type === 'tabs') return root;
  return { ...root, children: root.children.map((c, i) => i === path[0] ? resizeSplit(c, path.slice(1), index, deltaPct) : c) };
}


/** 指针拖拽停靠：拖页签/头部，实时吸附预览（CustomEvent 广播落点），松手 movePanel。 */
function startPanelDrag(e: React.PointerEvent, panel: PanelId, root: DockNode, onChange: (n: DockNode) => void) {
  if ((e.target as HTMLElement).closest('.dock-x')) return;
  const sx = e.clientX, sy = e.clientY; let dragging = false;
  let ghost: HTMLDivElement | null = null;
  let target: { id: string; zone: Zone } | null = null;
  const zoneAt = (x: number, y: number) => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.dock-group'))) {
      const r = el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
      const zone: Zone = fx < 0.22 ? 'left' : fx > 0.78 ? 'right' : fy < 0.22 ? 'top' : fy > 0.78 ? 'bottom' : 'center';
      return { id: el.dataset.groupId ?? '', zone };
    }
    return null;
  };
  const move = (ev: PointerEvent) => {
    if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
    if (!dragging) {
      dragging = true; document.body.classList.add('dock-dragging');
      ghost = document.createElement('div'); ghost.className = 'dock-ghost'; ghost.textContent = PANEL_TITLES[panel];
      document.body.appendChild(ghost);
    }
    if (ghost) { ghost.style.left = ev.clientX + 10 + 'px'; ghost.style.top = ev.clientY + 10 + 'px'; }
    target = zoneAt(ev.clientX, ev.clientY);
    window.dispatchEvent(new CustomEvent('dock-drag', { detail: target }));
  };
  const up = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
    ghost?.remove(); document.body.classList.remove('dock-dragging');
    window.dispatchEvent(new CustomEvent('dock-drag', { detail: null }));
    if (dragging && target?.id) onChange(movePanel(root, panel, target.id, target.zone));
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
}

interface DockProps {
  node: DockNode; path?: number[];
  renderPanel: (p: PanelId) => ReactNode;
  onChange: (next: DockNode) => void;
  root: DockNode;
}
export function DockView({ node, path = [], renderPanel, onChange, root }: DockProps) {
  const [dropZone, setDropZone] = useState<Zone | null>(null);
  useEffect(() => {
    if (node.type !== 'tabs') return;
    const h = (e: Event) => { const d = (e as CustomEvent).detail; setDropZone(d && d.id === node.id ? d.zone : null); };
    window.addEventListener('dock-drag', h); return () => window.removeEventListener('dock-drag', h);
  }, [node]);
  const dragRef = useRef<{ start: number; size: number } | null>(null);
  if (node.type === 'tabs') {
    const zoneOf = (e: React.DragEvent): Zone => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      if (x < 0.22) return 'left'; if (x > 0.78) return 'right';
      if (y < 0.22) return 'top'; if (y > 0.78) return 'bottom';
      return 'center';
    };
    return (
      <section className="dock-group" data-testid={`dock-${node.active}`} data-group-id={node.id}
        onDragOver={(e) => { e.preventDefault(); setDropZone(zoneOf(e)); }}
        onDragLeave={() => setDropZone(null)}
        onDrop={(e) => {
          e.preventDefault(); const panel = e.dataTransfer.getData('text/panel') as PanelId;
          setDropZone(null);
          if (panel) onChange(movePanel(root, panel, node.id, zoneOf(e)));
        }}>
        <header className="dock-tabs" onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('.dock-tab')) startPanelDrag(e, node.active, root, onChange); }}>
          {node.panels.map((p) => (
            <span key={p} className={`dock-tab ${p === node.active ? 'on' : ''}`}
              data-testid={`tab-${p}`}
              onPointerDown={(e) => startPanelDrag(e, p, root, onChange)}
              onClick={() => onChange(setActive(root, node.id, p))}>
              {PANEL_TITLES[p]}
              <button className="dock-x" aria-label={`关闭${PANEL_TITLES[p]}`} onClick={(e) => { e.stopPropagation(); onChange(closePanel(root, p)); }}><X size={11} /></button>
            </span>
          ))}
        </header>
        {node.panels.length
          ? <div className="dock-body">{renderPanel(node.active)}</div>
          : <div className="dock-body dock-empty" data-testid="dock-empty">所有面板已关闭<br /><span>点左侧活动栏图标或顶栏「视图」重新打开</span></div>}
        {dropZone && <div className={`dock-drop ${dropZone}`} />}
      </section>
    );
  }
  const horizontal = node.type === 'row';
  return (
    <div className={`dock-split ${horizontal ? 'row' : 'col'}`}>
      {node.children.map((child, i) => (
        <div key={i} className="dock-cell" style={{ flex: `${node.sizes[i] ?? 1} 1 0%` }}>
          <DockView node={child} path={[...path, i]} renderPanel={renderPanel} onChange={onChange} root={root} />
          {i < node.children.length - 1 && (
            <div className={`dock-resizer ${horizontal ? 'v' : 'h'}`} data-testid="dock-resizer"
              onPointerDown={(e) => {
                e.preventDefault();
                const parent = (e.currentTarget.closest('.dock-split') as HTMLElement).getBoundingClientRect();
                const origin = horizontal ? e.clientX : e.clientY;
                const size = horizontal ? parent.width : parent.height;
                const originRoot = root;
                dragRef.current = { start: origin, size };
                document.body.classList.add('dock-resizing');
                const move = (ev: PointerEvent) => {
                  if (!dragRef.current) return;
                  // 总位移对原始布局计算，避免闭包旧 root 与增量互相覆盖
                  const delta = ((horizontal ? ev.clientX : ev.clientY) - origin) / size * 100;
                  onChange(resizeSplit(originRoot, path, i, delta));
                };
                const up = () => { dragRef.current = null; document.body.classList.remove('dock-resizing'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
                window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
              }} />
          )}
        </div>
      ))}
    </div>
  );
}
