# 动画触发能力表

当前目录有22项，**不等于每个 Provider 支持22项自动事件**。Provider 事实、产品触发和资产已有 clip 是三层能力。目录唯一源为 [`actions.ts`](src/actions.ts)，映射/制作见[作者指南](ARTIST-GUIDE.md)，运行时交接见[架构](../../ARCHITECTURE.md#renderer-local-interaction-playback)。本文保留既有路径作为能力知识入口，不维护历史验收流水。

## 四项标准行为：当前 CLI 的证据

[产品标准](../../PRODUCT-REQUIREMENTS.md#桌宠的标准行为)规定宠物动作的含义。下表只回答「当前接入拿得到什么事实」，不是桌面效果的实机验收。Claude 指已启用任务事件的连接，不含旧的仅在线连接；Codex 指 standalone CLI，不含桌面程序。

Claude Code 与 Codex CLI 的[回复提醒](../../PRODUCT-REQUIREMENTS.md#会话气泡)独立于四项动作。新观察程序只将主会话 Stop 的非空回复标记传入应用，产生「有新回复」未读，不触发成功动画。旧观察程序缺少该标记时仍沿用原有能力。

| 主会话反馈 | Claude Code npm 2.1.352 · 项目设置 15 组 | Codex standalone 0.175.0 · 独立模式 12 组 |
| --- | --- | --- |
| 提交与工作 | 「已提交」最多 8 秒，保留上条未读。分批输出开始时或整批工具结束后进入工作中。单批短回复可能跳过工作姿态 | 采样请求开始时进入工作中，对应请求结束时撤下。下一次采样可重新进入 |
| 请求确认与等待 | 权限检查先显示「已请求确认」。仍有同轮请求且收到原生权限提示才转为「等你处理」。同批共用一条提醒 | 只显示「已请求确认」。规则可能自动处理，无法确认是否正在等待 |
| 回复与完成 | 有回复可提醒，后续执行时撤下。无法证明整轮完成 | 续跑时撤下回复提醒。模型请求返回也不能证明整轮完成 |
| 失败 | 主会话同轮 `StopFailure` 可产生回答错误未读 | [单次请求失败](../../integrations/codex-hooks/ERROR-FEEDBACK-LIMIT.md#模型请求与整轮结果)仅更新请求结果，整轮失败未知 |
| 中断 | 匹配当前提示的原生 `Interrupt` 显示本轮已中断 | 匹配当前轮次的根 `Interrupt` 显示本轮已中断 |

两款 CLI 的「已请求确认」都不计入未读。Claude 的单次 [WebFetch 返回](https://github.com/Gogo-Bytes/agent-pet/issues/32)不会触发读网页、工作、完成或失败。随后收到的 `PostToolBatch` 表示整批工具已结束，即将继续请求模型，此时才显示工作中。

**已有连接缺少这些状态时**，先核对规则和宿主。[Claude 扩展观察](../../integrations/claude-hooks/README.md)从可确认的稳定版 2.1.335 起增加三组规则。[Codex 模型请求观察](../../integrations/codex-hooks/README.md#model-requests)从宿主 0.171 起增加两组。已有规则不会自动扩充。如需升级，先从连接页移除旧连接，重新预览并连接，Codex 还需在原生 `/hooks` 审核。确认已绑定宠物后开启新会话。当前四款 CLI 都不支持从桌宠直接打开原会话。

[工作、权限与中断依据](../../integrations/PROVIDER-CAPABILITIES.md#claude-code-与-codex-cli-的回复和中断)及[按安装方式划分的实测范围](https://github.com/Gogo-Bytes/agent-pet/issues/25)可分别查阅。下表保留早期版本的证据。

| 标准行为 | pi 0.85.1 TUI | Claude Code npm 2.1.301 | Codex CLI 0.163.0 |
| --- | --- | --- | --- |
| 工作中 | `agent_start` 到整批 `agent_settled`；中间的工具返回不是整轮结束 | 无可靠起止；提交可被拒绝 | 无可靠起止；普通 hooks 不投递内部的 `TurnStarted` |
| 等你处理 | 扩展 UI 的 `ui_prompt_start/end` 可配对，不代表所有交互 | 权限提醒可能排队或自动处理，不能配对人工等待的解除 | 权限检查不能证明正在等用户，不能据此显示等待姿态 |
| 已完成 | 已知正常终止原因，整批 settled 且回到 idle；取消不算成功 | `Stop` 后仍可续跑 | `Stop` 后同一轮仍可继续 |
| 出错 | 已知错误或输出截断的终止原因，整批 settled 且回到 idle | 匹配当前根提示的 `StopFailure` 能报告回答失败；工具失败不算 | 普通 hooks 无通用的整轮失败结果 |

[Antigravity CLI](../../integrations/antigravity-hooks/observations.ts) 以 `PreInvocation` 表示工作。仅当 `Stop` 同时满足 `fullyIdle` 且没有续跑时，才按 `NO_TOOL_CALL`、`ERROR`、`USER_CANCELED` 区分完成、出错和取消。其他终止原因回到空闲。没有持续等待的依据。实机范围见 [#28](https://github.com/Gogo-Bytes/agent-pet/issues/28)。

**容易误用的两个信号：** pi 的取消和两款 CLI 的根 `Interrupt` 是清除状态的依据，不是第五个标准动作。提交本身不足以证明开始执行。Claude 用新提示 ID 关联后续消息，不因提交而更换对外的 `workId`。例如上一轮出错、下一次提交被拒，旧错误仍未读；收到匹配新提示的执行、审批或中断事件后才替换旧轮次。回答停止不等于成功。Codex 的轮次关联同样不代表持续工作。

代码依据：[pi 扩展](../../integrations/pi-extension/index.ts)、[Claude 观察映射](../../integrations/claude-hooks/observations.ts)、[Codex 观察映射](../../integrations/codex-hooks/observations.ts)。上游边界：[Claude 权限请求](https://code.claude.com/docs/en/hooks#permissionrequest-input)（滚动文档）、[Codex 0.163.0 可配置的 hooks](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/config/src/hook_config.rs#L35-L61)、[同轮 Stop 后可继续](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/session/turn.rs#L718-L755)。

## 现有来源矩阵（含非标准动作）

以下记录适配器仍能产生的事实，不等于自动播放清单。桌面和首页只把工作、等待和整轮终态映射为业务动作。旧扩展的工具、思考、压缩、工具错误和取消等细项不触发独立提示；素材手动试播不受影响。

下表限当前有界接入：pi0.85.1、Claude npm2.1.301、Codex standalone0.163.0；“未知/未接”不是活动不存在。短工具结果反馈不代表工具还在执行。具体字段/身份限制见 [pi](../../integrations/pi-extension/README.md)、[Claude](../../integrations/claude-hooks/README.md)、[Codex](../../integrations/codex-hooks/README.md)。

| 触发 | pi | Claude | Codex / 本地边界 |
| --- | --- | --- | --- |
| `idle` | hello idle / 活动清除后的基线 | unknown 无活动时的视觉基线，不证明任务闲置 | 同 Claude；旧 presence-only 可静态显示 |
| `working` | agent_start 到整批 settled | submit/pre-hook 不足以确认 | 同 Claude |
| `thinking` | thinking_start/end | 未接可靠流来源 | 未接可靠流来源 |
| `responding` | text_start/end | 未接可靠流来源 | 未接可靠流来源 |
| `reading` | read start/end | 工具结果只用于轮次关联，不触发读取动作 | 不从命令正文推测读取 |
| `writing` | write/edit start/end | 不触发写入动作 | apply_patch 结果后2秒 |
| `searching` | grep/find/ls start/end | 不触发搜索动作 | 不从命令正文推测搜索 |
| `executing` | bash/powershell start/end | 不触发执行动作 | Bash 结果后2秒 |
| `compacting` | before_compact 到 compact/failed/abort | 压缩不改变任务状态，不触发动作 | 当前根 turn 的 PostCompact 仍有单次反馈，不循环 |
| `waiting_input` | ui_prompt_start/end 配对 | 无可靠配对清除，不用单个 permission_prompt 假装持续等待 | approval 不代表等待 |
| `success` | 观察到终态，agent_settled 且 ctx.isIdle | Stop 可继续，不产 completed-unread | 同 Claude；工具返回也不代表任务成功 |
| `error` | settled 的原生 error/length | 已知当前 prompt 的 StopFailure，保留错误未读 | 无统一可靠失败事实，见[边界](../../integrations/codex-hooks/ERROR-FEEDBACK-LIMIT.md) |
| `tool_error` | tool end isError 且非 aborted | 工具失败不单独提示 | 无可靠失败字段，不猜正文 |
| `retrying` | 当前 ExtensionAPI 不转发 SDK retry | 未证实可接生命周期 | 未证实可接生命周期；[来源](../../integrations/PROVIDER-CAPABILITIES.md) |
| `output_limited` | stopReason length 到 settled | 只保留通用 error，细分类依据不足 | 无来源；不能猜上下文容量/限流 |
| `cancelled` | aborted / 当前 run AbortSignal | 工具中止不证明整轮取消 | 明确 root Interrupt |
| `attention` | 无独立生产事件 | 无独立生产事件 | 仅资产 fallback；配置 attention 不触发动画 |
| `connected` | 认证配置聚合离线→在线 | 同左 | 同左；不是每 Session/hello/页面挂载 |
| `disconnected` | 离线事实存在 | 离线事实存在 | 离线立即移除实例，无自动可见载体；仅手动试播 |
| `hover` | 与 Provider 无关 | 与 Provider 无关 | 桌面宠物视口 DOM enter/leave（含透明部分）；首页各模型命中边沿 |
| `selected` | 与 Provider 无关 | 与 Provider 无关 | 首页模型/在线宠物按钮 click、Enter、Space；不含被动焦点、收藏选择，桌面无此操作 |
| `dragging` | 与 Provider 无关 | 与 Provider 无关 | 实际桌面位移后触发，同一映射；按方向外层旋转±10°，不改骨骼，resize不触发 |

压缩依据：[Claude 2.1.301 变更记录](https://github.com/anthropics/claude-code/blob/v2.1.301/CHANGELOG.md#L6841)、[Codex 0.163.0 完成后调用 hook](https://github.com/openai/codex/blob/83086188ae0614bd882818ff1aa23f3194962012/codex-rs/core/src/compact.rs#L225)。Claude 不展示压缩反馈。Codex 没有单次压缩 ID，同一轮最多播一次；缺少轮次关联时不播。Claude 不再区分 WebFetch、WebSearch 等工具；已有发送程序传来的工具分类也不进入桌宠显示。

`sleeping` 不属于目录：没有独立 Agent 休眠语义，旧包字段作为未知可选映射忽略；隐藏停帧不等于休眠，不增加空闲计时器。

## 播放与幂等边界

- 会话断开后，工作和等待姿态退出显示，已收到的未读结果保留。应用进程仍持有该会话记录时，重连快照若与断开前的轮次和持续行为一致，就沿用原来的显示顺序。其他会话后续产生的动作仍优先，重连顺序不决定任务先后。应用重启后只依据重新收到的事实显示。
- 共享投影按已确认的等待、工作和未读终态选择业务动作，没有可显示状态时安静陪伴。多个 Session 的气泡独立，一个配置只显示一只宠物。同一配置只在标准行为或轮次改变时更新显示顺序，不比较宿主时钟。较新的结果可打断常驻姿态，播完按当前快照恢复最近仍有效的工作或等待；被后续行为覆盖的结果只留未读气泡，不排队补播。同一会话完成后打开配对输入框，当前姿态按等待显示，打开、关闭输入框均不等于读过上一轮结果；读过结果也不等于回答。
- 业务 once 使用 Session+occurrence 或 work+终态身份；重命名/rest 更新不重播，手动数字 replay 可重播。每 Renderer 模块最多256项缓存，缓存淘汰、窗口销毁或崩溃可再呈现已有身份；不承诺跨进程 exactly-once。同步播放前先检查 effect 是否仍有效，已撤销的挂载不启动片段；接受 cue 时标记已见，不是完成播放回执；缺 clip、reduced、隐藏或即时替换仍可消费。
- 拖动优先于 hover/selected，释放后恢复最新业务请求/rest；局部反馈期间不消费业务 cue。缺局部 clip 不用 idle 打断工作；完成或真实热区离开、取消、blur/hidden/lostcapture/unmount 清理。桌面模型自身运动/DOM子节点切换不是退出；hover 完成后需离开再进入才能重播。工具条/resize/间隙不是 hover 动画热区。
- connected 仅在 idle/中性 presence 呈现，低于业务/局部反馈；覆盖或 reduced/缺 clip 时不排队。首次偏好/绑定模型就绪前不在临时 starter 消费；每个视觉 surface 独立呈现，Main 不因 Renderer 重挂制造新连接边沿。
- 可选映射按目录尝试兼容 fallback：细活动→working→idle；waiting→attention→idle；业务 once 回退 attention 仍单次，success/error 不互相替代，最终静态。单次动作末姿保留至完成帧，交接在 mixer.update 之后并以 update(0) 采样，不等于跨 clip 平滑混合。
- 试播只证明资产有该 clip，不证明原生监听、窗口输入或 GPU 视觉；源码/合成测试、实际原生事实与视觉质量分别判断。持续状态的阶段切换见[播放器设计](../../apps/desktop/src/renderer/shared/ANIMATION-TRANSITIONS.md)。

实施入口：[业务投影](src/presentation.ts)、[共享播放器](../../apps/desktop/src/renderer/shared/usePetAnimation.ts)、[本地输入](../../apps/desktop/src/renderer/shared/usePetInteraction.ts)、[配置聚合](../../apps/desktop/src/main/configurations.ts)。产品当前保持 attention 仅回退、离线立即移除和 latest-wins；改变它们须明确产品范围，不因目录保留项自动增加行为。任务入口见[MVP](../../docs/MVP-EXECUTION-PLAN.md)。
