import { buildCadSpec } from './spec';
import type { DesignInput, DesignOutput } from '../types';

export interface StepResult { text: string; bytes: number; ap242: boolean; ms: number; parts: string[];
  readback: { bounds: number[][]; ms: number } | null }

let worker: Worker | null = null;
/** 生成 STEP AP242（Worker 内 Replicad 懒加载）；verify=true 时回读校验包络 */
export function exportStep(input: DesignInput, output: DesignOutput, verify = true): Promise<StepResult> {
  worker ??= new Worker(new URL('./stepWorker.ts', import.meta.url), { type: 'module' });
  const spec = buildCadSpec(input, output);
  return new Promise((resolve, reject) => {
    const w = worker!;
    const onMsg = (e: MessageEvent<StepResult & { ok: boolean; error?: string }>) => {
      w.removeEventListener('message', onMsg);
      if (e.data.ok) resolve(e.data); else reject(new Error(e.data.error ?? 'STEP 生成失败'));
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ spec, verify });
  });
}
