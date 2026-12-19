# 独立综合审批意见与整改记录

- 审批输入：用户提供的多名 AI 综合审批结论（针对提交 `794f1b1`、`0.1.0-dev.1`）
- 记录日期：2026-12-19
- 本轮整改版本：`0.1.0-dev.2`（旧版 `.tgz` 保留归档，不覆盖）
- 审批状态：**不予签收 P1 / 仅批准 v2 书面评审 / 禁止 P7 进默认或 shadow** 保持不变。整改完成只代表请求复验，不自行改判通过。

## 1. 已确认的裁定

| 项目 | 审批裁定 | 本轮处理 |
|---|---|---|
| P0 最小可行性探针 | 同意，有限范围留档 | 不改写为集成通过 |
| `794f1b1` 与旧 `.tgz` | 同意仅归档 | 保留旧包；修复放入新版本 `0.1.0-dev.2` |
| P1 纯策略签收 | 不同意 | 修复下列 Blocker 并补测试，等待复审；P1 整体仍因标定失败未通过 |
| 停止 P1、不进入 P2/P3 | 同意 | 继续不注册 Host/Client/active |
| v2 书面评审 | 仅批准评审 | 新增 `docs/rfc/RFC-0001-policy-spec-v2.md`，不实现 v2、不改 v1 默认值 |
| P7 | 禁止直接作默认或进入 shadow | MATLAB 实验资格不变；确认证据措辞收紧为作者探索性确认 |

## 2. Blocker 修复

### B1：adaptive 分支缺少运行时 `R<T` 守卫

- 位置：`src/policy/route.ts`。
- 复现：`headroomTokens=0, W=1, O=0, alpha=400, rho=100` 在旧实现返回 `adaptive, T=0, R=0`，违反 `R<T`。
- 修复：adaptive 分支计算 `T,R` 后显式 `if (R >= T)` 返回 `unavailable('RETENTION_NOT_BELOW_THRESHOLD')`；fallback 原守卫保留。
- 回归：`test/policy/regression-approval.test.ts` 第一例；同文件验证可行零余量路由仍为 adaptive。

### B2：大整数 floor 与容量比较溢出

- 位置：`src/policy/route.ts`。
- 复现：近 `Number.MAX_SAFE_INTEGER` 的 fallback 取整旧值多 1 token；先做浮点乘法会失真。
- 修复：新增精确 `floorRatio`：`Number((BigInt(amount) * BigInt(tenths)) / 1000n)`；容量比较改为 `BigInt(pressureBudget) * 1000n >= BigInt(W) * BigInt(alphaMinTenths)`；并拒绝非安全整数的比例字段，防止直接 API 误用。
- 回归：独立 BigInt oracle 校验 fallback 与约 `10^15+7` 路由；对 `alpha=400..700` 逐点校验 T/R 精确 floor。

### B3：`settleTask` 对非法 O 未拒绝，可能污染统计

- 位置：`src/policy/core.ts`。
- 旧行为：只校验 W，随后把未经验证的 O 断言为 number 并继续追加样本。
- 修复：新增统一 `parseRoute`，同时校验正整数安全 W、非负整数安全 O；`evaluatePolicy` 对非法路由走只读 unavailable 分支；`settleTask` 对非法路由抛 `PolicyStateError('INVALID_DEMAND')`，不追加记录、不改账本/计数/等级。
- 回归：覆盖 O 缺失、`undefined/null/-1/1.5/NaN/Infinity/string`，断言异常、原状态统计不变；另断言普通 evaluate 不抛且不修改任务统计。

## 3. Major 处理

| 问题 | 处理 |
|---|---|
| 全核变异审计未完成 | 扩展 Stryker 到 `core.ts/mapping.ts/route.ts/spec.ts`，最终结果见下方补记；不再以 mapping 单文件代表全核 |
| 摘要敏感性口径 | 核对 MATLAB 实现：`w_sum` 同时乘摘要输入与输出，`w_ctx` 只乘普通调用；文档公式修正为 `w_sum * [(P+420)*carryFactor(P+420)+q]`。实现未改，因此无需重跑数值；若评审要求另改口径则按 RFC 另立变更重跑 MATLAB |
| README “硬门通过”夸大 | 改为“实现完成；审批缺陷已修待复验；不得签收；P1 整体未过” |
| “预注册”无独立时间戳 | 报告、README、验收表与 MATLAB 注释改为“作者事后命名的探索性确认”；承认仓库无第三方可验证登记，不当作注册试验；未来 v2 流程写入 RFC §5 |
| P7 失败归因 | 报告/RFC 明确：单种子 0.927 是稳定性证据，不是任务书单列硬门；否决依据为高需求打断与扰动摘要护栏失败 |

## 4. 复验记录

环境 Node v20.17.0、Windows、版本 `0.1.0-dev.2`；不是独立审批复跑，只是整改方自测证据。

| 检查 | 结果 | 归档证据 |
|---|---|---|
| `npm run typecheck` | 通过，无输出错误 | 本记录；CI 可复跑 |
| `npm run build` | 通过，`dist/index.js` 与 `dist/policy/*` 重建 | `dist/`（git 忽略构建目录，含于新 tgz） |
| `npm test` | **47 通过，0 失败**，约 1.43 s | 测试源码；命令可复跑 |
| `npm run coverage`（dev.2 历史记录） | statements 757/757、lines 757/757、functions 36/36、branches 284/284，**四项 100%** | `docs/probes/coverage-summary-dev2.json`；当前 dev.3 摘要另见 `coverage-summary.json` |
| 全核 Stryker（dev.2 历史记录） | concurrency 8：**705 mutants，661 killed，25 timeout，19 survived，score 97.30% ≥95% 门**；第二轮审批发现其中 isWindow survivor 非等价，已在 dev.3 修复 | `docs/probes/mutation-full-dev2-summary.json`；最终 dev.3 证据为 `mutation-full-summary.json` |
| MATLAB 复跑 | `mcall --fresh run` exit 0；数值与此前一致，只更新确认措辞 | `simulation/output/matlab-console.txt`、`results.json` |
| 纯策略微基准 | 10k：evaluate p95 0.0036 ms，settle p95 0.1120 ms | `docs/probes/perf-baseline.jsonl` |

变异审计过程说明：首轮全核（修复前）score 87.08%，记录在 `mutation-full-pass1-summary.json`；一次 12 并发试跑因测试子进程资源竞争产生大量假 timeout（mapping 本应 78 killed 却出现 63 timeout），该次试验作废、不作证据。dev.2 证据使用 concurrency 8，mapping 78/78 killed 且 0 timeout。当时残余 19 个 survivor 中，第二轮审批证明至少 core 的 `isWindow` OR-mutant 非等价；dev.3 已删除该冗余类型判断并补小数窗口状态回归，最终数字改见第二轮响应。25 个 timeout 为 Stryker 计入检出的变异，不冒充断言杀死。

审批提出的 P7 禁令、v1 默认值冻结和 P2/P3 禁止均未改变。以上自测完成请求独立复验，不自行撤销首轮“不予签收”。
