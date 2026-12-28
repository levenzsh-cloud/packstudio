# WASM 参数化分支（wasm-parametric）

日期 2026-12-28。zhao 授权：新分支持续构建，逼真度对标 open3dbuilds.com（参考公开效果，未抄代码/资产）。

## 选型（实测后定）
| 方案 | 体积 | 许可 | STEP | 实测 |
|---|---|---|---|---|
| Manifold-3D 4.0 | WASM 588KB | Apache-2.0 | 无 | 初始化 30ms；支架 208 孔 3D CSG 2.1s（Node） |
| Replicad 1.2 + OCCT | WASM 22MB | MIT + LGPL-2.1（OCCT） | AP242 | 初始化 0.73s；箱体建模 0.54s；支架 208 孔 3D 布尔 43s、2D 轮廓拉伸 14s |

结论：**混合双内核**。Manifold 做设计时实体显示 + STL（小、快、懒加载）；Replicad 只在点 STEP 导出时懒加载（22MB 不进首屏、不拖设计交互）。单一 CSG 规格树（`src/cad/spec.ts`）喂双内核，口径一致。

## 架构
- `spec.ts`：DesignInput+Output → 零件规格（箱体/盖板/支架上盖/支架底板/汇流片），原语 box/cyl/圆角棱柱，add/sub 列表；含螺丝柱、翻边裙、螺丝孔、组件开孔 CSG、支架真实孔阵列、汇流片真实厚度条带+端盘。
- `manifoldWorker.ts`：Worker 内 Manifold CSG → 网格（transferable 回传）；平板类走 2D CrossSection 布尔+拉伸加速。
- `cadClient.ts`：防抖 350ms 重生成、规格 key 缓存、状态订阅（loading/ready/error）、失败回退盒子模型不白屏；二进制 STL 生成。
- `stepWorker.ts`/`stepClient.ts`：Worker 内 Replicad 建模 → STEP AP242（mm），可选回读（importSTEP）校验包络；平板类 2D 轮廓拉伸避免 200+ 次 3D 布尔。
- PackScene：实体就绪时替换箱体/盖板/支架/汇流片盒子模型（保留提手/螺丝/包角/脚垫细节），材质沿用质感档（喷塑 bump、金属汇流片、环境反射/接触阴影/地面反射）。
- UI：视口「实体 CAD」开关（默认开）+ 状态 chip（件数/三角面/耗时/失败回退提示）；「批注 Pin」点表面锚定坐标+法线，车间面板可改文字/删除，localStorage 持久化。
- 车间包：ZIP 纳入 `cad/` 实体 STL（整包+分件）与 STEP；车间面板单件 STEP/STL 导出按钮。

## 懒加载验证
构建产物独立分包：manifold wasm 602KB、replicad wasm 22.9MB 均为独立 asset；e2e 断言首屏零 WASM 请求、Manifold 进示例才加载、Replicad 点 STEP 才加载。

## 验证
- gate 全绿；`scripts/wasm-cad-e2e.mjs` 真实浏览器：示例实体 5 件、Pin 落点、STEP 下载 AP242 + 回读、截图 `/tmp/wasm-*.png`。
- 性能：示例 16S13P 实体生成耗时见 e2e 日志（Worker 不冻 UI）；SwiftShader 帧率仅相对参考。

## 未验证 / 限制
- Mac 真机帧率与实体生成耗时（共享 CPU 软件渲染环境偏慢）；
- STEP 支架孔阵列生成约十余秒（OCCT 2D 布尔），已放 Worker + 状态提示；
- L/T 形箱体扩展仓未实体化（仍盒子示意）；多层支架只做顶/底板；汇流片跨层斜拉段按水平条带近似；
- 实体与盒子模型切换瞬间可能闪烁（生成中保留盒子，就绪替换）。
