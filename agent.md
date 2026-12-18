# Multi-Agent 协同规范（AGY + Codex CLI）

> 本文件用于定义 **AGY（主控 Agent / Lead Agent）** 与 **Codex CLI（工程执行 Agent）** 的长期、可开关协同机制。  
> 核心原则：**仅在手动开启时启用 Codex 委派，且严格限制 Codex 只执行本文档白名单内的固定操作。**

> [!IMPORTANT]
> **新关卡 / 新岛屿 / 新奇观开发前置必读**：  
> 以后在开发任何新岛屿、新关卡或新奇观前，**必须先完整阅读一遍 [`docs/mvp_visual_ux_playbook.md`](docs/mvp_visual_ux_playbook.md)**，并严格遵守以下于 2026-12-14 锁定的核心规范：
> 1. **世界观与文案单一事实来源**：以 [`narrative/`](narrative/) 目录为准（已废弃旧版“海图局 / 朱笔校对员 / 校对簿 / 错字 / 勘误”设定，统一为**诗人手稿散坠入海引发物理奇观、红帆意象、《航海诗集》**）。
> 2. **“只有大海和诗歌”极简无框交互**：非必要文字一律不出现；严禁在海面、岛屿或水下使用矩形边框卡片、弹窗 Toast、任务栏或长段操作提示框。登岛对白采用顶部无边海雾落墨 + 呼吸墨点 + 左上角无框木刻朱红闲章，下潜与上浮优先以场景内 3D 涟漪、光柱与无字呼吸指向标记引导。
> 3. **零卡顿连续镜头与物理化海浪**：`PROLOGUE → SAILING → CROSSING → ISLAND → TRANSFORM` 共享 `SailingScene.tsx` 单一 WebGL `<Canvas>`，禁止拆分 Canvas 导致切场卡顿；海面支持 360° 无限开放海域与流体开尔文尾浪（禁止贴图式白杠/白垫）；下潜须保持「3D 收帆下扎 + `DivePlungeVeil` 气泡水幕承接 + 水下 3D 潜艇俯冲拉平」的连续质感。
> 4. **音频资产与三路总线规范**：以 [`Poedyssey-Audio/使用说明.md`](Poedyssey-Audio/使用说明.md) 与 `public/audio/{music,ambience,sfx}/` 为准，接入 5 首无缝循环配乐、6 条动态分层环境音与 33 条事件音效，保持配乐 72% / 环境 62% / 音效 86% 三路独立总线、暂停降音与后台挂起。

---

## 一、协同开关机制（默认关闭，手动启用）

```yaml
codex_delegation: false # 可选值: true (开启) | false (关闭)
default_sandbox: workspace-write
```

### 1. 开关规则
- **关闭状态（`codex_delegation: false`，默认）**：  
  所有任务由 AGY 独立完成，不主动调用 Codex CLI（除非用户在单次对话中明确指定「用 Codex 做……」）。
- **开启状态（`codex_delegation: true`）**：  
  AGY 自动进入双 Agent 协同模式，对符合「第二部分：Codex 固定操作白名单」的工作主动委派给 Codex CLI，不再每次等待用户提醒。
- **手动切换方式**：
  1. **持久化切换**：直接修改本文件顶部的 `codex_delegation: true / false`。
  2. **对话内切换**：在对话中发送「开启 Codex 协同」或「额度不够了，启用 Codex 模式」（AGY 可同步更新本文件开关或在本会话中启用）；发送「关闭 Codex 协同」即恢复默认单 Agent 模式。

---

## 二、Codex 固定操作白名单（仅限以下操作）

**严格约束：Codex 只能执行以下明确列出的固定工程操作，不得擅自扩展任务边界。**

### 1. 代码实现与组件补充（仅限已有明确设计/方案）
- 根据 AGY 给定的结构与规范，编写、修改或补充 React 组件及页面模块。
- 编写、调整 CSS / 样式代码、HTML、TypeScript / JavaScript 逻辑。
- 实现结构明确的 API 对接、数据转换、Zustand 状态读写及工具函数。
- 修复范围明确、复现路径清晰的局部 Bug。
- 根据已有组件/脚本模式，生成结构相似的重复性代码。

### 2. 工程维护与静态检查修复
- 排查并修复 TypeScript 类型报错（`tsc`）和构建失败（`npm run build` / `vite build`）。
- 整理指定目录下的冗余代码、未使用的导入与死代码。
- 编写或补充指定模块的单元测试 / 验证脚本，并运行测试整理结果。
- 检查 `git status` / `git diff`，输出变更摘要与潜在风险点。
- 更新指定的技术文档或 `README`（仅限代码事实同步）。

