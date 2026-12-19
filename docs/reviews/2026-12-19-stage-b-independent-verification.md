# 阶段 B 独立复验报告：`dsh-adaptive-compaction 0.1.0-dev.3`（`391deb059e4e`）

- **报告日期**：2026-12-19（CST）
- **依据任务书**：`dsh-adaptive-compaction-taskbook-v0.3-draft-rev2.md`（`AC-TASKBOOK-003-DRAFT-REV2`）§3 轨道 B（`B-01`～`B-05`）
- **复验角色**：非作者独立复验者（Gemini；未改动 `src/policy/*`、`test/policy/*` 或 `stryker.config.json`）
- **环境边界声明**：本次复验在仓库外干净目录导出并独立执行，**独立于作者代码与角色，但运行于同一台 Windows 主机**（非跨机/跨 OS 物理隔离）；`npm ci` 依赖来源为官方 registry 与本机 npm 缓存（详见 §1）。
- **结论摘要**：**`B-01`～`B-04` 全部满足技术退出判据，建议需求方就 `P1-Code`（仅限纯策略库实现及已验证安全行为）进入签收表决。**
  - `B-01` 干净目录全量通过：47/47 测试通过、四项覆盖率全 100%、`dist/policy/core.js` 及 `.tgz` 内 `package/dist` 18/18 文件哈希完全匹配。
  - `B-02` 隔离复跑全部 31 个原 Stryker timeout（并发 `1`、`timeoutMS=12000`）：**`19 Killed`、`9 Timeout (T_m)`、`3 Survived`、`0 unresolved/infra_error`**。此前因 `concurrency: 8` 并发争抢产生的假 timeout 已被剥离。
  - `B-03` 独立审查全部 **6 个 survivor**（历史 3 项 + `B-02` 新浮出 3 项）：**6/6 均给出可复查的语义等价证明**，无非等价逻辑缺陷（其中 `id=279` 与 `id=282` 属 JS 预分配/死写类行为等价变异，特请需求方审阅确认）。
  - `B-04` 保留原始分母 `N = 664`（**零剔除**）：严格断言杀死率 **`K / 664 = 649 / 664 = 97.74%`**（≥95%，超门槛 631 共 +18）；计入经证明非终止的 9 项 `T_m` 后 **`(K + T_m) / 664 = 658 / 664 = 99.10%`**（+27）。核心文件 `core.ts` 严格断言杀死率由 `90.58%` 升至 **`346 / 361 = 95.84%`**。
  - `B-05`（可选）**未执行**：保留声明——**C2 未重跑 MATLAB R2024a，既有独立复核仅证归档哈希与 CSV 复算一致，不证明 MATLAB 计算过程本身或模型无偏。**
  - **边界重申**：本报告**不等同** `P1-Perf` 或 `P1` 整体签收，**不**自动开启 `P2` / `P3` / 阶段 `D` / 插件安装 / 用户 profile 变更；合成 `M0` 失败、`F3-057`/`F1-209`/`P7` 禁用以及 `Sval` 与 5 个确认种子封存全部维持不变。前序第三方审批文档（`docs/reviews/2026-12-19-third-approval-response.md` §3）所记另一本机环境 `npm test` 失败结论亦不被本报告删除或撤销。

---

## 1. 复验对象、环境与锁定哈希校验

| 项目 | 实测记录 |
|---|---|
| 源码提交 | `391deb059e4e20b89a55a2640ef572babd6d6299`（`git archive` 导出，未复用作者 `node_modules` 或 junction） |
| 干净复验目录 | `D:\Temp\dsh-ac-stageb-391deb059e4e-20261219223123` |
| OS | `Microsoft Windows NT 10.0.19045.0`（`win32-x64`） |
| Node / npm / Stryker | Node `v20.17.0` / npm `10.8.2` / Stryker `9.6.1` |
| 依赖源 / 缓存 | Registry `https://registry.npmjs.org/`；本机缓存 `C:\Users\k!wi\AppData\Local\npm-cache` |
| 证据目录 | `docs/probes/stage-b-391deb059e4e/`（含 `sha256sums.txt`；PowerShell `*>` 输出的 `npm-ci.log` / `typecheck.log` / `build.log` / `test.log` / `coverage.log` 为 UTF-16LE 编码） |

