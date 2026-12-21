# Provider 细类来源与限制

目录项不等于原生可观察能力。当前被动接入没有可证明的新 `retrying` 映射；Claude 的 `output_limited` 精确分类也不足。任务进度只在 [#16](https://github.com/Gogo-Bytes/agent-pet/issues/16)，本文维护版本化依据和负语义，不代表上游所有版本永不支持。

| 观察面 | 已确认事实 | 当前解释 |
| --- | --- | --- |
| pi 0.85.1 | AgentSession 有 retry start/end，但 ExtensionAPI 不转发 | retrying 保持 unknown，不伪注册 pi.on，不用 socket 重连替代业务重试 |
| Claude npm 2.1.301 | normalize 接受 StopFailure.error=max_output_tokens；官方滚动网页列举该类别 | 缺同版本分类条件及与上下文容量/限流的可靠区分，matching-prompt turn-failed 仍是通用 error/错误未读 |
| Claude retrying | Hook 表没有已证实可配对的通用业务重试生命周期 | PermissionDenied.retry 是控制输出，不是已执行事实 |
| Codex 0.163.0 | 当前没有可接的版本化业务重试来源 | 保持未知；独立错误另见[错误事实边界](CODEX-ERROR-FEEDBACK-LIMIT.md) |
| Codex 0.175.0 | [模型请求的尝试序号](https://github.com/openai/codex/blob/rust-v0.175.0/codex-rs/hooks/src/events/model_request.rs#L115-L119)涵盖重试与模型回退 | 同一采样请求从第 2 次起在连接详情显示序号。新轮次或中断清除序号，单次失败不产生整轮未读，不推断下一次重试。 |

## Claude Code 与 Codex CLI 的回复和中断

- Claude Code 的 [Stop](https://code.claude.com/docs/en/hooks#stop) 表示主会话结束一次响应。其他 hook 可以要求继续。即使没有后台任务，`stop_hook_active: false` 也只说明此前没有因 Stop 续跑。按 [prompt_id](https://code.claude.com/docs/en/hooks#common-input-fields) 关联当前提示，工具出错、子代理停止和主会话的 [StopFailure](https://code.claude.com/docs/en/hooks#stopfailure) 含义各自独立。
- Claude Code 从 [2.1.335 起提供 Interrupt](https://code.claude.com/docs/en/hooks#interrupt)。退出和用 Ctrl+Enter 发送排队消息打断时不触发。新建连接能确认该能力时在用户核对目标后部署 15 组，旧 12 组按原登记恢复、撤回。工具的 `is_interrupt` 不代表整轮中断。
- Claude 的 [UserPromptSubmit](https://code.claude.com/docs/en/hooks#userpromptsubmit) 发生在处理之前，其他规则仍可拒绝提交。扩展观察仅为有新提示 ID 的主会话显示短暂的提交提示，计时器不产生工作或完成信号。
- Claude 的 [MessageDisplay](https://code.claude.com/docs/en/hooks#messagedisplay) 首个非末批表示文本仍在显示。[PostToolBatch](https://code.claude.com/docs/en/hooks#posttoolbatch) 表示一批工具已结束，即将继续请求。两者只提供部分工作区间。显示钩子同步执行，每批都有进程开销，不返回显示内容。
- [Claude 权限通知](https://code.claude.com/docs/en/hooks#notification)可能延后。仅在当前根提示已有未解除的权限检查并订阅原生中断时才升级为等待。同批并行审批共用一条提醒。每次权限请求增加一项，重复通知不增加项数，每个去重后的工具结果扣除一项。Claude Code 2.1.352 实测两项并行读取，首项返回后仍等待，第二项返回后解除，随后由 PostToolBatch 进入工作中。权限请求缺少可配对的工具标识，混有自动执行的工具时仍可能提前解除。[Codex 权限请求](https://learn.chatgpt.com/docs/hooks#permissionrequest)发生在审批决定前，只能表示已请求确认。
- Codex CLI 0.175.0 的 [主循环](https://github.com/openai/codex/blob/rust-v0.175.0/codex-rs/core/src/session/turn.rs#L832-L889) 在无需继续采样时调用 Stop，处理完其他 hook 的决定之后仍可回到同一轮。其 [Stop 输入](https://github.com/openai/codex/blob/rust-v0.175.0/codex-rs/hooks/src/events/stop.rs#L21-L35) 的最后一条回复可为空。判断回复时要排除空缺，不能把每次模型请求返回都当作面向用户的回复。

## pi：SDK 事件不等于扩展事件

公开 v0.85.1 固定提交 **`d981de1229ef899957bbe968bc8dcda02a21f477`**，包名 `@earendil-works/pi-coding-agent`。公开源码版本不证明本机运行字节一致。

- [`agent-session.ts`](https://github.com/earendil-works/pi/blob/d981de1229ef899957bbe968bc8dcda02a21f477/packages/coding-agent/src/core/agent-session.ts)：`AgentSessionEvent` 的 `auto_retry_start` / `auto_retry_end` 经 `_prepareRetry` 等路径调用 `_emit`，分派给 `session.subscribe` 登记的 `_eventListeners`。
- [`extensions/types.ts`](https://github.com/earendil-works/pi/blob/d981de1229ef899957bbe968bc8dcda02a21f477/packages/coding-agent/src/core/extensions/types.ts) 的 ExtensionEvent/ExtensionAPI.on 无两项 retry；AgentSession 的 `_emitExtensionEvent` 显式转发中也无 retry。[`runner.ts`](https://github.com/earendil-works/pi/blob/d981de1229ef899957bbe968bc8dcda02a21f477/packages/coding-agent/src/core/extensions/runner.ts) 只分派传入事件，不自动桥接 SDK 订阅流。
- [`SDK 文档`](https://github.com/earendil-works/pi/blob/d981de1229ef899957bbe968bc8dcda02a21f477/packages/coding-agent/docs/sdk.md) 的 subscribe 示例不能当作 pi.on 合同，`pi.events` 自定义总线也不自动获得原生 retry。
- 压缩 `willRetry` 是 overflow recovery，失败项可能只表示“本来会重试”；`_isRetryableError` 将 context overflow 交给 compaction，不是通用 retry。`agent_settled` 在自动重试/压缩/续队列结束后发生，可用作完成边界，但不能倒推出重试开始。

恢复映射前须有当前被动扩展可接收的 start/end、成功、耗尽、取消契约。升级版本、换 SDK/RPC 宿主或另引信任来源是独立范围决定，不是补一条监听。

## Claude：错误说明未建立 Hook 分类契约

以下网页是官方滚动文档，**未固定为2.1.301**：

- [StopFailure input](https://code.claude.com/docs/en/hooks#stopfailure-input) 描述 API error 时替代 Stop，字段为 `error`（不是 `error_type`），枚举含 max_output_tokens/rate_limit/invalid_request/unknown；未定义 max_output_tokens 的精确产生条件及版本化分类实现。
- [输出截断](https://code.claude.com/docs/en/errors#response-exceeded-the-output-token-maximum) 描述响应达到请求允许的输出上限，并说明 streaming→non-streaming 的64000限制及2.1.299以前提示差异。
- [Prompt is too long](https://code.claude.com/docs/en/errors#prompt-is-too-long) 描述输入/附件超过上下文窗口；错误页还区分 thinking budget 大于最大响应长度。
- 这些说明未关联到 StopFailure.error 分类。Messages API stop_reason=max_tokens、错误文本、类别名相似性都不能补齐 CLI Hook 契约。[npm2.1.301](https://registry.npmjs.org/@anthropic-ai/claude-code/2.1.301) 是 native 平台分发元数据，不是分类源码。

只有取得已支持版本的官方字段条件或可定位的原生分类实现，能区分输出上限、上下文容量、请求参数、限流和未知错误后，才可新增精确 occurrence/capability；不能用付费模型试错代替契约。

## Antigravity CLI

Google 的[迁移公告](https://developers.googleblog.com/en/an-important-update-transitioning-gemini-cli-to-antigravity-cli/)确认 Antigravity CLI 是独立终端产品，不等同于 Gemini CLI 或 Antigravity IDE。[官方下载页](https://antigravity.google/download/)列出 CLI v1.5.9；下述 [Hooks 契约](https://antigravity.google/docs/hooks/#input-and-output-contract)是滚动文档，不能据此认定每个字段已在 v1.5.9 验证。

`SessionStart` 表示新对话开始，不是进程在线心跳；`PostInvocation` 是一次模型调用结束，不是整轮完成。`Stop` 的 `fullyIdle` 区分是否还有后台活动，本身不表示成功。`conversationId` 标识对话，不能单独证明哪个本机进程或配置拥有它。

**当前映射**　CLI 接入 `SessionStart`、`PreInvocation` 和 `Stop`。[官方 Stop 输入](https://antigravity.google/docs/hooks/#stop)要求提供 `fullyIdle`。[输入处理](../integrations/antigravity-hooks/normalize.ts)拒绝缺少此字段或字段类型异常的终止事件。`continuationActive` 省略时按 `false` 处理，显式传入时必须是布尔值。[映射层](../integrations/antigravity-hooks/observations.ts)仅在已空闲且没有续跑时按 `NO_TOOL_CALL`、`ERROR`、`USER_CANCELED` 区分完成、出错和取消，其他终止原因回到空闲。实机范围见 [#28](https://github.com/Gogo-Bytes/agent-pet/issues/28)。

**输入边界**　[公共输入字段](https://antigravity.google/docs/hooks/#common-input-fields)可包含 `lastUserInput` 和 `transcriptPath`。[本地观察程序](../integrations/antigravity-hooks/native-hook-entry.ts)仍接收宿主送来的字节，拒绝超过 64 KiB 的输入。[字段读取器](../integrations/antigravity-hooks/fields.ts)按字节检查 JSON 结构，解码顶层键名，只提取事件名、会话标识、调用序号、终止原因和两个布尔标志。用户输入、工具正文、原始错误和路径的值不解码、不转发。处理完成后清零合并的输入缓冲区。此范围仅限 Antigravity CLI，不能推断宿主在发送前已移除正文。

## Codex 桌面端（本地项目）

OpenAI 的[插件打包说明](https://developers.openai.com/plugins/build/plugins)明确支持手动安装的桌面插件携带生命周期 hooks；安装或启用不等于信任，用户须单独审阅当前 hook 定义。含 hooks 的插件不能进入公共插件目录。这是桌面端自身的入口，不是 [standalone CLI 0.163.0 接入](../integrations/codex-hooks/README.md)的兼容声明。

**双端共用宠物，独立映射任务和未读。** 项目级 `.codex/hooks.json` 可同时服务 ChatGPT 内置程序与独立 CLI。新连接共用一组会话和任务规则，各自通过进程身份核验，内置程序另外核验运行签名。连接页按来源独立编号，单端退出不重排另一端。旧连接保留已审核范围。

[官方事件字段](https://learn.chatgpt.com/docs/hooks)中的 `SessionStart.source` 表示会话启动方式。实测内置主会话可以在未观察到提交的情况下开始请求。主会话首次出现的轮次可由根模型采样开始事件建立，按请求和尝试次数匹配返回。仅在同轮 `Stop` 含非空回复时提醒新回复。审批请求不能证明弹窗仍在等待，[SessionEnd](https://learn.chatgpt.com/docs/hooks#sessionend) 也不能证明任务成功。

**ChatGPT.app 26.1215.22330 桌面主会话实测**

- `PermissionRequest` 映射为「已请求确认」。本次工具返回后清除，随后继续采样。未观察到需要手动拒绝的弹窗。
- 运行中归档依次收到请求取消、`Interrupt` 和 `SessionEnd`。只有匹配当前轮次的中断事件才显示「本轮已中断」。
- 恢复已有对话后，使用不可用的模型发起请求，`PostModelRequest` 返回 `failed`。连接页显示「模型请求失败」，不产生整轮错误未读。创建对话时被拦截且未发出的请求不作推断。
- 同一进程收到 `SessionStart(resume)` 后，原会话重新上线并显示新轮次的工作状态与结果。再次归档时保留新结果。

**ChatGPT.app 26.1215.41732 缺少启动事件时的归档恢复**

仅审核项目中除 `SessionStart` 外的 11 条规则。主会话首次回复后归档，收到 `SessionEnd` 并保留回复。恢复同一对话并发起新轮次时，首次根采样 `PreModelRequest` 通过运行签名和宿主复核，原会话直接进入工作中。随后 `PostModelRequest` 返回 `failed`，连接页显示 1 个会话和「模型请求失败」，再次归档后保留该结果。单独打开对话不能证明会话已恢复。

**分支计数限制**

实测额外的内置会话以 `fork` 启动，未提供非空 `transcript_path`，随后仍能提交、采样和中断。收到这种启动事件后，同一宿主本次运行内忽略该分支的计数和后续状态。带记录路径的分支仍单独计数，不按时长合并。若漏收启动事件，或真实用户分支也缺少记录路径，现有信号无法可靠区分。观察程序按字节跳过提示、回复和路径正文，只判断回复及路径是否为非空字符串，不打开记录文件。

“ChatGPT 内置”指应用包中的签名程序。同一程序也能从命令行启动，签名只核实程序身份。与独立 CLI 共用配置目录时，各自仍需匹配连接预览中选定的宿主。[CODEX_HOME](https://learn.chatgpt.com/docs/config-file/environment-variables) 可指定 CLI 和 app-server 的配置目录，不能据此认定桌面应用数据已隔离。桌面会话与共存验收见 [#45](https://github.com/Gogo-Bytes/agent-pet/issues/45)。

**具体版本核对（macOS）**：[上游用户报告 #25293](https://github.com/openai/codex/issues/25293)列出 App `26.601.21317`（build `3511`）及内置 CLI `0.136.0-alpha.2`。这是设置页现场报告，不是官方发行映射或事件执行验收。对应 tag 的 [SessionStart 序列化结构](https://github.com/openai/codex/blob/rust-v0.136.0-alpha.2/codex-rs/hooks/src/schema.rs#L485-L516)只有 `session_id`、`transcript_path`、`cwd`、`hook_event_name`、`model`、`permission_mode`、`source`；[发送实现](https://github.com/openai/codex/blob/rust-v0.136.0-alpha.2/codex-rs/hooks/src/events/session_start.rs)中 `source` 表示启动、恢复、清空或压缩，不是客户端来源。该载荷没有提示正文，但也没有当前客户端、宿主进程或配置身份。归属以接收端校验的配置为准，不读取 transcript 来猜测客户端。该版本的桌面事件是否送达本产品尚未验收。

## 候选宿主：Antigravity App（非 IDE）

[桌面 App 的 Hooks 设置](https://antigravity.google/docs/hooks/#managing-hooks-in-the-antigravity-app)位于 Settings → Customizations → Hooks。工作区 `.agents/hooks.json` 和全局 `~/.gemini/config/hooks.json` 与 CLI 使用相同的位置；不能把在那里配置的 hook 当成桌面专属入口。文档区分 App、CLI、IDE 的数据目录，但 `transcriptPath` 指向某个目录并不是宿主身份凭证。

[输入契约](https://antigravity.google/docs/hooks/#common-input-fields)把 `lastUserInput` 列为所有 hooks 的公共输入；个别示例省略该字段，不代表只订阅 `SessionStart` 就不会收到提示正文。`Stop` 表示执行循环终止，不是窗口关闭。**暂不接入**：尚未核实哪个桌面构建支持在投递前排除正文，并能把事件绑定到获准观察的 App 配置。无需读取 transcript 或安装 hook 来推断这些能力。

桌面 App 可启动内置的 `language_server`。父子关系只能证明程序从属，实际投递者还需从真实 hook 的进程链核对。[支持的事件](https://antigravity.google/docs/hooks/#supported-events)没有 `SessionEnd`。即使多条会话共用一个常驻进程，也不能从进程仍存活推断每条会话都在线。宿主归属与退出验收见 [#46](https://github.com/Gogo-Bytes/agent-pet/issues/46)。

## 本地映射约束

- [Claude normalize](../integrations/claude-hooks/normalize.ts) 精确保留白名单类别，未知值归 unknown、正文丢弃；[observations](../integrations/claude-hooks/observations.ts) 拒绝 child/旧会话/无关联 prompt，匹配 turn-failed 清近期反馈、保留通用错误未读。
- [pi 扩展](../integrations/pi-extension/index.ts) 只监听被动原生事件，retryDelay 仅 socket 恢复，agent_start 复用未 settled workId 不意味着重试。agent_settled 仍需 idle/本轮身份/终态守卫。
- [共享投影](../packages/pet-runtime/src/presentation.ts) 仅消费 supported 的细活动/occurrence。缺信号不能从动画 clip、计时器、正文或进程存在反推。
- 若新增可靠细类，先覆盖 normalize→mapper→Application/投影及重复、旧 prompt、child、retire、新 work、通用错误和缺 clip fallback；保留错误未读，不制造成功。自动化合成字段证明映射行为，不证明原生产生语义。
