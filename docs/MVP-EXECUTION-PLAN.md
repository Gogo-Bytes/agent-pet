# 当前 MVP 执行计划

目标是单用户、本机 macOS 上可独立运行的 Agent Pet，先完善 pi、Claude Code、Codex CLI 的被动观察，再推进后续功能。当前行为见[产品需求](../PRODUCT-REQUIREMENTS.md)，版本和能力见各 [Provider 模块](README.md#agent-接入)。不以目录、自动化通过或局部用户确认推导所有宿主、事件和原生场景均已支持。

## 当前优先级

**动态状态、阻塞和验收结果只在对应 Issue 维护**，本文仅保留优先级与入口：

### 收尾验收（代码已入 `main`，待真机/用户效果验收）

1. [#17 持续状态动画 in / loop / out](https://github.com/Gogo-Bytes/agent-pet/issues/17)。播放器已入 `main` 且应用内离线试播通过，待真实 Agent 驱动桌面效果验收；[确认设计](PET-ANIMATION-TRANSITIONS.md)仅覆盖 `idle`、`working`、`dragging`。
2. [#32 按标准行为收敛桌面和首页反馈](https://github.com/Gogo-Bytes/agent-pet/issues/32)。主体已入 `main`，仅余真实 Claude 会话 `WebFetch` 专项补验。

### 近期主线（macOS 本地 MVP 日用化与能力收口）

3. [#27 macOS 日用收尾：恢复、多窗口、系统集成与资源表现](https://github.com/Gogo-Bytes/agent-pet/issues/27)。下一项主要工程推进项，先盘点已有实现、待用户确认项与已知缺陷，收敛为可稳定日用的独立 `.app`。
4. [#25 现有 Agent：明确业务能力与版本支持，规划安装方式兼容扩展](https://github.com/Gogo-Bytes/agent-pet/issues/25)。基于 [#35](https://github.com/Gogo-Bytes/agent-pet/issues/35) 的准入规则补齐支持矩阵，按需选择最小扩展范围。
5. [#24 讨论动画触发项的单次与循环播放策略](https://github.com/Gogo-Bytes/agent-pet/issues/24)。设计讨论项，建议在 [#17](https://github.com/Gogo-Bytes/agent-pet/issues/17) 桌面验收后复评。

### 中远期扩展（按目标方向选做）

6. [#29 宠物资产维护：升级、备份、迁移与恢复方案](https://github.com/Gogo-Bytes/agent-pet/issues/29)。先确认最小产品范围，不默认建设商店或云同步。
7. [#28 新 Agent／宿主调研：Antigravity CLI 与 Codex、Antigravity 桌面端](https://github.com/Gogo-Bytes/agent-pet/issues/28)。只读调研，先取得官方观察入口与隐私边界证据，再决定首个目标。
8. [#30 桌面产品分发：签名、安装、升级与卸载](https://github.com/Gogo-Bytes/agent-pet/issues/30)。依赖 [#27](https://github.com/Gogo-Bytes/agent-pet/issues/27) 独立 `.app` 日用验收通过后启动。
9. [#26 Windows 平台适配与首个 Agent 接入闭环](https://github.com/Gogo-Bytes/agent-pet/issues/26)。待 macOS 主链路定型后选定首个 `Windows x64 + Provider` 闭环启动。

### 阻塞 / 冻结项

- [#16 Provider 细类来源阻塞：业务重试与输出限制](https://github.com/Gogo-Bytes/agent-pet/issues/16)。出现新的可靠契约或获准改变接入范围时再恢复，不阻塞上述任务。依据见[版本化来源与能力限制](PROVIDER-ANIMATION-EVIDENCE.md)；没有可靠事实就保持未知，不更换 SDK/RPC 宿主或解析正文补信号。

已完成范围入口：[#15 Provider 增量验收](https://github.com/Gogo-Bytes/agent-pet/issues/15)、[#19 Codex 预览与目标变化处理](https://github.com/Gogo-Bytes/agent-pet/issues/19)（PR #21）；[#20 界面文案与交互清理](https://github.com/Gogo-Bytes/agent-pet/issues/20)（PR #23、#37、#38）；[#31 桌宠标准行为定义](https://github.com/Gogo-Bytes/agent-pet/issues/31)、[#33 pi 双会话动画去重](https://github.com/Gogo-Bytes/agent-pet/issues/33)（PR #34）；[#35 CLI 版本校验与连接准入](https://github.com/Gogo-Bytes/agent-pet/issues/35)（PR #36）；[#22 原生验收工具窗口定位](https://github.com/Gogo-Bytes/agent-pet/issues/22)（已确认非产品缺陷并关闭）。历史未测边界保留在对应 Issue，不将关闭或合入扩大为全部场景通过或已发布。

**离线素材制作与拼接暂停。** 不继续用户模型的其他尾段修订或 Blender 拼接；这不同于已经确认、等待真机验收的 #17 播放器功能。不得自动修改、安装、重绑或上传用户模型。

## 尚未迁入 Issue 的范围

原列其余后续工作均已迁入上方 [#25](https://github.com/Gogo-Bytes/agent-pet/issues/25)–[#30](https://github.com/Gogo-Bytes/agent-pet/issues/30)。当前仅保留尚未单独立项的生产安全延期项：

- **生产安全与完整 D6**：跨用户 / socket ACL / peer 身份、原生 syscall 故障、持久性、依赖安全审计及需授权升级；要求见[安全边界](SECURITY-BOUNDARIES.md)。自动 repair/reset/revoke-all 仍未批准、未实现，正式发布前随 [#30](https://github.com/Gogo-Bytes/agent-pet/issues/30) 核对门槛。

## 不变的执行与权限边界

- 只观察，不启动、接管、审批或控制 Agent；不采集 prompt、响应、工具正文或 transcript。秘密不进入 Renderer、日志、诊断、提交或公共应用包。
- 真实目标操作前明确**精确目标、读取/写入范围、变更预览、生效条件、撤回方式**并取得授权。只读同意不是部署许可，旧命令/旧批准不是当前操作授权；Agent/模型请求、日常配置、依赖安装/升级、系统设置与发布分别核对范围。
- 未知文件、用户修改、凭据、配置及不确定残留必须保留。停止观察不等于卸载运行中的扩展，清理或持久化失败不能报告完全成功。
- **完整 D6 仍 BLOCKED。** 生产安全与正式发布门槛不决定本地 MVP 排期，但不能删除 guard、绕过 `acl-unverified`、接入测试 policy 或宣称这些要求已通过。
- 桌面和首页仅展示在线且显式绑定的配置，离线/解绑立即移除；`attention` 仅回退、`disconnected` 无自动可见载体，latest-wins 不保证每个短反馈完整播出。改变这些规则需新的产品决定。
- 实现与验证按[工程规则](../AGENTS.md)执行；文档检查不冒充功能验收，真实业务操作、GPU与用户验收分别判断。阶段本地提交不等于推送、PR、合并、关闭 Issue 或发布授权。
