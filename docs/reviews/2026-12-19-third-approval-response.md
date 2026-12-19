# 最新两份独立审批响应：口径收紧与待决事项

- 日期：2026-12-19
- 被审版本：`0.1.0-dev.3` / 提交 `4c3c168`；包 SHA-256 `1B19B73F18675D2004F83F19548CC2AFEF0019DFD66143B6CE10AB8F75E6F3F2`
- 本轮：只修正证据口径、归档直接测试结果与 timeout 明细、完善需求方待决项。**未改代码、未重跑 MATLAB、未重打包，旧 dev.3 `.tgz` 保持原样。**
- 审批状态：**P1 整体仍不签收；代码整改可进入复验归档；P7 禁止默认/shadow；P2/P3 未启动；MATLAB 硬门失败不变。**

## 1. 最新表决汇总

| 议题 | 审批立场 | 当前记录 |
|---|---|---|
| dev.3 P1 代码整改 / V1-FIX | 可有条件同意为代码、测试、覆盖率、包一致性整改完成；不等于 P1 整体签收 | 保留作者环境与干净目录证据；独立环境复跑权归审批者 |
| 签收 P1 策略库 | 两份均不同意 | MATLAB 失败、严格断言变异率94.88%<95%、仍有3 survivor |
| 停止 P1、不进入 P2/P3 | 同意 | 不变 |
| V2-R | 同意仅原型、仿真、书面设计 | 未实现 v2、未改 v1 默认 |
| V2-C | 同意仅定义与实验，不批准实际线上守卫 | RFC 中控制律仍是待定候选，不是生效方案；实验前须冻结事件范围、窗口、分母、控制律、失败/取消、重启/fork 重放 |
| V2-P | 仅同意建立流程；当前不是已完成的预注册 | RFC §5/§8 明示 `NOT_REGISTERED`；外部凭证、manifest、确认运行均 TBD |
| timeout 计分 | 不同意把 timeout 等同 assertion-killed；若要求断言杀死率≥95%，当前未通过 | 本记录改用严格口径；Stryker 原始 detected 分数只作透明报告 |
| P7 | 继续禁止默认或 shadow | 未变 |

## 2. timeout 口径纠正

先前文字把31个 core timeout一概写成“变异体导致非终止并被检出”，这是过强表述，现撤回该概括：

- **计分事实**：原始报告分母664不排除任何 mutant；630 assertion-killed、31 Stryker-reported timeout、3 survived、0 no-coverage、0 tool error。
- Stryker 原始 detected 分数 `(630+31)/664=99.55%`。
- **严格断言杀死率 `630/664=94.88%`，低于95%**。按照最新审批推荐口径，P1 变异硬门**未通过**；timeout 不获得 assertion-kill 信用。
- 分文件：mapping 78 killed/0 timeout；route 87 killed/0 timeout；spec 138 killed/0 timeout；core 327 killed、31 timeout、3 survived。按严格口径 core 327/361=90.58%。以 `mutation-full-summary.json` 为准确认。

### 2.1 31 个 timeout 的可审计分类

逐项清单在 `docs/probes/mutation-dev3-timeouts.json`（文件、行、列、mutator、replacement）。行号基于 `391deb0` 源码。

| 区域 | 数量 | 可审计判断 |
|---|---:|---|
| 初始化/错误名/safeAdd：core.ts 112,124,130,134,140 | 5 | 仅错误 name、数组标记、布尔初值、溢出条件等，无循环机制；正常应快速断言失败，**不能合理解释为变异体死循环**，疑为运行环境/资源延迟导致超时 |
| `medianSorted` core.ts:359 算术变异 | 3 | 仅奇偶中位数算术，不形成循环；疑环境超时或错误值引发后续慢路径，需单独复跑确认 |
| `insertSorted` core.ts:366–374 | 19 | 混合：改变 while/for 条件、步长、索引可能造成不终止或大循环；另一些如跳过循环/数组构造变异不一定非终止。**全部只标为需单独复跑分类，不能当断言杀死** |
| `settleTask` 入口 core.ts:391 条件/错误字符串 | 4 | 条件与错误消息变异，无循环；疑环境超时，不能当断言杀死 |

因此31个 timeout 至少12个（前三类非 insertSorted 的5+3+4）不具备可信的非终止机制；其余19个也不能仅凭 timeout 状态证明是真实死循环。**未逐个重跑，不编造最终 killed/survived 归属。** 若需求方采用断言杀死率门槛，下一步应在稳定隔离运行器逐项复跑31个 timeout，或改善测试超时机制后重跑全核；不得把环境超时改记为 killed。

### 2.2 三个 survivor 与分母规则

- 保留 raw denominator 664，不预先排除 equivalent mutant。三个 survivor 仍计 survived，不因解释为行为等价而从分母删除。
- core.ts:348 `if(g>0)`→`true` / `g>=0`：仅新增 g=0 路径，映射到域下界400/100，不可能越过升档死区。
- core.ts:458 `target<current`→`target<=current`：等于时两分支都返回 current。
- 若审批要建立 equivalent mutant 排除制度，需先批准判定规则与重算后的分母；当前未适用任何排除，99.55%也不作为 assertion-kill 成绩。

## 3. 标准入口 `npm test` 失败记录

审批报告：直接 `npm test` 在其本机因环境资源错误失败，当前环境不能作为标准入口独立成功证据；应保留失败记录，依赖干净目录日志或修复后重跑。

- 该失败是真实审批观察，**本仓库没有审批方的原始错误日志，不伪造、不删除该失败结论**。
- 作者随后在空闲工作区再次执行直接 `npm test`：UTC `2026-12-19T09:26:52.447Z`～`09:26:54.961Z`，exit 0，47 tests/47 pass/0 fail。完整 stdout 存于 `docs/probes/direct-npm-test-dev3.log`。
- 这次成功只说明作者工作区该时刻可跑，不撤销审批环境失败，也不构成独立环境证据。干净目录复现日志仍为 `cleanroom-391deb059e4e-*`，同样是作者本机证据；独立成功证据需审批方在可运行环境复跑。

## 4. 外部可信时间凭证与 V2-P

最新审批明确：当前不接受为已完成预注册流程。

- RFC §8 标记 `NOT_REGISTERED`；预注册模板保持未填写。没有获取外部 TSA/透明日志/公证凭证，也不以本机生成的任何 JSON 冒充。
- 外部凭证须由独立时间保管者或运行者取得，绑定冻结 manifest SHA-256，可由第三方离线验证且时间早于确认运行。作者不能自签“独立可信时间”。
- V2-P 仍为有条件待办；P7 历史仅作者探索性确认，禁止进入默认/shadow/active。

## 5. 最终状态

代码无需在本轮再改；需需求方/独立审批完成：

1. 明确变异硬门是 Stryker detected 还是 assertion-killed；按当前推荐严格口径，dev.3 为未通过，需修环境/逐项复跑或补测试。
2. 在独立可运行环境复跑 dev.3 包与代码提交，确认标准入口失败是否为环境瞬态。
3. 若继续 V2，取得外部可信时间凭证并完成 RFC §5 登记；任何 v2 候选另行通过 MATLAB 全硬门。

MATLAB 标定硬门仍失败，P1 整体未签收，P2/P3 暂停，用户 profile 未改。
