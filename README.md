<p align="center">
  <a href="README.md"><b><u>简体中文</u></b></a> ｜ <a href="README.en.md"><b><u>English</u></b></a>
</p>

# 潜渊症 Mod 管理器

替代《潜渊症 / Barotrauma》内置 mod 管理器的桌面工具：合集编排、一键应用到游戏、DLC 支持、本地 mod 与创意工坊版本对比、封面、按功能分类，以及手动触发的安全检查（仅供参考）。

## 功能

**Mod 库**
- 卡片网格：封面、版本、来源（本地 / 创意工坊）、分类标签
- 版本对比状态：`工坊有更新` / `本地已改版` / `本地=工坊`
- 搜索、来源筛选、分类筛选、「有更新」「未分类」快捷筛选、排序
- **「已下架」标记**：标出被作者从创意工坊撤掉的 mod，可一键只备份这些。
  填了 Steam Web API Key 时判定准确且快（一次批量请求）；没填则只能显示「工坊不可见」
- 工具栏与筛选条固定，只有卡片区滚动

**合集**
- 管理 `ModLists\*.xml`：新建 / 重命名 / 删除；拖拽排序（**顺序即加载顺序**）、搜索添加、移除、缺失提示
- **一键应用到游戏**：先备份 `config_player.xml`，只替换 `contentpackages` 段；应用后界面立刻刷新
- **「游戏当前应用」**：直接列出游戏现在真正加载的 mod（按加载顺序）
- **未订阅清单**：合集里有本机还没有的 mod 时，可一键筛出这些条目，逐个点「去订阅」打开工坊页面
- **导入 / 导出合集**（联机时把整套配置发给朋友）：
  - 导出 `.xml`（游戏原生格式，**对方不用装本管理器**）、`.json`（用本管理器的朋友用）、
    文本（贴聊天里，每个工坊 mod 一行带订阅链接）
  - 导入这三种都认（选文件或**直接粘贴**）：哪怕只有一串工坊 id 也能认出来，
    并自动补上 mod 名字、列出本机还没有的
  - 重名合集自动加序号，**不覆盖已有合集**

**DLC（游戏自带内容包）**
- 自动识别游戏根目录下的 `DLC\<文件夹>\filelist.xml`；DLC 不进入 Mod 库、不写进合集文件，也不会被自动启用，管理器不会修改或删除 DLC 文件
- 「游戏当前应用」和存档明细里单独标出 DLC：存档里的 DLC 不会当作缺失 mod，也不参与合集覆盖判断
- 「应用到游戏」/「按存档启用」只替换合集里的 mod，**当前已启用的 DLC 会原样保留**（去重后排在启用列表末尾）；原来没启用的 DLC 不会被擅自打开

**Mod 详情**
- 创意工坊描述（保留标题层级、列表、粗体斜体、链接）、订阅数 / 收藏数 / 浏览量 / 更新时间、工坊标签
- 本地 ↔ 创意工坊版本对比；一键加入 / 移出任意合集
- **关联 mod（前置需求）**：记下某个 mod 依赖哪些 mod，加入合集时会问要不要一起加
- 分类标签的新建 / 删除；设置封面、打开文件夹、跳转工坊页面
- 用创意工坊版覆盖本地版（自动留快照）、把工坊版复制为新本地 mod、删除本地 mod（连快照一起清）

**同步到游戏**
- 把「Steam 已经下载好、游戏还没装」的工坊更新直接装进 `WorkshopMods\Installed`
- 顶栏只在真有这种 mod 时出现，带数量；先列出清单和体积（`游戏里 v1.110 → Steam v1.111`）
  确认后才动手
- 与游戏内更新等价，但**不会让 Steam 把整包重下一遍**；已下架的 mod 不算「待同步」

**浏览工坊**
- 关键词搜索、5 种排序（最热门 / 趋势 / 最近更新 / 最新发布 / 口碑最好）、
  23 个分类标签（可多选）、翻页
- 点卡片看详情：封面 + **截图画廊**（点缩略图切换）、热度、分类，以及工坊描述的完整排版
- **描述优先用作者写的本地化版本**；作者没写你所用语言的条目可以一键「翻译成中文 / Translate to English」
  （**翻译目标跟着界面语言走**：中文界面翻成中文，英文界面翻成英文；结果按描述+目标语言分别缓存）
- 下载交给 Steam：点「在 Steam 里打开」→ 在客户端里点「订阅」→ 回来点「同步到游戏」
- ⚠️ 需要填 Steam Web API Key，并且能访问 Steam（国内通常要先开加速器）

