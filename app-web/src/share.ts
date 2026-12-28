import type { DesignInput } from './types';
// 分享链接：方案压进 URL #p=（base64url JSON），不经服务器，对方打开即还原
export function encodeShare(input: DesignInput, meta: { shellColor: string; logoText: string; readonly?: boolean }): string {
  const clean = { ...input, priceOverrides: undefined }; // 分享不含成本单价
  const json = JSON.stringify({ v: 1, input: clean, ...meta });
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeShare(hash: string): { input: DesignInput; shellColor?: string; logoText?: string; readonly?: boolean } | null {
  const m = hash.match(/#p=([A-Za-z0-9\-_]+)/);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (obj?.input?.cell && obj.input.series) return obj;
  } catch { /* ignore */ }
  return null;
}
export interface SavedProject { id: string; name: string; savedAt: number; input: DesignInput }
const KEY = 'packengine.projects.v1';
export function loadProjects(): SavedProject[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}
export function saveProjects(list: SavedProject[]) { localStorage.setItem(KEY, JSON.stringify(list)); }
export function download(name: string, content: string | Blob, type = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
