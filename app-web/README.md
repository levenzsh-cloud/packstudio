# PackEngine Web（S2）

非标电池包接单出图引擎 Web 端：React + TS + Vite + Three.js + zustand + react-resizable-panels（shadcn Resizable 同款底层）+ lucide。手写 CSS 设计令牌（深色工作台默认，可切浅色），未引 Tailwind 以保构建可靠。

## 运行
```bash
npm install --no-audit --no-fund
npm run dev     # 开发
npm run build   # gate：tsc + vite build
```

## 引擎接入
按 `../docs/contract.md` 调用 WASM：动态 import `src/engine-pkg/pack_engine.js` 的 `design_json / reverse_json / current_selection_json`。
该目录尚不存在时自动降级为同契约 TS 兜底（`src/fallbackEngine.ts`），顶栏徽标标注「TS 兜底引擎（降级）」；引擎包就位后无需改代码即切换，徽标显示引擎版本。

## 四屏
- 接单：需求单、缺项追问清单（可复制发客户）、AI 侧栏（本地规则解析示例）、候选构型卡、查看 3D。
- 设计：左材料/电芯库、中 Three.js 真 3D（InstancedMesh 电芯、支架板、按材质着色汇流片、BMS 盒、半透明箱体、绿蓝红拖箭头、OrbitControls、点选汇流片规格卡）、右参数/六向余量/校核/pinout；三栏可拖动；直排/错排、材质、S/P 步进、2D 俯视切换、HUD 五格；STEP/STL/GLB 参考件导入（STL/GLB 本地解析测外廓；STEP 降级提示，未打包 occt-import-js）。
- 报价：BOM 自有/需采购（可切换）、防漏项勾选、阶梯价、报价单预览、出车间包 ZIP（JSZip：报告/接线图/1:1 纸样/DXF/STL/BOM.csv/工程 JSON/说明）。
- 演示：同一 3D 场景爆炸滑杆/播放、外壳颜色/LOGO、双方案对比、分享链接 #p= 编解码还原、客户确认记录。

另：体检中心弹窗（五类清单+一键修复线序示例）、⌘K 命令面板、本地工程库（localStorage）、PWA manifest+service worker、手机底部抽屉。示例：叉车配重箱 48V 200Ah、32140 16S13P。
