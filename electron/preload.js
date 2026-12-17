const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
  // settings
  getSettings: () => invoke('settings:get'),
  saveSettings: (s) => invoke('settings:save', s),
  /*
   * 把界面语言告诉主进程：原生文件/文件夹对话框的标题只能由主进程交给系统，
   * 渲染层给不了。见 electron/services/uilang.js。
   */
  setUiLang: (lang) => invoke('app:setUiLang', lang),
  pickFolder: (title) => invoke('dialog:pickFolder', title),
  pickFile: (title, filters) => invoke('dialog:pickFile', title, filters),
  pathExists: (p) => invoke('fs:exists', p),
  detectPaths: () => invoke('paths:detect'),

  // scan
  scan: () => invoke('scan'),

  // modlists
  getModlist: (fileName) => invoke('modlist:get', fileName),
  saveModlist: (fileName, name, entries) => invoke('modlist:save', fileName, name, entries),
  deleteModlist: (fileName) => invoke('modlist:delete', fileName),
  addModToModlist: (fileName, name, entry) => invoke('modlist:addMod', fileName, name, entry),
  removeModFromModlist: (fileName, entry) => invoke('modlist:removeMod', fileName, entry),

  // 合集导入 / 导出（联机时发给朋友）
  exportModlistFile: (name, entries, format, note) =>
    invoke('modlist:exportFile', name, entries, format, note),
  exportModlistText: (name, entries, note) => invoke('modlist:exportText', name, entries, note),
  previewImportModlist: (payload) => invoke('modlist:previewImport', payload),
  importModlist: (payload) => invoke('modlist:import', payload),
  applyModlist: (name, entries) => invoke('modlist:apply', name, entries),

  // 存档：读出每个存档当时启用了哪些 mod
  listSaves: () => invoke('saves:list'),

  // previews
  fetchPreviews: (ids) => invoke('previews:fetch', ids),
  /*
   * 所有 on* 监听都返回退订函数（与 onInstallSyncProgress 保持一致）。
   * 以前只有一个返回、其余返回 undefined，调用点就没法在 useEffect 清理里退订 ——
   * 重复挂载会叠加监听，同一个事件回调被触发多次。
   */
  onPreviewReady: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('previews:ready', handler);
    return () => ipcRenderer.removeListener('previews:ready', handler);
  },

  // 工坊详情（描述 / 标签 / 热度）；配了 API Key 时描述会是中文（本地化版本）
  getWorkshopDetails: (id, force) => invoke('workshop:details', id, force),
  // 把描述机器翻译成当前界面语言（作者没提供该语言版本时用）
  translateText: (text, lang) => invoke('translate:text', text, lang),

  // 刷新「工坊条目还在不在」的缓存
  refreshWorkshopChecks: () => invoke('workshop:refreshChecks'),

  // Steam Web API Key（有就走官方接口检查下架状态）
  getSteamApiKey: () => invoke('steam:getApiKey'),
  setSteamApiKey: (key) => invoke('steam:setApiKey', key),

  // covers (local mod manual cover)
  // modDir：让「选择封面图片」对话框默认停在这个 mod 自己的文件夹里
  setLocalCover: (sourceId, imagePath, modDir) => invoke('cover:set', sourceId, imagePath, modDir),
  // 恢复默认封面：删掉手动设的那张，回到自动找到的那张
  clearLocalCover: (sourceId) => invoke('cover:clear', sourceId),

  // 自定义显示名（只改界面上显示的名字，不动文件夹 / 合集条目）
  setModName: (sourceId, name) => invoke('mod:setName', sourceId, name),
  clearModName: (sourceId) => invoke('mod:clearName', sourceId),

  // categories
  getCategories: () => invoke('categories:get'),
  setModCategories: (sourceId, tags) => invoke('categories:setMod', sourceId, tags),
  saveCategories: (data) => invoke('categories:save', data),
  addCustomCategory: (name) => invoke('categories:addCustom', name),
  deleteCategory: (name) => invoke('categories:deleteTag', name),

  // 关联 mod（前置需求）
  setRelations: (key, keys) => invoke('relations:set', key, keys),

  // version compare actions
  getVersionDiff: (localId) => invoke('compare:diff', localId),
  overwriteLocalWithWorkshop: (localId, workshopId) => invoke('compare:overwrite', localId, workshopId),
  copyWorkshopToLocal: (workshopId, newName) => invoke('compare:copyToLocal', workshopId, newName),

  // 启动游戏
  launchGame: () => invoke('game:launch'),

  // 安全检查：只由界面上的按钮手动触发（不随启动 / 同步自动调用）
  securityScan: (scope) => invoke('security:scan', scope),
  checkSecurityComments: (ids) => invoke('security:comments', ids),
  getSecurityWhitelist: () => invoke('security:whitelist:get'),
  addSecurityWhitelist: (entries) => invoke('security:whitelist:add', entries),
  removeSecurityWhitelist: (keys) => invoke('security:whitelist:remove', keys),
  // 社区风险源只读拉取与内容指纹；没有任何提交举报 / 投票 / 写仓库的通道
  getSecurityCommunityFeed: (force) => invoke('security:community:get', force === true),
  securityModFingerprint: (dir) => invoke('security:fingerprint', dir),

  // 快照 / 回滚（本地 mod 的历史版本）
  listSnapshots: (modName) => invoke('snapshot:list', modName),
  createSnapshot: (modName) => invoke('snapshot:create', modName),
  restoreSnapshot: (modName, id) => invoke('snapshot:restore', modName, id),
  deleteSnapshot: (modName, id) => invoke('snapshot:delete', modName, id),

  // 删除本地 mod（连它的历史快照一起删）
  localModFootprint: (modName) => invoke('localmod:footprint', modName),
  deleteLocalMod: (modName, removeFromModlists) =>
    invoke('localmod:delete', modName, removeFromModlists),

  // 一键备份所有工坊 mod 到 LocalMods（scope='delisted' 时只备份已下架的）
  planWorkshopBackup: (scope) => invoke('backup:plan', scope),
  startWorkshopBackup: (scope) => invoke('backup:start', scope),
  cancelWorkshopBackup: () => invoke('backup:cancel'),
  onBackupProgress: (cb) => {
    const handler = (_e, progress) => cb(progress);
    ipcRenderer.on('backup:progress', handler);
    return () => ipcRenderer.removeListener('backup:progress', handler);
  },

  // 把 Steam 已下载、游戏还没装的工坊更新同步进 Installed
  planInstallSync: () => invoke('installsync:plan'),
  startInstallSync: () => invoke('installsync:start'),
  cancelInstallSync: () => invoke('installsync:cancel'),
  onInstallSyncProgress: (cb) => {
    const handler = (_e, progress) => cb(progress);
    ipcRenderer.on('installsync:progress', handler);
    // 返回取消订阅，弹窗关掉时别把监听留在那儿
    return () => ipcRenderer.removeListener('installsync:progress', handler);
  },

  // 更新
  updaterStatus: () => invoke('updater:status'),  updaterCheck: () => invoke('updater:check'),
  updaterDownload: () => invoke('updater:download'),
  updaterInstall: () => invoke('updater:install'),
  /*
   * 工坊版专用：检测 Steam 工坊目录里下载进来的那份是不是比当前新。
   * 纯本地文件读取（不联网、不需要 API Key），完整版调用会得到 found:false。
   */
  workshopUpdateCheck: () => invoke('updater:workshopCheck'),
  /*
   * 一键升级：运行工坊条目里的安装包（`--updated --force-run`），覆盖已装的程序。
   * 成功返回后主进程会延时退出，安装包装完自动把新版拉起来。
   */
  workshopUpdateApply: () => invoke('updater:workshopApply'),
  onUpdaterEvent: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('updater:event', handler);
    return () => ipcRenderer.removeListener('updater:event', handler);
  },

  // misc
  openPath: (p) => invoke('shell:openPath', p),
  openModFolder: (p) => invoke('shell:openPath', p),
  openExternal: (url) => invoke('shell:openExternal', url),
  getWorkshopPage: (id) => invoke('shell:openExternal', `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`),

  // 浏览创意工坊（要 Steam Web API Key）
  browseWorkshop: (params) => invoke('workshop:browse', params),
  browseWorkshopTags: () => invoke('workshop:browseTags'),
  // 工坊条目页面里的封面与截图（详情弹窗用）
  getWorkshopMedia: (id, force) => invoke('workshop:media', id, force),
  // 在 Steam 客户端里打开某个工坊条目（网页版用 openExternal 保底）
  openWorkshopInSteam: (id) => invoke('shell:openWorkshopInSteam', id)
});
