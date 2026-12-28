// 引擎客户端：纯 TS 引擎（无 WASM/工具链），同步计算即时反馈。
import { currentSelectionEngine, designEngine, reverseEngine } from './engine';
import type { Candidate, DesignInput, DesignOutput } from './types';

export type EngineMode = 'ts';
export async function design(input: DesignInput, balanceFixed: boolean): Promise<{ output: DesignOutput; mode: EngineMode }> {
  return { output: designEngine(input, { balanceFixed }), mode: 'ts' };
}
export async function reverse(input: DesignInput): Promise<Candidate[]> {
  return reverseEngine(input);
}
export async function currentSelection(currentA: number, series: number) {
  return currentSelectionEngine(currentA, series);
}
export { designEngine };
