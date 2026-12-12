# Agent Pet

面向多个 AI Agent 的本机桌面宠物。只观察已授权接入的 Session，以宠物动作和独立气泡表达状态，不启动、审批或控制 Agent。状态映射使用事件字段。部分 CLI 的 hook 输入可能含用户文本，本地观察程序会先解析 JSON，再筛选转发的字段。详见 [Antigravity 输入边界](docs/PROVIDER-ANIMATION-EVIDENCE.md#antigravity-cli)。

当前开发以单用户 macOS 为主，已有 pi、Claude Code、Codex CLI 和 Antigravity CLI 的被动接入；各自支持的版本、宿主和事件不同，不代表全部任务状态可观察。桌面和首页按**在线且显式绑定的配置**展示宠物，支持内置及本地 GLB 宠物包，所有动画均可选。

## 第一次接入

1. 打开「连接」，自动扫描安装或手动添加配置文件夹。核对目标路径和预览的变更，再确认连接。
2. 在这条连接的详情中点「选宠物」，点击想用的宠物完成绑定。也可以从「宠物 → 选 Agent」管理多条连接。
3. 按连接页提示启动或重载 Agent。收到在线事件后，在首页点宠物查看它对应的连接和状态。需要更换或解绑时，回到连接详情点「管理绑定」。

## 我的 Agent 能显示哪些状态？

**在线只表示已收到可信的会话事件。** 是否能显示工作、等待或整轮结果，取决于宿主提供的信号。下方列出的实测版本来自不同场景。扫描和连接按[程序身份、配置归属与所需接口](PRODUCT-REQUIREMENTS.md#cli-版本与连接准入)判断，不使用实测版本白名单。

| 接入方式 | 能观察到的状态 | 主要限制 |
| --- | --- | --- |
| [pi TUI](integrations/pi-extension/README.md) · 用户扩展 | 工作开始、扩展发起的输入等待、整轮结束后的完成、错误或取消 | 工具结束不代表整轮完成。业务重试未知，不支持从桌宠打开原会话。 |
| [Claude Code CLI](integrations/claude-hooks/README.md) · npm、官方独立安装、Homebrew Cask | 已启用任务事件时，匹配当前提示的 `StopFailure` 可显示回答出错 | 提交、权限提醒和 `Stop` 分别不足以证明持续工作、持续等待和整轮成功。 |
| [Codex CLI](integrations/codex-hooks/README.md) · 独立程序，可选共享 app-server | 可核对会话归属，内部记录工具返回、压缩、明确中断等事实 | 打开空 CLI 不保证立即在线。无法据此判断持续工作、等待、整轮成功或一般错误。用户需在宿主中审核 hooks。 |
| [Antigravity CLI](integrations/antigravity-hooks/README.md) · `agy` hooks | 会话开始、开始工作，按空闲、续跑和终止原因区分完成、出错和取消，进程退出后下线 | 仅限 CLI。取消和独立桌宠的任务反馈待实机确认。[空闲字段缺失时的限制](docs/PROVIDER-ANIMATION-EVIDENCE.md#antigravity-cli) |
| [Codex 桌面内置程序](integrations/codex-hooks/README.md) · 已核对的 macOS ChatGPT.app 签名布局（实测外层版本 26.1111.21308） | 仅接入 `SessionStart` 和 `SessionEnd` | 真实送达待确认。会话结束不能证明任务成功或应用退出。 |

**安装与验收范围**

- [三类 CLI 实测记录](https://github.com/Gogo-Bytes/agent-pet/issues/25#issuecomment-7586990220)包括 pi 0.85.1 / 1.5.2、Claude npm 2.1.301 / 2.1.330 / 2.1.332 和 Codex standalone 0.167.1 / 0.171.0 等，覆盖的场景各不相同。升级换绑见 [#35](https://github.com/Gogo-Bytes/agent-pet/issues/35)。
- Claude 新连接中，npm 默认配置使用可自动加载的用户级 `skills` 插件。自定义配置、官方独立安装和 Homebrew Cask 使用 `settings.json` hooks。已有连接不自动迁移。隔离运行 Claude Code 2.1.332（npm）时，插件自动加载，首页显示绑定的宠物，CLI 退出后宠物消失。各安装方式的验收范围见 [#25](https://github.com/Gogo-Bytes/agent-pet/issues/25)，WebFetch 专项见 [#32](https://github.com/Gogo-Bytes/agent-pet/issues/32)。
- [Antigravity CLI 1.4.0 单轮记录](https://github.com/Gogo-Bytes/agent-pet/issues/28#issuecomment-7608059815)覆盖在线、工作、完成和下线。[另一次工作区接入](https://github.com/Gogo-Bytes/agent-pet/issues/28)确认应用重启后首页依次显示工作、出错和下线，该次扫描未返回 CLI 版本。Codex 与 Antigravity 桌面宿主单独核验。
- Claude Desktop 本地 Code 会话尚未实测。Codex CLI 和桌面端首次设置时是否主动提示审核，也尚未确认。

**重启与下一轮**

Agent Pet 启动时会校验已部署且未暂停的常规连接，尝试恢复监听。手动暂停的连接保持暂停。恢复监听后仍需可信会话事件才能显示在线，pi 重连上报当前状态，不补播离线期间的完成事件。桌面和首页不逐项播报工具调用，已有 Claude 观察插件和宠物绑定无需为此更换。动作还取决于[触发能力和宠物包映射](docs/PET-TRIGGER-AUDIT.md)。

## 项目入口

- [开发、运行与验证](apps/desktop/README.md)
- [文档导航](docs/README.md)
- [当前优先级与任务入口](docs/MVP-EXECUTION-PLAN.md)
- [产品需求](PRODUCT-REQUIREMENTS.md) · [领域术语](CONTEXT.md)
- [宠物作者指南](docs/PET-ARTIST-GUIDE.md)
- [工程规则](AGENTS.md) · [GitHub 工作流](.agents/skills/github-workflow/SKILL.md)

本地构建和自动化测试不等于原生交互、跨机器或正式发布验收。真实配置读写、模型请求、推送及线上仓库操作分别确认授权；生产签名、公证和完整隔离验收仍不作为已通过能力宣传。
