# policy-spec v1（冻结）

实现入口：[src/policy/index.ts](../src/policy/index.ts)。所有数值以 `src/policy/spec.ts` 的 `DEFAULT_POLICY_PARAMS` 为准，参数指纹：`c6f540ce76772e4e`（FNV-1a 64 over canonical JSON）。

## 1. 常数与内部单位

| 名称 | 值 | 说明 |
|---|---:|---|
| `alphaMinTenths` / `alphaMaxTenths` | 400 / 700 | 名义阈值 40.0%～70.0%，冻结不可由配置放宽 |
| `rhoMinTenths` / `rhoMaxTenths` | 100 / 200 | 原文预算 10.0%～20.0% |
| `headroomTokens H` | 65,536 | 第一版固定；可由标定配置覆盖但仍有界，不写回 profile |
| `xLo` / `xHi` | 0.05 / 0.30 | 需求归一化锚点 |
| `warmupTasks N` | 4 | 无合格样本时的冷启动先验范围 |
| `theta` | 0.50 | 相对中位数低耗门槛系数 |
| `gminAbs` | 8,192 | 绝对低耗地板 |
| `windowFloorRatio` | 0.03 | `W_ref` 比例地板 |
| `deltaUpTenths` | 5 | 上升死区 0.5pp，逐坐标判断 |
| `maxAlphaDownTenths` / `maxRhoDownTenths` | 20 / 10 | 每次结算最多降 2.0pp / 1.0pp |
| `fallbackThresholdTenths` / `fallbackRetainTenths` | 800 / 160 | 不可用自适应时的官方固定安全值 80% / 16% |

控制变量全部是整数十分位百分点：`550` 表示 55.0%。输出 token 预算一律精确 `floor`：实现用 `BigInt(amount) * BigInt(tenths) / 1000n`，不得先做会超过 `Number.MAX_SAFE_INTEGER` 的浮点乘法；容量比较同样用 BigInt。`continuousTarget()` 仅用于解释，不参与控制。展示舍入必须从同一整数比例或精确分数计算，不能回写策略。

## 2. 纯函数数据流

```text
beginTask(state, id)
  -> recordDemand(state, tokens, {modelCalls, ledger, normalSettlement})
  -> evaluatePolicy(state, route, params) -> {state, decision}   // 每个 pre-step / 路由切换
  -> settleTask(state, route, outcome, params) -> {state, record, decision}
```

`PolicyState` 只含数值：任务 id、当前累计 `g_current`、账本桶、每条已结算任务的 `D_i/outcome/valid/low/eligible/ledger`、聚合 `validCompletedCount/eligibleCount/anomalyCount/eligibleSumD/ledgerSums`、升序有效 `D` 数组、当前整数比例、route basis、temporaryRaised。升序数组使 10k 样本的中位数计算不再每次全排序，`evaluatePolicy` 为 O(1) 历史读取。所有状态更新返回新对象；不读时钟、文件、环境或模型。

## 3. 路由、容量与取整

输入 `W` 必须正整数安全整数；`O` 必须非负整数安全整数；`H` 来自参数。设 `M=W-O`、`B=M-H`：

```text
不可解析 W / O，或 M<=0，或 B<=0 -> unavailable，T=R=null
alpha_cap = B / W
若 B*1000 < W*alphaMinTenths（BigInt 精确比较）-> 固定回退
否则 T = min(floor(W*alphaTenths/1000), B)（BigInt 精确取整）
     R = floor(M*rhoTenths/1000)（BigInt 精确取整）
若运行时 R >= T -> unavailable('RETENTION_NOT_BELOW_THRESHOLD')
```

一般合法模型上 `R<T` 是数学不变量，但 `H=0` 或极小整数窗口可使两个 floor 同时塌缩到 0；因此实现必须在 adaptive 与 fallback 两条路径都做运行时 `R<T` 守卫，不能只写注释。固定回退重算 `T=floor(min(0.8W,B))`、`R=floor(0.16M)`，若仍不满足 `R<T` 或 `B<=0` 则为 `unavailable`。`alpha_eff` 展示必须用实际 `T/W`，不得拿名义 `alphaTenths` 代替。桌面路由 `W=1,048,576,O=256,000,H=65,536`：冷启动 550/150 → `T=576,716,R=118,886`；最大 700/200 → `T=727,040` 而非 `734,003`，`R=158,515`；最小 400/100 → `419,430/79,257`。

## 4. 映射与横滞

