# 潜渊症 Mod 管理器 —— 交接文档

> 这份文档是给「下一个接手的人 / 下一个 AI 对话」看的。目标：读完它就能继续干活，
> **不需要重新翻代码，也不需要重新推导下面已经验证过的结论**（那些结论都标了证据）。
>
> 最后更新：v0.4.4 之后（DLC 支持、手动安全检查页、检测范围选项、安全页的白名单 / 统计按钮筛选 / 需复核折叠，以及社区风险标记自动汇总）。这些改动已提交并推送到 main（功能提交 `a8ef730`）；社区风险源已部署并完成首次公开流程实测，见 §4.10；随后新增独立的「未开评论区」提醒类别（功能提交 `fab9efa`，已推送到 main，见 §4.11），并将两条构建线统一升到 **0.4.5**，已构建并校验完整版与创意工坊版安装包（版本提交 `20c5e89`）；未创建 tag 或 GitHub Release，上传由用户完成。

---

## 0. 30 秒摘要

- **是什么**：替换潜渊症（Barotrauma）自带 mod 管理器的桌面工具。Electron 33 + React 18 + TS + Vite 5，无 UI 框架、手写暗色 CSS。
- **在哪**：仓库 `D:\DSH\barotrauma-mod-manager`（工作区根是 `D:\DSH`，仓库在子目录里）。GitHub：`kudachou/barotrauma-mod-manager`。
- **现状**：`package.json` 版本 **0.4.5**（待用户上传发布；GitHub 最新已发布仍为 v0.4.4）。**DLC 支持 + 手动安全检查页 + 社区风险标记** 改动已提交并推送到 main（功能提交 `a8ef730`，含 `plugin.assembly` 插件程序集需复核规则、安全页的「已启用 / 未启用」检测范围选项、「安全白名单 / 可点击的高关注与需复核统计筛选 / 每 mod 4 条需复核折叠」、只读 GitHub 社区风险源、内容指纹、手动举报辅助和 GitHub Actions 汇总）。Actions 随后两次自动提交 `community/feed.json`（最新 `1865b93`，工作区已同步且干净）；相关自检通过，见 §4.9–§4.10。随后又实现了独立于静态风险计数的「未开评论区」提醒类别（`test-security-ui.cjs` 172 PASS），已随本次改动提交并推送到 main，见 §4.11。
- **在做的事**：等用户上传 v0.4.5；**Release 由用户自行推送**，助手未创建 tag、Release 或上传任何附件。社区 Issue 表单和 workflow 已在 GitHub main 生效，首次公开测试（Issue #1，已关闭清理）的 build/publish 均成功，见 §4.10；上面 §6 仍有之前留下的待用户拍板的问题。
- **0.4.5 发布包（已构建，待用户上传）**：`release/barotrauma-mod-manager-setup-0.4.5.exe`（82,151,494 字节，SHA-256 `BFD4D60213F93F4FF8AEB6B5E07694DE67BAB885EDD005A2E49CA7EB04FC566D`）+ `latest.yml` + 同名 `.blockmap`；`release-ws/barotrauma-mod-manager-workshop-setup-0.4.5.exe`（82,146,381 字节，SHA-256 `63DFBBA67332DC3688F40ECBA6621CA02AF866ABAE9205FDD9C2935BBC72E93B`，无 `latest.yml`）。两条 `pack` 脚本均 exit 0、自动校验产物通过；两个 asar 都含独立「未开评论区」代码；工坊上传目录 `release-ws/workshop-upload/item-to-upload/` 已用同一安装包重新汇总，`publication.json` 的 0.4.2 仍是上次线上记录，未改写。
- **最容易踩的坑**：本机沙箱（§2）和「不许碰游戏真实文件」（§2 末尾）。

---

## 1. 仓库、命令、发布

### 1.1 技术栈

| 层 | 用的东西 |
| --- | --- |
| 桌面壳 | Electron 33（`electron/main.js`、`preload.js`、`protocol.js`） |
| 界面 | React 18 + TypeScript + Vite 5，手写 CSS（`src/styles.css`） |
| 打包 | electron-builder + NSIS（oneClick、perMachine=false、按用户安装） |
| 自动更新 | electron-updater 6，GitHub Releases provider |
| 后端 | 纯 Node 的 `electron/services/*.js`，全部走 IPC；不引第三方运行时依赖（只有 electron-updater） |
| 自检 | 自家 `scripts/*.cjs`（Node 断言脚本 + 真跑 Electron 的端到端脚本） |

### 1.2 命令

```powershell
cd D:\DSH\barotrauma-mod-manager

pnpm install          # 依赖
pnpm dev              # Vite 开发服务器（127.0.0.1:5273；浏览器直接看界面，无 window.api 时回落 mock）
pnpm build            # 只构建前端到 dist/
pnpm start            # 用 dist/ 起 Electron（需要先 pnpm build）
pnpm app              # build + 起 Electron
pnpm pack             # build + electron-builder（产物在 release/）
```

带**真实后端**的开发模式（会读写游戏目录，谨慎）：

```powershell
pnpm dev                                                                    # 一个终端
$env:VITE_DEV_SERVER_URL='http://127.0.0.1:5273'; pnpm exec electron .        # 另一个终端
```

### 1.3 自检（改动后必须跑，见 §5）

```powershell
node scripts/test-backend.cjs                    # 后端逻辑，合成样本，不依赖本机数据（361 PASS）
node scripts/test-dlc-security.cjs                # 本次：DLC 识别/保留 + 安全检查后端 + 白名单存储（110 PASS；合成样本，评论区注入 fetch，不联网）
node scripts/test-community-risk.cjs               # 本次：内容指纹、Issue Form 解析/去重/阈值/窗口、feed 校验、last-good 缓存降级（52 PASS；全部合成，不联网）
node scripts/test-preview.cjs                    # 封面服务（需要联网，7 处断言）
pnpm exec electron scripts/smoke-app.cjs         # 端到端冒烟（真实目录，只读）
pnpm exec electron scripts/shots.cjs             # 界面截图 + 滚动/交互校验
pnpm exec electron scripts/test-desc-scroll.cjs  # 工坊描述真的能滚（发真实滚轮事件）
pnpm exec electron scripts/test-apply-ui.cjs     # 应用到游戏：点一次界面就刷新（15）
pnpm exec electron scripts/test-saves-ui.cjs     # 存档页（32）
pnpm exec electron scripts/test-security-ui.cjs  # 安全页手动触发、两范围、白名单单个/批量/持久化、筛选、4↔5 折叠、只读、DLC 展示、评论区不联网桩（含「未开评论区」类别后 172 PASS）
pnpm exec electron scripts/test-community-ui.cjs # 本次：社区风险面板、扫描后按指纹匹配/不符/过期、证据链接、离线降级、复制指纹；社区/评论/外链 IPC 用合成桩（38 PASS，隔离目录）
pnpm exec electron scripts/test-sync-ui.cjs      # 工坊更新同步进游戏（28）
pnpm exec electron scripts/test-share-ui.cjs     # 合集导入导出 + 未订阅清单（16）
pnpm exec electron scripts/test-browse-ui.cjs    # 浏览工坊：没 key / key 失效（15）
pnpm exec electron scripts/test-compare-ui.cjs   # 本地↔工坊互操作：覆盖/复制/删 mod（61），含越界删除防护
pnpm exec electron scripts/test-csp.cjs          # CSP 不拦界面需要的资源（工坊图要走 CDN，12）
pnpm exec electron scripts/test-i18n-ui.cjs      # 界面语言：工坊版可切/记得住，完整版锁死中文
pnpm exec electron scripts/test-cover-ui.cjs         # 设置封面：对话框停在 mod 文件夹 + 刷新不丢 + 恢复默认（26）
pnpm exec electron scripts/test-rename-ui.cjs        # 自定义显示名 + 恢复默认名字（31）
pnpm exec electron scripts/test-collections-ui.cjs # 合集页列表/卡片两种视图 + 分类标签 + 不重叠（35）
pnpm exec electron scripts/test-collections-drag-ui.cjs # 合集拖拽排序：拖拽中滚轮 / 贴边自动滚动 / 落点 / 还原 / 切合集（50）
node scripts/compare-mod-dirs.cjs "<A>" "<B>"    # 诊断：两个 mod 目录是否字节一致
```

- `test-*.cjs` 用**隔离的 `userData` + 临时目录**跑真实 IPC，**不会**碰游戏目录。
- 本次新增的 `test-dlc-security.cjs`（110 个 PASS）和 `test-security-ui.cjs`（155 个 PASS）也只用合成样本：后者把 `security:comments` IPC 换成不联网桩；不要为了「验证得真一点」去点真实工坊页面或写真实游戏目录。
  不要在仓库里写入真恶意样本或可直接执行的下载命令；规则样本用字符串拼接在临时目录里生成，跑完删除。
- 本次新增的 `test-community-risk.cjs`（52 PASS）不联网；`test-community-ui.cjs`（38 PASS）把 `security:community:get` 和 `security:comments` 换成合成桩，`security:fingerprint` 包装真实指纹实现并计数，`shell:openExternal` 也换成记录 URL 的桩，不打开浏览器。旧的 `test-security-ui.cjs` 增加了「社区 feed 不可用」桩，仍为 155 PASS。这些自动测试本身不访问真实 GitHub；真实远端流程的首次手测记录见 §4.10。**不要在日常自动测试里发 Issue、push 或写真实 userData。**
- 临时目录统一走 `scripts/_tmpdir.cjs` 的 `freshDir()`。以前每个脚本都在模块顶层
  `rmSync` 固定目录，上一次跑被强行中断时 Chromium 的 GPU 缓存还锁着，`rmSync` 抛的
  EPERM 没人接，会弹「主进程崩溃」错误框（`force: true` 只压得住"文件不存在"）。
  现在删不掉就换一个带时间戳的目录，跑得下去优先。目录本身也在 `%TEMP%` 下，
  所以自检不会往仓库里堆 `tmp-xxx`。
