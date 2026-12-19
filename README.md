# dsh-adaptive-compaction

AC-TASKBOOK-001 的实现工作区。**任务书 v0.2 已于 2026-12-19 获需求方批准并向前生效**：[v0.2 签批文本](dsh-adaptive-compaction-taskbook-v0.2.md)。新实验与候选采用分层门：小任务成本、平均活跃上下文是 Pareto 优化目标；摘要频率、高需求打断、高需求阈值/保留预算、高需求成本是候选准入护栏；运行安全与代码正确性是硬约束。v0.1 的 v1/P7 失败与探索结果保留原判据，不改写。

当前开发包仍是 **0.1.0-dev.3**。需求方已批准阶段 A，锁文件为 [V02-A-LOCK-001](docs/v0.2/stage-a-lock.md)；[阶段 A 草案原文](docs/v0.2/stage-a-protocol-draft.md)保留为已锁底稿。**作者侧阶段 C 探索已按锁完成，独立审批重算47项文件哈希全部匹配并同意停在 C**：MATLAB R2024a 复现 M0/v1、MATLAB/TS 行为审计、`DY-01` 为作者侧证据；576个新指纹中108个通过 Sdev P01，追加 P02–P08 后 **0个全护栏通过**，未运行 Sval/确认/D。审批未重跑 MATLAB、未做阶段B；哈希匹配只证文件完整性。详见[阶段 C 探索记录](docs/v0.2/stage-c-exploration.md)、[独立审批归档](docs/reviews/2026-12-19-independent-stage-c-review.md)、[再核对与方向决议](docs/reviews/2026-12-19-stage-c-regate-and-option-a-resolution.md)。**需求方已选 A：仅限一次窄范围新机制探索，同时由独立复验者推进阶段 B；尚未批准立即执行新搜索。** 作者已提交 [PTPP 机制提案](docs/v0.2/mechanism-proposal-002.md)与 [V02-A-LOCK-002 锁草案](docs/v0.2/stage-a-lock-002-draft.md)，二者均待签，当前未写 C2 代码、未运行新 MATLAB。P1-Code 仍待独立复验；审计后变异门为 `(K+T_m)/664≥95%`，原始630 Killed/31 Timeout/3 Survived，原始 detected `99.55%`、严格 K/N `94.88%` 仅报告，审计分待取证。P1 整体未签收，P2/P3 未获授权，F3-057/F1-209/P7 均禁止进入默认、shadow 或 active；未安装插件，未改动任何 DSH profile。旧版 `0.1.0-dev.1`（`794f1b1`）与 `0.1.0-dev.2`（`57b23e8`）只作归档。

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
| P1-Code 纯策略核心 | 作者证据归档；独立复验待完成，未签收 | [源码](src/policy)、[测试](test/policy)、[第三轮审批响应](docs/reviews/2026-12-19-third-approval-response.md)、[覆盖率摘要](docs/probes/coverage-summary.json)。作者环境47测试、四项覆盖率100%；全核664 mutants原始为630 Killed、31 Timeout、3 Survived。v0.2 采用审计后工具检出率 `(K+T_m)/664 ≥95%` 并单列 `K/N`；必须独立隔离复跑31个 timeout并审查 survivor，审计分数待定 |
| P1-Perf 历史 v1 标定 | **v0.1 原硬门失败；作为历史基线保留** | [仿真报告](docs/SIMULATION_REPORT.md)：R2024a 执行正常；默认策略小任务成本只降0.26%、活跃只降1.12%、摘要增15.22%，204个候选无一同时达标。P7仍是探索性、整体未过旧门；不得倒写为新口径通过 |
| 阶段 A 冻结口径 | **已签批锁定 `V02-A-LOCK-001`** | [锁文件](docs/v0.2/stage-a-lock.md)、[已锁草案](docs/v0.2/stage-a-protocol-draft.md)：A-01～A-08 及全部建议值获批；开发/验证/确认隔离、配对汇总、`P01–P08`、81个`X`、变异审计、`DY-01`、600指纹预算与停止规则 |
| 阶段 B 独立复验 | 待独立复验者执行并签署 | 作者只提供包、源码、哈希和复现材料；作者自测与干净目录日志不独立 |
| 阶段 C 探索研究 | **同意停C；47项实体哈希已独立重算全部匹配；需求方选A仅编制新锁提案** | [阶段 C 探索记录](docs/v0.2/stage-c-exploration.md)、[审批归档](docs/reviews/2026-12-19-independent-stage-c-review.md)、[再核对决议](docs/reviews/2026-12-19-stage-c-regate-and-option-a-resolution.md)：576指纹，108 base-pass→P02–P08全失败；`Sval`0、无确认；哈希匹配只证完整性，不证计算正确/不替代MATLAB重跑或B |
| 后续方向 | **已选A一次窄范围新机制；新锁未批** | [PTPP 机制提案](docs/v0.2/mechanism-proposal-002.md)、[V02-A-LOCK-002 草案](docs/v0.2/stage-a-lock-002-draft.md)：D1冻结骨干上唯一新机制实时压力触发的任务内保护性临时升档；10个q指纹、先事件归因、Sdev全护栏0→立即B等待真实回放；未批准前不写C2代码/不跑MATLAB |
| P2 shadow / P3 active | 未获授权、未开始 | v0.2 明确不授权；P7 禁止默认/shadow/active，profile 未修改 |
| P4 发布 | 不满足发布门 | 仅开发基线，不是可安装插件发行版 |