**存档**
- 看清每个存档当时启用了哪些 mod（按加载顺序；DLC 单独标注），并标出游戏里已经没有的
- 找出能用它实现该存档的合集（「完全一致」，或「某某合集完全覆盖」，并列出多出来的 mod）
  - 注：游戏的存档不记录纯客户端型 mod（LuaCs 这类框架、UI），所以判定是「覆盖」而不是「完全一致」
- 一键：**应用那个合集** / **按存档启用** / **存为新合集**

**安全检查（独立页面，手动触发）**
- 侧栏「安全检查」是独立页面；**只有点「开始检测」才运行**，启动、切页、重新扫描都不会自动触发
- 可选检测范围：**已启用** = 游戏当前启用的本地 / 工坊 / DLC 内容包；**未启用** = 本地与工坊 Mod 库里未启用的内容包（含只留在 Installed 里的工坊副本，不含 DLC）。未启用结果把「高关注 → 需复核 → 提示 → 未命中」排前面，缺文件的排最后；缺 config 时两种范围都会提示无法确定
- 只读读取文件，**不执行 mod 代码、不改任何配置或 mod、不阻止启动**；切换范围会清掉旧报告，仍需再点一次「开始检测」
- 一组带说明的规则按「高关注 / 需复核 / 提示」列出命中的文件、行号、次数和摘录；干净结果也明确写「不等于安全」
- 与游戏的「自定义代码」警告对齐：对本地 / 工坊内容包，按 `filelist.xml` → `PluginInfo.xml` → `MainAssemblyInfo` 的声明，把实际存在的插件程序集在每个清单汇总成一条「需复核」；只确认声明和文件存在，不反编译、不评价程序集行为。官方 DLC 的内置程序集不套用这条规则
- 同时看「已启用」范围里工坊 mod 的公开页面有没有评论区标记（状态缓存 10 分钟）：**不登录、不解析评论内容**。正常条目页没有评论区标记（`closed`）时，结果摘要下方显示独立的橙色「未开评论区」提醒类别、受影响工坊 mod 数和「只看未开评论区」按钮，对应卡片也带「未开评论区」徽标与说明，提醒先打开工坊页检查。**它不并入高关注 / 需复核 / 提示，不算静态 finding，也不代表已确认病毒**：评论区关闭、页面改版或年龄门槛都可能造成；失败或不是正常条目页只显示「无法确认」且不计入。只有点检测后才会访问这些页面；「未启用」范围只做离线扫描，不查评论区
- 汇总里的「高关注」「需复核」统计框也是**筛选按钮**：点一下只显示含有该类命中的 mod，且卡片里只列该类命中；两类可同时选，再点一次或点「清除筛选」即可取消。「只看未开评论区」也是独立的类别筛选按钮，可与高关注 / 需复核同时生效；「清除筛选」会同时取消。「未开评论区」的 mod 即使静态 finding 为 0 也会被列出。顶部数字仍是当前未白名单 mod 的全局统计，下方状态会显示筛选后的内容包数和命中数
- 每个 mod 的「需复核」命中默认只显示前 4 条；超过 4 条时卡片底部出现「展开其余 N 条需复核」/「收起需复核」，高关注和提示不受折叠影响，切换筛选后回到默认折叠
- **安全白名单（本机）**：卡片上的「加入白名单」可把单个 mod 标为已确认安全；「批量加入白名单」进入勾选模式，可逐个勾选或「全选当前结果」后一次加入（全选只作用于当前筛选出的 mod）。加入后 mod 仍会被扫描，原报告不会改，但界面统计和结果列表立即忽略它的命中及「未开评论区」归类；页面顶部「安全白名单」可展开并移出，移出后立即恢复显示，无需重扫。白名单按 mod key 存在本机 userData 的 `security/whitelist.json`，已启用 / 未启用范围共用，不修改任何 mod 文件，**只是本地隐藏标记，不代表安全认证**
- **社区风险标记（GitHub 自动汇总，独立于本地扫描）**：进入安全页后自动只读固定地址 `community/feed.json`（raw.githubusercontent.com，10 分钟缓存、8 秒超时、1 MiB 上限，严格校验 schema）；「刷新风险源」强制重新拉取。公开 GitHub Issue 表单的举报按**内容指纹**汇总：默认 **90 天滚动窗口内至少 3 个独立 GitHub 账号**才会发布，同一账号重复 Issue 只算一次；客户端还要求**工坊 ID 与当前文件的内容指纹都匹配**，才在已扫描的工坊 mod 卡片显示「社区多人举报」、账号数、最近举报时间和证据 Issue 链接。已关闭或超出窗口的报告不计入；网络失败时保留最近一次成功缓存并标明过期，无缓存时只显示不可用。详见 [社区风险源说明](community/README.md)
- **社区标记不改变本地统计**：不增加高关注 / 需复核 / 提示，不删除 mod、不阻止启动；只对风险源涉及的已扫描工坊 ID 按需计算指纹（纯内存），白名单隐藏的 mod 不显示标记。指纹算法 `bmm-behavior-v1` 按相对路径完整哈希脚本、配置、程序集等行为文件，图片等纯资源只纳入路径和大小，所以换封面不会匹配，脚本内容或文件名变化则会。**「社区多人举报」不是人工确认或病毒结论**，可能误报、漏报或被多账号刷票
- **社区举报必须在浏览器中手动完成**：展开目标工坊卡片底部默认收起的「社区风险举报（手动）」→「复制指纹」（只写系统剪贴板，需要时按需计算指纹）→「打开 GitHub 举报表单」，在系统浏览器里自行填写、勾选并提交。软件**不提供内嵌举报、不上传文件或指纹、不创建 Issue、不保存 GitHub 写令牌**；Issue 内容和你的 GitHub 账号是公开的，请勿填写隐私信息或密钥
- **本地规则和社区标记都只是参考线索，不是杀毒或安全结论**：不反编译 DLL/EXE、不解压、不扫描媒体，也不把文件传给第三方情报或杀毒服务查询；除固定社区 feed 外，联网只涉及工坊信息和手动检测时的评论区可见性。「未开评论区」只是根据页面结构给出的优先检查提醒，不是感染概率或确诊结论；可能漏报，也可能误报，重要的 mod 请自己看来源和代码