### 1.1 锁定产物 SHA-256 核对

| 产物 | 预期 SHA-256 | 实测 SHA-256 | 结果 |
|---|---|---|---|
| `dsh-adaptive-compaction-0.1.0-dev.3.tgz` | `1B19B73F18675D2004F83F19548CC2AFEF0019DFD66143B6CE10AB8F75E6F3F2` | `1B19B73F18675D2004F83F19548CC2AFEF0019DFD66143B6CE10AB8F75E6F3F2` | 匹配 |
| `package-lock.json` | `18117fd76bd2186e95e2890df932ea40239d33c357069ada6d7775d3ab6762a9` | `18117fd76bd2186e95e2890df932ea40239d33c357069ada6d7775d3ab6762a9` | 匹配 |
| `stryker.config.json` | `c8a354bedbee9c46a6f1f237ef65e1237c768b1f5b54c6021304e5708f852569` | `c8a354bedbee9c46a6f1f237ef65e1237c768b1f5b54c6021304e5708f852569` | 匹配 |
| `src/policy/core.ts` | `f352b8f94be7c2a231de6bb04ab70aa1177d7a965c6877863986f80a31a4dcdb` | `f352b8f94be7c2a231de6bb04ab70aa1177d7a965c6877863986f80a31a4dcdb`（B-02 前后均校验一致） | 匹配 |
| `src/policy/mapping.ts` | `7963bb1114c80b4e44764de3990d86ba8ee3cb0ed27e4912186f2d5e11ce87d5` | `7963bb1114c80b4e44764de3990d86ba8ee3cb0ed27e4912186f2d5e11ce87d5` | 匹配 |
| `src/policy/route.ts` | `c2520a9b026ebf58fada807a1bc38c4b3b4999249da1a70e3ffa94de0d8649a6` | `c2520a9b026ebf58fada807a1bc38c4b3b4999249da1a70e3ffa94de0d8649a6` | 匹配 |
| `src/policy/spec.ts` | `0a2a51d3c9cda377c81a4ede912b4410233733330108ffbdb1aec120c7f62e8c` | `0a2a51d3c9cda377c81a4ede912b4410233733330108ffbdb1aec120c7f62e8c` | 匹配 |
| 干净构建 `dist/policy/core.js` | `0f82e1078c301c23e1fee9203e656f2e5fa45b44c7d6a5bcb6f1ee97c5d18597` | `0f82e1078c301c23e1fee9203e656f2e5fa45b44c7d6a5bcb6f1ee97c5d18597` | 匹配 |
| `.tgz` `package/dist` vs 干净 `dist` | 逐文件一致 | **18 / 18 文件一致，0 差异** | 匹配 |
| `mutation/report.json`（原始报告） | — | `ac84d0f836871d554c6a72d4cdc81f4439f37461cf2f92c8902d35a9e71b64c2` | 核实：`664 = 630 K / 31 Timeout / 3 S / 0 NoCov / 0 Err`；与 `docs/probes/mutation-dev3-timeouts.json` 31/31 精确对应 |

---

## 2. `B-01` 干净目录构建、测试与覆盖率结果

（UTC 执行窗口：`2026-12-19T14:32:17.699Z` ～ `14:33:04.605Z`，详情见 `b01-summary.json` 与 `coverage-summary.json`。）

