# v0.2 阶段 C 探索实验器

这是 [V02-A-LOCK-001](../../docs/v0.2/stage-a-lock.md) 下的作者侧探索实现。它不修改旧 [v0.1 仿真](../adaptive_compaction_sim.m)、`src/policy`、归档包或 profile；结果只用于 [阶段 C 探索记录](../../docs/v0.2/stage-c-exploration.md)，不是确认结论。

## 环境

- MATLAB R2024a，经本机 `mcall.mjs` 调用。
- Node v20.17.0；先用现有 `npm ci && npm run build` 生成冻结 dev.3 的 `dist/`。
- 工作目录为仓库根；把 `$M` 设为 `E:\node\node.exe`、`$B` 设为 `D:\Documents\deepseek-harness\default-workspace\tools\matlab-mcp-server\mcall.mjs`，或直接使用等价路径。

## 复现顺序

```powershell
# 0) TS 冻结轨迹（用于 C0 交叉语言审计）
& $M scripts/trace-policy-dev3.mjs

# 1) MATLAB 会话（多步测试可复用）
& $M $B daemon start --warm

# 2) C0：M0/v1 主结果复现；跨语言审计；DY-01 v1 基线与资格
& $M $B run "$PWD\simulation\v0.2\run_baseline_replication.m" --timeout 120000
& $M $B run "$PWD\simulation\v0.2\run_policy_audit.m" --timeout 120000
& $M $B run "$PWD\simulation\v0.2\run_dy01_v1.m" --timeout 120000

# 3) 576 个锁定网格候选的 Sdev/P01 base 初筛（本机约9分钟）
& $M $B run "$PWD\simulation\v0.2\run_dev_base_search.m" --timeout 600000

# 4) 仅108个 basePass 候选追加 P02..P08；分三段控制单次时长
& $M $B eval "addpath('$PWD\simulation\v0.2'); addpath('$PWD\simulation\v0.2\lib'); sc_dev_full_range(1,36,'p01');" --timeout 500000
& $M $B eval "sc_dev_full_range(37,72,'p02');" --timeout 500000
& $M $B eval "sc_dev_full_range(73,108,'p03');" --timeout 500000

# 5) X-family 81变体 × official/v1/F3-057 × 2场景 × Sdev4（本机约3分钟）
& $M $B run "$PWD\simulation\v0.2\run_xfamily.m" --timeout 550000

# 6) 汇总、Pareto与敏感性图
& $M $B run "$PWD\simulation\v0.2\summarize_stage_c.m" --timeout 180000
& $M $B daemon stop
```

## 文件与边界

- `lib/sc_model.m`, `sc_make_tasks.m`, `sc_apply_perturb.m`：冻结 `M0`、`P01–P08` 和 `X-family` 外部变体。
- `lib/sc_simulate.m`, `sc_evaluate.m`, `sc_settle.m`, `sc_quantized.m`, `sc_init.m`, `sc_params.m`：隔离策略镜像与探索守卫。MATLAB 镜像不是 TypeScript 生产实现。
- `lib/sc_build_candidates.m`：F1 216、F2 120、F3 240，共576个不同规范化指纹。
- `lib/sc_dy01.m`：锁定动态性资格夹具；`sc_guard_summary.m`：原始量护栏聚合。
- `sc_dev_full_range.m`：对通过的开发候选追加 P02–P08。
- `results/`：原始 CSV/JSON、图与作者侧审计；历史 v1 归档在 `simulation/output`，未覆盖。

重要：F2 守卫使用最近 `W` 个**有效完成**任务的 `Σsummaries/ΣnormalCalls` 密度上/解锁，只抑制向下冷却，不改向上合法调整；取消/失败不更新守卫状态。参数/指纹只属探索。实际只用了576个指纹，F1 的240上限中留有24未用；不得把该实验器或结果当作确认运行、生产代码或插件启用依据。
