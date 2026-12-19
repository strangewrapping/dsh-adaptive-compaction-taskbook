# V03-R-LOCK-001：轨道 R（真实脱敏会话回放与外部效度核查）生效锁

- **锁编号**：`V03-R-LOCK-001`
- **状态**：**LOCKED（授权 A 区 `R0` 契约、脚本与 100% 伪造夹具单测生效；真实数据 `R1–R5` 须由需求方在完成 `<PRIVATE_WORKSPACE_B>` 与 `<PRIVATE_KEY_ISLAND>` 本地绑定后离线执行）**
- **生效日期**：2026-12-19（CST）
- **依据决议**：需求方确认（“都行，开始执行吧”）：
  1. `P1-Code`（仅限 `0.1.0-dev.3` / `391deb059e4e` 纯策略库）已独立签收，见 `docs/reviews/2026-12-19-p1-code-signoff-record.md`。
  2. 将 `dsh-adaptive-compaction-taskbook-v0.3-draft-rev2.md` §4 转为本正式 `v0.3` 轨道 R 生效锁，启动 A 区 `R0`。

## 1. 被锁文件与只读前序哈希

| 文件 | SHA-256（UTF-8 字节） | 角色 |
|---|---|---|
| `dsh-adaptive-compaction-taskbook-v0.3-draft-rev2.md` | `3889ca236aaa798f5d976752a87f4f4e75ec2fdca10ca744dc6dc0bea5da8247` | 冻结底稿（只读） |
| `docs/reviews/2026-12-19-stage-b-independent-verification.md` | `9cfb796aab12bd5c1f613c93a668c869903db4614059926b2445e26aacbf7008` | 轨道 B 独立复验报告（只读） |
| `docs/reviews/2026-12-19-p1-code-signoff-record.md` | `2922275bf94369ce5d68eb60a20367dc202a05af1976e5710ce34cf4ec9bbbad` | `P1-Code` 签收记录（只读） |
| `docs/v0.2/stage-a-lock.md` (`V02-A-LOCK-001`) | `ed120bc2f7e8467a5a124077bebf7db5bc4cc90ba163a057db12b89255dbdbdf` | 前序只读锁 |
| `docs/v0.2/stage-a-lock-002.md` (`V02-A-LOCK-002`) | `1ccd447dbb0293b93b110e06ebef682bd61777c2750b568994de7724000248ca` | 前序只读锁 |

## 2. 冻结协议参数（先锁后跑，禁止事后漂移）

