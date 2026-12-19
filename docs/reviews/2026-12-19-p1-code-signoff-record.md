# `P1-Code` 签收决议记录（`0.1.0-dev.3` / `391deb059e4e`）

- **决议日期**：2026-12-19（CST）
- **决议人**：需求方（明确指令：“都行，开始执行吧”，针对阶段 B 收口报告中的 `P1-Code` 签收、报告与 `Rev.2` 归档提交及临时目录清理确认）
- **签收对象**：**仅限 `P1-Code`** — `dsh-adaptive-compaction` `0.1.0-dev.3` 纯策略库源码（`src/policy/*`）、提交 `391deb059e4e20b89a55a2640ef572babd6d6299` 与归档包 `dsh-adaptive-compaction-0.1.0-dev.3.tgz`（SHA-256 `1B19B73F18675D2004F83F19548CC2AFEF0019DFD66143B6CE10AB8F75E6F3F2`）
- **依据报告**：`docs/reviews/2026-12-19-stage-b-independent-verification.md` 与 `docs/probes/stage-b-391deb059e4e/sha256sums.txt`

## 1. 签收范围与已接受证据

1. **`B-01` 干净构建与测试通过**：47/47 测试通过、四项覆盖率全 100%（lines `754/754`、statements `754/754`、functions `36/36`、branches `270/270`）、`dist/policy/core.js` 及 `.tgz` 内 `package/dist` 18/18 文件哈希一致。
2. **`B-02` 31 项原 Stryker timeout 隔离复跑决议通过**：并发 `1`、`timeoutMS=12000` 下 `19 Killed`、`9 Timeout (T_m)`（均为 `insertSorted` 经证明非终止）、`3 Survived`（`id=276, 279, 282`）、`0 unresolved/infra_error`。
3. **`B-03` 全部 6 项 survivor 等价审查获认可**：历史 3 项（`id=236, 238, 357`）+ 新增 3 项（`id=276, 279, 282`）均无策略逻辑缺陷（`id=279` 预分配差异与 `id=282` 死写即覆盖记为未来若升 `0.1.0-dev.4` 时的可选卫生项，不阻塞 `P1-Code`）。
4. **`B-04` 审计后变异门通过（`N=664` 零剔除）**：严格断言杀死率 **`649/664 = 97.74%`**（≥95%），计入 9 项 `T_m` 后 **`658/664 = 99.10%`**；`core.ts` 严格断言杀死率 `346/361 = 95.84%`。
5. **归档与临时目录处置**：批准提交 `Rev.2`、阶段 B 报告、原始证据清单与本签收记录，并清理仓库外临时复验目录 `D:\Temp\dsh-ac-stageb-391deb059e4e-20261219223123`（证据已完整保留于 `docs/probes/stage-b-391deb059e4e/`）。

## 2. 必须保留的局限声明与未变冻结项

- **`B-05` 未执行**：C2 未重跑 MATLAB R2024a，既有独立复核仅证归档哈希与 CSV 复算一致，**不证明 MATLAB 计算过程本身或合成模型 `M0` 无偏**。
- **主机隔离边界**：轨道 B 独立于作者代码与角色，但运行于同一台 Windows 主机；`docs/reviews/2026-12-19-third-approval-response.md` §3 所记另一本机环境 `npm test` 失败结论予以保留，不被本签收删除或撤销。
- **明确不包含 / 仍冻结**：
  - `P1-Perf` 与 **`P1` 整体仍未签收**（合成 `M0` 高需求标定硬门未过）；
  - `P2` shadow、`P3` active、阶段 `D`、插件安装、`cordis.patch.yml` 及用户 DSH profile 变更**继续禁止**；
  - `F3-057`、`F1-209`、`P7` 继续禁止进入默认、shadow、active 或新候选；
  - `Sval` 与独立保管的 5 个合成确认种子继续封存；
  - C2 PTPP 十档继续记为 **0/10 已评估（未运行）**；
  - `src/policy/*`、`test/policy/*`、`stryker.config.json`、`package.json`、`package-lock.json` 与 `dist/` 维持 `0.1.0-dev.3` 冻结状态，后续轨道 R `R0` 仅在独立目录新增脚本与假数据单测。
