# 验收证据索引（开发中，不是发布通过报告）

基线：[任务书 v0.2](../dsh-adaptive-compaction-taskbook-v0.2.md)；DSH `0.3.0-rc.2`，MATLAB R2024a；当前包 `0.1.0-dev.3`。**状态：`V02-A-LOCK-001` 阶段C停C；`V02-A-LOCK-002` 的作者侧C2事件归因已完成并命中证伪门：D1高需求官方超额H={P07,P08}，可作用数均0，立即转B归档暂停等待真实脱敏回放；PTPP候选实际运行0/10（未评估，不是性能失败或通过），未运行Sval/确认/D。独立C2复核已重算10项C2哈希全部匹配、原始CSV全量复算0不一致并同意转B；该复核未重跑MATLAB，不证明计算本身或模型无偏，仍待独立复验者核对运行记录或复跑。** 原始证据见[作者C2记录](v0.2/stage-c2-event-attribution.md)、[独立C2复核归档](reviews/2026-12-19-stage-c2-independent-audit-and-archive-report.md)、[哈希清单](../simulation/v0.2-c2/results/sha256sums.txt)。P1-Code待独立B；变异门`(K+T_m)/664≥95%`，原始630K/31Timeout/3Survived审计分待定；P1整体未签收；P2/P3未授权；F3-057/F1-209/P7禁默认/shadow/active；profile未改；历史不改写。详见[阶段C](v0.2/stage-c-exploration.md)、[审批归档](reviews/2026-12-19-independent-stage-c-review.md)、[再核对决议](reviews/2026-12-19-stage-c-regate-and-option-a-resolution.md)。

## 1. 里程碑门

| 门 | 状态 | 证据 |
|---|---|---|
| P0 包骨架、兼容声明、许可证 | 完成 | `package.json`：`engines.dsh ^0.3.0-rc.2`、MIT、无安装脚本；`THIRD_PARTY_NOTICES.md` |
| P0 后端路线 ADR + 实机探针 | 完成，有限留档 | `docs/adr/ADR-0001-backend-reuse.md`；`docs/probes/p0-result.json`：`activated:true, configAuto:false`。独立审批只同意有限可行性归档，不代表集成通过 |
| P0 policy-spec v1 冻结 | 完成 | `docs/policy-spec-v1.md`；参数指纹 `c6f540ce76772e4e` |
| 任务书 v0.2 需求签批 | **已批准，向前生效** | [签批任务书](../dsh-adaptive-compaction-taskbook-v0.2.md)：小任务成本/平均活跃为 Pareto 目标；摘要频率、高需求打断/阈值/保留/成本为候选准入护栏；运行安全、代码正确性为硬约束；P1-Code/P1-Perf/P2-Entry 分开 |
| 阶段 A 冻结口径 | **已签批锁定 `V02-A-LOCK-001`** | [锁文件](v0.2/stage-a-lock.md)记录 A-01～A-08 及全部建议值获批，[草案原文](v0.2/stage-a-protocol-draft.md)作为已锁底稿不再改写；C 只能在锁内运行 |
| P1 纯策略 TDD | 实现与测试完成，签收待独立复验 | `test/policy` **47 个测试全过**；命令 `npm test`。第二轮审批指出其环境无法执行到断言阶段，因此该数字仅为作者环境记录，不冒充独立复验结论。dev.3 新增小数 W 对 evaluate/settle 的无副作用断言与账本溢出断言；另提供干净工作区复现脚本及原始日志 |
| P1 覆盖率 ≥95% | 作者环境与干净目录通过，待独立复验 | `npm run coverage`：statements/lines/functions/branches 全部 **100%**（754/754 lines/statements、36/36 functions、270/270 branches）；`docs/probes/coverage-summary.json` 为归档摘要，`cleanroom-391deb059e4e-*` 为从提交导出到工作区外干净目录的复现原始日志 |
| P1-Code 变异测试 | **口径已签：审计后工具检出率 ≥95%；结果待独立复跑，未签收** | v0.2 定义 `N=664`，`K` 为最终 Killed，`T_m` 为隔离确认由变异导致的不终止，`T_i` 未决不获检出信用，审计分 `(K+T_m)/N`；`K/N` 单列。历史原始：630 Killed、31 Timeout、3 Survived；原始 detected 661/664=99.55%，严格 Killed/N=630/664=94.88%。按新门至少631检出。独立复验者须按已锁 A-05 隔离复跑31 timeout并逐项审查 survivor；现有3项作者等价解释尚未获签认，不能预报审计通过。证据 `docs/probes/mutation-full-summary.json`、`mutation-dev3-timeouts.json`、`stryker-full-dev3.log` |
| P1-Perf / v1 MATLAB 历史标定 | **按 v0.1 原硬门失败：执行正常，模型结果未达标；v0.2 不改写历史** | `docs/SIMULATION_REPORT.md`、`simulation/output/results.json`：R2024a 正常 exit 0 并产出结果。默认策略小任务成本只降0.26%、活跃只降1.12%、摘要增15.22%；两轮204候选无一同时达标。P7为探索性、整体未过旧门，禁止默认/shadow/active。v0.2 下这些数据仍是历史失败基线；新候选按已签分层护栏评审，尚待A锁定后探索 |
| P1 整体 / P2-Entry | **未签收、未表决** | P1-Code 等独立B，P1-Perf 单独审阅；P2-Entry 另行决定，须有冻结候选规格、适用护栏结论和隔离验证方案 |
| 阶段 C 探索研究 | **停C已获同意；哈希完整性已独立重算47/47匹配** | [阶段 C 探索记录](v0.2/stage-c-exploration.md)、[再核对决议](reviews/2026-12-19-stage-c-regate-and-option-a-resolution.md)；576指纹、P01通过108、追加P02–P08全通过0；Sval0、无确认；81X仅报告；哈希匹配只证完整性，不证计算正确/不替代MATLAB重跑或B |
| C2 PTPP事件归因 → B | **独立复核完成：10/10哈希匹配、CSV复算0不一致，同意转B；未运行PTPP候选** | [作者C2记录](v0.2/stage-c2-event-attribution.md)、[独立复核报告](reviews/2026-12-19-stage-c2-independent-audit-and-archive-report.md)、[实现/复现说明](../simulation/v0.2-c2/README.md)、[原始门结果](../simulation/v0.2-c2/results/c2_meta.json)：192诊断run、26880任务、679 candidate-only、19135事件；高需求H={P07,P08}净超出2/17、A均0；独立报告补全压力分位及7171预摘要决策点Tbase<Tref为0。PTPP候选0/10已评估（未评估，不记性能失败/通过）；未Sval/D；复核未重跑MATLAB，不证计算本身或模型无偏 |
| P2 shadow | 未获授权、未开始 | v0.2 明确不授权；无投影、无日志写入、无 client pill |
| P3 active | 未获授权、未开始 | 无 active 引擎文件，无安装或 profile 修改 |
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