- 要指定目录时可用环境变量 `BMM_GAME_DIR` / `BMM_WORKSHOP_DIR`。
- 截图脚本用 `BMM_NO_COVERS=1` 保证截图里不出现工坊封面（版权考虑，用户明确要求）。
- **`test-i18n-ui.cjs` 测的是"当前 dist 是哪个变体"，所以先构建再跑**：
  `$env:BMM_VARIANT='workshop'; pnpm run build` 之后跑，它测工坊版；
  不设变量构建则测完整版。它自己会从设置页有没有语言选择器判断是哪种。

### 1.4 发布流程（README 里也有）

**两条构建线**，共用一个版本号，靠文件名里的 `workshop` 区分：

| 线 | 命令 | 产物 |
| --- | --- | --- |
| 完整版 | `pnpm run pack:full` | `release\barotrauma-mod-manager-setup-<v>.exe` + `latest.yml` |
| 创意工坊版 | `pnpm run pack:workshop` | `release-ws\barotrauma-mod-manager-workshop-setup-<v>.exe`（**无** `latest.yml`） |

两者打完都会**自动校验产物**（`scripts/lib/verify-package.cjs`）：asar 不得混入仓库垃圾、
变体标记必须就位、`latest.yml` 必须指向正确的那条线。不合格则构建以非 0 退出。

1. 改 `package.json` 的 `version`（先确认这个版本号 GitHub 上还不存在）。
2. 跑上面对应的命令。
3. `git commit` + 打 tag `v<version>` → 推。
4. 建 Release：**不要**勾 prerelease、不要 draft。
   - 完整版：上传 exe + **`latest.yml`** + **`<exe>.blockmap`**。
   - 工坊版：**只传那个 exe**。
5. **先把 Release 点成 Publish，再去验证「检查更新」。**
   electron-updater 的 GitHub 通道查的是 `/releases/latest`，**draft 和 prerelease 都不在里面** ——
   草稿状态下客户端一定报"检查更新失败"，而且看起来很像网络问题。
   （真实踩过：12:43 建草稿 → 12:49 才发布，中间两次检查都失败。）
6. 老客户端下次启动会自动更新（`updater.js` + `electron-updater`）。