| 步骤 | 命令 | 退出码 | 耗时 (s) | 关键结果 | 日志 SHA-256 |
|---|---|---:|---:|---|---|
| 安装 | `npm.cmd ci --no-audit --no-fund` | `0` | 32.817 | 干净锁定安装成功 | `00318173562c173eb9df80948b816b7f6890229ec6d7d492af2b34b9634198f5` |
| 类型检查 | `npm.cmd run typecheck` | `0` | 3.026 | 无错误 | `8b718ea872f23615726d2309876a8c5c1db35110e3aeca66c9b91ce56c1fee8e` |
| 构建 | `npm.cmd run build` | `0` | 2.688 | `dist/policy/core.js` 匹配锁定哈希 | `26de3091529faa178cf57ded13f3c1e3b65f1a6f33d1f46566bc8e6f28e6c97e` |
| 单元测试 | `npm.cmd test` | `0` | 3.508 | **47 tests / 47 pass / 0 fail / 0 skipped**（runner 内 `2429.881ms`） | `3a36f758ddc62262bf1a34e0fcbb885c15997304917002668167a9527d8307bf` |
| 覆盖率 | `npm.cmd run coverage` | `0` | 4.665 | **Lines `754/754` (100%)、Statements `754/754` (100%)、Functions `36/36` (100%)、Branches `270/270` (100%)** | `13dbfc64bb716273abe0b666f51831b5294d0b83a730daf25ba76c206cfa84af` |

**B-01 判定**：通过。

---

## 3. `B-02` 31 个原 Stryker Timeout 隔离复跑（`A-05` 口径）

- **执行脚本**：`docs/probes/stage-b-391deb059e4e/run-b02-isolated-timeouts.mjs`（SHA-256 `0cbb1735b319e18bbe76c13c006dc82531e8e7212227d34ec264647b8f295733`）
- **配置与方法**：
  - 与 `stryker.config.json` 完全一致的命令：`node scripts/run-tests.mjs test/policy`
  - **并发 = `1`，`timeoutMS = 12000`**；每次变异前后校验 `src/policy/core.ts` 字节级还原与 SHA-256；
  - 超时采用 `taskkill /T /F /PID` 清理进程树，并自动进行第 2 次确认（`2/2` 均超时才记确定性 `Timeout / T_m`）；最多 3 次尝试；
  - **基线未变异对照**：`exit=0`，`elapsedMs=2592`，`timedOut=false`，`47/47 pass`。
  - **运行窗口**：UTC `2026-12-19T14:34:34.859Z` ～ `14:40:30.679Z`（总计约 356s），原始记录见 `b02-isolated-results.json` 与 `b02-progress.log`。

### 3.1 逐项结果总表（31/31）

