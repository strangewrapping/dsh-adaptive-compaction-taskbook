# v0.2-C2 事件归因实验器（V02-A-LOCK-002）

这是正式锁 [V02-A-LOCK-002](../../docs/v0.2/stage-a-lock-002.md) 授权的作者侧 C2 **事件归因仪器**。它没有实现为 PTPP 执行候选网格；诊断结果触发锁定的转B门后，固定10个q均未运行。

## 语义与边界

- `lib/c2_simulate.m` 为观测扩展：同一 M0 任务/成本规则，保存每任务摘要、首摘要调用位置及 D1 candidate-only 任务的逐决策轨迹。
- PTPP 若执行只采用已锁语义 X：`alpha_eff=700`/`T_prot=min(floor(.70W),W−O−H)` 仅作为本任务决策覆盖，不写持久 `alphaTenths/rhoTenths/basis`；正常/取消/失败均只重置易失 latch，下一任务从 D1 无保护状态出发。R 不变。
- `c2_params.m` 冻结 v1、D1、F3-057；官方固定为80/16。除 `sc_*` 冻结任务/模型/策略镜像外，不改旧文件、`src/policy`、包或profile。
- 只跑已锁 `Sdev` 四种子、两场景×P01–P08；未生成/接触确认种子，未运行 Sval/D。

## 复现

MATLAB R2024a，经本机 `mcall.mjs`：

```powershell
& $M $B daemon start --warm
& $M $B run "$PWD\simulation\v0.2-c2\run_c2_event_attribution.m" --timeout 300000
& $M $B daemon stop
```

本机一次耗时约48秒，运行192个诊断run（official/D1/F3-057 × 两场景×八扰动×四种子），归档26,880条任务记录、679个D1 candidate-only任务的19,135条逐决策事件。

## 结果文件

- `results/c2_diag_runs.csv`：策略×场景×P×种子的原始运行汇总。
- `results/c2_diag_tasks.csv`：每运行每任务摘要结局、首摘要调用位置与触发前/后字段。
- `results/c2_diag_events_D1_candidate_only.csv`：D1 candidate-only任务的原始正常预调用决策点记录；`Pbefore`先于`while P≥T`采样，`Pafter`为该决策结束后的压力。
- `results/c2_addressability_tasks.csv`：逐D1 candidate-only任务的实际触发机会反事实回放结果与逐q标记。
- `results/c2_addressability_by_perturb.csv`：逐场景×扰动的E/C/O/A、A/C与逐q可作用计数。
- `results/c2_meta.json`：门判定 `mechanismFalsified=true`。
- `results/sha256sums.txt`：本目录源码与原始结果校验清单，不含清单自身。

结论见 [阶段 C2 事件归因记录](../../docs/v0.2/stage-c2-event-attribution.md)。**这是作者侧诊断证据，独立评审仍须核对；不产生确认、默认或上线授权。**