| 参数项 | 锁定取值 |
|---|---|
| 三区物理隔离 | A 区（公开 Git，本仓库，仅脚本/Schema/伪造夹具/聚合报告）；B 区 `<PRIVATE_WORKSPACE_B>`（仓库外、关同步、不挂载 MCP）；C 区 `<PRIVATE_KEY_ISLAND>`（独立加密目录/盘符，存 `hmac_key.bin` 与 `source_cluster_map`）。仓库文档禁止写入 B/C 真实绝对路径。 |
| 硬截止日 / 首取窗口 | 截止日 **`2026-12-19`**；首取最近 **30 天**（`2026-11-19 ~ 2026-12-19`）。 |
| 一次性回退 | 若 30 天不足最低门槛，仅允许**一次性**前扩至 **60 天**（上限 **90 天** 或 `DSH 0.3.x` 上线日取较近者），扩完即冻结；仍不足则降级为探索性描述报告（不作分流 2/3 签收）。 |
| 批次 | `Batch-0`（2–3 条格式探针，仅印字段名/类型/枚举/缺失率，零内容回显）；`Batch-1`（冻结窗口全量只读快照）。 |
| 排除规则（仅限元数据） | 排除：`probe_or_smoke`、`plugin_meta_test`、`privacy_sensitive`、`corrupted_log`（含缺失合法 `callIndex`/`termStatus`）。禁止排除：极短任务、极长任务、正常使用中的取消/失败任务。 |
| 假名化与粗化 | 独立 256-bit 以上密钥的 `HMAC-SHA256`（`sessionPseudoId`）；`tsDeltaBucket` 粗分桶（禁墙上时间）；稀有 `routeBucket` 按 `< 5` 会话合并至 `other`；白名单外物理丢弃。 |
| 最低样本门槛 | **`≥30` 有效会话、`≥300` 任务**（其中连续高需求任务 **`≥60`**、取消/失败任务 **`≥15`**）。 |
| 聚类整会话切分 | 先在 C 区映射层按账号/设备/项目来源聚类（同聚类绝不跨 split），再按整会话切分：`30–59` 会话 → **`60/40`**（`calib`/`holdout`）；`≥60` 会话且高需求充足 → **`50/30/20`**（`calib`/`holdout`/`confirm`）。`holdout` 与 `confirm` 立即封存。 |
| 聚合抑制规则 | 公开导出严禁单会话行、逐条时间线或 `sessionPseudoId`；单元格 `0 < n < 5` 一律主抑制（`<5 已抑制`），并在同一分组仅抑制 1 个非零单元格时执行次抑制，防差分反推。 |
| 回放引擎 | **必须**调用 `0.1.0-dev.3` 编译产物 `dist/policy/index.js`（或 MATLAB R2024a）；`official 80/16` 与 `D1` 诊断骨干（仅对照，无候选资格）同驱动运行。 |
| 分层隐私审计（L1–L4） | L1 确定性机审（先行硬门）→ L2/L3 本机纯离线模型盲测与侧信道模拟（含埋雷假样本校准）→ L4 需求方人工抽检。标准归档表述：“直接载荷排除通过；残余风险评估（L1–L4）在已检查 Schema、样本及假定辅助信息范围内未发现可利用的重识别路径。”禁止写“数学零泄漏”。 |
| 退出分流预注册阈值 | **分流 1**（`M0` 失配）：正常摘要中位 `qFramed/oldSum`、`cacheReadPrice` 或目标分块中位数超出 `X-family`（`0.75–1.25`、`0.21–0.35`、`5k–20k`）或高需求 `T_base < T_ref` 占比与 `M0` 方向背离。**分流 3**（结项）：`Real-Holdout` 上摘要 `≤1.10×` 且高需求打断不劣于官方前提下，小任务成本降幅 **`<3%`** 或平均活跃降幅 **`<5%`**。**分流 2**：未触发分流 3 且锁定真实主导失效机制。 |

## 3. 授权与绝对禁止边界

- **本锁当前授权**：A 区 `scripts/track-r/`（Schema、脱敏、L1 机审、聚类切分、基于 `dist/policy` 的回放与 `<5` 抑制聚合器、离线 CLI 与运行手册）及 `test/track-r/` 100% 伪造夹具单测；**不改动** `src/policy/*`、`test/policy/*`、`stryker.config.json`、`package.json`、`package-lock.json`、`tsconfig*.json` 或 `dist/`。
- **真实数据前前置条件**：需求方在仓库外独立完成 `<PRIVATE_WORKSPACE_B>` 与 `<PRIVATE_KEY_ISLAND>` 创建及本地绑定（不写入 Git），再按 `scripts/track-r/README.md` 顺序执行 `R1 → R2 → R3 → R4 → R5`。
- **持续禁止**：
  - 禁止继续在 `M0` 上开启合成参数扫描；
  - 禁止将 C2 PTPP 候选写成“0/10 性能失败”或“通过”（必须写“0/10 已评估/未运行”）；
  - 禁止 `P1-Perf` / `P1` 整体签收、`P2`/`P3`/阶段 `D`/插件安装/`cordis.patch.yml`/用户 profile 变更；
  - 禁止 `F3-057`/`F1-209`/`P7` 复启用；
  - 禁止接触 `Sval` 与 5 个独立保管的合成确认种子；
  - 禁止将真实日志、会话级脱敏轨迹、HMAC 密钥、聚类映射表或 B/C 区真实绝对路径写入公开 Git 或传给云端模型。
