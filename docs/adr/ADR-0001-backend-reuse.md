# ADR-0001：压缩后端复用路线（P0）

- 状态：已接受为 **路线 1b 受控子类适配**，仅完成可行性探针；实现尚未越过 P1 标定门
- 日期：2026-12-19
- 适用版本：DSH `0.3.0-rc.2`（运行中 `Runtime.getVersion` 实测）
- 证据：`docs/probes/p0-probe.mjs`、`docs/probes/p0-result.json`

## 背景

自动压力压缩由官方 Basic 后端在 `agent/pre-step` 触发。静态阅读安装包源码确认：`BasicCompactionEngine.compactIfNeeded()` 和 `compactRegion()` 是原型上的公开可覆写方法；`summarize()` 是 `protected` 子类钩子；`compactPressure()` 与 `regionDependencies()` 在 TypeScript 层是 `private`，不能被子类合法调用。虽然 JavaScript 运行时能看到同名属性，本方案不碰它们、不修改 `this.config`、不 monkey-patch。

## 探针 AC-P0-001

用实际安装的 Cordis `Context` 与 `BasicCompactionEngine` 启动一个 `auto:false` 子类，注入最小替身 `llm/tokenMeter/sessions/sessionProjections`。结果：

| 观察项 | 实测 |
|---|---|
| `@deepseek-ai/cordis` | 4.2.0 |
| `dsh-compaction` / `dsh-compaction-basic` | 0.3.0-rc.2 |
| `auto:false` 激活为 `ctx.compaction` | `activated: true`，`config.auto:false` |
| `compactIfNeeded` 覆写 | 返回 `null`，证明公开虚方法可分派 |
| 继承的受保护 `summarize` | 子类内 `typeof === "function"` |
| 继承的 `compactNow` | 空 surface 下返回 `null`，tokenMeter 被调用 1 次 |
| 私有助手 | 探针不调用；不依赖 `compactPressure/regionDependencies` 字段 |

## 决定

采用 **1b**：未来 active 引擎继承 `BasicCompactionEngine`，构造配置 `auto:false` 禁止官方自动监听；自适应子类只覆写公开的 `compactIfNeeded()` 并注册自己的 `agent/pre-step` / `agent/request-error` 监听。事务提交、范围锁定、摘要、重试框架、取消、手动 `compactNow` 继续走继承实现。

需要自主实现且仅使用公开 API 的部分：

1. 用 `ctx.tokenMeter.measure(session[, header])` 和 `ctx.llm.resolveModelInfo()` 计算动态 `T/R` 与容量。
2. 范围选择需要重写一份很小的纯函数：读取 `session.surface.nodes` 与公开 `measurement.nodes`，保留最近 tail 到预算 `R`，用公开的 `toolPairingBalancedBefore` 调整边界。不能导入 Basic 的私有 `region.ts` 内部函数。
3. 压力剪枝先调用可选 `ctx.get('toolResultPruner')?.pruneSession()`，再以同一冻结阈值复测。
4. 模型切换用目标 header 重定价；失败保留 `MODEL_SWITCH_COMPACTION_FAILED` 语义。溢出恢复用 `agent/request-error`，必须绕过普通线下限并沿用重试计数。
5. 自动监听注册前不得与官方 `ctx.compaction` 并存。未来 active 只能替换隔离 composition 中那一行，或在官方行 `disabled` 后由本引擎注册；shadow 绝不能实例化第二个服务。

## 被否决的方案

- **只覆写 `summarize()`**：官方 `compactPressure()` 仍按静态 `this.config` 计算阈值，拿不到逐会话动态 `T/R`，不满足核心目标。
- **直接继承后覆写私有 `compactPressure()`**：依赖非公开字段与私有协作，升级即碎，违反任务书 §5.1/§5.2。
- **完全复制 Basic 后端作为第一选择**：事务锁、失败关闭、恢复重试分支多；既然公开虚方法探针已证明可复用，复制整包只会扩大漂移面。若未来实测继承路径不能保持差分一致，再退回此路线并保留 MIT 许可与固定版本一致性测试。

## 尚未证明

探针只证明可实例化、可覆写公开入口、受保护摘要与手动入口可继承。没有声称事务一致性、模型切换、溢出恢复已经验证；这些属于 P3，当前因 P1 标定门失败未开始。若后续启用，只能先在独立 profile/preset、备份、可回滚条件下做差分套件，不能直接写用户 desktop profile。