**备份与回滚**
- **一键备份所有工坊 mod 到本地**：先告诉你占多少磁盘、几个新建几个更新，确认后才复制；带进度、可取消
- **本地 mod 历史版本与回滚**：每个本地 mod 保留最近 1 份快照（改动前的状态），
  回滚前会先把当前状态存成新快照，所以**回滚本身也能再滚回去**
  - 手动「创建快照」；此外每次覆盖工坊版、每次再次备份工坊 mod 之前都会自动留一份
- **封面**：工坊 mod 自动拉取并缓存，之后离线可用；本地 mod 默认占位图，可手动指定

**界面语言（中文 / English）**
- 设置里可切**中文 / English**，即时生效并记在本机
- **首次启动按系统语言定**：简体/繁体中文 → 中文界面；其它语言一律英文。
  之后不再跟随系统语言（想换就进设置里手动切）
- 窗口标题、日期格式、内置分类名都跟着语言走；**mod 名、你的自建标签、路径是数据，不翻译**
- 安装包与完整版分开：文件名带 `workshop` 的那个是创意工坊版（不索取 Steam Web API Key、无「浏览工坊」、更新由 Steam 工坊下发）

## 使用指南

### 安装

从 [Releases](../../releases) 下载 `barotrauma-mod-manager-setup-<版本>.exe`，双击安装
（**按用户安装，不需要管理员权限**，装到 `%LocalAppData%\Programs\`）。

首次打开会自动扫描常见 Steam 安装位置来填充目录设置；没检测到就在「设置」页点「自动检测」或手动指定。

### 需要填的 6 个目录

| 设置项 | 说明 |
| --- | --- |
| 游戏根目录 | 潜渊症安装目录，如 `…\steamapps\common\Barotrauma` |
| 合集文件夹 | `…\Barotrauma\ModLists` |
| 本地 mod 文件夹 | `…\Barotrauma\LocalMods` |
| 创意工坊 mod 文件夹 | `…\steamapps\workshop\content\602960` |
| config_player.xml | 「应用到游戏」写入的目标 |
| 已安装的工坊 mod 目录 | `%LocalAppData%\…\WorkshopMods\Installed`（游戏**实际加载**的位置） |

### 日常怎么用

1. **Mod 库**：浏览 / 搜索 / 打标签，工坊有更新的 mod 会标出来
2. **合集**：编排顺序 → 「应用到游戏」（会自动备份 `config_player.xml`），之后启动游戏即生效
3. 游戏里还没装上的工坊更新 → 点顶栏「**同步到游戏**」
4. **联机前**：把合集「导出」发给朋友（`.xml` 或文本都行）；朋友「导入」后按「只看未订阅」逐个订阅
5. **存档**：反查某个存档当时启用了哪些 mod，以及该用哪个合集

### 自动更新

- **完整版**：每次启动会静默向 GitHub Releases 查一次新版本，有更新时界面顶部出现提示条，点「下载更新」→「立即重启安装」即可；也可以在「设置 → 关于与更新」里手动检查。
- **创意工坊版**：不使用 electron-updater；订阅的 Steam 工坊条目下载新版后，程序会在启动时检测条目里的版本标记，提示用其中的安装包覆盖升级。两条渠道互不混用。

## 安全说明

### 写游戏目录的时候，怎么保证不弄坏东西

- **应用合集**：先备份再写，只动 `<contentpackages>` 段，段外逐字节不变，缺段则中止。
  备份固定在 `config_player.xml.bak` 一个文件上，每次应用覆盖，不在游戏目录里堆积。
- **用创意工坊版覆盖本地**：先把本地文件夹**同盘改名**到 `LocalMods` 的**同级**目录
  `ModManagerBackups\`（改名是瞬时的，不占额外空间），失败会自动回滚。
- **合集文件名**做了目录穿越拦截；「同步到游戏」「导入合集」也都只接受合法的 id / 文件名。
  「覆盖本地版」「删除本地 mod」「删除快照」这类会删东西的操作，参数必须先通过路径边界校验
  （只允许 `LocalMods` 的直接子项、快照 id 只允许本程序自己生成的格式），越界一律拒绝。
- **备份与快照**都放在 `LocalMods` 的**同级**目录 `ModManagerBackups\`：`<mod 名>\<时间戳>\`。
  刻意不放进 `LocalMods`，避免被游戏当成 mod 扫描到；不要手改快照文件夹名（时间戳就是它的 id）。
  快照是完整副本，攒多了会占空间，可在详情页逐个删除。

### 这个程序会碰什么（access & privacy）

一条原则：**只做完成功能必须做的事，能只读就不写，能不碰系统就不碰。**

| 操作 | 用途与范围 |
| --- | --- |
| 定位安装位置 | 只 `Test-Path` 几个常见 Steam 路径（各盘符的 `Steam` / `SteamLibrary` / `Games\Steam`、`Program Files`），命中即停；再读 `libraryfolders.vdf` 找出你声明的游戏库。**找不到就让你在设置里手填** |
| 本地读取 | 你选定的游戏目录、当前用户的 Barotrauma mod / 配置目录、工坊订阅目录与 `.acf`、`.save` 存档。解析 mod 的 `filelist.xml` 与 XML 定义，以及 `DLC\` 目录的 `filelist.xml`；点「开始检测」时才按所选范围读取「已启用」或「未启用」内容包的文件做静态检查。**不执行任何 mod 代码** |
| 判断游戏是否在运行 | **不枚举进程、也不主动去试文件句柄**。做法是：动手改文件时如果 Windows 报 `EBUSY / EPERM`，就把它翻译成"文件被占用（游戏正在运行）—— 关掉游戏后重试"。这是**从错误反推**，不是去查系统：它无法知道是哪个进程占用，也无法检查另一个安装 |
| 联网（由你进入页面或操作触发） | 工坊浏览 / 详情 / 封面（Steam 官方 Web API + 工坊页面）、描述翻译、检查更新。进入「安全检查」页或点「刷新风险源」时，主进程只读获取 `raw.githubusercontent.com` 上本仓库的固定 `community/feed.json`（只发普通 GET，不发送本机信息；8 秒超时、1 MiB 上限、10 分钟缓存）。手动点「开始检测」后访问 `steamcommunity.com` 的公开工坊条目页面，判断页面有没有评论区标记（不登录；只对「已启用」范围里已扫描的工坊 mod 请求；「未启用」范围不查评论区）。启动其它页面与「重新扫描」**只读本地文件，不联网** |
| 写盘 | 你请求的改动 + 本工具自己的数据：`%AppData%\潜渊症Mod管理器\` 下的 `settings.json`、`categories.json`、`relations.json`、`steam-api-key.json`、`workshop-checks.json`、`steam-api-host.json`、`previews\`（封面缓存）、`covers\`（手动封面）、`workshop\` / `workshop-pages\`（详情与页面缓存）、`translations\`（机翻缓存）、`security\comments.json`（工坊评论区可见性缓存）、`security\community-cache.json`（社区风险源 last-good 缓存）。内容指纹只保存在内存，白名单与上述缓存只在本机；**以上数据不上传** |
| 启动其它程序 | 只有你点的时候：启动游戏、在 Steam 里打开工坊页、用系统浏览器打开链接、打开 mod/存档文件夹。「打开路径」只允许**目录**，不接受文件（避免被用来启动可执行文件） |

**明确不做的事：**

- **不枚举系统进程**、不读别的进程内存、不结束任何进程。
- **不写注册表**、不读浏览器数据、不读你的账号凭据。
- **不需要管理员权限**，全程不弹 UAC：安装包是**按用户安装**（`perMachine=false`、`allowElevation=false`），
  构建里也没有 `requestedExecutionLevel`。
- 没有遥测、没有自动上报、**没有任何数据回传**：本程序连自己的服务器都没有；社区举报只能在浏览器里由你手动提交。

**联网时数据会去哪里：**

- `api.steampowered.com` / `community.steam-api.com`（工坊接口）、`steamcommunity.com`（工坊页面）、
  `images.steamusercontent.com`（封面与截图）、`api.mymemory.translated.net`（机翻）、
  GitHub（检查更新）、`raw.githubusercontent.com`（只读本仓库固定 `community/feed.json`，主进程获取并缓存）。点证据 Issue 或「在 GitHub 举报」时，仅用系统浏览器打开对应 GitHub 页面；表单内容由你在浏览器里提交，不经过管理器。
- 工坊封面与截图是**渲染层直接从 Steam 的图片 CDN 加载**的，其余外部数据都由主进程获取后落本地缓存。
- 唯一会把**内容本身**发出去的功能是「翻译」：点了它，描述文本会发给 MyMemory（第三方免费服务）。
  **目标语言 = 当前界面语言**（中文界面翻成中文，英文界面翻成英文），译文分开缓存。
  不点就不发。

**限制（别误以为这是沙箱）：** 以上都是本程序代码层面的约束，**不是操作系统的隔离**。
mod 自己的代码是在游戏里运行的，不受本工具控制；本工具也不会去限制别的程序。
另外判断"文件被占用"和真的去改文件之间有天然的时间差，所以改之前请关掉游戏、并留好备份。

### Steam Web API Key

- 只有「工坊下架检查」和「浏览工坊」需要它，**其余功能不需要**。
- Key **只存在你自己的机器上**（`%AppData%\潜渊症Mod管理器\steam-api-key.json`，明文），
  请求直接从你的机器发往 Steam，**不经过任何中转服务器，我们没有服务器**。
- 只读取公开的工坊条目信息（标题、描述、标签、封面、订阅数等）；**不调用任何需要账号授权的接口**，
  也接触不到你的账号、密码或库存。
- 使用它受 [Steam Web API Terms of Use](https://steamcommunity.com/dev/apiterms) 约束（每天 10 万次调用上限、
  不得暗示 Valve 背书、不得共享 Key 等）；建议在[申请页](https://steamcommunity.com/dev/apikey)把用途写成
  「个人使用的 mod 管理器」。

## 常见问题

**Q：应用合集后游戏里没生效？**
A：确认「设置」里的 `config_player.xml` 指向的是游戏根目录下那份，并且改完之后重启游戏。

**Q：工坊 mod 明明更新了，游戏里还是旧版？**
A：游戏不会自动装 —— 要你在 mod 列表里自己按更新键。管理器会在顶栏显示「同步到游戏 N」，
   点一下就能装好，而且不会让 Steam 把整包重下一遍。如果提示「文件被占用」，先关掉游戏再点一次。

**Q：某些 mod 没有封面？**
A：Steam 接口对该条目没返回封面图（部分 mod 本来就没上传预览图），会显示占位色块。

**Q：本地 mod 显示「无工坊对应」？**
A：该 mod 的 `filelist.xml` 里没有 `steamworkshopid`，无法自动匹配（自制的或改了标识的 mod）。
   这是正常的，不影响使用。

**Q：DLC 为什么没有出现在 Mod 库或合集里？**
A：DLC 是游戏自带的内容包，不是 `LocalMods` / 工坊 mod。它只在「游戏当前应用」、存档明细和安全检查里单独显示。
   应用合集时会保留当前已启用的 DLC、去重后排在列表末尾；没启用的 DLC 不会被自动打开，也不会被改动文件。

**Q：安全检查显示「未命中」或「高关注」，能说明这个 mod 安全 / 有毒吗？**
A：都不能。它只做有限规则的文本 / 二进制字符串匹配，并查看公开工坊页面上有没有评论区标记；命中的只是线索，未命中也不代表没有后门。
   页面不会执行 mod 代码、不会反编译或解压，也不会自动拦截启动；重要 mod 请自己看来源和代码。

**Q：安全检查的「已启用 / 未启用」范围分别包括什么？**
A：「已启用」检查 `config_player.xml` 当前启用的本地、工坊和 DLC 内容包，并查看其中工坊 mod 的评论区。「未启用」检查本地 Mod 和工坊 Mod 库里当前未启用的内容包（含仅留在 Installed 里的工坊副本），排除已启用项和 DLC；只做离线文件扫描，不查询评论区。切换范围会清空旧报告，需要再点「开始检测」。读不到 `config_player.xml` 时无法确定启用集合，两种范围都会提示读不到配置。

**Q：把 mod 加入「安全白名单」是不是说明它没毒？**
A：不是。白名单只是本机保存的隐藏标记，不是扫描结论或安全认证；名单里的 mod 仍会被扫描，只是命中不再出现在统计和列表里。它保存在 userData 的 `security/whitelist.json`（按 mod key，已启用 / 未启用范围共用）；可随时展开页面顶部的「安全白名单」移出，移出后原报告立即恢复显示，无需重扫。批量加入只勾选你实际选中的当前结果，不会因为换了筛选就偷偷多选。

**Q：「社区多人举报」是不是说明这个 mod 已经确认有病毒？**
A：不是。它是公开 GitHub Issue 表单的自动汇总信号，不是安全团队复核、杀毒结果或人工结论。默认同一内容指纹在 90 天滚动窗口内有至少 3 个独立 GitHub 账号举报才出现；只有工坊 ID 和扫描时算出的内容指纹都匹配才标到卡片，已关闭或过期的报告会被移除。多账号刷票无法完全杜绝，因此它不改变本地高关注 / 需复核 / 提示的计数，不自动删除 mod 或阻止启动；请打开证据 Issue 自行核对，或按你的判断加入本地白名单。

**Q：怎么向社区举报？软件会不会替我提交，或把文件传出去？**
A：不会替你提交。先在「安全检查」扫描目标工坊 mod，展开卡片底部默认收起的「社区风险举报（手动）」，点「复制指纹」并核对显示的工坊 ID；再点「打开 GitHub 举报表单」，在系统浏览器里登录 GitHub、填写问题类别和依据、勾选确认并自行提交。软件只计算并复制指纹、打开链接和读取汇总 feed；**没有内嵌举报入口、上传或创建 Issue 的 IPC**。Issue 正文和你的 GitHub 账号会公开，别贴隐私、密钥或恶意程序本体。部署、阈值、权限和撤销方式见 [community/README.md](community/README.md)。

**Q：游戏提示某个 mod「包含自定义代码 / 不安全」，为什么和安全检查的结论不一样？**
A：游戏弹的是「内容包里有会在游戏中运行的自定义代码」的通用警告，不等于查出了病毒。安全检查会把 `PluginInfo.xml` 声明且实际存在的插件程序集单独列为「需复核」；但它只确认声明和文件存在，不反编译，也不判断程序集具体做什么，其它未命中的规则仍不代表安全。

**Q：工坊 mod 卡片上写「未安装」/ 应用时提示有 mod 没安装？**
A：说明它在 Steam 订阅目录里、但游戏还没把它装到 `WorkshopMods\Installed`。
   启动一次游戏即可自动安装，或者直接点顶栏「同步到游戏」。

**Q：「浏览工坊」提示连不上 Steam / 需要 API Key？**
A：这个页面用的是 Steam 官方接口：需要先在 [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey)
   申请一个 Key 填到「设置」里，且**本机能访问 Steam**（国内一般要开加速器）。
   申请时「域名」和邮箱请**如实填写**（域名可以填 `localhost`，但要填一个真实可用的邮箱）——
   填虚假信息属于违反 [Steam Web API Terms of Use](https://steamcommunity.com/dev/apiterms)，
   有被停用 Key 的风险；用途写「个人使用的 mod 管理器」即可。

**Q：翻译按钮翻了但读起来怪？**
A：只有作者**没提供你所用语言描述**的 mod 才需要机翻（作者写了对应语言会直接用他的原文）。
   机器翻译对专有名词本来就不准，只能看个大概。译文会按"描述 + 目标语言"分开缓存，
   所以中英界面互不干扰，同一个 mod 每种语言只翻一次。

## 技术栈

- **桌面框架**：[Electron](https://www.electronjs.org/) 33
- **界面**：React 18 + TypeScript + Vite 5（无 UI 框架依赖，手写 CSS）
- **主进程**：Node.js；工坊数据来自 Steam 官方 Web API（`ISteamRemoteStorage` /
  `IPublishedFileService`）与工坊页面；描述、封面、截图、翻译都有本地缓存
- **自动更新**：[electron-updater](https://www.electron.build/auto-update) + GitHub Releases
- **打包**：electron-builder（NSIS，按用户安装）；图标由 `scripts/make-icon.cjs` 纯 Node 生成

### 从源码构建

需要 Node.js 18+ 与 pnpm。

```bash
pnpm install
pnpm app            # 构建界面 + 启动桌面客户端
```

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 只跑界面开发服务器（浏览器打开，走内置示例数据） |
| `pnpm build` | 只构建界面产物到 `dist/` |
| `pnpm start` | 用已构建的 `dist/` 启动桌面客户端 |
| `pnpm run pack:full` | 构建并校验完整版 NSIS 安装包（输出到 `release/`） |
| `pnpm run pack:workshop` | 构建并校验创意工坊版 NSIS 安装包（输出到 `release-ws/`） |

> 要用上面的 `pnpm run pack:full` / `pnpm run pack:workshop`。裸写 `pnpm pack` 会命中 pnpm 自己的内置命令（打 npm 包）；旧的通用 `pnpm run pack` 也不做两条构建线的产物校验。

两条构建线共用同一个版本号，产物分目录保存：

```
release\barotrauma-mod-manager-setup-<版本>.exe             完整版安装包
release\latest.yml                                         完整版自动更新清单（必传）
release\barotrauma-mod-manager-setup-<版本>.exe.blockmap    完整版增量更新用（可选）
release-ws\barotrauma-mod-manager-workshop-setup-<版本>.exe 创意工坊版安装包（没有 latest.yml）
```

> `latest.yml` 必须和安装包一起上传，否则客户端更新会 404。`.blockmap` 不上传也能更新，
> 只是客户端会整包下载、没法只下差异部分。
>
> 安装包文件名刻意用 ASCII：`latest.yml` 里的 `path` 必须和实际上传的文件名**完全一致**，
> 用中文名时两者会对不上。

<details>
<summary>发布新版本（给自己看的检查清单）</summary>

1. 改 `package.json` 里的 `version`，并同步 `workshop/bmm-app.json` 和 `workshop/filelist.xml` 的版本。**不改版本号客户端不会认为有更新。**
2. 先确认这个版本号没发布过，再分别跑 `pnpm run pack:full` 与 `pnpm run pack:workshop`。
3. 到 GitHub 建 Release，tag 用 `v<版本>`（和 `package.json` 一致）。
4. 完整版上传 `release\` 里的 `barotrauma-mod-manager-setup-<版本>.exe`、`latest.yml` 和 `.exe.blockmap`。
   创意工坊版只上传 `release-ws\barotrauma-mod-manager-workshop-setup-<版本>.exe`；**绝不能上传工坊版的 `latest.yml`**（同名文件会覆盖完整版的更新清单）。
   - ⚠️ **不要勾 `Set as a pre-release`** —— 预发布版本客户端会直接跳过。
5. release 说明建议**直接把 Markdown 文本粘进正文**（比只挂一个附件链接更容易读）。
6. 老版本客户端下次启动就会提示更新。

</details>

<details>
<summary>首次打包可能因 Windows 符号链接权限失败</summary>

electron-builder 会解压 `winCodeSign-2.6.0.7z`，包里含两个 macOS 的符号链接，普通 Windows 账户
没有「创建符号链接」特权会报 `Cannot create symbolic link …`。这对 Windows 打包没有实际影响，
把已解压内容补到正式缓存名再重跑即可：

```powershell
$cache = "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign"
$tmp = Get-ChildItem $cache -Directory | Where-Object { $_.Name -match '^\d+$' } | Select-Object -First 1
Copy-Item $tmp.FullName (Join-Path $cache 'winCodeSign-2.6.0') -Recurse -Force
```

</details>

## 项目结构

```
electron/            主进程
  main.js            窗口 + 启动
  preload.js         暴露给界面的 window.api
  protocol.js        local-img:// 协议（显示本地图片）
  services/
    index.js         IPC 注册
    detect.js        自动检测 Steam / 游戏目录
    settings.js      目录设置读写
    mods.js          扫描 mod、解析 filelist.xml、版本对比
    modlists.js      合集文件读写
    config.js        应用到 config_player.xml（保留已启用的 DLC）
    security.js      手动安全检查：离线静态扫描 + 工坊评论区可见性
    securitywhitelist.js 本机安全白名单读写（userData/security/whitelist.json）
    modfingerprint.js 安全检查的只读内容指纹（bmm-behavior-v1；只哈希行为文件，不写盘）
    communityrisk.js 固定 GitHub 社区风险源：严格校验、窗口过滤、10 分钟缓存与 last-good 降级
    saves.js         解析 .save，读出「这个存档当时启用了哪些 mod」
    installsync.js   把 Steam 已下载、游戏还没装的工坊更新同步进 Installed
    workshopbrowse.js 浏览创意工坊（QueryFiles：搜索 / 排序 / 分类统计）
    workshoppage.js   从工坊页面 HTML 里抽封面与截图（详情弹窗用）
    openinsteam.js    在 Steam 客户端里打开工坊页面（直接调 steam.exe）
    translate.js      描述没有对应语言版本时用免费接口翻译（目标=界面语言，源语言自动识别）
    share.js          合集的导入 / 导出（xml / json / 文本三种形态）
    steam.js         工坊封面与详情（公开接口 + 缓存）
    categories.js    分类规则与标签持久化
    relations.js     mod 之间的关联（前置需求）
    updater.js       自动更新（electron-updater + GitHub Releases）
    backup.js        快照 / 回滚 / 一键备份工坊 mod
    fsutil.js        复制目录、统计体积、文件名清洗等