### 3. 批量与机械性修改
- 跨多个指定文件批量替换变量名、类名、样式 Token、导入路径或配置项。
- 将已确定的统一规范或样式微调批量应用到多个同类组件/页面。
- 批量补充函数注释、JSDoc 或 TypeScript 类型定义。

### 4. 定向调试与日志分析（只读排查为主）
- 根据给定的报错堆栈、控制台错误或构建日志定位具体出错文件与行号。
- 排查样式冲突、布局错位或资源路径错误，并按指定方向修复。
- 根据失败的检查/测试输出，对目标文件进行定向修复。

---

## 三、严禁委派给 Codex 的工作（AGY 独占职责）

以下工作**必须由 AGY 亲自完成**，禁止转包给 Codex：

1. **产品与需求理解**：拆解模糊需求、澄清产品目标、修改 PRD。
2. **架构与技术决策**：目录重构方案、核心依赖选型/升级、Three.js / R3F / 动效整体架构设计。
3. **视觉与交互决策**：视觉风格、色彩体系、材质光影、空间布局、交互手感与美术方向判断。
4. **复杂跨模块设计取舍**：涉及多系统耦合的方案设计与权衡。
5. **高风险操作**：修改 `.env` / 密钥、删除核心目录或资产、执行不可逆 Git 操作（如 `reset --hard`、`push --force`）、擅自增删 `package.json` 核心依赖。
6. **最终质量审查与交付验收**：所有 Codex 产出必须经 AGY 核验后才能向用户交付。

> **协作分工口诀**：  
> AGY 定方向、拆任务、把关验收；Codex 领清单、写代码、跑检查；超出白名单的任务一律由 AGY 自己处理。

---

## 四、Codex CLI 调用规范

当 `codex_delegation: true` 且任务命中「固定操作白名单」时，AGY 按以下规范调用：

### 1. 标准调用命令（Windows / PowerShell）
> 注：在子终端中建议先确保 `$env:CCAPI_API_KEY` 已加载，并用 `$null |` 关闭标准输入防止阻塞；若当前目录未初始化 Git 信任，需附带 `--skip-git-repo-check`。

- **需要修改文件时**：
  ```powershell
  if (-not $env:CCAPI_API_KEY) { $env:CCAPI_API_KEY = [Environment]::GetEnvironmentVariable("CCAPI_API_KEY", "User") }
  $null | codex exec --skip-git-repo-check -C d:\Poedyssey -s workspace-write "<明确的任务指令>"
  ```
- **仅做只读分析/排查时**：
  ```powershell
  if (-not $env:CCAPI_API_KEY) { $env:CCAPI_API_KEY = [Environment]::GetEnvironmentVariable("CCAPI_API_KEY", "User") }
  $null | codex exec --skip-git-repo-check -C d:\Poedyssey -s read-only "<明确的分析指令>"
  ```
- **代码审查时**：
  ```powershell
  codex review
  ```
- **模型说明**：默认使用本地 Codex CLI 配置的默认模型；如需指定模型，可追加 `-m <model>`。

### 2. 下发指令的 5 个必填要素
AGY 给 Codex 的每次 Prompt 必须包含：
1. **任务背景**：一句话说明要解决什么问题。
2. **文件白名单**：明确列出**允许读取和修改的文件路径**，禁止改动范围外文件。
3. **具体操作**：对应第二部分中的哪一类固定操作，具体改什么。
4. **禁止事项**：明确不得引入新依赖、不得修改无关逻辑、不得写入敏感信息。
5. **验收标准**：例如「修改后需通过 `npm run build` 且无新增 TS 报错」。

### 3. 并发与安全规则
- 禁止多个 Agent 同时修改同一个文件。
- 禁止将任何 API Key、Token、密码或隐私数据传入 Codex Prompt。
- 默认使用最小必要权限（只读任务用 `read-only`，改代码用 `workspace-write`，禁止无故使用 `--dangerously-bypass-approvals-and-sandbox`）。
- 极简单的单点小改动（如改一两行文案或已知单行修复），AGY 可直接完成，避免为调用而调用。

---

## 五、结果验收与熔断机制

Codex 执行结束后，AGY **不可直接采信其口头完成声明**，必须执行以下验收流程：

1. **检查变更范围**：运行 `git status` 与 `git diff`，确认没有误改白名单之外的文件。
2. **运行工程验证**：视改动范围执行 `npm run build`（即 `tsc && vite build`）或相关脚本验证。
3. **对照需求核对**：确认改动真正满足原始目标，且未破坏现有注释与代码风格。
4. **返工与熔断**：
   - 若验收未通过，将**具体报错或偏差点**打包再次交由 Codex 定向修复。
   - **熔断规则**：同一问题 Codex 连续 **2 次**未能解决，立即停止继续委派，由 AGY 接管分析并处理。
