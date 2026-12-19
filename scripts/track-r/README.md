# Track R（`V03-R-LOCK-001`）离线运行手册

> **三区物理隔离硬规则**：本目录脚本与假数据单测位于 **A 区（公开 Git）**。针对真实会话的任何命令必须由需求方本人在 **`<PRIVATE_WORKSPACE_B>`**（仓库外、关同步、不挂载 MCP）与 **`<PRIVATE_KEY_ISLAND>`**（独立加密目录/盘符）中离线运行；`cli.mjs` 默认拒绝在仓库内路径读写实数据。

## 前置准备（仅需求方本机离线执行，绝不写入 Git）

1. 在仓库外创建 `<PRIVATE_WORKSPACE_B>`，含 `00_raw_readonly/`、`01_sanitized_session/`、`02_splits/`、`03_reports_private/`、`04_audit_logs/`。
2. 在独立盘符/加密目录创建 `<PRIVATE_KEY_ISLAND>`，生成 32 字节（256-bit）以上随机 HMAC 密钥 `hmac_key.bin`（**不要**放进 B 区或 A 区）。
3. 确认本仓库已执行 `npm run build` 生成冻结 `dist/policy/index.js`（`0.1.0-dev.3`）。

## 顺序执行命令（示例用占位符，禁止把真实绝对路径贴回公开文档）

### `R1` — `Batch-0` 零内容字段探针（2–3 条只读样本）
```powershell
node scripts/track-r/cli.mjs probe `
  --input "<PRIVATE_WORKSPACE_B>\00_raw_readonly\batch0.json" `
  --output "<PRIVATE_WORKSPACE_B>\04_audit_logs\batch0-schema.json"
```
输出仅含字段名、类型、缺失率百分比，不回显任何文本值或路径。

### `R2` — `Batch-1` 脱敏、L1 校验与聚类整会话切分
```powershell
node scripts/track-r/cli.mjs sanitize `
  --input "<PRIVATE_WORKSPACE_B>\00_raw_readonly\batch1.json" `
  --key "<PRIVATE_KEY_ISLAND>\hmac_key.bin" `
  --output "<PRIVATE_WORKSPACE_B>\01_sanitized_session\batch1-sanitized.json" `
  --window-start "2026-11-19T00:00:00.000Z" `
  --hard-cutoff "2026-12-19T23:59:59.999Z"

node scripts/track-r/cli.mjs split `
  --input "<PRIVATE_WORKSPACE_B>\01_sanitized_session\batch1-sanitized.json" `
  --cluster-map "<PRIVATE_KEY_ISLAND>\source_cluster_map.json" `
  --out-dir "<PRIVATE_WORKSPACE_B>\02_splits"
```
切分后立即将 `02_splits\holdout.json`（及若存在 `confirm.json`）设为只读并封存。

### `R3` — L1–L4 四级隐私与残余风险审计
1. **L1**：`sanitize` 内置自动执行，也可单跑 `audit-l1 --input ...`。
2. **L2 / L3**：在本机纯离线模型（如 `Ollama`，零云端、无联网、无写工具）新开干净会话进行盲测与侧信道模拟（并用埋破绽合成假样本校准检出灵敏度）。
3. **L4**：需求方人工抽查 3–5 条脱敏行与公开候选聚合表全部边缘单元格。

### `R4` — `Real-Calib` 离线回放诊断（仅读 `calib.json`）
```powershell
node scripts/track-r/cli.mjs replay `
  --input "<PRIVATE_WORKSPACE_B>\02_splits\calib.json" `
  --output "<PRIVATE_WORKSPACE_B>\03_reports_private\calib-replay.json"
```
策略引擎直接调用编译后的 `dist/policy/index.js`（零 Python/JS 近似逻辑）。

### `R5` — `Real-Holdout` 单次核查与 `<5` 抑制聚合导出
脚本与阈值冻结后对 `holdout.json` **仅执行一次**，再导出唯一允许进入公开 A 区的聚合 JSON 并执行 L1 复验：
```powershell
node scripts/track-r/cli.mjs aggregate `
  --input "<PRIVATE_WORKSPACE_B>\02_splits\holdout.json" `
  --split-label holdout `
  --output "<PRIVATE_WORKSPACE_B>\03_reports_private\public-aggregate-holdout.json"

node scripts/track-r/cli.mjs verify-public `
  --input "<PRIVATE_WORKSPACE_B>\03_reports_private\public-aggregate-holdout.json"
```

## A 区假数据回归测试
```powershell
node scripts/run-tests.mjs test/track-r
```