src/                 界面（React + TypeScript，无 UI 框架依赖，手写 CSS）
  workshopText.tsx   工坊描述的 BBCode → 安全 React 节点
scripts/             自检与工具脚本（community-feed.cjs 是 Actions 的 Issue 解析/去重/阈值汇总）
.github/ISSUE_TEMPLATE/community-risk-report.yml  公开 GitHub 举报表单
.github/workflows/community-risk.yml  Issue 事件 + 每日定时：只读 build → 仅写 feed 的 publish 两个 job
community/feed.json  自动发布的公开风险源（种子为空）；运维与边界说明见 community/README.md
```

界面层在检测不到 `window.api` 时会自动回落到内置示例数据 —— 所以 `pnpm dev` 直接用浏览器
就能看界面，不需要启动 Electron。

### 自检

```bash
node scripts/test-backend.cjs                    # 后端逻辑（合成样本，不依赖本机数据）
node scripts/test-dlc-security.cjs               # DLC 识别/保留 + 安全检查后端（合成样本，评论区注入 fetch，不联网）
node scripts/test-community-risk.cjs              # 社区风险：内容指纹、Issue Form 解析/去重/阈值/窗口、feed 校验、缓存降级（52 PASS，不联网）
node scripts/test-preview.cjs                    # 封面服务（需要联网）
pnpm exec electron scripts/smoke-app.cjs         # 端到端（真实目录，只读）
pnpm exec electron scripts/shots.cjs             # 界面截图 + 滚动/交互校验
pnpm exec electron scripts/test-desc-scroll.cjs  # 工坊描述能否真的滚（发真实滚轮事件）
pnpm exec electron scripts/test-apply-ui.cjs     # 「应用到游戏」点一次界面就更新（隔离临时目录）
pnpm exec electron scripts/test-saves-ui.cjs     # 存档页：解析、对应合集、两个动作（隔离临时存档）
pnpm exec electron scripts/test-security-ui.cjs  # 安全页：手动触发、两范围、白名单单个/批量/持久化、筛选、折叠边界、评论区桩（隔离目录）
pnpm exec electron scripts/test-community-ui.cjs  # 社区风险 UI：只读 feed、按指纹命中/不符/过期、离线降级、证据链接、复制指纹；IPC 用合成桩（38 PASS，隔离目录）
pnpm exec electron scripts/test-sync-ui.cjs      # 工坊更新同步进游戏（隔离临时目录）
pnpm exec electron scripts/test-browse-ui.cjs    # 浏览工坊：没 key / key 失效时的提示（隔离 userData）
pnpm exec electron scripts/test-share-ui.cjs     # 合集导入导出 + 未订阅清单（隔离临时目录）
```

带 `-ui` 的脚本都用**隔离的 `userData` + 临时目录**跑真实 IPC，不会碰你的游戏目录；
要指定游戏目录时可用环境变量 `BMM_GAME_DIR` / `BMM_WORKSHOP_DIR`。

`scripts/compare-mod-dirs.cjs` 是个诊断工具：比对一个 mod 的两份副本是否内容一致
（例如拿 SteamCMD 干净下载的那份，验证「同步到游戏」装进去的到底是不是最新版）：

```bash
node scripts/compare-mod-dirs.cjs "<目录A>" "<目录B>" [更多目录…]
```

## 协议

[MIT](LICENSE)