| # | id | 位置 (`core.ts`) | Mutator | 原文 → 变异替换 | 隔离判定 | 尝试 | 末次耗时 (ms) | exit / timeout | 关键证据（失败断言或非终止机制） |
|---:|---:|---|---|---|---|---:|---:|---|---|
| 1 | 5 | `130:33` | ArrayDeclaration | `[]` → `["Stryker was here"]` | **Killed** | 1 | 2542 | `1` / false | AssertionError（test 6 等多处） |
| 2 | 6 | `134:22` | BooleanLiteral | `false` → `true` | **Killed** | 1 | 2465 | `1` / false | AssertionError（test 35） |
| 3 | 1 | `112:28` | StringLiteral | `'PolicyStateError'` → `""` | **Killed** | 1 | 2414 | `1` / false | AssertionError（test 33, 40） |
| 4 | 4 | `124:28` | ArrayDeclaration | `[]` → `["Stryker was here"]` | **Killed** | 1 | 2541 | `1` / false | AssertionError（test 24, 39, 47） |
| 5 | 11 | `140:7` | ConditionalExpression | `!Number.isSafeInteger(sum)` → `false` | **Killed** | 1 | 2216 | `1` / false | AssertionError（test 31, 33, 40） |
| 6 | 266 | `359:55` | ArithmeticOperator | `sorted[middle - 1]! + sorted[middle]!` → `... - ...` | **Killed** | 1 | 2459 | `1` / false | AssertionError（test 39） |
| 7 | 265 | `359:54` | ArithmeticOperator | `(sorted[middle - 1]! + sorted[middle]!) / 2` → `... * 2` | **Killed** | 1 | 2560 | `1` / false | AssertionError（test 15, 24, 37, 39） |
| 8 | 267 | `359:62` | ArithmeticOperator | `middle - 1` → `middle + 1` | **Killed** | 1 | 2546 | `1` / false | AssertionError（test 6, 11, 13, 14, 18, 37） |
| 9 | 269 | `366:10` | ConditionalExpression | `lo < hi` → `false` | **Killed** | 1 | 2400 | `1` / false | AssertionError（test 39） |
| 10 | 270 | `366:10` | EqualityOperator | `lo < hi` → `lo <= hi` | **Timeout (`T_m`)** | 2 | 15010 | `1` / true | 2/2 确定超时；见 §3.2 证明 (1) |
| 11 | 272 | `366:19` | BlockStatement | `while` 循环体 → `{}` | **Timeout (`T_m`)** | 2 | 14101 | `1` / true | 2/2 确定超时；见 §3.2 证明 (2) |
| 12 | 271 | `366:10` | EqualityOperator | `lo < hi` → `lo >= hi` | **Timeout (`T_m`)** | 2 | 14672 | `1` / true | 2/2 确定超时；见 §3.2 证明 (3) |
| 13 | 273 | `367:18` | ArithmeticOperator | `lo + hi` → `lo - hi` | **Timeout (`T_m`)** | 2 | 14558 | `1` / true | 2/2 确定超时；见 §3.2 证明 (4) |
| 14 | 274 | `368:9` | ConditionalExpression | `sorted[mid]! <= value` → `true` | **Killed** | 1 | 2541 | `1` / false | AssertionError（test 39） |
| 15 | 275 | `368:9` | ConditionalExpression | `sorted[mid]! <= value` → `false` | **Killed** | 1 | 2426 | `1` / false | AssertionError（test 39） |
| 16 | **276** | `368:9` | EqualityOperator | `sorted[mid]! <= value` → `sorted[mid]! < value` | **Survived** | 1 | 2216 | `0` / false | 47/47 pass；见 §4 等价证明 |
| 17 | 277 | `368:9` | EqualityOperator | `sorted[mid]! <= value` → `sorted[mid]! > value` | **Killed** | 1 | 2369 | `1` / false | AssertionError（test 39） |
| 18 | 278 | `368:37` | ArithmeticOperator | `mid + 1` → `mid - 1` | **Timeout (`T_m`)** | 2 | 14776 | `1` / true | 2/2 确定超时；见 §3.2 证明 (5) |
| 19 | **279** | `371:18` | ArrayDeclaration | `new Array<number>(sorted.length + 1)` → `new Array()` | **Survived** | 1 | 2828 | `0` / false | 47/47 pass；见 §4 等价证明 |
| 20 | 281 | `372:19` | ConditionalExpression | `i < lo` → `false` | **Killed** | 1 | 2632 | `1` / false | AssertionError（test 6, 11, 13, 14, 18, 37） |
| 21 | **282** | `372:19` | EqualityOperator | `i < lo` → `i <= lo` | **Survived** | 1 | 2455 | `0` / false | 47/47 pass；见 §4 等价证明 |
| 22 | 283 | `372:19` | EqualityOperator | `i < lo` → `i >= lo` | **Timeout (`T_m`)** | 2 | 21130 | `1` / true | 2/2 确定超时（GC/扩张）；见 §3.2 证明 (6) |
| 23 | 284 | `372:27` | AssignmentOperator | `i += 1` → `i -= 1` | **Timeout (`T_m`)** | 2 | 14485 | `1` / true | 2/2 确定超时；见 §3.2 证明 (7) |
| 24 | 286 | `374:20` | EqualityOperator | `i < sorted.length` → `i <= sorted.length` | **Killed** | 1 | 4606 | `1` / false | AssertionError（test 6, 11, 12, 13, 14, 18） |
| 25 | 287 | `374:20` | EqualityOperator | `i < sorted.length` → `i >= sorted.length` | **Timeout (`T_m`)** | 2 | 17196 | `1` / true | 2/2 确定超时（GC/扩张）；见 §3.2 证明 (8) |
| 26 | 288 | `374:39` | AssignmentOperator | `i += 1` → `i -= 1` | **Timeout (`T_m`)** | 2 | 14496 | `1` / true | 2/2 确定超时；见 §3.2 证明 (9) |
| 27 | 289 | `374:54` | ArithmeticOperator | `i + 1` → `i - 1` | **Killed** | 1 | 6454 | `1` / false | AssertionError（test 19, 39） |
| 28 | 292 | `391:7` | ConditionalExpression | `current === null` → `false` | **Killed** | 1 | 3769 | `1` / false | TypeError / AssertionError（test 30, 33） |
| 29 | 293 | `391:7` | EqualityOperator | `current === null` → `current !== null` | **Killed** | 1 | 2368 | `1` / false | PolicyStateError（test 6, 11–15 等） |
| 30 | 294 | `391:52` | StringLiteral | `'NO_ACTIVE_TASK'` → `""` | **Killed** | 1 | 4783 | `1` / false | AssertionError（test 33） |
| 31 | 295 | `391:70` | StringLiteral | `'cannot settle without an active task'` → `""` | **Killed** | 1 | 3996 | `1` / false | AssertionError（test 30, 33） |

