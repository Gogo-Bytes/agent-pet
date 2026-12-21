# 文档导航

从 [MVP 执行计划](MVP-EXECUTION-PLAN.md) 查看当前优先级，跟随其中的 Issue 链接查看进度与验收记录。

全仓架构和安全边界放在仓库根目录。专项设计与对应模块放在一起，由本页统一索引。更新设计时请同步检查模块文档和本页链接。

## 产品与架构

- [产品需求与交互原则](../PRODUCT-REQUIREMENTS.md) · [领域术语](../CONTEXT.md)
- [前端功能说明与原型设计交接](FRONTEND-FUNCTIONAL-SPEC.md)：页面、流程、状态、桌宠、系统入口及设计边界，可直接交给设计 Agent
- [界面内容设计规范](../apps/desktop/src/renderer/management/UI-CONTENT-DESIGN.md)：文案取舍、信息层级、授权与无障碍边界
- [架构设计](../ARCHITECTURE.md) · [Three.js 场景与 HTML 控件 ADR](../apps/desktop/src/renderer/SCENE-AND-CONTROLS.md)
- [安全与数据保护边界](../SECURITY-BOUNDARIES.md)：权限、文件所有权、managed 生命周期、D6/发布限制
- [桌面开发与本地构建](../apps/desktop/README.md)
- [工程规则](../AGENTS.md) · [GitHub 工作流](../.agents/skills/github-workflow/SKILL.md)

## Agent 接入

- [pi 扩展](../integrations/pi-extension/README.md) · [pi Adapter/休眠 managed 核心](../packages/adapter-pi/README.md)
- [Claude hooks](../integrations/claude-hooks/README.md) · [Codex hooks](../integrations/codex-hooks/README.md) · [Antigravity CLI hooks](../integrations/antigravity-hooks/README.md) · [共享 hook runtime](../integrations/hook-runtime/README.md)
- [业务重试与输出限制的版本化来源](../integrations/PROVIDER-CAPABILITIES.md)
- [Codex 错误事实边界](../integrations/codex-hooks/ERROR-FEEDBACK-LIMIT.md)

## 宠物资产与播放

- [作者指南](../packages/pet-runtime/ARTIST-GUIDE.md)：包格式、预算、可选映射及自然循环制作
- [触发能力表](../packages/pet-runtime/TRIGGER-MAPPING.md)：Provider 事实、本地输入、回退与播放限制
- [持续状态 in / loop / out](../apps/desktop/src/renderer/shared/ANIMATION-TRANSITIONS.md)：空闲、工作、拖动的阶段映射与中断规则
- [内置素材与生成器](../packages/pet-runtime/assets/README.md) · [依赖补丁边界](../patches/README.md)

真实目标操作须按 [MVP 计划](MVP-EXECUTION-PLAN.md#不变的执行与权限边界)单独授权。记录能力时应注明宿主版本、观察范围和实际验收结果。
