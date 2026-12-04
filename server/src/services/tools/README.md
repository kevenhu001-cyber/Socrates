# `services/tools/` — Agent & Tool Runtime Core

本目录收敛 Socrates 的智能体运行态、工具注册表、工具调度与调用安全策略（依据 [ADR 0010](../../../../docs/adr/0010-services-subgroup-rename.md) PR-0010.4 治理规范）：

## 成员清单与职责

1. **工具注册与发现**：
   - `toolCapabilityCatalog.ts`：定义面向 LLM 的统一工具集（Web 搜索、网络抓取、附件读取、记忆存储、图表可视化、连接器工具、智能体工具等）及其参数自校验声明。
2. **工具调用安全与参数自愈**：
   - `toolCallSafety.ts`：工具参数大小限制、参数安全清洗、结构校验与防御性修复。
   - `toolCorrectionMessage.ts`：在工具参数校验失败时，自动提取 JSON Schema 结构与示例，生成结构化错误反馈提示，引导模型自纠错。
   - `toolTurnPolicy.ts`：跨轮次工具调用状态、参数哈希与重复执行拦截策略。
3. **调度与并发控制**：
   - `toolScheduler.ts`：多工具调用调度器，负责区分可并发执行的工具与须串行执行的注册敏感工具。

## 导入规范

新业务逻辑直接通过 `import ... from '../services/tools/<name>.js'` 引用；`services/` 根目录的转发导出层已退役，`check-forwarding-shims` 保持为 0。