- MATLAB 历史模型结果未达 v0.1 目标门，不能用代码修复或变异分数抵销；R2024a 执行本身正常。v0.2 阶段 C 已完成576指纹0全护栏通过；阶段 C2 作者侧事件归因已获独立复核同意转 B：高需求H={P07,P08}可作用均0，PTPP候选0/10已评估（未运行，不是性能失败/通过）。F3-057/F1-209/P7仍不具候选资格；等待真实脱敏会话回放，不改目标续扫；P1/P2/P3/D/profile状态不变。
- P1 纯策略两轮独立审批均未签收：首轮 Blocker 修复后第二轮发现 `isWindow` 的 `&&→||` survivor 会让正小数 W 通过核心解析并可能改变策略状态；dev.3 已改为 `Number.isSafeInteger(value) && value>0` 并新增状态无副作用回归，等待独立复验。
- 覆盖率与 Stryker 是作者环境重跑证据，独立审批需要在其可运行环境复验；见 [第二轮审批响应](reviews/2026-12-19-second-approval-response.md)。
- 变异计分口径已由 v0.2 签为审计后工具检出率 ≥95%，但31个 timeout 尚未逐项复跑、survivor 等价说明尚未获独立认可、独立环境 B 未完成；当前不能声称 P1-Code 通过。
- 需求等级已批准为 v0.2 分层门，RFC §0 已记录决定；历史 v1 结果保留原判据，任何新候选须等阶段 A 锁文件并接受签署后的护栏，不得口头豁免或倒写。
- 阶段 A 已签批并锁定 `V02-A-LOCK-001`；阶段 C 探索范围受锁约束，阶段 D 的确认种子仍由独立保管者持有并须外部时间凭证、独立运行及另行批准。P2/P3/P4 未获授权/不满足，profile 未修改。任何将当前版本称为“自适应插件已完成/已安装/可用”的表述都与证据不符。