```text
x = D_hat / W
s = clip((x - xLo)/(xHi - xLo), 0, 1)
u = s^2(3 - 2s)
alphaT = 400 + round(300u)
rhoT   = 100 + round(100u)
```

`round` 对非负数即 half-up 到整数十分位。映射单调不减、两端平台。目标是建议值；生效档位受死区与冷却约束。

- **历史目标**：有合格样本 `E` 时用精确 `μ_D=ΣD_i/n`（比较时用分子分母，不预先取整）。无 `E` 且有效完成任务数 `<N` 时固定先验 `550/150`，等价参考需求 `((xLo+xHi)/2)W`。无 `E` 且有效完成数 `≥N` 时用下限 `400/100`。
- **在线证据**：`D_hat=max(μ_D,g_current)`；无均值时冷启动仅在 `g_current` 超过先验参考需求时上推，全体低耗时 `g_current>0` 按实际需求映射。`g_current` 只能抬高、结算前不入样；被压缩遮蔽的节点不扣减。
- **上升**：逐坐标，仅当 `target >= current + deltaUpTenths` 才升到目标；当前任务可随新工具结果连续升档。`temporaryRaised` 记录当前档位是否高于历史驱动值。
- **下降**：只在 `settleTask`。对每个坐标 `target<current` 时 `current=max(target,current-cap)`。成功、低耗、失败、取消都可在结算时冷却；取消/失败不入样，因此临时上调会按同一 cap 回落。
- **路由切换**：basis 为 `key|W|O|H`；不同即从原始 `D_i` 在新窗口重新算历史目标，再叠加当前 `g_current`；绝不把旧比例直接带过去。历史 `D_i` 与当时 `eligible/low` 不改写。
- **冻结**：一次 `evaluatePolicy` 返回的 `decision.T/R` 是该事务的判定值；摘要后复测、重试都用同一值。下一次 pre-step 才可重评。

## 5. 结算、低耗与均值

有效完成任务 = `outcome='completed'` 且 `modelCalls>0` 且 `normalSettlement=true`。取消、失败、零调用、非正常结算都是 anomaly，保存数值记录但不入均值/账本均值。

结算追加 D 后，对全部有效完成任务 D 排序取中位数 `m`：

```text
ell = max(gminAbs, windowFloorRatio * W_ref, theta * m)
low = D < ell        // 恰好等于 ell 合格
```

`W_ref` 是本次判定时的当前窗口；旧样本的 D 与分类不重算。合格样本算术平均保留为 `eligibleSumD/eligibleCount`，显示和映射都不先四舍五入。账本 `(uncachedInput, cacheRead, cacheWrite, output)` 只用于明细/均值，独立存于 `ledgerSums`，不会进入 D 或阈值。

## 6. 错误码与失败关闭

| 错误/原因 | 语义 |
|---|---|
| `PolicyConfigError: INVALID_POLICY_CONFIG` | 参数越界、类型错、锚点顺序错；启动时拒绝，不带病运行 |
| `PolicyConfigError: UNKNOWN_POLICY_PARAM` | 未知配置键 |
| `PolicyStateError: NO_ACTIVE_TASK` / `TASK_ALREADY_ACTIVE` | 任务生命周期误用 |
| `PolicyStateError: INVALID_DEMAND` | 负数/非整数 token、账本、调用数或状态版本非法；`settleTask` 的 W 与 O 任一缺失/非法时抛错且不追加样本、账本或改策略 |
| `PolicyStateError: INTEGER_OVERFLOW` | 任何累计超出安全整数；拒绝静默舍入 |
| `INVALID_WINDOW` / `INVALID_OUTPUT_RESERVATION` | 路由容量缺失或非法；不抛异常，返回 unavailable/固定回退 |
| `PRESSURE_BUDGET_EXHAUSTED` | `W-O-H<=0`；不突破输出预留 |
| `CAPACITY_BELOW_ADAPTIVE_FLOOR` | `alpha_cap<40%`；用固定 80/16%（若可行） |
| `RETENTION_NOT_BELOW_THRESHOLD` | 连固定值也无法满足 `R<T`；unavailable |
| `POLICY_LEVELS_INVALID` | 仅直接 API 误用；正常状态机不可产生 |

## 7. 变更规则

本文件冻结的是代码与测试的基线，不代表标定验收通过。任何默认参数、锚点、死区、冷却步长、映射形式或状态字段变更都必须新增变更记录并重跑全部 P1 测试/覆盖率/MATLAB 固定种子；不得只改实现让测试变绿，也不得用 UI 展示舍入影响控制。
