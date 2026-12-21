# Agent Pet

面向多个 AI Agent 的本机桌面宠物。只观察已授权接入的 Session，以宠物动作和独立气泡表达状态，不启动、审批或控制 Agent。部分 CLI 的 hook 输入可能含用户文本。[Antigravity 观察程序](integrations/PROVIDER-CAPABILITIES.md#antigravity-cli)按字节跳过正文，只解码映射所需的字段值。

当前开发以单用户 macOS 为主，已有 pi、Claude Code、Codex CLI、ChatGPT 内置 Codex 本地项目和 Antigravity CLI 的被动接入；各自支持的版本、宿主和事件不同，不代表全部任务状态可观察。桌面和首页按**在线且显式绑定的配置**展示宠物，支持内置及本地 GLB 宠物包，所有动画均可选。

## 第一次接入

1. 打开「连接」，自动扫描安装或手动添加配置文件夹。核对目标路径和预览的变更，再确认连接。
2. 在这条连接的详情中点「选宠物」，点击想用的宠物完成绑定。也可以从「宠物 → 选 Agent」管理多条连接。
3. 按连接页提示启动或重载 Agent。收到在线事件后，在首页点宠物查看它对应的连接和状态。需要更换或解绑时，回到连接详情点「管理绑定」。

## 我的 Agent 能显示哪些状态？

**在线只表示已收到可信的会话事件。** 是否能显示工作、等待或整轮结果，取决于宿主提供的信号。下方列出的实测版本来自不同场景。扫描和连接按[程序身份、配置归属与所需接口](PRODUCT-REQUIREMENTS.md#cli-版本与连接准入)判断，不使用实测版本白名单。

| 接入方式 | 能观察到的状态 | 主要限制 |
| --- | --- | --- |
| [pi TUI](integrations/pi-extension/README.md) · 用户扩展 | 工作开始、扩展发起的输入等待、整轮结束后的完成、错误或取消 | 工具结束不代表整轮完成。业务重试未知，不支持从桌宠打开原会话。 |
| [Claude Code CLI](integrations/claude-hooks/README.md) · npm、官方独立安装、Homebrew Cask | 扩展规则支持已提交、分批输出或工具批次结束后的工作中、请求确认、等你处理、原生中断。可提醒新回复和回答出错 | 提交提示最多保留 8 秒，单批回复可能跳过工作姿态。只有同轮审批仍待处理且收到原生权限通知才显示等待。 |
| [Codex CLI](integrations/codex-hooks/README.md) · 独立程序，可选共享 app-server | 主会话请求模型期间显示工作中，支持请求确认、请求结果、原生中断和新回复 | 空 CLI 可能要到首次请求才上线。请求确认无法证明正在等你，模型请求失败也无法判定整轮失败。 |
| [Antigravity CLI](integrations/antigravity-hooks/README.md) · `agy` hooks | 会话上线、工作中、完成、出错和进程退出下线。收到有效的取消事件后撤下工作状态 | 缺少有效的空闲标志时不报告结果。[agy 1.6.1 按 Esc 中断](https://github.com/Gogo-Bytes/agent-pet/issues/32)后，终端已显示中断，桌宠仍可能显示「正在工作」。此时以终端为准。 |
| [Codex 桌面内置程序](integrations/codex-hooks/README.md) · macOS ChatGPT.app 本地项目 | 支持与独立 CLI 共用连接，两端实测上下线、工作中、请求返回和独立新回复。桌面主会话另实测请求确认、中断和模型请求失败 | 审批可由策略自动处理。单次模型请求失败不代表整轮失败。归档后缺少恢复事件时，同一宿主可凭新轮次首次采样恢复主会话。缺少启动标记的短分支仍可能被计入，详见 [#45](https://github.com/Gogo-Bytes/agent-pet/issues/45)。 |

Claude Code 和 Codex CLI 的「有新回复」只表示收到回复，两者都可能在回复后续跑。单个工具返回不会触发读网页等动作，也不会产生完成或错误未读。详见[各版本的状态与接入条件](packages/pet-runtime/TRIGGER-MAPPING.md#四项标准行为当前-cli-的证据)。

**安装与验收范围**

- [三类 CLI 实测记录](https://github.com/Gogo-Bytes/agent-pet/issues/25#issuecomment-7586990220)包括 pi 0.85.1 / 1.5.2、Claude npm 2.1.301 / 2.1.330 / 2.1.332 和 Codex standalone 0.167.1 / 0.171.0 等，覆盖的场景各不相同。升级换绑见 [#35](https://github.com/Gogo-Bytes/agent-pet/issues/35)。
- Claude 新连接中，npm 默认配置使用可自动加载的用户级 `skills` 插件。自定义配置、官方独立安装和 Homebrew Cask 使用 `settings.json` hooks。已有连接不自动迁移。隔离运行 Claude Code 2.1.332（npm）时，插件自动加载，首页显示绑定的宠物，CLI 退出后宠物消失。npm 2.1.352 的主会话状态在项目设置下实测，官方独立安装和 Homebrew Cask 的真实送达待确认。各安装方式的验收范围见 [#25](https://github.com/Gogo-Bytes/agent-pet/issues/25)，WebFetch 专项见 [#32](https://github.com/Gogo-Bytes/agent-pet/issues/32)。
- [Antigravity CLI 1.4.0 单轮记录](https://github.com/Gogo-Bytes/agent-pet/issues/28#issuecomment-7608059815)覆盖在线、工作、完成和下线。[两次独立的工作区接入](https://github.com/Gogo-Bytes/agent-pet/issues/28)分别确认应用重启后首页从工作转为出错或完成，随后下线。这两次扫描均未返回 CLI 版本。[agy 1.5.32 独立桌宠](https://github.com/Gogo-Bytes/agent-pet/issues/32)在交互会话中显示「正在工作」，完成后短暂跳起，恢复陪伴姿态并保留「已完成」气泡。Codex 与 Antigravity 桌面宿主单独核验。
- Codex standalone 0.175.0 在独立模式下已通过原生审核并送达任务事件。连接后请在 Codex 的 `/hooks` 中核对并信任预览过的规则。需要与桌面端共用时，在独立安装下勾选「同时连接 ChatGPT 内置 Codex」，确认预览中的两个程序和同一份规则文件。旧版只观察会话起止的连接需移除后重新预览、连接和审核，才会启用任务映射。共享 app-server 的任务状态仍待验证。Claude Desktop 本地 Code 会话尚未实测。

**重启与下一轮**

Agent Pet 启动时会校验已部署且未暂停的常规连接，尝试恢复监听。手动暂停的连接保持暂停。恢复监听后仍需可信会话事件才能显示在线，pi 重连上报当前状态，不补播离线期间的完成事件。桌面和首页不逐项播报工具调用，已有 Claude 观察插件和宠物绑定无需为此更换。动作还取决于[触发能力和宠物包映射](packages/pet-runtime/TRIGGER-MAPPING.md)。

## 项目入口

- [开发、运行与验证](apps/desktop/README.md)
- [文档导航](docs/README.md)
- [当前优先级与任务入口](docs/MVP-EXECUTION-PLAN.md)
- [产品需求](PRODUCT-REQUIREMENTS.md) · [领域术语](CONTEXT.md)
- [宠物作者指南](packages/pet-runtime/ARTIST-GUIDE.md)
- [工程规则](AGENTS.md) · [GitHub 工作流](.agents/skills/github-workflow/SKILL.md)

本地构建和自动化测试不等于原生交互、跨机器或正式发布验收。真实配置读写、模型请求、推送及线上仓库操作分别确认授权；生产签名、公证和完整隔离验收仍不作为已通过能力宣传。