> **`.blockmap` 决定老用户是"差分下载"还是"整包下载"。**
> `latest.yml` 只描述安装包本身；块级差分要靠服务端同时提供 `<exe>.blockmap`
>（electron-builder 会在 `release\` 里生成，约 80 KB）。
> 缺了它就只能整包下载（当前 ~78 MB）。本地历史 Releases 从未传过 `.blockmap`，
> 所以**别在更新提示里写"不用重下整个安装包"** —— 除非确认 `.blockmap` 已上传。

**发布约定：把工坊版安装包也放进「最新那个 Release」。**
GitHub 的 Release 列表里最新的一直在最上面，用户找起来方便，所以每条 Release 都同时放
两个变体的安装包（文件名带 `workshop` 的就是工坊版）。**但 `latest.yml` 永远只有完整版那一份**，
见下面的警告。

**两条线可以不同步。** 主版本升了而工坊版**没有功能变化**时，工坊版可以继续停在旧版本号：
- `workshop/bmm-app.json` 与 `workshop/filelist.xml` 是**构建输入**，跟着 `package.json` 走（下次打包就是新版本）
- `workshop/publication.json` 的 `version` / `executable` / `executable_sha256` 是**已发布记录**，
  写的是线上真实那一份（可以与 `package.json` 不同 —— 组装脚本故意不再拿它比对）
- 这种状态下跑 `make-item-folder.cjs` 会提示"先跑 `pnpm run pack:workshop`"，
  这是**刻意的**：防止把"内容是旧版、元数据是新版"的包传上去

> ⚠️ **工坊版绝对不能传 `latest.yml`。**
> 两个构建各自生成的 `latest.yml` **同名**，而一个 Release 只能有一个。
> 工坊版没有自更新（主进程不注册 updater 的 IPC），那份文件对它毫无用处；
> 一旦传上去就会**覆盖完整版的更新清单**，把所有完整版老用户"更新"成功能被砍掉的工坊版 ——
> 静默且不可逆。构建脚本已经会删掉它并断言它不存在，但发布时仍要按上面第 4 条来。

> ⚠️ **`release/` 和 `release-ws/` 必须分开。** 两条线共用输出目录时，后跑的那条会把
> `win-unpacked` 和 `latest.yml` 一起改写掉（`directories` 在 `--config` 覆盖时是**替换**语义，
> 必须在 `electron-builder.workshop.yml` 里重写）。

如果只是为了修 `latest.yml`，**不要重新打包**：完整版那份以 GitHub Release 上的为准，
用 `scripts/tmp-fetch-latest-yml.cjs` 取回来覆盖本地即可（它会比对 sha256）。

> ⚠️ **在本机自检"打包后的 exe 能不能启动"时，别直接运行 `release-ws\win-unpacked\` 里那个。**
> 实测（2026-10）从该目录启动会立刻以 `0x80000003`（STATUS_BREAKPOINT）退出，而**同一套文件
> 复制到 `%TEMP%` 里跑就完全正常**；`release\` 里完整版那个倒是能直接跑。
> 结论：这是本机目录 ACL / 沙箱拦截的差异，**不是产物问题**，安装到 `%LOCALAPPDATA%\Programs\`
> 之后不受影响（用户装的就是这同一批文件）。
> 验证办法：`Copy-Item release-ws\win-unpacked\* $env:TEMP\ws\ -Recurse` 再运行 `%TEMP%\ws` 里的 exe。
> 另外加 `--no-sandbox` 也能绕过这个现象，但那只是绕过，别拿它当作"能启动"的证明。

**推送由用户手动做。** 本机 `git push` 被 Windows schannel 拦（TLS 握手失败），
可用 `git -c http.sslBackend=openssl push origin main --follow-tags` 绕过（需提权，
Git for Windows 要 fork `sh` 建命名管道）。流程一直是：我提交 → 用户推。

### 1.5 版本历史

`0.3.0 → 0.3.2 → 0.0.x-beta（浏览工坊/描述/分享这一串）→ 0.4.0（全部整合，去掉 (beta) 标签）→ 0.4.1 → 0.4.2 → 0.4.3（双语界面/英文 README）→ 0.4.4（合集拖拽与标签、封面、自定义名字）→ 0.4.5（独立「未开评论区」提醒类别）`

`updater.js` 里 `isPrerelease()`（版本号含 `-`）会让**预发布版不检查更新**——用于 beta 阶段避免打扰正式版用户，现在是正式版所以不生效。

---

### 1.6 界面多语言（i18n）

**两个变体都开放语言切换**（`features.languageSwitch` 恒为 `true`）。

> 0.4.2 及之前只有创意工坊版能切、完整版锁死中文 —— 因为完整版独有的
> `BrowseView` / `BrowseDetailModal`（浏览工坊那两个界面）当时还没翻，
> 放开会让用户看到中英混排。0.4.3 补齐后就没有区别了。

| 位置 | 作用 |
| --- | --- |
| `src/i18n.ts` | 核心 API（`t` / `TKey` / `getLang` / `setLang` / `detectLang` / `loadSavedLang` / `persistLang` / `localeTag`），以及**基础文案表**（外壳 / Mod 库 / 卡片 / 更新横幅 / toast），并把下面各片段合并成总目录 |
| `src/i18n/settings.ts` | 设置页文案（`settings.` 前缀） |
| `src/i18n/modals.ts` | 四个弹窗（`modal.` 前缀） |
| `src/i18n/collections.ts` | 合集页（`collections.` 前缀） |
| `src/i18n/saves.ts` | 存档页（`saves.` 前缀） |
| `src/i18n/browse.ts` | **浏览工坊**页（`browse.` 前缀，只有完整版会渲染） |
| `src/i18n/browseDetail.ts` | **工坊条目详情**弹窗（`browseDetail.` 前缀，只有完整版会渲染） |
| `src/i18n/categories.ts` | 内置分类标签的**显示名**映射 |
| `src/i18n/mainMessages.ts` | 主进程中文提示 → 英文（**过渡方案**，见下） |

**加一条文案的做法**：在对应片段里给 `xxxZh` 加 key + 中文，再给 `xxxEn` 加同样的 key + 英文。
**两边 key 不一致会 tsc 报错**，这是刻意设计的保护网。key 用所属画面的前缀，
且**不要在两个片段里定义同名 key**（合并时后者静默覆盖前者）。
新画面建议**单开一个片段文件**（像 `browse.ts` 那样），这样多人/多 agent 并行翻译时不会互相覆盖。

**四条容易踩的规则**：

1. **当"键"用的字符串不能翻译。** 中文不只是文案，有些还是**数据主键**：
   - `LibraryView` 的分类筛选哨兵（`ALL_CATS`，以前直接用 `'全部'` 当状态值 —— 一翻就散架）；
   - `categories.ts` 里 12 个内置分类 + 3 个附加分类：它们存在用户 `categories.json` 里、
     也出现在 mod 的 `autoCategories` 里，翻了老用户标签全丢。**只翻显示名**（`categoryLabel`）。
   - 用户自建标签是**用户数据**，永远不翻。
2. **回调参数别叫 `t`。** 组件里 `tags.map((t) => …)` 会遮蔽 i18n 的 `t()`，
   症状是 `Type 'String' has no call signatures`。已踩过两次（`ModCard`、`CollectionsView`）。
3. **模块级常量里不能直接调 `t()`。** 例如 `SettingsView` 的 `ROWS` 存的是 `labelKey/hintKey`，
   渲染时才 `t(...)` —— 因为 App 在 `useState` 初始化里才 `setLang()`，模块求值发生在它之前，
   直接调会把文案钉死在导入时的语言上。
4. **`ModInfo.name` 是"给人看的显示名"，要当数据用就取 `realName`。**
   用户能给 mod 起自定义名（`names.json`，扫描时盖掉 `name`），
   但存档里记的是 contentpackage **真名**、关键词自动分类也按真名算 ——
   这两处必须写 `m.realName || m.name`。判断标准：这个字符串是显示用，还是拿去比对/查表？

**语言怎么定**：`loadSavedLang()` 读 `localStorage['bmm.lang']`；没有就按系统语言
**检测一次并立刻落盘**（`detectLang()`：`zh-*` → 中文（含繁体），其余 → 英文），之后不再跟随系统。
切换语言靠 App 根节点 `key={lang}` 整树重挂，所以组件里直接 `t()` 即可，不需要 hooks。

**日期/数字**用 `localeTag()`，不要硬编码 `'zh-CN'`。

**主进程提示语**（约 40 条）目前是 `mainMessages.ts` 的**对照表**兜住的：不改主进程、
不动 `test-backend.cjs` 那些比对中文串的断言。**主进程新增提示语必须同步加进那张表**，
否则英文界面会漏出中文。正确做法是主进程改成返回错误码 + 参数 —— 那时这张表整体删掉。

## 2. 环境与硬约束（先读这节，能省几小时）

### 2.1 本机沙箱（DSH）

- 文件策略是 **workspace-write**，工作区 `D:\DSH`（仓库在 `D:\DSH\barotrauma-mod-manager`）。
- 下面这些**默认会被拒**，需要**同一条命令**用 `sandbox_permissions: danger-full-access` 一次性升级（附一句理由）：
  - `vite build` / `pnpm pack`（esbuild 要开命名管道）
  - `pnpm exec electron scripts/*.cjs`（Electron 自身 IPC 用命名管道；报 EPERM）
  - 往 `%APPDATA%` 写文件（截图、自检产物、缓存）
- 被拒时看到的是 `[sandbox: file access denied under ...]`——那是策略，不是命令写错了。**不要换个写法重试**，直接升级或改结构。
- 已经是 workspace-write 时 PowerShell 仍是 FullLanguage；只有 read-only 模式才有「core types only」限制。

### 2.2 PowerShell 编码陷阱（中文项目必踩）

- **不要用 `Get-Content` 读中文文件**：会按 ANSI 解码成乱码，看着像文件坏了，其实没坏。
  用 `[System.IO.File]::ReadAllText(path)`（或 `read` 工具）。
- 写文件用 `[System.IO.File]::WriteAllText(path, text, (New-Object System.Text.UTF8Encoding($false)))`，避免 BOM。
- 不要在 PowerShell 里内联多行 JS / 大量引号 / 反引号（会被吃掉）。
- 多行 commit message 用 `git commit -F <file>`，别用 `-m "多行"`。

### 2.3 绝对不要在没有明确许可时做的事

- 写真实的 `config_player.xml`、`ModLists\*.xml`、存档、`WorkshopMods\Installed\*`、`LocalMods\*`。
- 只读诊断可以随便做（读 XML/`.acf`/存档、`Test-Path`、列目录）。
- 本次会话唯一一次动游戏目录是用户明确要求「把本地备份的改一改」→ 给
  `LocalMods\超人气可爱美少女组` **纯增量**加了 1 个 PNG（还原 = 删掉 `Images\General_Items\`）。

### 2.4 本机实测路径（用户这台机器）

| 项 | 值 |
| --- | --- |
| 游戏根 | `D:\steam\steamapps\common\Barotrauma` |
| 合集 | `…\Barotrauma\ModLists`（7 个 xml） |
| 本地 mod | `…\Barotrauma\LocalMods`（23 个） |
| 工坊下载 | `D:\steam\steamapps\workshop\content\602960`（102 个） |
| 游戏实际加载的工坊 mod | `%LOCALAPPDATA%\Daedalic Entertainment GmbH\Barotrauma\WorkshopMods\Installed`（102 个） |
| `.acf` | `D:\steam\steamapps\workshop\appworkshop_602960.acf` |
| `config_player.xml` | `D:\steam\steamapps\common\Barotrauma\config_player.xml`（**在游戏目录，不在 AppData**，11302 B） |
| 存档 | `%LOCALAPPDATA%\Daedalic Entertainment GmbH\Barotrauma\*.save`（同目录还有 `ModData`/`ModConfigs`/`Multiplayer`） |
| 管理器 userData | `%APPDATA%\潜渊症Mod管理器`（`categories.json`、`relations.json`、`names.json`（自定义显示名）、`covers/`（手动封面）、`steam-api-key.json`、`workshop-checks.json`、`previews/`、`workshop-pages/`、`translations/`；**当前没有 settings.json**，说明目录全用自动检测值） |
| 应用备份目录 | `LocalMods` 同级 `ModManagerBackups\`（同盘改名，瞬时且不占额外空间） |

---

## 3. 架构与文件职责

### 3.1 数据流

```
React 界面 (src/)
   │  window.api.*（→ src/api.ts 里做薄封装；没有 window.api 时用 src/mock.ts）
   ▼
electron/preload.js        白名单暴露 IPC
   ▼
electron/services/index.js 所有 ipcMain.handle 注册在这里（31 KB，改功能基本都从这进）
   ▼
electron/services/*.js     业务逻辑；其中只有 settings.js / updater.js 依赖 electron 的 app.getPath
                           （saves.js、detect.js、config.js 等刻意不依赖，方便纯 Node 自检）
```

- 图片走自定义协议 `local-img://`（`electron/protocol.js`），因为渲染层不能用 `file://` 读任意本地图。
- 进度类操作（同步、翻译）用 IPC 事件回推，preload 里返回 unsubscribe 函数。

### 3.2 后端服务一览

| 文件 | 职责 | 关键点 |
| --- | --- | --- |
| `services/index.js` | IPC 注册 + `scanAll` 汇总 | `scanAll` 会附 `installPendingCount` 和每个 mod 的 `installPending`/`installInstalledVersion` |
| `services/detect.js` | 自动检测 Steam/游戏目录 | `steamRootCandidates()`、`readLibraryFolders()`（解析 `libraryfolders.vdf`，注意双反斜杠）、`steamRootFromGame()`；找不到就返回空串让用户手填 |
| `services/settings.js` | 目录设置读写 | `backupDir()` = LocalMods 同级 `ModManagerBackups`；`localAppDataDir()` 只能靠环境变量（electron 没有 `localAppData` 这个 getPath 键） |
| `services/mods.js` | 扫描 mod、解析 `filelist.xml`、版本对比 | 工坊 mod 按 id，本地 mod 按**文件夹名** |
| `services/modlists.js` | 合集读写 | 导出 `parseModlistText(raw, fallbackName)`、`xmlUnescape`；`parseModlistFile` 是它的包装 |
| `services/config.js` | 应用到 `config_player.xml`、识别/保留 DLC | 见 §4.2、§4.9 |
| `services/security.js` | 手动安全检查（纯 Node，无第三方依赖） | 离线静态扫描 + 工坊评论区可见性；见 §4.9 |
| `services/securitywhitelist.js` | 本机安全白名单存储（纯 Node） | add 去重 / 批量上限 / key 校验 / 容错读取；`<userData>/security/whitelist.json`；见 §4.9 |
| `services/modfingerprint.js` | 安全检查的只读内容指纹（纯 Node） | `bmm-behavior-v1`；只完整哈希行为文件，其它资源只看路径+大小；不写盘；见 §4.10 |
| `services/communityrisk.js` | 固定 GitHub 社区风险源：拉取、schema 校验、过期过滤、last-good 缓存 | 1 MiB / 8 秒 / TTL 10 分钟；失败降级为 stale cache；见 §4.10 |
| `services/saves.js` | 解析 `.save`，反查「这存档当时启用了哪些 mod」 | 见 §4.3；只 import `./mods`、`./modlists`，**不依赖 electron**（方便纯 Node 自检） |
| `services/installsync.js` | 把 Steam 已下载、游戏还没装的工坊更新同步进 `Installed` | 见 §4.4 |
| `services/workshopbrowse.js` | 浏览工坊（QueryFiles：搜索/排序/分类） | 见 §4.5；`SORTS.top === 0` 这种「假值」坑在这 |
| `services/workshoppage.js` | 从工坊页面 HTML 抽封面和截图 | 见 §4.5 末尾（截图只能扒 HTML） |
| `services/openinsteam.js` | 在 Steam 客户端里打开工坊页 | 见 §4.6 |
| `services/translate.js` | 描述没中文版时翻译成中文 | 见 §4.7 |
| `services/share.js` | 合集导入/导出（xml / json / 文本） | `FORMAT = 'bmm-modlist'`；`parseShared` 能从任意文本里挖 id |
| `services/steam.js` | 工坊封面 + 详情（公开接口 + 缓存） | `request()` 自己实现重试（429/5xx + ECONNRESET/超时） |
| `services/categories.js` | 分类规则与标签持久化 | 「未分类」筛选、自定义分类 |
| `services/relations.js` | mod 之间的关联（前置需求） | |
| `services/updater.js` | 自动更新 | `isPrerelease()` 跳过更新检查 |
| `services/backup.js` | 快照/回滚/一键把工坊 mod 备份进 LocalMods | |
| `services/fsutil.js` | 复制目录、统计体积、文件名清洗 | |

### 3.3 界面层（`src/`）

| 文件 | 说明 |
| --- | --- |
| `App.tsx` | 六个视图 `library / browse / collections / saves / security / settings` + 顶栏（有未同步项时显示「同步到游戏 N」） |
| `components/LibraryView.tsx`、`ModCard.tsx`、`ModDetailModal.tsx`（36 KB，最大） | Mod 库 |
| `components/CollectionsView.tsx`（26 KB） | 合集编排、应用到游戏、导入导出、未订阅过滤 |
| `components/BrowseView.tsx`、`BrowseDetailModal.tsx` | 浏览工坊 |
| `components/SavesView.tsx` | 存档反查 |
| `components/SecurityView.tsx`（+ `i18n/security.ts`） | 独立安全检查页：只点按钮才扫描；自管状态，离开页面重置；检测范围「已启用 / 未启用」、免责声明、规则命中、独立「未开评论区」提醒类别（可筛选，不并入静态严重度）、评论区状态、局限说明；安全白名单（单个 / 批量 / 移出）、高关注与需复核统计筛选、需复核默认 4 条折叠 |
| `components/SyncModal.tsx` | 同步到游戏（计划 → 执行 → 进度） |
| `components/ShareModal.tsx` | 分享/导入合集 |
| `components/SettingsView.tsx`、`BackupModal.tsx`、`UpdateBanner.tsx`、`Sidebar.tsx`、`Toasts.tsx`、`Icons.tsx` | 其余 |
| `workshopText.tsx` | 工坊描述的 BBCode → 安全 React 节点 |
| `api.ts` / `mock.ts` / `types.ts` / `ui.ts` / `categories.ts` | 桥接、示例数据、类型、小工具 |

---

## 4. 领域知识（已验证的结论，别重新推导）

### 4.1 合集（modlist）文件格式

```xml
<mods name="合集名">
  <Vanilla />
  <Workshop name="Mod 名" id="3732726694" />
  <Local name="文件夹名" />          <!-- 本地 mod 用文件夹名，不是显示名 -->
</mods>
```

### 4.2 应用到游戏（`config_player.xml`）

- 目标文件里被改的**只有** `<contentpackages>…</contentpackages>` 这一段：字符串级替换，
  段外的 BOM / CRLF / 缩进逐字节保持不变；**找不到段就中止**（不猜、不重建）。
- 路径写法有区别：
  - 本地 mod → **相对**路径 `LocalMods/<文件夹名>/filelist.xml`
  - 工坊 mod → **绝对**路径 `…/WorkshopMods/Installed/<id>/filelist.xml`（用 `toSlash` 转正斜杠）
- 备份：**固定一个** `config_player.xml.bak`，每次应用覆盖（用户投诉过堆了十几个带时间戳的备份）。
  `pruneLegacyBackups()` 用严格正则删历史 `.bak-YYYYMMDD-HHMMSS`。
- 幂等：如果替换前后内容相同，直接返回 `changed:false`，**不写文件、不动备份**。
- 返回 `{ backup, backupName, changed, missing, count, prunedBackups, dlcCount, preservedDlcs }` 给界面；`count` 仍只算合集里的用户条目。
- **应用本身一次点击就生效**；用户当初说的「要点两下」是**界面没刷新**（见 §5.3），
  修法是在 `CollectionsView.applyCurrent()` 里 apply 之后 `await onRefresh()`。
- **DLC**：`readAppliedPackages()` / `classifyDlcPath()` 识别 `<gameDir>/DLC/<folder>/filelist.xml`，返回 `{ type:'dlc', folder, name }`（`name` 从 filelist 解码 XML 实体；`LocalMods/DLC/...` 与 `Installed/DLC/...` 不误判成 DLC）。DLC 不进 mods、不写进合集文件。
- `applyToGame()` 从旧 config 读取当前已启用的 DLC（去重），追加在新的用户条目之后；**原来没启用的 DLC 不会自动加入**。`dlcCount` / `preservedDlcs` 告诉界面保留了几项。

### 4.3 存档格式与「该用哪个合集」的匹配语义

- `.save` 是 **gzip**，解出来开头是 **UTF-16LE** 的 `gamesession.xml` 前缀，里面有
  `<Gamesession … selectedcontentpackagenames="Vanilla|A|B…">`（顺序 = 当时的加载顺序），
  另外能读到 `savetime` / `submarine` / `version` / `ismultiplayer`。
- **关键结论（有证据，别再怀疑）**：存档**从不记录纯客户端的内容包**——排查时逐个解包对比过多个存档，
  里面明明用了 Lua 系 mod，但 `LuaCs` 一次都没出现。所以匹配只做两种，**不做相似度打分**：
  - 「完全一致」：存档列表 == 合集列表
  - 「完全覆盖」：合集 ⊇ 存档列表（并列出合集里多出来的 mod：`covers[{fileName,name,extra}]` / `coversTotal`）
- 名称比较用 NFKC 规范化（`normName`）。
- 存档目录：显式配置的 `savepath` **即使不存在也优先**（用户主动设过就尊重他），否则用第一个存在的默认目录。
  （原来不存在就悄悄回落，导致「保存了设置却没生效」，已改。）

### 4.4 工坊更新检测 + 同步到游戏

- 数据源：`appworkshop_602960.acf` → `WorkshopItemDetails[id].timeUpdated` / `latestTimeUpdated`
  （`parseDetails` 出来是 **camelCase**；我一度以为字段名是 `timeupdated`，白查了半天）。
- 游戏把 `timeUpdated` 写进 Installed 的 `filelist.xml`，属性名是 `installtime`。
- **待同步判定**：`Installed 的 installtime != .acf 的 timeUpdated` ⇒ 需要同步。
- `planInstallSync()` 会跳过：已下架（delisted）+ 没装上的（`not-installed`），
  返回 `{ items, count, totalBytes, skippedDelisted, … }`。
- `syncOne()`：先复制到临时目录（`.bmm-sync-tmp-*`），再改名换上去（`-old-*` 回收）；
  Windows 占用报错映射成「文件被占用…关掉游戏后重试」。
- 已下架的 id 实测：`2933290631`、`3156077899`（接口 result=15）。
  **用户自己私密上传的 `3452929713` / `3464257536` / `3464345125` 不能标成「已下架」**。
- 同步正确性验证方法见 §5.2。

### 4.5 Steam Web API（浏览工坊）

> ⚠️ **API 域名会被加速器漏掉**：实测本机（开着加速器）`api.steampowered.com` 稳定返回
> **503**（Akamai 边缘 `errors.edgesuite.net`）或超时，而 `steamcommunity.com` 与
> `store.steampowered.com` 都 200 —— 所以现象是「浏览器能打开创意工坊、管理器却报 503」。
> 不是 key / UA / TLS 指纹的问题（Node https 与 Chromium 网络栈、四种 UA 都试过，结果一样），
> 而是加速器只代理了网页域名。
> **解决**：`services/steamapi.js` 提供备用入口 `community.steam-api.com`（Steam 另一个正式
> API 入口，接口形状一致，实测 QueryFiles / GetDetails / GetServerInfo 全通）；
> `steam.js` 的 `request` 与 `workshopsync.js` 的 `httpGetStatus` 在 5xx / 连不上时
> **换域名重试**，并且**记住哪个域名能用**（否则每次请求都要先白等一次主域名超时）。
> 主域名能用就仍走主域名，不硬编码单一入口。2026-09-20 实测备用域名：total=83067、
> 中文标题、24 个分类标签、封面全有。
>
> ⚠️ **两个性能坑（都已修，别再踩回去）**：
> 1. `req.setTimeout()` 对「TCP 连得上但服务端不响应」的域名**不可靠**（socket 建立前不触发），
>    只能等系统自己 reset，实测 11~21 秒。`steam.js` 里改用**真实计时器**竞速 + destroy。
> 2. `numperpage=100` 配订阅榜（`query_type=12`）**单独要 57 秒**（同样 479KB，其它排序只要 1~2 秒）。
>    所以标签扫描用 `TAG_SCAN_PER_PAGE = 50`（3 个榜 × 50 = 150 条样本足够）。
> 修前/修后：打开浏览工坊 **20.4s → 2.4s**、分类标签 **75s/失败 → 6.7s**（缓存命中 0ms）。

- `IPublishedFileService/QueryFiles/v1`（**必须带 key**，GET）：
  - `query_type`：`12`=我的订阅、`0`=最高评分、`3`=趋势、`21`=最近更新、`1`=最新、`11`=文本搜索
  - 必须 `return_metadata=true`；`numperpage` 上限 100；`requiredtags[0]=X` 用数组形式，多个是 AND，最多 3 个
- `IPublishedFileService/GetDetails/v1` + `language=6`（简中）能拿到**本地化标题 + `file_description`**；
  老的 `ISteamRemoteStorage/GetPublishedFileDetails` **没有** language 参数（永远返回原文/英文）。
  - 缓存失效条件是 `cached.lang !== language`；**写缓存放独立 try** —— 否则缓存目录写不进去（比如沙箱拒绝）会把刚拿到的好数据一起丢掉（这个 bug 真发生过）。
- **截图不在 API 里**，只能扒工坊页面 HTML：`images.steamusercontent.com/ugc/<数字>/<hash>/`；
  页面里同时有全尺寸（`?imw=5000&…`）和缩略（`?imw=637&imh=358`）。`fetchText` 用短 UA
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64)`。
- 默认请求间隔 400 ms、8 s 超时、失败重试 1 次（`defaultGetJson`）；连不上时的文案是
  「连不上 Steam —— 国内通常需要开加速器/代理」。
- API key 存在 `userData\steam-api-key.json`（**明文**，可选功能，不填也能用其它功能）。
  ⚠️ 之前排查时 key 出现在对话记录里，建议轮换一把新的（待办 §6.3）。
- 分类标签缓存 6 小时（`browseTags`：3 种排序 × 100 项）。

### 4.6 在 Steam 里打开工坊页

- URL 用 `steam://url/CommunityFilePage/<id>`。
- **ShellExecute 不可靠**（实测 `Start-Process <steam://…>` 什么都不发生）。
  现在的做法：按 `steamExeCandidates()`（含从游戏目录反推）找到 `steam.exe`，
  直接 `spawn(steam.exe, ['--', url])`；找不到才回落 shell。
  返回 `{ ok, via: 'steam.exe'|'shell', exe, url, error }`。

### 4.7 描述翻译

- Google 的所有端点在这台机器上**全部超时**；`cn.bing.com/ttranslatev3` 返回 `{"statusCode":205}`。
- 现在用 **MyMemory**：`api.mymemory.translated.net/get?langpair=en|zh-CN&q=`。
  单请求 500 字节上限 ⇒ `chunkByBytes(text, 450)` **按字节**切（不是按字符，中文/emoji 会踩）。
- 判断「已经是中文」用 `chineseRatio`（CJK ≥ 6%）；缓存键是文本的 sha1，存在 `userData\translations`。
- 结果校验里会识别配额警告文案。
- 顺序：**先看作者给的中文描述**（`language=6`）→ 没有才给「翻译成中文」按钮。

### 4.8 其它

- 本地图片协议：`local-img://`，`%ModDir%` 在 mod 的 XML 里解析成 mod 根目录。
- 自动更新：electron-updater + GitHub provider；`artifactName` 是
  `barotrauma-mod-manager-setup-${version}.exe`；`latest.yml` 必须上传。
- 分享格式：`FORMAT = 'bmm-modlist'`，支持 xml / json / 纯文本三种；导入时能从任意文本里挖
  （`id=`、`?id=`、行首裸数字）并去重，挖不到就报错。

### 4.9 手动安全检查与 DLC（已提交并推送到 main）

**DLC**
- 识别 `<gameDir>/DLC/<folder>/filelist.xml`（`config.classifyDlcPath` / `readAppliedPackages`）；`LocalMods/DLC/...`、`Installed/DLC/...` 不算 DLC。filelist 里的 XML 实体会解码（`Home &amp; Harbor Expansion` → `Home & Harbor Expansion`）。
- `scanAll()` 现在额外返回 `dlcs`（不进 `mods`）；`appliedKeys` 里是 `dlc:<folder>`。合集匹配 / 存档覆盖比较前会过滤 DLC；`scanAll().summaries` 也不把 DLC 当 mod。`SavesView` 的 `entriesFromSave` 跳过 DLC，不写进合集、不算 skipped / missing；存档明细里仍单独标 `DLC`。
- 前端「合集 → 游戏当前应用」把 `dlc:<folder>` 解析成 DLC 行，显示真实名称、版本、文件夹和小标签 `DLC`；DLC 不是缺失 mod。
- `applyToGame()` 保留旧 config 里当前已启用的 DLC：去重后追加在新用户条目末尾，不自动启用未启用的 DLC，不改 DLC 文件。已在合成 config 上测过：保留、去重、二次应用幂等、`.bak` 不丢、段外内容不变。只在真实 config 上做过只读 `readAppliedPackages` 核对，**没有写真实游戏目录**。

**安全检查（`electron/services/security.js`，纯 Node，无第三方依赖）**
- 入口（扫描 / 评论区）：两个手动 IPC —— `security:scan`（接收界面传入的 `scope`）→ `scanSecurity(getSettings(), { scope })`；`security:comments` → `checkWorkshopComments(ids, {cacheDir: <userData>/security})`。preload 是 `securityScan(scope)` / `checkSecurityComments(ids)`；启动、`scanAll`、进入页面都**不会**自动调用。`SecurityView` 只在点按钮后调用，离开页面 state 重置。白名单另有 `security:whitelist:get/add/remove` 三个 IPC（见下）。
- `scope` 只接受 `enabled`（默认，兼容旧调用；非法值回退到 enabled）或 `disabled`。`enabled` 仍扫 `readAppliedPackages()` 当前启用的本地 / 工坊 / DLC 内容包（按启用顺序；被注释掉的条目不算）。`disabled` 则从 `scanDir()` 的本地 Mod 库、工坊订阅目录、以及 `installedWorkshopDir` 里只存在于 Installed 的残留枚举未启用包，并用 `readAppliedPackages().entries` 的 `workshop:<id>` / `local:<name>` 键排除当前启用项；**DLC 不参与未启用**（官方内容，不是用户 mod）。工坊包扫描游戏实际加载的 `installedWorkshopDir/<id>`；已订阅但缺 Installed 副本的仍列出并标 `missing`，不丢弃。未见 `config` 或没有设置时，两种 scope 都返回 `available:false` + reason + 空 `mods`，因为无法可靠算出启用集合。
- `scanSecurity` 返回 `{ generatedAt, durationMs, scope, available, reason, mods, counts, fileCount, limits }`；每个包 `{ key, source, id, folder, name, modVersion, gameVersion, path, state, error, findings, counts, stats }`。状态：`scanned` / `missing` / `failed`（未知路径为 unknown 包）。未启用报告聚合后按「高关注 → 需复核 → 提示 → 无命中 → 非 scanned」排序（同级保持库顺序），方便在几百个包里先看命中；已启用报告保持 config 加载顺序。
- 只读、不执行任何 mod 代码、不写盘、不跟随符号链接；规则 30 条，分 `high` / `medium` / `info`，导出 `RULE_SEVERITIES`。文本按扩展名匹配；DLL/EXE 只搜高信号字面量（不反编译）。`plugin.assembly` 是独立声明检查：只对本地 / 工坊内容包，按 `filelist.xml` 的 `<PluginInfo file=…>` → 清单里的 `<MainAssemblyInfo assemblypath=…>` 解析；把 mod 内实际存在且属于二进制扩展的程序集按清单汇总为一条 `medium`，`excerpt` 列相对路径。忽略 XML 注释、缺失文件、重复引用、`../` / 绝对路径 / UNC / URL；不读 mod 外文件，不评价程序集行为。官方 DLC 来源不套用此规则（官方 DLC 自带程序集，避免误报）。`file.executable`、`config.path-outside`（仅 filelist / plugininfo / modconfig）、`file.masquerade` 是文件名 / 内容启发式，不要描述成「确认恶意」。
- 限制都在 `LIMITS` 并把截断写进 `stats.truncated`：每包最多 12000 条目、文本 8 MB、二进制 24 MB、每包最多 160 条 findings、摘录 240 字符、每条最多 5 个行号。摘要里的 `fileCount` / `counts` 是各包汇总。
- 工坊评论区：`parseCommentSection(html)` 只看页面结构 —— 有 `commentthread_comment` / `commentthread_commentarea` 类或 `id="commentthread_..."` → `open`；有 `workshopItemTitle` 但没有评论标记 → `closed`（`no-comment-markup`）；空响应 / 非正常条目页 → `unknown`（`empty-response` / `no-item-page`）。**不解析评论内容，也不把 `closed` 当作确认恶意。** 界面把已启用范围内已扫描工坊 mod 的 `closed` 单独归入「未开评论区」提醒类别（§4.11）；`open` / `unknown` / 网络失败 / 未启用范围均不计入，也不改变 `counts.high`。
- `checkComments(ids, options)`：只接受最多 50 个纯数字 id、去重、可注入 `fetchText`（测试都用它，不联网）；默认懒加载 `workshopsync.fetchText` 请求 `https://steamcommunity.com/sharedfiles/filedetails/?id=<id>`。`open` / `closed` 写 `<cacheDir>/comments.json`（version 1，TTL 10 分钟）；`unknown` 和网络错误不缓存；异常变成 `unknown/network-error` 不向上抛。`force:true` 绕过缓存。
- 自检：`test-dlc-security.cjs`（110 PASS）覆盖 30 条规则全命中（含 `plugin.assembly` 的 filelist 引用、实体解码、去重、缺失/注释/越界排除、DLC 来源排除）、行号/次数聚合、截断、只读不变、DLC 名称/保留/去重/幂等、评论区解析与缓存/force/TTL/错误/上限，以及 scope 默认值/非法值、未启用枚举（本地 / 订阅工坊 / 仅 Installed 残留 / 订阅缺 Installed）、已启用与 DLC 排除、影响汇总、排序和 config 不可用；`test-security-ui.cjs`（随后 172 PASS，见 §4.11）覆盖进入不自动扫描、范围二选一、默认已启用、切换范围清空旧报告且不自动扫描、按钮后才请求、DLC 展示、命中与干净结论、插件程序集需复核的 UI 展示、未启用本地/工坊样本的扫描与排序展示、未启用不请求评论区、只读、评论区（IPC 用不联网桩）。`SecurityView` 的评论区只对 `enabled` 报告调用，`report.scope === 'disabled'` 时显示「只做离线扫描」的说明；切换范围会递增序号作废旧评论区异步结果，且扫描中禁用范围按钮。
- **未验证 / 注意**：没有对真实 Steam 页面做联网检查（页面结构变化可能让结果变成 `closed` 或 `unknown`，都只是线索）；没有在真实启用 DLC 的配置上点应用或启动游戏；真实 config 仅只读。不要在仓库里写入真恶意样本或完整下载命令；合成样本只在临时目录生成并已清空。
- **安全白名单 / 筛选 / 折叠（本次追加）**：
  - 存储 `electron/services/securitywhitelist.js`：`<userData>/security/whitelist.json` 为 `{version:1, items:[{key,name,addedAt}]}`。key 仅接受 `workshop:<数字>` / `local:<目录名>` / `dlc:<目录名>`；add 接收数组、按 key 去重并保留旧 `addedAt`、可更新显示名、单次上限 5000；remove 接收 key 数组；没有文件 / JSON 损坏时读成空名单，写入失败会抛回渲染层显示错误。主进程 `security:whitelist:get/add/remove` 只把主进程拼出的路径交给 service，渲染层只传 key/name，不传路径。`src/api.ts` mock 有同名内存实现和类型 `SecurityWhitelistEntry`。
  - UI 语义：扫描报告仍是原始的完整数据；`SecurityView` 把白名单 key 命中的 mod 从 `activeMods` 里去掉后重算内容包数、读取文件数和三类命中数，白名单本身不会修改扫描、评论检查或任何 mod 文件。白名单全局不分范围；移出后原报告立刻重新显示（无需重扫）；名单里已不存在于当前报告的项目也能删。只有 `state === 'scanned'` 且来源为 local / workshop 的卡片才有加入按钮；`unknown` / missing / failed / DLC 不提供。全部当前内容包都被隐藏时显示专用空状态，并保留白名单入口。评论请求仍按原始报告的工坊 mod 发（避免移出白名单后旧评论状态丢失）。
  - 单个「加入白名单」在卡片头部；「批量加入白名单」只对 `filteredMods` 中可加入的项显示复选框，可逐项勾选 / 「全选当前结果」/「取消批量选择」；全选只取当前筛选结果。切换严重度筛选、开始新扫描或换范围会清空选择与展开状态；加入成功退出勾选模式并清空已选。展示 / 保存顺序来自 IPC 返回的名单；白名单面板是原生 `<details>`，默认折叠，逐项「移出」显示名称、key 和带名称的 `aria-label`。
  - 筛选：原状态名由 `severityFilter` 泛化为 `attentionFilter: (SecuritySeverity | 'no-comments')[]`。`高关注` / `需复核` 两个统计框仍是 `<button aria-pressed>`；点击独立切换，可同时选，条件是对应 `counts[s] > 0`，卡片只列所选严重度的 findings。「未开评论区」另用摘要下方的独立按钮切换（§4.11）。顶部统计数字仍是白名单后的全局值（不随筛选改变）；下方状态写「仅显示：… · N 个内容包 / M 条命中」（M 是当前实际展示的静态 finding 数，不含评论状态类别本身）。再次点同一按钮或点「清除筛选」取消全部类别。数量归零且未激活时严重度按钮 disabled；已激活的按钮即使数量变成 0 仍可点击取消。筛选后无内容包时显示空状态。
  - 折叠：`REVIEW_PREVIEW = 4`，仅对 `severity === 'medium'` 的 findings；先按当前严重度筛选，再对需复核计数，每个 mod 默认最多显示前 4 条；总数 > 4 才出现 `<button class="security-fold-toggle" aria-expanded>`「展开其余 N 条需复核」/「收起需复核」。高关注、提示不受影响；展开状态 `expandedReview` 在父组件，按 `m.key`，新扫描 / 换范围 / 切换筛选时清空，评论异步回来不变。筛选状态里的命中数包含被折叠的命中（例如 5 条需复核 mod 折叠时显示 4 条，但状态行写 9 条总命中）。
  - 自检：`test-dlc-security.cjs` 新增 18 项白名单存储用例（缺文件、批量去重/幂等、名称清理、倒盘重读、移除、损坏 JSON 容错、畸形条目、错误输入上限；共 110 PASS）；`test-security-ui.cjs` 共 155 PASS，新增启用范围筛选按钮 / 清除、单个白名单 / 统计重算 / 离开重进持久化 / 重扫后仍隐藏 / 移出恢复，未启用范围 5 条 vs 4 条的折叠边界（含同一卡高关注不被折叠）、筛选与折叠组合、筛选变更清空展开、批量勾选 / 全选当前结果 / 取消 / 加入 / 移出、全部白名单专用空状态及逐个移出恢复，并检查写入隔离 `userData/security/whitelist.json`。测试夹具追加了两个未启用本地样本（`uidisabledmany`：1 high + 5 medium / 6 file；`uidisabledfour`：4 medium / 5 file），所以该合成未启用报告从 3 包 / 5 文件变成 5 包 / 16 文件 / 3 high / 9 medium；真实游戏目录未动。
- **最终验证（白名单 / 筛选 / 折叠）**：`pnpm exec tsc --noEmit`、`pnpm build` 通过；`node scripts/test-dlc-security.cjs` 110 PASS；Electron `scripts/test-security-ui.cjs` 155 PASS（隔离 userData）；`node scripts/test-backend.cjs` 361 PASS。另在隔离 Electron 中查看了白名单展开、启用范围筛选提示、未启用范围 high+medium 复合并筛选下的折叠卡片截图，未发现布局异常。没有对真实 userData 写白名单，真实目录只读；未实测人工点击真实大报告（133 包 / 85 条需复核）下的滚动与性能。
- **真实只读复测（`plugin.assembly` 补充后）**：当前启用 4 个内容包 / 1371 文件，汇总 0 high / 5 medium / 0 info；`local:DlcCheckPass` 命中 1 条 `plugin.assembly`（`PluginInfo.xml`，excerpt 为 `Windows/Server/DlcCheckPassServer.dll · Windows/Client/DlcCheckPassClient.dll`），官方 `dlc:Home & Harbor` 未命中，LuaCsForBarotrauma 仍为原来的 4 条需复核、`[X.E.R.B]…` 0 条。最终构建重新打开后的真实界面复扫摘要同为 4 个内容包 / 1371 文件 / 高关注 0 / 需复核 5 / 提示 0。
- **真实未启用只读复测（scope 选项）**：用自动检测到的真实路径（显式传入 `os.homedir()/AppData/Local`，因为纯 Node 环境没有 `LOCALAPPDATA`，否则 Installed 会变相对路径）跑 `scanSecurity(s, {scope:'disabled'})`：133 个内容包（106 个已订阅未启用的工坊包 + 1 个仅 Installed 残留 + 26 个本地未启用；已启用 2 工坊 + 1 本地 + 1 DLC 被排除），全部 `scanned`，读取 8336 个文件 / 159,064,746 字节（约 152 MB），耗时约 9.2 秒；汇总 4 high / 85 medium / 0 info。该次不联网、不写盘；真实 `enabled` 同一路径复测仍为 4 包 / 1371 文件 / 0 high / 5 medium / 0 info。未启用报告有 2 个包触发 `stats.truncated`（管理器自带的安装包样本，条目超过 12000 上限）；这不是扫描错误，界面会显示「结果不完整」。注意 `dofile` / `dotnet.file-write` 等 medium 多为正常写法，不能当风险结论；`dotnet.assembly` 的高关注样本也可能是注释误报，需要人工看。

### 4.10 社区风险标记自动汇总（已提交、已部署并完成首次公开流程实测）

- **边界与目标**：玩家在浏览器里的公开 GitHub Issue 表单举报；管理器只读固定 `community/feed.json`、按内容指纹核对并显示「社区多人举报」，不是病毒或人工确认，不增删本地命中数、不删 mod、不阻止启动。软件**没有**内嵌举报表单、上传/提交/投票 IPC，也没有 GitHub 写令牌。管理器额外的 IPC 只有 `security:community:get` 和 `security:fingerprint`（preload：`getSecurityCommunityFeed(force?)`、`securityModFingerprint(dir)`）；没有 `submitReport` 之类的通道。
- **文件链路**：`.github/ISSUE_TEMPLATE/community-risk-report.yml` → 公开 Issue 正文的 `### 报告格式` 等字段 → `.github/workflows/community-risk.yml` 的 `build`（`scripts/community-feed.cjs --out "$RUNNER_TEMP/community-feed/feed.json"`）→ artifact `community-feed` → `publish` 只 `git add -- community/feed.json` 后提交。工作流顶层 `permissions: {}`，`build` 仅 `contents: read` + `issues: read`，`publish` 仅 `contents: write`；一个 concurrency group、不取消进行中运行。Issue 的 title/body 从不插入 `run`、提交信息或日志；commit message 固定。需要真实 push 到默认分支后 GitHub 才会显示表单/运行 Actions。
- **触发**：`issues` 的 opened / edited / deleted / reopened / closed / transferred、每日 `cron: '23 3 * * *'`、`workflow_dispatch`。GitHub scheduled workflow 可能被暂停；下一个 issue 事件或手动运行会重建；客户端还按 `now - windowDays` 过滤旧条目的 `lastReportedAt`，所以不依赖定时任务保正确性。无额外服务器/仓库 Secret，只用 GitHub 内置 `GITHUB_TOKEN`。
- **Issue 汇总**：`scripts/community-feed.cjs` 只读开放 issues（分页、过滤 PR），只认带报告格式标记的 Issue。校验工坊 ID（1–20 位数字）、64 位 hex 指纹（统一小写）、固定五类中文类别、非空且 ≤12000 字符的依据、确认勾选；GitHub Issue Form 只负责必填与下拉选项，它不支持 `regex:`，所以格式在服务端重新校验。同一 GitHub 登录名（lowercase）对同一指纹只算一次（取最早一条有效报告），Bot 忽略，closed 和窗口外/未来超过 5 分钟的报告忽略。默认滚动窗口 90 天、阈值 3 个不同账号（环境变量可调但需保持 feed 客户端兼容）；达阈值才生成 entry，`issueNumbers` 是最新至多 20 条再升序，`workshopIds` 取被计数的独立报告去重。证据原文、标题和用户 login 都不进入 feed。
- **feed 协议**：`electron/services/communityrisk.js` 的 `validateCommunityFeed` 严格校验 `{schemaVersion:1,generatedAt,threshold(2..100),windowDays(1..3650),entries}`。entry 为 `{fingerprint,status:'community-flagged',reportCount,firstReportedAt,lastReportedAt,workshopIds,issueNumbers}`（时间为规范 UTC ISO；状态不是「确认恶意」）。任何不规范/重复指纹/大小写错误等整份源拒绝，限 2000 条；`serializeCommunityFeed` 再校验并生成稳定 JSON。`activeCommunityEntries` 是客户端滚动窗口兜底过滤。固定 URL 是 `https://raw.githubusercontent.com/kudachou/barotrauma-mod-manager/main/community/feed.json`；仓库改名或默认分支变化要改客户端。
- **只读拉取与降级**：`getCommunityRiskFeed({cacheFile,force,...})` 写 `<userData>/security/community-cache.json`（version1、fetchedAt、etag、feed；临时文件原子 rename）。10 分钟 TTL 内非强制直接读缓存，不发网络；手动刷新 `force=true`。网络成功且 schema 合法才更新缓存。`Content-Length` 和流式字节都限制 1 MiB，8 秒超时；失败/坏源/超时且已有缓存则返回 `available:true,source:'cache',stale:true` + 错误消息并保留 last-good，无缓存则 `available:false,source:'none',feed:null`；缓存写失败仍可返回网络 feed 的 `cacheError`。`handle('security:community:get')` 在 `userData/security` 下拼路径，不接收 renderer 传入 URL/路径。
- **指纹**：`electron/services/modfingerprint.js` 纯 Node、只读、无第三方依赖。`ALGORITHM='bmm-behavior-v1'`，种子字符串 `bmm-behavior-v1\0` + 稳定排序的相对路径和内容做 SHA-256；扩展名集合与 security 的 TEXT/BINARY/EXECUTABLE 一致（lua/cs/xml/json/cfg/dll/exe/jar 等）完整流式纳入内容，其它纯资源仅 `resource\0相对路径\0size\0`，因此复制到别的安装路径同值，换封面不变，改脚本/配置/程序集或改名会变。上限 `maxEntries:50000`、`maxHashedBytes:512MB`，超限/缺失/读取时大小变化抛带 code 的错误；不返回假指纹。这不是整目录归档校验和，也不判断行为；算法或扩展名集合改变必须升级算法版本。
- **UI 语义**：`SecurityView` 进入时自动调用 community get（不自动本地扫描）；「刷新风险源」是 force；`runScan` 重新读取 feed，新扫描完成后清指纹并在需要时按需计算（换范围也清）。只为 `report.mods` 中 `source==='workshop'`、`state==='scanned'` 且工坊 ID 在**当前客户端有效条目**的 workshopIds 中、未被白名单隐藏的 mod 计算指纹；按完整指纹查 active entry（工坊 ID 相同但内容变化不标）。卡片顶部独立显示「社区多人举报」、独立账号数、最近时间和证据 `#N` 按钮（`api.openExternal` 到该 Issue）；面板显示来源（network/cache/stale/unavailable）、阈值/窗口、有效标记数、已匹配 mod 数和错误，不计入本地高/中/提示。详情默认折叠的「社区风险举报（手动）」有工坊 ID、可选指纹、复制（有缓存用缓存、没有按需算，写 `navigator.clipboard` 后只显示成功提示）和打开 GitHub 表单；没有自动填表/提交。所有新增文案在 `src/i18n/security.ts` 的 zh/en。
- **自检/验证**：`node scripts/test-community-risk.cjs` 52 PASS（确定/复制/资源不变/脚本变化/改名；Issue Form 解析和拒绝普通/错误格式/未确认；同账号去重、阈值、关闭/过期/未来、issueNumbers 上限；feed 畸形拒绝、窗口过滤；网络成功写缓存、TTL、force、失败/坏 JSON last-good、无缓存/过大/坏 schema；GitHub API 桩）。Electron `scripts/test-community-ui.cjs` 38 PASS（隔离 userData+合成游戏和真实指纹；进入不扫描不指纹；扫描后只读有效候选；命中/不符/过期；统计仍为 0；Issue/表单只 openExternal；stale 保留、不可用清标记但本地报告仍在、恢复不重算；复制指纹=真实算法且 D 未命中按需计算）。旧 `test-security-ui.cjs` 155 PASS（新增 feed 不可用桩）；`test-dlc-security.cjs` 110 PASS；`test-backend.cjs` 361 PASS；`pnpm exec tsc --noEmit`、`pnpm build` 通过。用临时 js-yaml 检查了表单/工作流语法、labels 与 parser 的类别一致、权限拆分，以及种子 feed 合法（检查后删除临时脚本）；查看过修复后构建的 before-scan / matched / stale 截图无溢出，截图目录已删。
- **首次公开实测（2026-12-17 UTC）**：用户确认后把功能提交 `a8ef730` 推到 main，GitHub 注册 workflow `Community risk feed` 为 active。用 `gh issue create` 创建公开测试 [Issue #1](https://github.com/kudachou/barotrauma-mod-manager/issues/1)，标题明确标「仅测试」，工坊 ID 为 20 个 9、指纹为全 0，类别「其他可疑行为」，依据栏注明是合成夹具非真实举报；本地 `parseCommunityReport` 对该 GitHub API 返回对象为 ok（作者 `kudachou`，User）。**仅一个 GitHub 账号，按设计低于阈值**：`issues.opened` 自动运行 [50098648577](https://github.com/kudachou/barotrauma-mod-manager/actions/runs/50098648577)，build 与 publish 都 success，build 日志 `community-feed: 0 flagged fingerprints from 1 open issues (threshold=3, windowDays=90)`，publish 产生自动提交 `3b2cf01` 更新 `community/feed.json`（`generatedAt: 2026-12-17T16:16:35.077Z`, `entries: []`）。给 #1 加结果评论并关闭后，`issues.closed` 自动运行 [50099136179](https://github.com/kudachou/barotrauma-mod-manager/actions/runs/50099136179) 也 build/publish success，日志 `0 flagged fingerprints from 0 open issues`，又产生自动提交 `1865b93`（`generatedAt: 2026-12-17T16:18:47.663Z`, `entries: []`）。两次运行均有非阻断的 Node.js 20 action deprecation annotation。之后 raw URL 用 Node/Python HTTPS 实际取到 200 和上述 JSON；本地 `getCommunityRiskFeed({force:true})` 返回 `available:true,source:'network',entries:0` 并写入可读的 last-good 临时缓存。本地 main 已快进到 `1865b93` 且与 origin 同步，工作区干净；没有创建 tag、没有构建安装包或发布 Release。
- **未验证 / 注意**：这次测试 Issue 是用 `gh issue create` 按表单字段格式写的，不是在浏览器里真实点击 GitHub Issue Form 提交；一个账号不足以触发发布（阈值路径 live 未到，卡片标记只在隔离 Electron 合成测试验证过），没有用三个真实 GitHub 账号刷票验证。没有 feed 签名/密钥轮换或人工审核队列；信任来自固定 HTTPS GitHub raw、仓库写权限和严格 schema，多账号刷票/仓库或账号被攻破无法完全防住。误举报可通过关闭 Issue 撤销，过期由窗口移除；没有永久黑名单/申诉判决。当前 `generatedAt` 每次运行都会变，即便 `entries` 不变也会产生新的 feed 提交（已观察到上述两次），属现有设计行为，但长期会产生每天/每事件的提交噪音。

### 4.11 独立的「未开评论区」提醒类别（已实现并提交到 main）

- **需求取舍**：最初讨论过把未见评论区并入高关注；用户随后明确改为新增独立类别「未开评论区」，提醒玩家第一时间检查。它是产品层面的优先检查提醒，不是「未开评论区 = 高概率病毒」的统计结论；仓内没有支持该概率的证据，界面也不写这种论断。正常条目页缺失评论标记也可能是页面改版、年龄门槛等造成。
- **纯前端派生，无新 IPC / 存储 / 请求**：仅 `scope === 'enabled'` 的报告中，未被白名单隐藏、`source === 'workshop'`、`state === 'scanned'`，且同 id 的 `security:comments` 结果为 `closed` 的 mod 归入此类别。`open`、`unknown`（空响应、非正常条目页、限流/网络错误、单条 error）、检测中、扫描 missing/failed、非工坊、未启用范围均不计入。`report.mods[].counts` / `findings` 与 `security.js` 的原始解析、缓存、阈值完全没改；高关注 / 需复核 / 提示统计和 `toneOf` 仍只由静态规则决定，类别不增加 finding。
- **界面（`SecurityView.tsx` / `styles.css`）**：摘要下方新增独立橙色 `security-no-comments-category` 提醒区。等待评论结果时计数 `…`；评论失败且无结果时 `—` 并说明暂不能列出；有结果时显示 `N 个工坊 mod`，大于 0 时 `has-items` 高亮并出现 `只看未开评论区` 按钮；为 0 时保留中性类别说明（`unknown` 不计入）。点击按钮设 `aria-pressed` 并筛出类别 mod；`open` 时为零且无按钮。工坊卡片元信息加橙色 `comment-category` 徽标，卡片加 `has-no-comments-category` 类，评论区的 `comment-closed` 状态块也改用橙色说明「单独归入……提醒优先检查，不代表已确认病毒」。卡片仍保留静态 tone（可能仍是未命中），类别不是风险等级。评论面板的通用说明、免责声明、底部局限、白名单说明及中英文 `security.comments.category.*` 已同步；明确写着建议先打开工坊页检查、可能误判、不等于感染概率或确诊。
- **筛选与白名单**：`attentionFilter` 为 `SecuritySeverity | 'no-comments'` 数组；高/需按钮与独立类别按钮都是并集。`activeSeverities` 只含所选的严重度；仅选类别时不缩窄静态 finding，所选类别与高/需同时激活时，卡片仍只显示所选的严重度 findings。清除筛选、重扫、换范围会清空状态；评论异步回来只更新类别显示，不破坏其他筛选。类别计数由 `activeMods` 派生，所以把 closed 工坊样本加入白名单会同时封存其徽标 / 提醒；隐藏最后一个已扫描工坊时提醒区也不显示；移出后无需重扫即恢复。白名单后仍按原报告请求评论（为撤销隐藏保留结果）。
- **验证（本轮实测）**：`pnpm exec tsc --noEmit`、`pnpm build` 通过；`node scripts/test-backend.cjs` 361 PASS / 0 FAIL；`node scripts/test-dlc-security.cjs` 110 PASS / 0 FAIL；隔离 Electron `scripts/test-security-ui.cjs` **172 PASS / 0 FAIL**（不联网 comments 桩；先前 open 为 155 PASS，本轮新增 17 项与类别有关的断言）；`scripts/test-community-ui.cjs` 38 PASS / 0 FAIL。新增 UI 覆盖：open 为 0 不入类；closed 后独立显示且静态统计仍 5 / 11 / 1 / 2 / 0、finding 仍 3 条、工坊卡片仍是 `tone-clear`；橙色徽标和谨慎文案；仅类别筛选只留该 mod（finding 0 也显示）；与高关注同时筛选为 2 个内容包 / 1 条静态命中、不混入 medium；清除筛选恢复 5 个且按钮 aria-pressed=false；加入白名单后从 5 包 / 11 文件变 4 包 / 9 文件、类别及徽标隐藏；移出立即恢复。测试用隔离 userData、临时游戏目录和合成样本，只读 config 未变；截图确认为橙色类别条（摘要下方）和工坊卡片徽标 / 说明，没有溢出。没有用真实 Steam closed 页面重测，也不声称已证明关闭评论区与病毒的因果关系。

---

## 5. 怎么验证（比读代码可靠）

### 5.1 反证法（最有用的一招）

修 UI 刷新 bug 时：把 `await onRefresh()` **注释掉**，`test-apply-ui.cjs` 立刻失败并复现用户症状
（点一次界面不更新），恢复后通过 ⇒ 证明这条断言真的在测那件事，而不是假通过。
以后修「用户描述的现象」类 bug，都按这个套路先写一个能失败的检查。
对应脚本还留在工作区：`scripts/tmp-twoclick.cjs`（`.gitignore` 里有 `tmp-*`，不会推上去）。

### 5.2 同步功能的字节级验证

用 SteamCMD 干净下载一份（`D:\steamcmd\steamapps\workshop\content\602960\<id>`），和
Steam 目录（`D:\steam\steamapps\workshop\content\602960\<id>`）比对 ⇒ **字节完全一致**；
再和 `Installed\<id>`、`LocalMods\<文件夹>` 比对 ⇒ 只差 `filelist.xml`
（`installtime` + 属性顺序）⇒ 判定「内容一致」。
`.acf` 的 `timeUpdated == latestTimeUpdated == installtime` 时管理器报 0 个待同步 —— 闭环。
工具：`node scripts/compare-mod-dirs.cjs "<A>" "<B>"`。

### 5.3 已经踩过的「测试自身的 bug」

- 断言数量写错 / 重复的变量名（`p1`、`r2`、`noAcf`、`calls`、`fake`）——测试跑不起来不等于代码坏。
- `SORTS.top = 0` 是假值，用 `if (SORTS[sort])` 会静默回落 ⇒ 改成 `hasOwnProperty`。
- JSX 标签里把文字写成 `**…**`（Markdown 语法在 JSX 里不会加粗，会原样显示）。
- 一个「.acf 字段读不到」的假 bug：我临时脚本里写成 `timeupdated`，实际是 `timeUpdated`。

---

## 6. 进行中的问题（最需要上下文的一节）

### 6.1 `超人气可爱美少女组`（工坊 id `3732726694`，v1.0.4）缺贴图

- **现象**：游戏里频繁报错（但能跑）。
- **根因（已定位）**：mod 内 5 处 `<SlotIcon>` 引用了
  `%ModDir%/Images/General_Items/StatusMonitorUI.png`（`sourcerect="0,0,64,64"`）：
  `Items/Clothes/Character_Clothes.xml` 第 56/114/172/230 行 + `Talent_Ema_Clothes.xml` 第 60 行，
  而 **这个 mod 里根本没有 `Images/General_Items/` 目录**。
- **素材来源**：从 mod `3761730795`「【Bang Dream】Morfonica 装束」里找到同名同路径的 64×64 PNG（1182 B，
  sha256 `d8e603df1c6397f1…`）。
- **已做**：给**本地**副本 `LocalMods\超人气可爱美少女组\Images\General_Items\StatusMonitorUI.png` 加了进去
  （纯增量；已确认该副本其余 20 个文件与 `Installed\3732726694` 逐字节相同）。
  它的 `filelist.xml` 只需列内容 XML，`%ModDir%` 贴图是运行时按盘上路径读的 ⇒ **不用改 filelist**。
- **还没生效**：当前 `config_player.xml` 里 `超人气可爱美少女组` 指向的是
  `Installed/3732726694/filelist.xml`（工坊副本）。所以现在**测不出修复效果**。
- **待用户拍板（两条路，别两条同时做）**：
  - **A. 用本地版**：管理器 → 模组库 → 取消勾选工坊那份、勾上本地 `超人气可爱美少女组` → 应用到游戏 → 启动游戏。
    ⚠️ **绝不能两个同时启用**（同一套内容重复加载会出重复 item/identifier）。
    代价：本地版不随工坊更新，mod 更新后要重新备份+打补丁。
  - **B. 快速验证**：把同一个 PNG 复制进 `Installed\3732726694\Images\General_Items\`。
    游戏现在读的就是这份 ⇒ 立刻生效、不动 modlist；代价是工坊更新一次就没了。
- **预期**：缺贴图报错消失。**还原**：删掉那个 PNG / 把工坊项勾回来。

### 6.2 `Unauthorized multithreaded access to RandSync.ServerAndClient`

- **来源**：`BaroWardrobeSwitcher.VisualOverride.CaptureFashionPrefabCore`，由 Lua `OnUpdate` 里
  构造 Item 触发（游戏 Rand 阶段的线程检查）。
- 日志里相关调用栈**全部**落在 `3737903001\Lua\**`（Wardrobe(衣櫃)(衣柜) v0.5.27）名下；
  `3732726694` **没有任何 `.lua` / `.dll`**。⇒ 跟「美少女组」无关，只是穿上这些衣服时才被触发。
- **状态**：未修，等用户决定。可选做法：改 Wardrobe 的 Lua，把构造 Item 放到合法阶段（别在 `OnUpdate` 里建）。

### 6.3 可选待办清单

- 轮换 Steam Web API Key（曾出现在对话里），删掉旧文件里的 key。
- 清理 `D:\DSH\synctest-mod\`（同步功能的测试残留）。
- 退订/删除测试用的工坊条目 `3801589375`。
- README 里目前**没有**截图小节，`docs/screenshot-{library,collections,saves,sync}.png` 4 张图现在是孤儿
  （要么加回去，要么删掉）。
- `docs/release-notes-v0.4.0.md` 是发布正文草稿，可以贴进 Release。
- 可考虑的新功能：**检查 mod 内部贴图引用**（就是 §6.1 那类「引用了不存在的 `%ModDir%` 文件」的自动体检）。
- 未做的真实验证：可在能正常访问 Steam 时手动点一次「开始检测」，核对 Steam 当前工坊页面的评论标记与 `parseCommentSection` 的判定是否仍一致（现有测试只注入假 HTML，不联网）。
- 工作区残留（已被 `.gitignore` 忽略，不会推上去）：`scripts/tmp-twoclick.cjs`、`tc.log`。

---

## 7. 用户偏好与协作方式

- **全程中文**；UI 文案、代码注释、commit message 都是中文。
- 做**影响大的决定前先给取舍**（两个方案的代价各是什么），别直接开干；用户会自己拍板。
- 讨厌啰嗦和堆砌；README 要求「只写有哪些功能、安全说明、常见问题、技术栈、使用指南、项目结构」，
  明确**不要**写「为什么某个功能没加入」这类内容。
- 讨厌手动重复劳动（比如重复下载、重复点两下），也讨厌磁盘上堆垃圾（备份只留一个就是这个原因）。
- 截图不许出现工坊封面（`BMM_NO_COVERS=1`）。
- 不喜欢界面上有多余的东西，顺手的小功能（比如「未分类」筛选、「只看未订阅」）要按需加。
- 用户的 mod 环境是真实在玩的：22–23 个本地 mod、102 个工坊 mod、7 个合集。

### 7.1 被推翻过的判断（别再重复说）

- ❌「应用到游戏要点两下」⇒ 其实是**界面没刷新**，应用本身一次点击就生效。
- ❌「同步工坊更新进游戏这个状态不存在 / 没必要」⇒ 已被证伪，功能存在且验证过（§5.2）。
- ❌ 用「相似度」给存档找合集 ⇒ 存档不记录客户端内容包，只能「完全一致 / 完全覆盖」。
- ❌ `.acf` 字段名 `timeupdated` ⇒ 是 `timeUpdated`。
- ❌ 下载 mod 用 SteamCMD ⇒ 管理器的「去订阅」是**打开 Steam 页面**，让 Steam 自己下。

---

## 8. 新对话开局模板

把下面这段直接贴给新对话（按需改最后一行）：

```text
项目：潜渊症 Mod 管理器（Electron + React + TS），仓库 D:\DSH\barotrauma-mod-manager。
先读 docs/HANDOVER.md（交接文档，含所有已验证结论）和 README.md，再按需读代码。
不要重新推导交接文档 §4 里已经验证过的结论；改完必须跑文档 §1.3 列的自检脚本。
注意：本机沙箱是 workspace-write，vite build / Electron 自检 / 写 %APPDATA% 需要
一次性 danger-full-access 升级；读中文文件用 [System.IO.File]::ReadAllText，不要用 Get-Content。
未经我明确同意，不要写真实的游戏目录（config_player.xml / ModLists / 存档 / Installed / LocalMods）。
git push 我自己来。

这次要做的事：<在这里写>
```

**建议的阅读顺序**：`docs/HANDOVER.md`（本文）→ `README.md` → `electron/services/index.js`（看 IPC 全貌）
→ 需要改的那个 service → 对应的 `src/components/*` → 对应的自检脚本。

**改动完成前的自检底线**：`node scripts/test-backend.cjs` 必须过；
碰上界面行为改动，跑对应的 `test-*-ui.cjs`；涉及真实目录的，先用 `smoke-app.cjs`（只读）。