*注：全部 9 个 `Timeout` 项的 `elapsedMs` 高于 `12000ms`（`14.1s–24.3s`），系 `12000ms` 触发后 `taskkill /T /F /PID` 回收子进程树（尤其是 `id=283`/`287` 触发数组持续扩张与 GC 争用）所需开销。*

### 3.2 9 项 `T_m`（变异致非终止）的逐项机理证明

所有 9 项全部位于 `insertSorted(sorted, value)`（`src/policy/core.ts:363–375`），且隔离复跑均为 `2/2` 确定超时：

1. **`id=270` (`lo <= hi`)**：首次插入 `sorted=[]` 时 `lo=0, hi=0` 仍进循环；`mid=0`，`sorted[0]` 为 `undefined`，`undefined <= value` 为 `false`，`hi=0` 不变 → **死循环**。
2. **`id=272` (循环体 `{}`)**：`sorted.length >= 1` 时 `lo=0 < hi`，循环体无状态更新 → **死循环**。
3. **`id=271` (`lo >= hi`)**：首次插入 `sorted=[]` 时 `0 >= 0` 为 `true`，`mid=0`，`undefined <= value` 为 `false`，`hi=0` 不变 → **死循环**。
4. **`id=273` (`lo - hi`)**：`sorted.length = 1` 时 `lo=0, hi=1`；`mid = (0 - h) >>> 1`（32 位无符号右移），迭代由 `1 → 2147483647 → 1073741824 → 1610612736 → ...` 收敛至不动点 **`0x55555555`（`1431655765`）**；因始终远大于 `sorted.length`，`sorted[mid]` 恒为 `undefined`，`hi` 锁定在不动点 → **死循环**（已在 Node 中独立复验 `(0 - 1431655765) >>> 1 === 1431655765`）。
5. **`id=278` (`mid - 1`)**：当 `sorted=[a]` 且 `value >= a` 时，`mid=0`，`lo` 置为 `-1`；下轮 `(-1 + 1) >>> 1 = 0`，再次置 `lo=-1` → **二拍周期死循环**。
6. **`id=283` (`i >= lo`)**：当 `lo=0`（如首次插入 `sorted=[]`）时，`i` 从 `0` 递增，`i >= 0` 恒真，持续向 `result[i]` 写入 `undefined` → **非终止循环（直至超时或堆耗尽）**。
7. **`id=284` (`i -= 1` at L372)**：当 `lo >= 1` 时，`i` 从 `0` 递减为负，`i < lo` 恒真 → **死循环**。
8. **`id=287` (`i >= sorted.length`)**：当 `lo === sorted.length`（如首次插入或新最大值）时，`i` 从 `sorted.length` 递增，`i >= sorted.length` 恒真，持续扩张数组 → **非终止循环（直至超时或堆耗尽）**。
9. **`id=288` (`i -= 1` at L374)**：前序全升序测试正常通过（故 `stdoutBytes` 约 `3036B`，高于其余 8 项的 `626B`），一旦插入值小于当前最大值（`lo < sorted.length`），`i` 从 `lo` 递减且恒 `< sorted.length` → **死循环**。

**核心发现**：此前报告怀疑的 12 项非 `insertSorted` timeout（`112–140` 计 5 项、`359` 计 3 项、`391` 计 4 项）**全部在 2.2s–4.8s 内被断言快速杀死**，另有 7 项 `insertSorted` timeout（`269, 274, 275, 277, 281, 286, 289`）同样在 2.4s–6.5s 内被杀死；剩余 12 项为 **9 项确定非终止（`T_m`）+ 3 项新浮出 survivor**。

