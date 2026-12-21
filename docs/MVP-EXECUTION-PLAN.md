# 当前 MVP 执行计划

目标是在单用户、本机 macOS 上独立运行 Agent Pet。优先完善 pi、Claude Code、Codex CLI 和 Antigravity CLI 的被动观察与桌宠日用体验。行为见[产品需求](../PRODUCT-REQUIREMENTS.md)，能力与安装方式见[各 Provider 模块](README.md#agent-接入)。

## 当前优先级

动态进度、阻塞和验收结果以对应 Issue 为准。下列 PR 是实现入口，合入不代表所有宿主、原生场景或发行包均已验收。

### 桌面宿主与安装兼容

1. [#45 Codex Desktop](https://github.com/Gogo-Bytes/agent-pet/issues/45) · 桌面会话送达、状态映射与独立 CLI 共存
2. [#25 Claude Code 安装兼容](https://github.com/Gogo-Bytes/agent-pet/issues/25) · 官方独立安装与 Homebrew Cask · [CLI 准入规则](../PRODUCT-REQUIREMENTS.md#cli-版本与连接准入) · [PR #41](https://github.com/Gogo-Bytes/agent-pet/pull/41)
3. [#46 Antigravity Desktop](https://github.com/Gogo-Bytes/agent-pet/issues/46) · App 事件来源、配置归属与会话退出

复用 [#28 调研](https://github.com/Gogo-Bytes/agent-pet/issues/28)、[PR #40](https://github.com/Gogo-Bytes/agent-pet/pull/40) 和已有 CLI 验收证据。桌面端按[宿主证据](../integrations/PROVIDER-CAPABILITIES.md)核对事件来源，再按[标准行为](../PRODUCT-REQUIREMENTS.md#桌宠的标准行为)验证实际送达的状态。

### macOS 日用收尾

4. [#32 桌面和首页反馈](https://github.com/Gogo-Bytes/agent-pet/issues/32) · [标准行为](../PRODUCT-REQUIREMENTS.md#桌宠的标准行为) · [触发能力](../packages/pet-runtime/TRIGGER-MAPPING.md)
5. [#27 独立应用恢复、多窗口、系统集成与资源表现](https://github.com/Gogo-Bytes/agent-pet/issues/27) · [PR #39](https://github.com/Gogo-Bytes/agent-pet/pull/39)

### 后续产品能力与平台

6. [#24 单次与循环播放策略](https://github.com/Gogo-Bytes/agent-pet/issues/24)。结合 [#17](https://github.com/Gogo-Bytes/agent-pet/issues/17) 的持续状态动画讨论播放、打断与恢复。
7. [#29 宠物资产升级、备份、迁移与恢复](https://github.com/Gogo-Bytes/agent-pet/issues/29)。先确认最小范围，不默认建设商店或云同步。
8. [#30 桌面产品签名、安装、升级与卸载](https://github.com/Gogo-Bytes/agent-pet/issues/30)。依赖 [#27](https://github.com/Gogo-Bytes/agent-pet/issues/27) 独立 `.app` 日用验收通过。
9. [#26 Windows 适配与首个 Agent 接入](https://github.com/Gogo-Bytes/agent-pet/issues/26)。待 macOS 主链路定型后选定首个 Windows 版本、架构和 Provider。

### 阻塞 / 冻结项

- [#16 Provider 细类来源阻塞：业务重试与输出限制](https://github.com/Gogo-Bytes/agent-pet/issues/16)。出现新的可靠契约或获准改变接入范围时再恢复，不阻塞上述任务。依据见[版本化来源与能力限制](../integrations/PROVIDER-CAPABILITIES.md)；没有可靠事实就保持未知，不更换 SDK/RPC 宿主或解析正文补信号。
- **离线素材制作与拼接暂停。** 不继续用户模型的尾段修订或 Blender 拼接，不自动修改、安装、重绑或上传用户模型。

## 已交付范围入口

- Agent 接入与预览 · [#15](https://github.com/Gogo-Bytes/agent-pet/issues/15)、[#19](https://github.com/Gogo-Bytes/agent-pet/issues/19)、[#35](https://github.com/Gogo-Bytes/agent-pet/issues/35)
- 标准行为、会话去重与阶段动画 · [#31](https://github.com/Gogo-Bytes/agent-pet/issues/31)、[#33](https://github.com/Gogo-Bytes/agent-pet/issues/33)、[#17](https://github.com/Gogo-Bytes/agent-pet/issues/17)
- 界面文案、连接确认与撤回、客户端交互 · [#20](https://github.com/Gogo-Bytes/agent-pet/issues/20)、[PR #42](https://github.com/Gogo-Bytes/agent-pet/pull/42)、[#43](https://github.com/Gogo-Bytes/agent-pet/issues/43)（[PR #44](https://github.com/Gogo-Bytes/agent-pet/pull/44)）
- 原生验收工具的窗口定位限制见 [#22](https://github.com/Gogo-Bytes/agent-pet/issues/22)，不列为产品缺陷。

## 尚未迁入 Issue 的范围

原列其余后续工作均已迁入上方 [#25](https://github.com/Gogo-Bytes/agent-pet/issues/25)–[#30](https://github.com/Gogo-Bytes/agent-pet/issues/30)。当前仅保留尚未单独立项的生产安全延期项：

- **生产安全与完整 D6**：跨用户 / socket ACL / peer 身份、原生 syscall 故障、持久性、依赖安全审计及需授权升级；要求见[安全边界](../SECURITY-BOUNDARIES.md)。自动 repair/reset/revoke-all 仍未批准、未实现，正式发布前随 [#30](https://github.com/Gogo-Bytes/agent-pet/issues/30) 核对门槛。

## 不变的执行与权限边界

- 只观察，不启动、接管、审批或控制 Agent；不采集 prompt、响应、工具正文或 transcript。秘密不进入 Renderer、日志、诊断、提交或公共应用包。
- 真实目标操作前明确**精确目标、读取/写入范围、变更预览、生效条件、撤回方式**并取得授权。只读同意不是部署许可，旧命令/旧批准不是当前操作授权；Agent/模型请求、日常配置、依赖安装/升级、系统设置与发布分别核对范围。
- 未知文件、用户修改、凭据、配置及不确定残留必须保留。停止观察不等于卸载运行中的扩展，清理或持久化失败不能报告完全成功。
- **完整 D6 仍 BLOCKED。** 生产安全与正式发布门槛不决定本地 MVP 排期，但不能删除 guard、绕过 `acl-unverified`、接入测试 policy 或宣称这些要求已通过。
- 桌面和首页仅展示在线且显式绑定的配置，离线/解绑立即移除；`attention` 仅回退、`disconnected` 无自动可见载体，latest-wins 不保证每个短反馈完整播出。改变这些规则需新的产品决定。
- 实现与验证按[工程规则](../AGENTS.md)执行；文档检查不冒充功能验收，真实业务操作、GPU与用户验收分别判断。阶段本地提交不等于推送、PR、合并、关闭 Issue 或发布授权。
