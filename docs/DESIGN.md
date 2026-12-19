# DESIGN：当前实现与目标架构的边界

任务书的最终目标不变；本文只记录当前 0.1.0-dev.2 已落地什么、哪些还是设计。完整验收状态见 [ACCEPTANCE.md](ACCEPTANCE.md)。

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

P1 MATLAB 标定门失败。先按 [SIMULATION_REPORT.md](SIMULATION_REPORT.md) 第 6 节做需求评审并记录参数空间/目标的决定；未决定前不把未标定参数包装成 shadow 或 active 交付。

目前唯一值得带入评审的备选是仿真中的 `rho` 解耦形状（报告 §5.1）：P7 在确认种子均值上达到小任务数值门槛，但高需求打断仍差 0.48pp，且需求 −25% 时摘要护栏失效。它没有被实现为 TypeScript 可选开关，也没有改变 `policy-spec-v1` 指纹；需求方批准新规格前不得把它当作默认参数。
