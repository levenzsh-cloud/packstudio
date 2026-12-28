// 自研轻量停靠布局：面板拖拽/吸附预览/tab 合并/尺寸拖动/折叠/持久化（Opentern Desk 范式）
import { useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { DeskId } from './studioStore';

export type PanelId = 'viewport' | 'layers' | 'properties' | 'health' | 'intake' | 'quote' | 'demo' | 'workshop' | 'projects';
export const PANEL_TITLES: Record<PanelId, string> = {
  viewport: '3D 视口', layers: '层级', properties: '属性', health: '体检',
  intake: '接单反推', quote: '报价', demo: '演示', workshop: '车间交付', projects: '工程库',
};
export type DockNode =
  | { type: 'tabs'; id: string; panels: PanelId[]; active: PanelId; collapsed?: boolean }
  | { type: 'row' | 'col'; sizes: number[]; children: DockNode[] };
const tabs = (panels: PanelId[], active = panels[0]): DockNode => ({ type: 'tabs', id: 'g-' + panels.join('-'), panels, active });
export const DESK_LAYOUTS: Record<DeskId, DockNode> = {
  design: { type: 'row', sizes: [17, 58, 25], children: [
    { type: 'col', sizes: [62, 38], children: [tabs(['layers']), tabs(['projects'])] },
    tabs(['viewport']),
    { type: 'col', sizes: [62, 38], children: [tabs(['properties']), tabs(['health'])] },
  ] },
  intake: { type: 'row', sizes: [42, 38, 20], children: [tabs(['intake']), tabs(['viewport']), tabs(['health', 'properties'])] },
  quote: { type: 'row', sizes: [52, 30, 18], children: [tabs(['quote']), tabs(['viewport']), tabs(['health'])] },
  demo: { type: 'row', sizes: [78, 22], children: [tabs(['demo']), tabs(['properties', 'health'])] },
  workshop: { type: 'row', sizes: [46, 34, 20], children: [tabs(['workshop']), tabs(['viewport']), tabs(['health', 'layers'])] },
};
const KEY = 'openpack-studio.layouts.v1';
export function loadLayouts(): Record<DeskId, DockNode> {
  try { const raw = JSON.parse(localStorage.getItem(KEY) ?? ''); if (raw?.design) return { ...DESK_LAYOUTS, ...raw }; } catch { /* ignore */ }
  return DESK_LAYOUTS;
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
    if (zone === 'center') return { ...node, panels: [...node.panels, panel], active: panel, collapsed: false };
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
  return removePanel(root, panel) ?? tabs(['viewport']);
}
export function hasPanel(node: DockNode, panel: PanelId): boolean {
  return node.type === 'tabs' ? node.panels.includes(panel) : node.children.some((c) => hasPanel(c, panel));
}
/** 重开已关闭面板：回到默认侧位（右侧新列；根为单组时并入页签）。 */
export function openPanel(root: DockNode, panel: PanelId): DockNode {
  if (hasPanel(root, panel)) return root;
  if (root.type === 'tabs') return { ...root, panels: [...root.panels, panel], active: panel, collapsed: false };
  return { type: 'row', sizes: [74, 26], children: [root, tabs([panel])] };
}
export const ALL_PANELS = Object.keys(PANEL_TITLES) as PanelId[];
export function setActive(root: DockNode, groupId: string, panel: PanelId): DockNode {
  if (root.type === 'tabs') return root.id === groupId ? { ...root, active: panel, collapsed: false } : root;
  return { ...root, children: root.children.map((c) => setActive(c, groupId, panel)) };
}
export function toggleCollapse(root: DockNode, groupId: string): DockNode {
  if (root.type === 'tabs') return root.id === groupId ? { ...root, collapsed: !root.collapsed } : root;
  return { ...root, children: root.children.map((c) => toggleCollapse(c, groupId)) };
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

interface DockProps {
  node: DockNode; path?: number[];
  renderPanel: (p: PanelId) => ReactNode;
  onChange: (next: DockNode) => void;
  root: DockNode;
}
export function DockView({ node, path = [], renderPanel, onChange, root }: DockProps) {
  const [dropZone, setDropZone] = useState<Zone | null>(null);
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
      <section className={`dock-group ${node.collapsed ? 'collapsed' : ''}`} data-testid={`dock-${node.active}`}
        onDragOver={(e) => { e.preventDefault(); setDropZone(zoneOf(e)); }}
        onDragLeave={() => setDropZone(null)}
        onDrop={(e) => {
          e.preventDefault(); const panel = e.dataTransfer.getData('text/panel') as PanelId;
          setDropZone(null);
          if (panel) onChange(movePanel(root, panel, node.id, zoneOf(e)));
        }}>
        <header className="dock-tabs">
          {node.panels.map((p) => (
            <span key={p} className={`dock-tab ${p === node.active ? 'on' : ''}`} draggable
              data-testid={`tab-${p}`}
              onDragStart={(e) => e.dataTransfer.setData('text/panel', p)}
              onClick={() => onChange(setActive(root, node.id, p))}
              onDoubleClick={() => onChange(toggleCollapse(root, node.id))}>
              {PANEL_TITLES[p]}
              <button className="dock-x" aria-label={`关闭${PANEL_TITLES[p]}`} onClick={(e) => { e.stopPropagation(); onChange(closePanel(root, p)); }}><X size={11} /></button>
            </span>
          ))}
          <button className="dock-collapse" aria-label="折叠面板" onClick={() => onChange(toggleCollapse(root, node.id))}>
            {node.collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>
        </header>
        {!node.collapsed && <div className="dock-body">{renderPanel(node.active)}</div>}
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
