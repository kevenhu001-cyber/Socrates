# `services/tools/` — Agent & Tool Runtime Core

本目录收敛 Socrates 的智能体运行态、工具注册表、工具调度与调用安全策略（依据 [ADR 0010](../../../../docs/adr/0010-services-subgroup-rename.md) PR-0010.4 治理规范）：

## 成员清单与职责

1. **工具注册与发现**：
   - `toolNames.ts`：原生工具名与定义名的唯一词表。工具定义从这里取 `name`，`toolCapabilityCatalog` 再从定义派生注册表条目名，执行器表、连接器发现目录与云运行时禁用表同样引用它。**新增工具时先在这里加一个常量。**
   - `toolCapabilityCatalog.ts`：定义面向 LLM 的统一工具集（Web 搜索、网络抓取、附件读取、记忆存储、图表可视化、连接器工具、智能体工具等）及其参数自校验声明。条目不再自带名字字面量，名字一律来自 `modelDefinition.function.name`；重名会在构造时抛错。
2. **工具调用安全与参数自愈**：
   - `toolCallSafety.ts`：工具参数大小限制、参数安全清洗、结构校验与防御性修复。
   - `toolCorrectionMessage.ts`：在工具参数校验失败时，自动提取 JSON Schema 结构与示例，生成结构化错误反馈提示，引导模型自纠错。
   - `toolTurnPolicy.ts`：跨轮次工具调用状态、参数哈希与重复执行拦截策略。
   - `toolHealth.ts`：跨回合的工具健康记忆。按 `userId + 工具名` 记录近期真实失败（模型自身的参数、命名错误不计），达到阈值后注册表与该用户的发现目录在 TTL 内摘除该工具，避免坏连接器每轮重撞。成功即清除；`CHAT_TOOL_CIRCUIT=0` 关闭。
3. **核心工具常驻与连接器发现**：所有启用的原生核心工具每轮都随请求完整下发，模型无需先检索即可直接调用；只有体量大的已连接应用目录通过 `search_connectors` / `get_connector_spec` 检索，匹配结果在下一轮激活，显式点名的已连接工具也会自动激活。
4. **调度与并发控制**：
   - `toolScheduler.ts`：多工具调用调度器，负责区分可并发执行的工具与须串行执行的注册敏感工具。调用方必须为每个调用提供失败替身，保证一次派发失败不会连带丢掉整批工具消息。
5. **上下文预算**：
   - `toolResultBudget.ts`：工具结果的回合内归档与按 token 的模型预览，配套 `read_tool_result` 精确回读。

`server/test/toolRegistryConsistency.test.js` 固化三者的一致性：常量、定义、注册表条目与执行器必须描述同一组工具。

## 导入规范

新业务逻辑直接通过 `import ... from '../services/tools/<name>.js'` 引用；`services/` 根目录的转发导出层已退役，`check-forwarding-shims` 保持为 0。
