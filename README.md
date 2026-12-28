# OpenPack Studio 排芯 · 空画布逐层建构

给中小非标电池包定制商的接单出图工具。新项目（2026-12-28）：Desk/Workspace/面板停靠布局（Opentern 范式），
空画布逐层建构——选电芯→拖拽规模→支架/汇流片/BMS/包覆/箱体/组件→体检→报价→演示导出。
纯 TS 引擎（旧 fallbackEngine 升格）/3D 质感/演示/导出资产复制自旧项目 pack-engine（尝试版）；无 Rust/WASM 工具链，布局与建构流为重构；方案 JSON 与旧版兼容。

## 结构
- `app-web/src/engine.ts` 纯 TS 确定性引擎（排布/走线/校核/BOM/报价/导出；MCP 以后 Node TS 复用）
- `app-web` React+TS+Three.js Studio（`src/studio/` 停靠布局/层级/面板）
- `docs/discussion-archive.md` 讨论总档

## 运行
```bash
./scripts/gate.sh          # 引擎逻辑测试+web build（纯 npm）
cd app-web && npm install --no-audit --no-fund && npm run dev
```

## 验证
```bash
cd app-web && npm run build && cd .. && node scripts/studio-e2e.mjs   # 空画布→成品全流程
node scripts/web-logic-test.mjs
```