完整状态见 [ACCEPTANCE.md](docs/ACCEPTANCE.md)。v0.2 下固定官方、固定 40/10、固定 70/20 只作对照，不能取得候选资格；没有把“固定 40/10 更便宜”冒充自适应策略通过。真实账单、记忆质量与用户体验未验证。

第三阶段仅在 MATLAB 做了未写入规格的**变更请求探针**：解耦 `rho` 响应的候选 P7 在作者事后称为确认种子的均值上让小任务成本降 9.76%、活跃降 12.47%、摘要增 8.00%，高需求成本仅增 0.52%、保留约 132,096；但高需求打断比例 82.62% 仍高于官方 82.14%，需求 −25% 时摘要比升到 1.3333，其他鲁棒性约束也未过。仓库没有第三方时间戳证明“预注册”，它只能视为作者的探索性确认。[报告 §5.1](docs/SIMULATION_REPORT.md) 已保留正反两面结果和证据局限。它是可评审方向，不是通过解，TypeScript 默认策略未改，不得进入默认、shadow 或 active。

[任务书 v0.2](dsh-adaptive-compaction-taskbook-v0.2.md)与 [RFC-0001 §0 已批准需求等级决议](docs/rfc/RFC-0001-policy-spec-v2.md#0-正式需求等级决议已批准)已记录分层门。RFC 技术规格仍是 Draft；v2 候选项只可在阶段 A 锁定的探索协议内研究，不改 v1 默认值，不授权启用。此前复审归档见 [需求方复审记录](docs/reviews/2026-12-19-requirements-status-resolution.md)。

审批整改与复验命令/数字见 [审批整改记录](docs/reviews/2026-12-19-approval-remediation.md)。v0.2 下 P1-Code、P1-Perf、P2-Entry 分开表决，代码复验不能替代性能护栏结论，也不能自动开启 P2/P3。

## 当前模型

只使用本地可重放统计，不调用 LLM、不发网络请求。`D_i` 是任务内新进入模型可见表面的 token 需求；合格历史样本的算术平均映射为 `alpha*`、`rho*`，再经整数十分位量化、上升死区、逐任务冷却和容量封顶得到 `(T,R)`。公式、状态字段与决策顺序以 [policy-spec-v1.md](docs/policy-spec-v1.md) 为准。

## 下一步

1. **需求方签批具体新锁（或在无法接受时转 B）。** 已完成的是 [PTPP 提案](docs/v0.2/mechanism-proposal-002.md)与 [V02-A-LOCK-002 草案](docs/v0.2/stage-a-lock-002-draft.md)，不是在跑新搜索。新锁批准后才可写 C2 事件归因/实验代码；唯一新机制、D1冻结、10指纹、不改护栏、Sdev全护栏0→立即B等边界须一并签。
2. **独立复验者推进阶段 B**：按 v0.2 在干净环境复跑 dev.3、隔离取证31个 timeout、最终 survivor 独立签署，并抽检阶段 C 清单关键原始文件哈希，再提交 P1-Code 表决。作者自测不替代；本轮47项重算匹配也不替代。
4. **D/E 另行门禁**：确认前冻结 manifest、由独立保管者持新确认种子并取得外部可信时间凭证，另获批准。P2/P3、安装、profile 仍禁止。

当前证据边界：有限结果只说明给定合成模型、映射与搜索范围内未同时达标；不能宣称长期目标理论不可达，也不能把失败归为 MATLAB 执行失败或单纯测试问题。不得通过事后修改验收文字或换成 Python 仿真来“通过”。

## 许可证

本项目原创代码采用 [MIT](LICENSE)。未复制或再分发 `@deepseek-ai/*` 源码；兼容性依据来自本机安装包的只读检查。见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