**B-02 判定**：通过（31/31 全决议，`0 unresolved`，`0 infra_error`）。

---

## 4. `B-03` 全部 6 项 Survivor 独立等价审查

| 编号 | 来源 | 位置 (`core.ts`) | 变异 | 独立判定 | 可复查证明与边界说明 |
|---|---|---|---|---|---|
| `id=236` | 历史 | `348:7` | `g > 0` → `true` | **等价** | 公共 API 恒保 `g >= 0`（`beginTask` 置 `0`，`recordDemand` 校验非负安全整数并 `safeAdd`），与 `id=238` 在可达状态上一致。`g === 0` 时，在 `resolvePolicyParams` 约束（`xLo ∈ [0.01,0.25]`、`xHi ∈ [0.10,0.80]`、`xLo < xHi`）下 `mapDemandToTarget(0, W, params)` 恒返回 `400/100`；又因 `alpha >= 400`、`rho >= 100`、`deltaUpTenths >= 1`，`raisedAlpha` 与 `raisedRho` 恒 `false`，`candidate` 无他处使用。（注：绕过校验强塞 `g < 0` 或 `xLo=0, deltaUpTenths=0` 不在公共契约内。） |
| `id=238` | 历史 | `348:7` | `g > 0` → `g >= 0` | **等价** | 同 `id=236`；仅新增 `g === 0` 分支，输出完全不变。 |
| `id=357` | 历史 | `458:7` | `target < current` → `target <= current` | **严格等价** | `adjustSettledLevel` 为模块私有函数，两处调用（`core.ts:442–443`）的 `maxDown` 经校验恒 `>= 1`（`[1,100]` / `[1,50]`）。当 `target === current` 时原分支返回 `current`，变异分支返回 `Math.max(current, current - maxDown) === current`（对一切 `maxDown >= 0` 成立）。 |
| **`id=276`** | `B-02` 新浮出 | `368:9` | `sorted[mid]! <= value` → `sorted[mid]! < value` | **等价** | 将 `insertSorted` 二分查找从上界插入改为下界插入。`sortedValidD` 仅存不可变的非负安全整数，无对象身份或附属载荷；`beginTask` 初值 `+0` 经 `safeAdd` 亦不产生可区分的 `-0`。将等值元素插在现有等值段之前或之后，产出数组的长度与每一索引处的数值完全相同。 |
| **`id=279`** | `B-02` 新浮出 | `371:18` | `new Array<number>(sorted.length + 1)` → `new Array()` | **功能等价**（仅预分配差异） | 二分后恒满足 `0 <= lo <= sorted.length`；两段 `for` 循环与 `result[lo] = value` 按 `0..lo-1`、`lo`、`lo+1..sorted.length` 连续无空洞地写满全部 `sorted.length + 1` 个槽位并 `Object.freeze(result)`。在可实现的 JS 运行态下返回值与长度完全一致；仅取消初始容量预分配提示。 |
| **`id=282`** | `B-02` 新浮出 | `372:19` | `i < lo` → `i <= lo` | **功能等价**（死写即覆盖） | 循环多执行一次 `i = lo`：`result[lo] = sorted[lo]!`，紧接着下一行 `core.ts:373` 无条件覆写为 `result[lo] = value`。`sorted` 为内部创建的冻结普通数组（非 Proxy、无 getter 副作用）；当 `lo === sorted.length` 时先写入 `undefined` 再覆写为 `number`，零可观察语义变化（仅可能短暂影响 V8 elements kind）。 |

**审查透明提示**：上述 6 项中，`id=236`/`238`/`357`/`276` 为经典语义等价变异；`id=279` 与 `id=282` 为 JS 预分配/死写类功能等价变异。若需求方从代码卫生角度希望避免后两者，可登记至未来 `0.1.0-dev.4` 处理，但二者**均不构成 `0.1.0-dev.3` 策略逻辑缺陷**。

**B-03 判定**：6/6 均完成独立等价审查，无未决非等价 survivor（待需求方签收确认）。

