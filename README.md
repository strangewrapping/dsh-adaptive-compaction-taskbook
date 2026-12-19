# dsh-adaptive-compaction

AC-TASKBOOK-001 的实现工作区。当前版本是 **0.1.0-dev.3：P0 有限可行性留档；dev.3 代码整改可进入复验归档，P1 整体仍不签收；P2/P3 不启动；P7 不得进入默认、shadow 或 active**。严格断言杀死率 `94.88%<95%`、31 timeout 未取得杀死信用、独立环境复验未完成、外部可信时间凭证未取得、MATLAB 合成模型标定未达目标。MATLAB R2024a 执行正常完成；失败是模型结果未达标，不是执行失败。因此按任务书“未过门不进入下一阶段”，尚未注册 Host 服务、会话投影或 Client pill，也没有改动任何 DSH profile。旧版 `0.1.0-dev.1`（`794f1b1`）与 `0.1.0-dev.2`（`57b23e8`）只作归档。

## 现在能运行什么

```powershell
npm ci
npm run typecheck
npm run build
npm test
npm run coverage
```

`npm test` 不启动 DSH、不访问网络。纯策略包从 [src/policy/index.ts](src/policy/index.ts) 导出，构建产物在 `dist/`。测试覆盖 M-01～M-10、审批 Blocker 回归、变异加固与异常输入，共 **47 项**；`npm run coverage` 的硬阈值是 branches/lines/functions/statements 全部 ≥95%，当前四项均 **100%**。

MATLAB R2024a 仿真位于 [simulation/adaptive_compaction_sim.m](simulation/adaptive_compaction_sim.m)，固定种子结果和图表在 [simulation/output](simulation/output)。复跑时先把工作目录置于工作区，再运行该脚本；不要用 Python 代替数值标定。

## 交付边界

| 里程碑 | 状态 | 产物 / 证据 |
|---|---|---|
| P0 规格与探针 | 完成 | [ADR-0001](docs/adr/ADR-0001-backend-reuse.md)、[policy-spec v1](docs/policy-spec-v1.md)、[探针脚本](docs/probes/p0-probe.mjs)、[探针结果](docs/probes/p0-result.json) |
| P1 纯策略核心 | dev.3 代码整改可进入复验归档，P1 整体不签收 | [源码](src/policy)、[测试](test/policy)、[第三轮审批响应](docs/reviews/2026-12-19-third-approval-response.md)、[需求方复审记录](docs/reviews/2026-12-19-requirements-status-resolution.md)、[覆盖率摘要](docs/probes/coverage-summary.json)。作者环境47测试、四项覆盖率100%；全核664 mutants中630断言杀死（94.88%<95%）、31 timeout不计为杀死、3 survived仍计入分母。Stryker原始detected 99.55%仅工具报告；变异口径与独立环境复验待决 |
| P1 MATLAB 标定 | **硬门未通过：执行正常，模型结果未达标** | [仿真报告](docs/SIMULATION_REPORT.md)：默认策略小任务场景成本只降 0.26%、活跃上下文只降 1.12%，摘要数反增 15.22%；锚点 108 点 + 滞回 96 点共 204 个候选无一同时通过目标。结论仅限当前合成模型、v1 映射及已扫描参数域 |
| P2 shadow 投影 / UI | 未开始 | P1 标定门未过；任务书禁止越门实现 |
| P3 active 后端 | 未开始；未安装 | 需要 P2 证据及独立隔离环境；未触碰 desktop profile |
| P4 发布 | 不满足发布门 | 仅开发基线，不是可安装插件发行版 |

完整硬门逐项状态见 [ACCEPTANCE.md](docs/ACCEPTANCE.md)。没有把“固定 40/10 更便宜”冒充自适应策略通过：固定档位摘要数增加 89.1%，且不满足动态性要求。

第三阶段仅在 MATLAB 做了未写入规格的**变更请求探针**：解耦 `rho` 响应的候选 P7 在作者事后称为确认种子的均值上让小任务成本降 9.76%、活跃降 12.47%、摘要增 8.00%，高需求成本仅增 0.52%、保留约 132,096；但高需求打断比例 82.62% 仍高于官方 82.14%，需求 −25% 时摘要比升到 1.3333，其他鲁棒性约束也未过。仓库没有第三方时间戳证明“预注册”，它只能视为作者的探索性确认。[报告 §5.1](docs/SIMULATION_REPORT.md) 已保留正反两面结果和证据局限。它是可评审方向，不是通过解，TypeScript 默认策略未改，不得进入默认、shadow 或 active。

policy-spec v2 书面评审稿见 [RFC-0001](docs/rfc/RFC-0001-policy-spec-v2.md)。其 [§0 正式需求等级决议](docs/rfc/RFC-0001-policy-spec-v2.md#0-正式需求等级决议待需求方签批)区分不可违反的安全不变量、当前 v1 硬门和长期目标；实质性口径仍待需求方选择，RFC 不改变 v1 默认值，也不授权启用。完整复审归档见 [需求方复审记录](docs/reviews/2026-12-19-requirements-status-resolution.md)。

审批整改与复验命令/数字见 [审批整改记录](docs/reviews/2026-12-19-approval-remediation.md)。即使 P1 代码复验通过，MATLAB 标定硬门仍失败，P1 整体和 P2/P3 状态不变。

## 当前模型

只使用本地可重放统计，不调用 LLM、不发网络请求。`D_i` 是任务内新进入模型可见表面的 token 需求；合格历史样本的算术平均映射为 `alpha*`、`rho*`，再经整数十分位量化、上升死区、逐任务冷却和容量封顶得到 `(T,R)`。公式、状态字段与决策顺序以 [policy-spec-v1.md](docs/policy-spec-v1.md) 为准。

## 下一步的硬前提

先由需求方正式选择 [RFC-0001 §0.3](docs/rfc/RFC-0001-policy-spec-v2.md#03-待需求方选择的正式口径) 的三种口径之一：保留全部硬门、改为研究目标，或采用分层门。未完成版本化决议前，v1 硬门与失败基线原样保留。

选定后再在 MATLAB 做可证伪分解：对 `alpha`、`rho`、摘要输出大小、缓存折价、分块粒度和任务分布做单因素与联合敏感性，输出成本/摘要次数/活跃上下文的 Pareto 前沿；同时做 MATLAB 与 TypeScript 的独立实现或逐行公式审计。解耦 `rho` 与摘要频率守卫的任何确认性验证，都需先冻结 manifest 并取得外部可信时间凭证；脱敏真实回放另行补外部效度。当前只能下结论“v1 与已扫描 204 个候选在当前合成模型内未同时达标”，不能宣称长期目标理论不可达，也不能把失败归为 MATLAB 执行失败或单纯测试问题。不得通过事后修改验收文字或换成 Python 仿真来“通过”。

## 许可证

本项目原创代码采用 [MIT](LICENSE)。未复制或再分发 `@deepseek-ai/*` 源码；兼容性依据来自本机安装包的只读检查。见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
