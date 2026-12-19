# 第二轮独立审批响应（0.1.0-dev.3）

- 输入：用户提供的两份独立审批结果，针对 `57b23e8` / `0.1.0-dev.2`
- 日期：2026-12-19
- 新版本：`0.1.0-dev.3`；旧 `.tgz`、旧报告全部保留
- 审批状态不变：**两份均不签收 P1；MATLAB 标定硬门失败；P2/P3 暂停；P7 禁止默认或进入 shadow。** 本轮仅整改并请求复验，不自行改判。

## 1. 两份审批的共识与条件

| 项目 | 审批意见 | 本轮处理 |
|---|---|---|
| P0 最小探针、dev.2 归档 | 同意有限归档；包哈希与 dist 核对一致 | 保留旧包；dev.3 另发不覆盖 |
| P1 / V1-FIX | 首轮三项修复通过；第二轮发现 `isWindow` 非等价 survivor，且其环境无法执行断言；需补回归、解释 survivor/timeout、独立环境复跑 | 见 §2、§3、§4 |
| MATLAB 标定硬门 | 仍失败，不因代码或变异分数抵销 | 未改 v1 默认，未刷新数值结论；P1 整体仍未通过 |
| V2-R | 两轮均同意，仅原型/仿真，不改默认、不进 shadow | RFC 保留为唯一获批范围 |
| V2-C | 两轮均同意仅实验；运行前须冻结事件范围、窗口、分母、控制律、取消/失败/重启重放规则 | RFC 保持未生效配方，未实现；仅为研究清单 |
| V2-P | 有条件同意：git commit 时间不是独立可信时间证明，需要外部可核验、先于运行的时间戳 | RFC §5 重写，增加外部可信时间证明与预注册模板 |
| P7 | 禁止直接默认或 shadow；高需求打断与扰动摘要护栏失败 | 未改 TS，也未解除禁令 |

## 2. `isWindow` 非等价 survivor 修复

- 旧实现：`typeof value === 'number' && Number.isSafeInteger(value) && value > 0`。Stryker 的 LogicalOperator mutant 可将 `&&` 变为 `||`，使正小数（如 `10.5`）通过 `parseRoute`；随后 `resolveRouteSpec` 虽返回 unavailable，`evaluatePolicy` 仍可能以非法 W 改写 levels/basis/temporaryRaised。
- 新实现：`Number.isSafeInteger(value) && (value as number) > 0`。`Number.isSafeInteger` 对所有非 number 为 false，因此先做安全整数判断再比较正数；不再有可被 `typeof` 短路绕过的非等价路径。
- 新回归：
  - `settleTask` 对 `W∈{10.5,0.5,MAX_SAFE_INTEGER+1}`、有效 O 抛 `PolicyStateError`，不写记录/计数。
  - `evaluatePolicy` 对 `W∈{0,-1,10.5,0.5,MAX_SAFE_INTEGER+1,NaN,string}` 等非法路由返回 unavailable，并断言 `alphaTenths/rhoTenths/basis/temporaryRaised/current.g` 全部保持原值。
- 同时补强 `recordDemand` 对四个账本桶溢出的精确错误码/错误信息测试，以及空历史 `ledgerMean===null`。

## 3. 全核 Stryker 复跑与残余分类

旧 dev.2 的 97.30%（705 mutants）报告保留为 `docs/probes/mutation-full-dev2-summary.json`，不再作为 dev.3 证据。最终 dev.3 数字已记录于 §3.1 与 `docs/probes/mutation-full-summary.json`。

计分口径：

- 工具：StrykerJS 9.6.1，command runner 对本仓 `node scripts/run-tests.mjs test/policy`，并发 8，timeout 12,000 ms。
- 配置门 `break:95`；`score=(killed+timeout)/total` 是 Stryker 默认 detected 计分。timeout 为工具报告测试命令超时，不等同于断言杀死，也不预先断定都是变异体导致的真实非终止；不计为严格口径通过。逐项复核见第三轮响应。
- 不把高并发导致的假 timeout 当证据：12 并发试跑作废，已记录在首轮整改复验。只有 mapping 等正常测试也为 0 timeout 的 pass 才计入。
- 残余 survivor 逐项给出“等价/冗余或已补杀”分类，不再笼统称全部等价。

### 3.1 dev.3 最终结果

源码/测试提交 `391deb059e4e20b89a55a2640ef572babd6d6299`（生产源码与 `5237ba` 相同；`391deb0` 仅新增非单调到达的 sorted 插入回归后得到最终结果）：

| 文件 | Mutants | Killed（断言杀死） | Timeout（检出） | Survived | 分数 |
|---|---:|---:|---:|---:|---:|
| core.ts | 361 | 327 | 31 | 3 | 99.17% |
| mapping.ts | 78 | 78 | 0 | 0 | 100% |
| route.ts | 87 | 87 | 0 | 0 | 100% |
| spec.ts | 138 | 138 | 0 | 0 | 100% |
| **合计** | **664** | **630** | **31** | **3** | **99.55%** |

