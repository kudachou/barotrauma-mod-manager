# 社区风险标记

这个目录是「社区多人举报」的公开数据源。它不是病毒数据库，也不是人工确认的安全结论。

## 举报怎么提交

- 玩家在 GitHub 的 Issue 页面选择「社区风险举报」表单提交；管理器**没有**上传、自动创建 Issue 或写仓库的能力。
- 表单字段：工坊 ID（纯数字）、内容指纹、问题类别、判断依据、确认勾选。普通 bug / 功能 Issue 不参与汇总。
- 提交前在管理器「安全检查」→ 目标工坊 mod 卡片底部的「社区风险举报（手动）」点「复制指纹」。
- 同一 GitHub 账号对同一指纹只算一票；默认在 90 天滚动窗口内至少 3 个不同 GitHub 账号举报才发布。阈值和窗口在 `.github/workflows/community-risk.yml` 的 `COMMUNITY_REPORT_THRESHOLD` / `COMMUNITY_REPORT_WINDOW_DAYS` 里调整。
- 关闭或编辑 Issue 后，下一次 issue 事件或每天的计划任务会重建 feed；超过窗口的报告自动过期。客户端也会按 `lastReportedAt` 过滤过期条目。

## 自动发布

`.github/workflows/community-risk.yml` 在 issue 创建/编辑/关闭/重新打开/删除/转移时运行，并由每天一次的 schedule 兜底。它只读开放 Issue，解析约定表单，按内容指纹、独立 GitHub 账号和时间窗口汇总。

工作流分两个 job：`build` 只有 `contents: read` 和 `issues: read`，把校验后的 feed 作为 artifact 上传；`publish` 只有在需要提交时拥有 `contents: write`，只写 `community/feed.json`。工作流不使用 Issue 标题/正文拼命令或提交信息，不执行其中的代码/链接，也不把举报原文放进 feed。

GitHub Issue Form 只做必填项和下拉选项约束（它不支持正则校验）；工坊 ID 与 64 位十六进制指纹的格式由 `scripts/community-feed.cjs` 在服务端重新严格校验，不合格的 Issue 不计票、不会进入 feed。

反馈给客户端的数据只包括：指纹、状态、计数、首末举报时间、工坊 ID、证据 Issue 编号。`issueNumbers` 最多列 20 个编号，`reportCount` 是窗口内独立账号数；完整证据仍只在 GitHub Issue 原页面。

## 固定地址与边界

- 客户端默认读取 `https://raw.githubusercontent.com/kudachou/barotrauma-mod-manager/main/community/feed.json`（见 `electron/services/communityrisk.js`）。仓库改名或默认分支变化时需要更新客户端。
- 发布到 `main` 需要仓库允许 Actions 的 `GITHUB_TOKEN` 写入内容；若分支保护禁止，工作流会失败，需要由仓库管理员调整规则。Actions 使用 GitHub 托管 runner，不需要额外的服务器或仓库 Secret。
- 公开仓库的 Issue 区可能收到垃圾报告。自动汇总只能按账号和格式去重，不能证明每个举报者都是善意用户；因此客户端显示的是「社区多人举报」，不是「已确认病毒」。软件不自动删除 mod、不阻止启动，用户可以自行核查证据或使用本地白名单。
- 当前没有人工审核队列、申诉判决或永久黑名单。撤销方式：关闭对应 Issue；让报告超过窗口；或由维护者把阈值/窗口调高后重新运行工作流。误报和恶意刷票只能减轻，不能保证完全避免。
- 重新运行：Actions 页面选择 `Community risk feed` → `Run workflow`，或 push/local 用 `GITHUB_TOKEN` 和 `GITHUB_REPOSITORY` 运行 `node scripts/community-feed.cjs --out community/feed.json`。
- **首次启用**：本仓库工作区里的 Issue 表单、工作流与种子 `feed.json` 必须实际提交并 push 到默认分支 `main`，GitHub 才会显示该表单并运行工作流；只在本地时客户端固定 URL 可能 404/仍是旧数据。到 Actions 页面确认工作流已启用；仓库设置 `Settings → Actions → General` 的 Workflow permissions 或分支保护不能禁止 `GITHUB_TOKEN` 写内容，否则 `publish` 会失败（不要为绕过保护而降低安全设置；可由维护者手动合并 feed 更新）。不需要额外的服务器或仓库 Secret。
