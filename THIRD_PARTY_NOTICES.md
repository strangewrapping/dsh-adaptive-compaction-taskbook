# Third-party notices

本包的原创源码不包含第三方代码片段。运行时兼容目标为 DeepSeek Harness `0.3.0-rc.2`；相关 `@deepseek-ai/*` 包由用户的 DSH 安装提供，本包不再分发。

开发与验证依赖（不随运行时包分发）：

- TypeScript — Apache-2.0
- tsx — MIT
- c8 — ISC
- @stryker-mutator/core — Apache-2.0

P0 探针只导入已安装的 `@deepseek-ai/cordis` 与 `@deepseek-ai/dsh-compaction-basic` 并观察公开/受保护成员；MATLAB 仿真只使用 MATLAB R2024a 自带函数。任务书公式与常数来源于工作区 `dsh-adaptive-compaction-taskbook.md`。

