# DESIGN：当前实现与目标架构的边界

任务书的最终目标不变；本文只记录当前 0.1.0-dev.3 已落地什么、哪些还是设计。完整验收状态见 [ACCEPTANCE.md](ACCEPTANCE.md)。

## 已实现：`policy-core`

纯函数、无 Cordis/IO/DOM 依赖。`createInitialState → beginTask → recordDemand → evaluatePolicy → settleTask` 构成状态机；`resolveRouteSpec` 负责容量与固定回退；`mapDemandToTarget` 负责连续映射后整数量化；`computeStats` 返回精确有理均值与独立账本均值。核心不保存消息正文、工具参数、路径或凭据，只保存任务 id 与数值桶。

性能改动：记录仍逐任务追加，但聚合值在结算时增量维护，有效 D 用不可变升序数组保存，在线/pre-step 评估不扫描历史。10,000 节点微基准 `evaluatePolicy` p95 0.0042 ms，单次结算 p95 0.237 ms（`docs/probes/perf-baseline.jsonl`）；这些是纯函数数据，不是 Host 总体开销。

## 尚未实现：Host / projection / client / active engine

```text
(目标，未编码)
DSH committed events ──► Host pricing observer ──► plugin numeric state
                                │                       │
                                ▼                       ▼
                        shadow decision log    session projection view
                                                       │
                                                conversation.composer.dock
                                                  id: adaptive-compaction
                                                  order after usage / before ring
```

以下问题必须由 P2/P3 的代码与测试回答，现在没有声称解决：

1. 每个新进入表面的节点如何在实际 Host 中用 `ctx.tokenMeter.measure(session)` 同次价格增量计价，包含路由视觉定价；怎样在重启/fork 后重建而不调用模型、不在同步 fold 里做昂贵测量。
2. DSH `0.3.0-rc.2` 的会话投影 `apply` 必须同步纯；缺少可写的已发布 plugin record API，需要设计受支持的数字观测持久化与降级。不能用伪造模型消息或自造非 ignorable 事件。
3. shadow 观察者怎样只读不注册第二份 `ctx.compaction`，以及 active 子类怎样在隔离 composition 中替换官方行、保真处理模型切换/溢出/剪枝/取消。
4. Client pill 的 locale、键盘焦点、tooltip、窄屏、主题 token 与回归截图；当前没有 client.js、locale 或 icon，不伪装成已可安装 bundle。

## 继续开发的前置条件

需求方已批准 [任务书 v0.2](../dsh-adaptive-compaction-taskbook-v0.2.md)，采用分层门并向前生效：小任务成本与平均活跃上下文是 Pareto 优化目标；摘要频率、高需求打断/阈值/保留/成本是候选准入护栏；运行安全与正确性是硬约束。阶段 A 已锁定 [V02-A-LOCK-001](v0.2/stage-a-lock.md)。作者侧阶段 C 在 [MATLAB v0.2 隔离实验器](../simulation/v0.2/README.md)中完成探索：复现 M0/v1、核对 MATLAB/TS 行为、跑通 DY-01；576个指纹中无一个在 Sdev 上通过全护栏，故 Sval、确认和任何 v2 TS 实现均未启动。探索结论与边界见[阶段 C 记录](v0.2/stage-c-exploration.md)；没有把候选接入 Host，也没有改默认或 profile。

目前唯一已有的研究探针仍是仿真中的 `rho` 解耦形状（报告 §5.1）：P7 在作者事后命名的确认种子均值上改善小任务指标，但整体未过旧门，高需求打断差0.48pp，需求−25%时摘要护栏失效，部分扰动下高需求打断反转。它没有写入 TypeScript 默认或规格，指纹未变；不得进入默认、shadow 或 active。v0.2 允许在 A 锁定后探索解耦、摘要守卫、锚点/滞回/控制律和模型外部假设，但任何新候选须先通过已签安全硬约束、动态资格和准入护栏，才可成为确认候选；不能外推为理论不可达。
