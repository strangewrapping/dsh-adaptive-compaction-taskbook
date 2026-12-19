# 验收证据索引（开发中，不是发布通过报告）

基线：AC-TASKBOOK-001 v0.1；DSH `0.3.0-rc.2`；本机 MATLAB R2024a。当前版本 `0.1.0-dev.3`，**状态：dev.3 代码整改证据可进入复验归档，P1 整体不签收；P2/P3 不启动；P7 不得进入默认、shadow 或 active；profile 未修改**。变异计分口径与独立环境复验仍待决；严格断言杀死口径 94.88%<95%、外部可信时间凭证未取得。MATLAB R2024a 执行正常完成，失败指合成模型标定结果未达目标，不是 MATLAB 执行失败。需求等级正式决议见 [RFC-0001 §0](rfc/RFC-0001-policy-spec-v2.md#0-正式需求等级决议待需求方签批)，实质口径未选定前 v1 硬门不变。旧版 `0.1.0-dev.1` / `794f1b1`、`0.1.0-dev.2` / `57b23e8` 只归档。

## 1. 里程碑门

| 门 | 状态 | 证据 |
|---|---|---|
| P0 包骨架、兼容声明、许可证 | 完成 | `package.json`：`engines.dsh ^0.3.0-rc.2`、MIT、无安装脚本；`THIRD_PARTY_NOTICES.md` |
| P0 后端路线 ADR + 实机探针 | 完成，有限留档 | `docs/adr/ADR-0001-backend-reuse.md`；`docs/probes/p0-result.json`：`activated:true, configAuto:false`。独立审批只同意有限可行性归档，不代表集成通过 |
| P0 policy-spec v1 冻结 | 完成 | `docs/policy-spec-v1.md`；参数指纹 `c6f540ce76772e4e` |
| P1 纯策略 TDD | 实现与测试完成，签收待独立复验 | `test/policy` **47 个测试全过**；命令 `npm test`。第二轮审批指出其环境无法执行到断言阶段，因此该数字仅为作者环境记录，不冒充独立复验结论。dev.3 新增小数 W 对 evaluate/settle 的无副作用断言与账本溢出断言；另提供干净工作区复现脚本及原始日志 |
| P1 覆盖率 ≥95% | 作者环境与干净目录通过，待独立复验 | `npm run coverage`：statements/lines/functions/branches 全部 **100%**（754/754 lines/statements、36/36 functions、270/270 branches）；`docs/probes/coverage-summary.json` 为归档摘要，`cleanroom-391deb059e4e-*` 为从提交导出到工作区外干净目录的复现原始日志 |
| P1 变异测试 | **严格口径未通过；待需求方明确门槛** | 最终 dev.3：664 mutants 全计入分母，**630 assertion-killed（94.88%<95%）、31 timeout（全在 core，仅工具 detected，不等同杀死）、3 survived**；mapping/route/spec 断言杀死率100%，core 327/361=90.58% 断言杀死、另有31 timeout、3 survived。Stryker 原始 detected 分数99.55%仅透明报告。31 timeout 中非循环区错误名/数组/错误信息等12个不合理解释为死循环，疑含环境超时；insertSorted 区19个需单独复跑分类，未排除任何 mutant。残余3个虽解释为边界等价，也仍计入 survived。证据 `docs/probes/mutation-full-summary.json`、`mutation-dev3-timeouts.json`、`stryker-full-dev3.log` |
| P1 MATLAB 数模标定 | **硬门未通过：执行正常，模型结果未达标** | `docs/SIMULATION_REPORT.md`、`simulation/output/results.json`：R2024a 正常 exit 0 并产出结果，不是执行崩溃或许可失败。默认策略小任务成本仅降 0.26%、活跃仅降 1.12%、摘要数增 15.22%；冻结映射下锚点 108 点 + 滞回 96 点共 204 个候选 0 个通过。该否定结论仅限当前合成模型、v1 映射和已扫描参数域，不证明理论不可达。未冻结的变更请求探针 P7 在作者事后命名的确认种子上小任务均值改善，但整体仍失败：高需求打断高 0.48pp、扰动下摘要护栏与部分高需求打断不稳健；仓库无第三方时间戳证明预注册，仍非通过解，禁止默认/shadow/active |
| P2 shadow | 未开始（被 P1 门阻止） | 无投影、无日志写入、无 client pill |
| P3 active | 未开始 | 无 active 引擎文件，无 profile 安装/替换 |
| P4 发布 | 不满足 | 仅源码/策略库开发包，不是可安装插件发行版 |

## 2. 任务书 §8.1 纯策略用例映射

| ID | 结果 | 测试位置 / 备注 |
|---|---|---|
| M-01 全域边界 | 通过 | `M01-bounds.test.ts` + `M03-M04` 随机 2,000 + 20,000 样本，固定种子 |
| M-02 tokens 取整 | 通过 | `M02-tokens.test.ts`：419430/79257、576716/118886、727040/158515 精确 |
| M-03 单调性 | 通过 | `M03-M04-monotonic-invariants.test.ts`：1,500 步网格单调不减、两端平台 |
| M-04 不变量 | 通过 | `M03-M04`：20,000 随机合法路由 `R<T`、`T<=B`、`T<=alphaW` |
| M-05 排除低耗 | 通过 | `M05-M07-statistics.test.ts`：100×5k+1×300k → n=1,μ=300k；门槛相等、偏一、空/全低耗；精确桌面相对地板 31,457.28 |
| M-06 冷启动 | 通过 | `M05-M07`、`M08`：无合格样本前3小任务保持 55/15，第4有效任务后冷却，大 g 在任务内升档，均值不把先验冒充实测 |
| M-07 均值严格性 | 通过 | `M05-M07`：ΣD=650,000,n=3 保留有理数 650000/3；取消/失败/零调用/非正常结算 4 个异常均不入样与账本均值 |
| M-08 滞回冷却 | 通过 | `M08-hysteresis.test.ts`：在线上升即时；每结算降幅 ≤20/10；取消回滚；10,000 次交替合法域内且混合稳定后 alpha 包络 ≤4pp |
| M-09 容量边界 | 通过 | `M09-M10-routes.test.ts`、`errors-config.test.ts`：缺字段/非有限/负数/小数→unavailable；`alpha_cap<40%`→固定 80/16%；容量不足不抛异常 |
| M-10 模型切换 | 通过 | `M09-M10-routes.test.ts`：W/O/routeKey/H 变化重新从原始 D 归一化，历史 D 不改写；含回切验证 |

补充：输入合法化/溢出/账本错误测试在 `errors-config.test.ts`；`mutation-driven` 测试加严了两个映射函数的错误消息断言，消除了冗余 `typeof` 分支。

## 3. 性能基线（仅纯策略）

环境 Node v20.17.0，编译产物 `dist/policy`，每点 300 次预热 + 3,000 次采样，脚本 `scripts/bench-policy.mjs`，原始输出 `docs/probes/perf-baseline.jsonl`。

| 历史节点 | evaluate p50 / p95 (ms) | settle p50 / p95 (ms) | 目标 |
|---:|---:|---:|---|
| 1,000 | 0.0040 / 0.0068 | 0.0175 / 0.0290 | 纯策略 p95 ≤1 ms：通过 |
| 10,000 | 0.0029 / 0.0036 | 0.0969 / 0.1120 | 同上：通过 |

未测：Host 每 pre-step 额外耗时（目标 p95≤3ms）、投影增量（≤5ms）、真实 `tokenMeter.measure()` 成本、投影载荷。没有 Host 实现，不能用上表冒充这些门。

## 4. §8.2–§8.4 其余硬门

| 门 | 状态 |
|---|---|
| mock LLM + 真实 DSH agent loop 未达线零摘要/达线事件顺序/摘要复测/剪枝省摘要 | 未验证（P3 未开始） |
| 与 official 差分、切换/溢出/取消/失败/并发/锁/手动 `/compact` | 未验证 |
| 重启、中断、fork/resume、旧检查点、多会话与卸载回滚 | 未验证 |
| UI 三读数/顺序/窄宽/主题/键盘/aria/截图 | 未实现 |
| 运行时网络调用 0、新增模型调用 0 | 纯策略无网络/无模型依赖；宿主运行未实现所以只做到静态范围 |
| projection/日志泄漏扫描 | 纯策略只接受数值/任务 id；尚无日志或投影写入面 |
| MATLAB 固定四组成本/摘要/活跃/保留预算 | 已报告，见仿真报告；默认策略小任务目标失败 |
| 成本权重 ±20%、需求 ±25%、鲁棒性 | 已跑 48 行；默认策略小任务方向不稳健，失败 |
| 变更请求探针（非规格） | MATLAB 镜像的 `rho` 解耦 P7：开发/主验证/作者事后命名确认三阶段留痕，无独立时间戳，按探索性证据处理；确认种子均值小任务成本 0.9024、活跃 0.8753、摘要 1.0800，但高需求打断 0.8262 > 官方 0.8214，最差扰动摘要比 1.3333、部分高需求打断存在反转；未写入 TS，不能算验收通过，禁止默认/shadow/active |
| 真实模型质量 | 未测；不宣称提升智力 |

## 5. 隔离与可回滚现状

- 未调用 `plugin_manager` 安装/启停，未写 `cordis.patch.yml`，未改 DSH 安装目录、系统提示、工具或模型参数。
- `node_modules/@deepseek-ai` 是本地开发 junction，指向已安装包，仅用于只读导入/类型解析，已被 gitignore；不进入 npm tarball。
- 没有可启用服务、定时器、DOM 或 profile 状态需要回滚；回滚开发改动就是删除本工作区独立包，用户 DSH 未变。
- 未来安装/回滚步骤尚未实测，因此不提供“已验证一键安装”的假命令；需要 P2/P3 通过后的隔离 profile 操作手册。

## 6. 当前不能签收的原因

- MATLAB 标定模型结果未达硬门，不能用代码修复或变异分数抵销；R2024a 执行本身正常。
- P1 纯策略两轮独立审批均未签收：首轮 Blocker 修复后第二轮发现 `isWindow` 的 `&&→||` survivor 会让正小数 W 通过核心解析并可能改变策略状态；dev.3 已改为 `Number.isSafeInteger(value) && value>0` 并新增状态无副作用回归，等待独立复验。
- 覆盖率与 Stryker 是作者环境重跑证据，独立审批需要在其可运行环境复验；见 [第二轮审批响应](reviews/2026-12-19-second-approval-response.md)。
- 变异计分口径（Stryker detected 还是严格 assertion-killed）和独立可运行环境复验尚未由需求方/审批方完成；当前严格口径未通过。
- 正式需求等级口径尚未选定，RFC §0 目前是待签决议；选定前 v1 成本、活跃上下文、摘要次数、打断比例仍是硬门，保留为失败基线，不得降级为软目标后宣称通过。
- P2/P3/P4 未开始，profile 未修改。任何将当前版本称为“自适应插件已完成/已安装/可用”的表述都与证据不符。