---

## 5. `B-04` 审计后变异门核算（原始分母 `N = 664`，零剔除）

| 文件 | 总变异数 `N` | 复跑前 `K` / `Timeout` / `S` | `B-02` 转化 (`K` / `T_m` / `S`) | 复跑后 `K` / `T_m` / `S` | 严格断言 `K / N` | 审计得分 `(K + T_m) / N` |
|---|---:|---|---|---|---|---|
| `src/policy/mapping.ts` | 78 | 78 / 0 / 0 | — | 78 / 0 / 0 | 100.00% | 100.00% |
| `src/policy/route.ts` | 87 | 87 / 0 / 0 | — | 87 / 0 / 0 | 100.00% | 100.00% |
| `src/policy/spec.ts` | 138 | 138 / 0 / 0 | — | 138 / 0 / 0 | 100.00% | 100.00% |
| `src/policy/core.ts` | 361 | 327 / 31 / 3 | +19 / 9 / +3 | **346 / 9 / 6** | **95.84%** | **98.34%** |
| **合计** | **664** | **630 / 31 / 3** | **+19 / 9 / +3** | **649 / 9 / 6** | **`97.74%`**（649/664） | **`99.10%`**（658/664） |

- **门槛核对**（`95%` 线对应 `631 / 664`）：
  - **严格断言杀死口径 `K / 664`**：`649 / 664 = 97.74%`（**通过**，超出门槛 +18；即便不计入任何 `T_m` 亦已达标）。
  - **审计计分口径 `(K + T_m) / 664`**：`658 / 664 = 99.10%`（**通过**，超出门槛 +27）。
  - **不剔除任何 equivalent mutant**：6 项 survivor 仍保留在分母 `664` 与 `S=6` 中透明报告。
  - **未决项 / 基础设施失败**：`0`。

**B-04 判定**：通过。

---

## 6. `B-05`（可选）MATLAB R2024a C2 独立复跑

- **状态**：**未执行**（Rev.2 明确其为可选、不阻塞 `B-01`～`B-04`）。
- **必须保留的局限声明**：阶段 C2（`LOCK-002`）的既有独立复核**未重跑 MATLAB R2024a**，仅证明归档文件哈希与 192 run / 26,880 任务 / 19,135 事件 / 679 candidate-only CSV 复算一致，**不证明 MATLAB 计算过程本身或合成模型 `M0` 无偏**。

---

## 7. 最终建议与边界

1. **`P1-Code` 表决建议**：基于 `B-01`～`B-04` 实测证据（干净构建 100% 匹配、47/47 测试通过、四项覆盖率 100%、严格断言杀死率 `97.74%`、`(K+T_m)/664 = 99.10%`、6 项 survivor 全部给出独立等价证明），建议需求方表决**有条件通过或直接签收 `P1-Code`**（仅限纯策略库 `0.1.0-dev.3` 代码及已验证安全行为；条件取决于需求方认可 §4 的 6 项等价审查，特别是 `id=279` 与 `id=282`）。
2. **明确不改变的冻结项**：
   - `P1-Perf` / `P1` 整体仍未签收（合成 `M0` 高需求标定硬门未过）；
   - `P2` shadow、`P3` active、阶段 `D`、插件安装、`cordis.patch.yml` 与用户 profile 变更继续禁止；
   - `F3-057`、`F1-209`、`P7` 继续禁止进入默认、shadow、active 或新候选；
   - `Sval` 与独立保管的 5 个合成确认种子继续封存；
   - C2 PTPP 十档仍记为 **0/10 已评估（未运行）**。
3. **可选后续动作**：
   - 若需求方签收 `P1-Code`，可一并提交本次 Rev.2 与阶段 B 报告/证据；
   - 轨道 R 按 Rev.2 §4 等待正式 `v0.3` 生效锁后，在公开 A 区启动 `R0`（Schema、脱敏脚本、L1 机审、聚类切分与 `<5` 抑制聚合器 + 100% 伪造夹具单测），真数据抽取留待需求方本人在 `<PRIVATE_WORKSPACE_B>` 与 `<PRIVATE_KEY_ISLAND>` 离线执行。