- Stryker 默认 `score=(killed+timeout)/total=99.55%`，这只是工具原始 detected 分数。mapping/route/spec 没有 timeout；31 个 timeout 全在 core，不等于断言杀死。只按断言杀死计 630/664=94.88%，低于95%；最新两份审批不接受将 timeout 等同 killed，**严格口径本门未通过**，需求方须明确门槛或逐项复跑 timeout 后再议。
- 本轮 mapping 78/78 killed、0 timeout，无基础设施假超时。之前一次 full run 的 mapping 14 timeout 经单独即时复跑确认是资源竞争，已弃用，不混入最终统计。
- 原始日志：`docs/probes/stryker-full-dev3.log`、JSON 摘要 `docs/probes/mutation-full-summary.json`。

**残余 3 个 survivor 的逐项分类（均在 core 最终行号）：**

| 位置 | 原语句 / mutant | 分类与理由 |
|---|---|---|
| core.ts:348 | `if (g > 0)` → `if (true)` | 行为等价：唯一新增路径是 `g=0`，`mapDemandToTarget(0,W)` 给出下界 400/100；合法状态 levels 永不小于下界，上升死区要求 `candidate≥current+5`，因此 `g=0` 不可能触发升档，结果与跳过映射相同 |
| core.ts:348 | `g > 0` → `g >= 0` | 同上，仅 `g=0` 边界，结果等价 |
| core.ts:458 | `if (target < current)` → `target <= current` | 行为等价：在 `target===current` 时原分支返回 `current`，mutant 进入 `Math.max(current,current-maxDown)` 也返回 `current` |

之前审批指出的 `isWindow &&→||` 非等价 survivor 已不再出现：dev.3 core 其余 survivor 为 0，且新增小数窗口状态回归可在 mutant 下失败。dev.2 的 19-survivor 历史报告不再用于 dev.3 分数。

## 4. 作者环境复跑与干净工作区复现

第二轮审批明确：其测试环境无法执行到断言阶段，因此作者自测的 47 通过不是独立结论。本轮新增 `scripts/reproduce-audit.mjs`：

- 用 `git archive <commit>` 导出已提交源码到工作区外临时目录，不复用本工作区 `node_modules`、`dist` 或覆盖率缓存。
- 在该干净树执行 `npm ci --no-audit --no-fund`、`npm run typecheck`、`npm run build`、`npm test`、`npm run coverage`，保存每步命令、UTC 起止、退出码、完整日志与 SHA-256。
- 归档 `cleanroom-<commit>-*.log/json`；不运行 MATLAB，不修改 profile，不安装到 DSH。
- 这仍由作者在本机执行，**不是独立第三方结论**；它提供可重跑的原始证据，供独立审批在可运行环境核对或复跑。独立复验签收权归审批者。

**本轮实际结果（作者本机干净目录，不是独立第三方）：**

- 导出提交 `391deb059e4e20b89a55a2640ef572babd6d6299` 到系统临时目录；`npm ci` 从 lockfile 新装依赖，不复用工作区 `node_modules/dist/coverage`。
- 环境 Node `v20.17.0` / npm `10.8.2` / win32 x64；运行 UTC `2026-12-19T07:00:15.319Z`～`07:01:21.087Z`。
- 五步全部 exit 0：`npm ci`、`typecheck`、`build`、`test`、`coverage`。`test`/`coverage` 日志均 **47 tests, 47 pass, 0 fail**。
- 干净树 coverage：lines 754/754、statements 754/754、functions 36/36、branches 270/270，四项 100%。
- 干净树编译的 `dist/policy/core.js` SHA-256 `0f82e1078c301c23e1fee9203e656f2e5fa45b44c7d6a5bcb6f1ee97c5d18597` 与工作区重建一致。
- 原始证据：`docs/probes/cleanroom-391deb059e4e-summary.json`（每步 UTC/退出码/日志 SHA-256）、同前缀 `npm-ci/typecheck/build/test/coverage.log`、`cleanroom-...-coverage-summary.json`、`docs/probes/dev3-dist-sha256.json`。脚本可复跑：`node scripts/reproduce-audit.mjs --commit <hash> --out PATH`，可选 `--with-mutation`。
- 局限：这是作者在同一机器/Node 环境下的干净目录复现，不替代审批者在自己的独立环境复跑；MATLAB 未在此脚本中重跑。

## 5. 文档与预注册口径

- 修正 `ACCEPTANCE.md` 底部仍称“变异只覆盖 mapping”的旧句；首轮仅 mapping 的摘要明确标为历史，不再与全核结果并列。
- 修正 RFC 中“36 项测试”为当前 47 项；V1-FIX/质量门仍不因作者复跑自动关闭。
- RFC §5 重写：git commit/tag 仅是版本锁定，不足以证明先于结果锁定；必须由独立时间保管者/运行者在确认运行前将 manifest 哈希提交外部可信时间源，保存可离线验证的 RFC 3161 token / 透明日志 inclusion proof / 等效公证凭证，并证明凭证时间早于运行开始。仅有 git 作者时间、聊天记录、mtime、自签 tag 不接受。
- 新增 `RFC-0001-preregistration-template.md`，明确标记未登记、无时间凭证，仅作字段模板。P7 历史仍只称作者探索性确认。

## 6. 结论与门槛

dev.3 的代码修复、测试、变异自测和干净工作区复现完成，只能申请独立复验。P1 仍不签收、MATLAB 标定仍失败、v1 默认不变、P2/P3 不启动、P7 不进默认或 shadow。v2 的任何候选仍须在外部时间凭证与冻结协议下单独通过 MATLAB 全硬门，再另案申请。
