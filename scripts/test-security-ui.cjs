/**
 * 端到端验证「安全检查」独立页：
 *   进入页面不自动扫描 → 点按钮才扫描 → 合成样本的报告 / 免责声明 / 局限说明
 *   顺带验证「合集」当前启用列表能显示 DLC。
 *
 * 全部使用隔离 userData + 临时游戏目录，真实目录一个字节都不会动。
 * 运行前先 pnpm build。建议把 TEMP / TMP 指到白名单目录。
 */
'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.disableHardwareAcceleration();

const { freshDir } = require('./_tmpdir.cjs');
const TMP = freshDir(path.join(ROOT, 'tmp-test'));

const USERDATA = path.join(TMP, 'userdata');
const GAME = path.join(TMP, 'game');
const LOCAL = path.join(GAME, 'LocalMods');
const INSTALLED = path.join(TMP, 'installed');
const MODLISTS = path.join(TMP, 'modlists');
const SAVES = path.join(GAME, 'saves');
const CFG = path.join(GAME, 'config_player.xml');
const SHOT = process.env.BMM_UI_SHOT || '';
const EXTRA_SHOT_DIR = process.env.BMM_UI_EXTRA_SHOT || '';

app.setName('bmm-security-ui-test');
app.setPath('userData', USERDATA);

const { registerLocalImgScheme, handleLocalImg } = require('../electron/protocol');
const services = require('../electron/services');
registerLocalImgScheme();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
function ok(cond, label, extra) {
  if (cond) {
    pass++;
    console.log('  PASS  ' + label);
  } else {
    fail++;
    console.log('  FAIL  ' + label + (extra !== undefined ? ' — ' + extra : ''));
  }
}

function put(abs, data) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data, 'utf8');
  return abs;
}

function fixtures() {
  for (const d of [USERDATA, GAME, LOCAL, INSTALLED, MODLISTS, SAVES]) fs.mkdirSync(d, { recursive: true });

  // 合成 DLC：名称带 XML 实体，确认界面显示的是还原后的名称
  put(path.join(GAME, 'DLC', 'Home & Harbor', 'filelist.xml'),
    '<contentpackage name="Home &amp; Harbor Expansion" modversion="1.28.1.0" gameversion="1.15.34.1">\n' +
    '  <Item file="%ModDir%/Content/Config.xml" />\n' +
    '</contentpackage>\n');
  put(path.join(GAME, 'DLC', 'Home & Harbor', 'Content', 'Config.xml'), '<Infrastructure />\n');

  // 本地 mod：一个普通样本、一个故意含少量规则文本的合成样本（只写在临时目录，不会执行）
  put(path.join(LOCAL, 'uibad', 'filelist.xml'),
    '<contentpackage name="UI Test Mod" modversion="1.0" gameversion="1.15.40.0" />\n');
  put(path.join(LOCAL, 'uibad', 'Scripts', 'sample.lua'), [
    '-- synthetic sample only, never executed',
    'os' + '.execute("echo ui")',
    'local f = io' + '.open("sample.txt", "w")'
  ].join('\n'));
  put(path.join(LOCAL, 'uiclean', 'filelist.xml'), '<contentpackage name="Clean UI Mod" modversion="1.0" />\n');
  put(path.join(LOCAL, 'uiclean', 'clean.lua'), "print('hello')\n");
  put(path.join(LOCAL, 'uiplugin', 'filelist.xml'),
    '<contentpackage name="Plugin UI Sample" modversion="1.0">\n' +
    '  <PluginInfo file="%ModDir%/PluginInfo.xml" />\n' +
    '</contentpackage>\n');
  put(path.join(LOCAL, 'uiplugin', 'PluginInfo.xml'),
    '<PluginInfos>\n' +
    '  <MainAssemblyInfo assemblypath="%ModDir%/Plugins/Plugin.dll" platforms="Windows" targets="Client" />\n' +
    '</PluginInfos>\n');
  put(path.join(LOCAL, 'uiplugin', 'Plugins', 'Plugin.dll'), Buffer.from('placeholder dll'));

  // 未启用范围样本（不写入 config）：本地、已订阅且已安装、仅 Installed 残留。
  put(path.join(LOCAL, 'uidisabled', 'filelist.xml'),
    '<contentpackage name="Disabled Local UI Sample" modversion="1.0" />\n');
  put(path.join(LOCAL, 'uidisabled', 'Scripts', 'disabled.lua'), [
    '-- synthetic disabled sample only, never executed',
    'os' + '.execute("echo disabled ui")'
  ].join('\n'));
  // 折叠边界：一个 5 条需复核（另有 1 条高关注），一个恰好 4 条需复核。
  // 高关注与需复核写在同一张卡里，确认只折叠多出来的需复核，不影响其它严重度。
  put(path.join(LOCAL, 'uidisabledmany', 'filelist.xml'),
    '<contentpackage name="Many Review UI Sample" modversion="1.0" />\n');
  put(path.join(LOCAL, 'uidisabledmany', 'Scripts', 'review1.lua'), [
    '-- synthetic folding sample only, never executed',
    'os' + '.execute("echo ui review")',
    'do' + 'file("review2.lua")'
  ].join('\n'));
  for (let i = 2; i <= 5; i++) {
    put(path.join(LOCAL, 'uidisabledmany', 'Scripts', 'review' + i + '.lua'),
      'do' + 'file("review' + i + '.lua")\n');
  }
  put(path.join(LOCAL, 'uidisabledfour', 'filelist.xml'),
    '<contentpackage name="Four Review UI Sample" modversion="1.0" />\n');
  for (let i = 1; i <= 4; i++) {
    put(path.join(LOCAL, 'uidisabledfour', 'Scripts', 'four' + i + '.lua'),
      'do' + 'file("four' + i + '.lua")\n');
  }
  const wsRoot = path.join(GAME, 'workshop');
  put(path.join(wsRoot, '3333333333', 'filelist.xml'),
    '<contentpackage name="Disabled Workshop UI Sample" modversion="3.0" />\n');
  put(path.join(INSTALLED, '3333333333', 'filelist.xml'),
    '<contentpackage name="Disabled Workshop UI Sample" modversion="3.0" />\n');
  put(path.join(INSTALLED, '3333333333', 'Scripts', 'ws-disabled.lua'),
    'os' + '.execute("echo disabled workshop ui")\n');
  put(path.join(INSTALLED, '4444444444', 'filelist.xml'),
    '<contentpackage name="Installed Only UI Sample" modversion="4.0" />\n');

  // 合成工坊 mod（已安装目录）。评论 IPC 在测试里被替换成不联网的桩，绝不发真实请求。
  const wsFilelist = path.join(INSTALLED, '2222222222', 'filelist.xml');
  put(wsFilelist, '<contentpackage name="Workshop UI Sample" modversion="2.0" gameversion="1.15.40.0" />\n');
  put(path.join(INSTALLED, '2222222222', 'Scripts', 'ws.lua'), "print('workshop ui')\n");

  put(CFG, [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<config language="Simplified Chinese" savepath="' + SAVES + '">',
    '  <contentpackages>',
    '    <corepackage path="Content/ContentPackages/Vanilla.xml" />',
    '    <regularpackages>',
    '      <package path="LocalMods/uibad/filelist.xml" />',
      '      <package path="LocalMods/uiclean/filelist.xml" />',
      '      <package path="LocalMods/uiplugin/filelist.xml" />',
      '      <package path="DLC/Home &amp; Harbor/filelist.xml" />',
    '      <package path="' + wsFilelist + '" />',
    '    </regularpackages>',
    '  </contentpackages>',
    '</config>',
    ''
  ].join('\n'));

  put(path.join(USERDATA, 'settings.json'), JSON.stringify({
    gameDir: GAME,
    modListsDir: MODLISTS,
    localModsDir: LOCAL,
    configPlayerPath: CFG,
    workshopModsDir: path.join(GAME, 'workshop'),
    installedWorkshopDir: INSTALLED
  }, null, 2));
}

const READ_STATE = [
  '(() => {',
  '  const q = (s) => document.querySelector(s);',
  '  const statEls = Array.from(document.querySelectorAll(".security-stat"));',
  '  const stats = statEls.map((el) => ({',
  '    value: ((el.querySelector(".security-stat-value") || {}).textContent || "").trim(),',
  '    label: ((el.querySelector(".security-stat-label") || {}).textContent || "").trim()',
  '  }));',
  '  const statButtons = Array.from(document.querySelectorAll(".security-stat-btn")).map((el) => ({',
  '    value: ((el.querySelector(".security-stat-value") || {}).textContent || "").trim(),',
  '    label: ((el.querySelector(".security-stat-label") || {}).textContent || "").trim(),',
  '    pressed: el.getAttribute("aria-pressed"), disabled: !!el.disabled',
  '  }));',
  '  const cards = Array.from(document.querySelectorAll(".security-mod")).map((el) => ({',
  '    key: el.getAttribute("data-mod-key") || "",',
  '    name: ((el.querySelector(".security-mod-name") || {}).textContent || "").trim(),',
  '    cls: String(el.className || ""),',
  '    text: el.textContent || "",',
  '    badges: Array.from(el.querySelectorAll(".badge")).map((b) => (b.textContent || "").trim()),',
  '    findingCount: el.querySelectorAll(".security-finding").length,',
  '    findings: Array.from(el.querySelectorAll(".security-finding")).map((f) => f.textContent || ""),',
  '    findingSeverities: Array.from(el.querySelectorAll(".security-finding")).map((f) => {',
  '      const m = /\\bsev-(high|medium|info)\\b/.exec(String(f.className || "")); return m ? m[1] : "";',
  '    }),',
  '    selected: el.classList.contains("is-selected"),',
  '    hasCheckbox: !!el.querySelector(".security-select-box input"),',
  '    checkboxChecked: !!((el.querySelector(".security-select-box input") || {}).checked),',
  '    hasWhitelistAdd: !!el.querySelector(".security-whitelist-add"),',
  '    statsText: ((el.querySelector(".security-mod-stats") || {}).textContent || "").trim(),',
  '    fold: (() => {',
  '      const b = el.querySelector(".security-fold-toggle");',
  '      if (!b) return null;',
  '      return { text: (b.textContent || "").trim(), expanded: b.getAttribute("aria-expanded") };',
  '    })()',
  '  }));',
  '  const sec = q(".security");',
  '  const wl = q(".security-whitelist-panel");',
  '  return {',
  '    exists: !!sec,',
  '    busy: sec ? sec.getAttribute("aria-busy") : null,',
  '    summary: !!q(".security-summary"),',
  '    empty: !!q(".security-empty"),',
  '    emptyText: ((q(".security-empty") || {}).textContent || "").trim(),',
  '    buttonTexts: Array.from(document.querySelectorAll(".security button")).map((b) => b.textContent.trim()),',
  '    stats, cardCount: cards.length, cards,',
  '    statButtons,',
  '    filterHint: ((q(".security-filter-hint") || {}).textContent || "").trim(),',
  '    filterStatus: ((q(".security-filter-status") || {}).textContent || "").trim(),',
  '    filterClear: !!q(".security-filter-clear"),',
  '    foldToggles: Array.from(document.querySelectorAll(".security-fold-toggle")).map((b) => ({',
  '      text: (b.textContent || "").trim(), expanded: b.getAttribute("aria-expanded")',
  '    })),',
  '    whitelistPanel: !!wl,',
  '    whitelistOpen: !!(wl && wl.open),',
  '    whitelistCount: ((q(".security-whitelist-count") || {}).textContent || "").trim(),',
  '    whitelistDesc: ((q(".security-whitelist-desc") || {}).textContent || "").trim(),',
  '    whitelistItems: Array.from(document.querySelectorAll(".security-whitelist-item")).map((li) => ({',
  '      name: ((li.querySelector(".security-whitelist-name") || {}).textContent || "").trim(),',
  '      key: ((li.querySelector(".security-whitelist-key") || {}).textContent || "").trim(),',
  '      removeLabel: (() => {',
  '        const b = li.querySelector("button");',
  '        return b ? (b.getAttribute("aria-label") || "") : "";',
  '      })(),',
  '    })),',
  '    whitelistAddCount: document.querySelectorAll(".security-whitelist-add").length,',
  '    selectionMode: !!q(".security-select-box"),',
  '    selectionCount: ((q(".security-selection-count") || {}).textContent || "").trim(),',
  '    selectionCheckboxCount: document.querySelectorAll(".security-select-box input").length,',
  '    selectionCheckedCount: document.querySelectorAll(".security-select-box input:checked").length,',
  '    whitelistTools: !!q(".security-whitelist-tools"),',
  '    whitelistToolButtons: Array.from(document.querySelectorAll(".security-whitelist-tools button")).map((b) => ({',
  '      text: (b.textContent || "").trim(), disabled: !!b.disabled',
  '    })),',
  '    bulkButton: (() => {',
  '      const b = q(".security-results-bar > button.btn.sm");',
  '      return b ? { text: (b.textContent || "").trim(), disabled: !!b.disabled } : null;',
  '    })(),',
  '    alerts: Array.from(document.querySelectorAll(".security-alert")).map((el) => el.textContent || "").join(" | "),',
  '    summaryText: (q(".security-summary") || {}).textContent || "",',
'    disclaimerText: (q(".security-disclaimer") || {}).textContent || "",',
'    limitsText: (q(".security-limits") || {}).textContent || "",',
 '    manualHintText: (q(".security-bar-hint") || {}).textContent || "",',
'    scanMeta: Array.from(document.querySelectorAll(".security-scan-meta")).map((el) => el.textContent || ""),',
  '    commentPanel: !!q(".security-comment-panel"),',
    '    findingsCount: document.querySelectorAll(".security-finding").length,',
    '    findingHigh: !!q(".security-finding.sev-high"),',
    '    findingMedium: !!q(".security-finding.sev-medium"),',
  '    dlcBadge: !!q(".security-mod .badge.src-dlc"),',
  '    scopeLabel: ((q(".security-scope-label") || {}).textContent || "").trim(),',
  '    scopeButtons: Array.from(document.querySelectorAll(".security-scope button")).map((b) => ({',
  '      text: (b.textContent || "").trim(), checked: b.getAttribute("aria-checked"),',
  '      active: b.classList.contains("active"), disabled: !!b.disabled',
  '    })),',
  '    commentHintText: (q(".security-comment-panel .hint") || {}).textContent || "",',
  '    commentsMeta: (q(".security-comment-meta") || {}).textContent || "",',
    '    commentText: Array.from(document.querySelectorAll(".security-mod .security-comment")).map((el) => el.textContent || "").join(" | "),',
    '    commentOpen: !!q(".security-mod .security-comment.comment-open"),',
    '    commentClosed: !!q(".security-mod .security-comment.comment-closed"),',
    '    commentClosedBadgeCount: document.querySelectorAll(".security-mod .badge.comment-category").length,',
    '    commentCategory: (() => {',
    '      const el = q(".security-no-comments-category");',
    '      if (!el) return null;',
    '      const b = el.querySelector(".security-no-comments-filter");',
    '      return {',
    '        cls: String(el.className || ""),',
    '        text: (el.textContent || "").trim(),',
    '        count: ((el.querySelector(".security-no-comments-count") || {}).textContent || "").trim(),',
    '        desc: ((el.querySelector(".security-no-comments-desc") || {}).textContent || "").trim(),',
    '        filter: b ? { text: (b.textContent || "").trim(), pressed: b.getAttribute("aria-pressed") } : null',
    '      };',
    '    })(),',
    '    commentError: (q(".security-comment-error") || {}).textContent || ""',
'  };',
'})()'
].join('\n');

const READ_COLLECTIONS = [
'(() => {',
'  const row = document.querySelector(".applied-row");',
'  const ed = document.querySelector(".editor");',
  '  return {',
  '    hasAppliedRow: !!row,',
  '    rowText: row ? row.textContent : "",',
  '    editorText: ed ? ed.textContent : "",',
  '    dlcBadge: !!document.querySelector(".editor .badge.src-dlc"),',
  '    rows: document.querySelectorAll(".editor .mod-row, .editor .mod-tile").length',
  '  };',
  '})()'
].join('\n');

app.whenReady().then(async () => {
  let win = null;
  try {
    fixtures();
    handleLocalImg();
    services.registerIpc();

    // 后端评论区网络逻辑已有注入 fetch 的单元测试；这里把 IPC 改为不联网的桩，
    // 只验证「安全页手动点击后才请求」「只把已扫描工坊 mod 的 id 传过去」与结果显示。
    const commentRequests = [];
    let commentState = 'open';
    ipcMain.removeHandler('security:comments');
    ipcMain.handle('security:comments', async (_evt, ids) => {
      commentRequests.push(Array.isArray(ids) ? ids.slice() : ids);
      const now = Date.now();
      return {
        checkedAt: now,
        results: (Array.isArray(ids) ? ids : []).map((id) => ({
          id, state: commentState, reason: null, fetchedAt: now, cached: false, error: null
        }))
      };
    });

    // 社区风险源在真实应用里由主进程只读拉取固定 GitHub 地址；这项自检只测旧功能，
    // 换成不联网、不可用的桩，避免任何真实网络请求；社区功能另有 test-community-ui.cjs。
    ipcMain.removeHandler('security:community:get');
    ipcMain.handle('security:community:get', async () => ({
      available: false, source: 'none', cached: false, stale: false, feed: null,
      fetchedAt: null, checkedAt: Date.now(), error: '测试桩：未联网', cacheError: null
    }));

    const errors = [];
    win = new BrowserWindow({
      width: 1440,
      height: 1100,
      show: false,
      webPreferences: {
        preload: path.join(ROOT, 'electron', 'preload.js'),
        contextIsolation: true,
        backgroundThrottling: false,
        offscreen: true
      }
    });
    win.webContents.on('console-message', (_e, level, message) => {
      if (message.includes('Electron Security Warning')) return;
      if (level >= 2) errors.push('[level ' + level + '] ' + message);
    });

    await win.loadFile(path.join(ROOT, 'dist', 'index.html'));
    await sleep(1800);
    ok(app.getPath('userData') === USERDATA, '用的是隔离的 userData');

    const js = (code) => win.webContents.executeJavaScript(code);
    const extraShot = async (name) => {
      if (!EXTRA_SHOT_DIR) return;
      try {
        fs.mkdirSync(EXTRA_SHOT_DIR, { recursive: true });
        const img = await win.webContents.capturePage();
        const file = path.join(EXTRA_SHOT_DIR, name + '.png');
        fs.writeFileSync(file, img.toPNG());
        console.log('  额外截图: ' + file);
      } catch (e) {
        console.log('  额外截图失败（不影响断言）: ' + e.message);
      }
    };
    const clickNav = (label) => js(
      '(() => { const n = Array.from(document.querySelectorAll(".nav-item")).find((x) => x.textContent.includes(' +
      JSON.stringify(label) + ')); if (!n) return false; n.click(); return true; })()'
    );
    const clickSecurityBtn = (label) => js(
      '(() => { const b = Array.from(document.querySelectorAll(".security button")).find((x) => x.textContent.includes(' +
      JSON.stringify(label) + ')); if (!b) return false; b.click(); return true; })()'
    );
    const clickScope = (label) => js(
      '(() => { const b = Array.from(document.querySelectorAll(".security-scope button")).find((x) => x.textContent.trim() === ' +
      JSON.stringify(label) + '); if (!b) return false; b.click(); return true; })()'
    );

    // 新增交互（统计筛选 / 白名单 / 折叠）用的小工具。
    // 能点的按钮被 disable 时返回 false，避免测试误把 no-op 当成功。
    const waitState = async (pred, tries = 100) => {
      let s = null;
      for (let i = 0; i < tries; i++) {
        await sleep(100);
        s = await js(READ_STATE);
        if (pred(s)) return s;
      }
      return s;
    };
    const clickStat = (label) => js(
      '(() => { const b = Array.from(document.querySelectorAll(".security-stat-btn")).find((x) => ((x.querySelector(".security-stat-label") || {}).textContent || "").trim() === ' +
      JSON.stringify(label) + '); if (!b || b.disabled) return false; b.click(); return true; })()'
    );
    const clickFilterClear = () => js(
      '(() => { const b = document.querySelector(".security-filter-clear"); if (!b) return false; b.click(); return true; })()'
    );
    const clickBulk = (label) => js(
      '(() => { const b = Array.from(document.querySelectorAll(".security-results-bar > button.btn.sm")).find((x) => x.textContent.includes(' +
      JSON.stringify(label) + ')); if (!b || b.disabled) return false; b.click(); return true; })()'
    );
    const clickWhitelistTool = (label) => js(
      '(() => { const b = Array.from(document.querySelectorAll(".security-whitelist-tools button")).find((x) => x.textContent.includes(' +
      JSON.stringify(label) + ')); if (!b || b.disabled) return false; b.click(); return true; })()'
    );
    const clickModControl = (key, sel) => js(
      '(() => { const el = Array.from(document.querySelectorAll(".security-mod")).find((x) => x.getAttribute("data-mod-key") === ' +
      JSON.stringify(key) + '); const b = el && el.querySelector(' + JSON.stringify(sel) +
      '); if (!b || b.disabled) return false; b.click(); return true; })()'
    );
    const clickFold = (key) => clickModControl(key, '.security-fold-toggle');
    const clickAddWhitelist = (key) => clickModControl(key, '.security-whitelist-add');
    const clickCheckbox = (key) => clickModControl(key, '.security-select-box input');
    const clickWhitelistSummary = () => js(
      '(() => { const s = document.querySelector(".security-whitelist-summary"); if (!s) return false; s.click(); return true; })()'
    );
    const clickWhitelistRemove = (key) => js(
      '(() => { const li = Array.from(document.querySelectorAll(".security-whitelist-item")).find((x) => ((x.querySelector(".security-whitelist-key") || {}).textContent || "").trim() === ' +
      JSON.stringify(key) + '); if (!li) return false; const b = li.querySelector("button"); if (!b || b.disabled) return false; b.click(); return true; })()'
    );
    const WHITELIST_FILE = path.join(USERDATA, 'security', 'whitelist.json');
    const readWhitelistDisk = () => {
      try { return JSON.parse(fs.readFileSync(WHITELIST_FILE, 'utf8')); } catch (e) { return null; }
    };

    const cfgBefore = fs.readFileSync(CFG, 'utf8');

    /* ---------- 合集「当前启用」里的 DLC ---------- */
    ok(await clickNav('合集'), '切到「合集」页');
    await sleep(900);
    ok(await js('(() => { const row = document.querySelector(".applied-row"); if (!row) return false; row.click(); return true; })()'), '选中「当前启用」条目');
    await sleep(500);
    const col = await js(READ_COLLECTIONS);
    console.log('  当前启用行: ' + JSON.stringify(col.rowText));
    ok(col.hasAppliedRow, '有「当前启用」虚拟条目');
    ok(col.editorText.includes('Home & Harbor Expansion'), '当前启用列表显示 DLC 真名（XML 实体已解码）');
    ok(col.dlcBadge, '当前启用列表给 DLC 显示专属 badge');
    ok(col.rows === 5, '当前启用列表有 5 项（3 个本地 + 1 个 DLC + 1 个工坊；实际 ' + col.rows + '）');
    ok(col.rowText.includes('5 个内容包'), '当前启用行计数为 5（含 DLC 与工坊）', col.rowText);

    /* ---------- 安全页：未点击前不自动扫描 ---------- */
    ok(await clickNav('安全检查'), '侧栏有「安全检查」并可进入');
    await sleep(500);
    const initial = await js(READ_STATE);
    ok(initial.exists, '安全检查页渲染出了独立页面');
    ok(initial.summary === false && initial.empty === true && initial.cardCount === 0,
      '进入页面先显示空状态：没有自动扫描结果');
    ok(initial.buttonTexts.some((x) => x.includes('开始检测')) && !initial.buttonTexts.some((x) => x.includes('重新检测')),
      '按钮初始是「开始检测」');
    ok(initial.disclaimerText.includes('仅供参考') && initial.disclaimerText.includes('不是安全结论') &&
      initial.disclaimerText.includes('不会自动拦截'), '免责声明明确：仅供参考，不是安全结论，不会自动拦截');
    ok(initial.manualHintText.includes('只在你点按钮时运行') &&
      initial.manualHintText.includes('当前范围：config_player.xml 里启用的本地 / 工坊 / DLC 内容包'),
      '页面说明只会在点按钮时运行，并明确默认范围是已启用的内容包');
    ok(initial.scopeLabel === '检测范围' && initial.scopeButtons.length === 2 &&
      initial.scopeButtons[0].text === '已启用' && initial.scopeButtons[0].checked === 'true' &&
      initial.scopeButtons[1].text === '未启用' && initial.scopeButtons[1].checked === 'false' &&
      initial.scopeButtons[0].active && !initial.scopeButtons[1].active,
      '提供「检测范围」二选一：默认选中已启用，未启用未选中');
    ok(initial.commentPanel === false, '尚未检测时不显示评论区面板');
    ok(commentRequests.length === 0, '还没点检测：没有发出任何评论区请求');

    /* ---------- 点按钮才开始扫描 ---------- */
    ok(await clickSecurityBtn('开始检测'), '点击「开始检测」');
    let state = null;
    for (let i = 0; i < 100; i++) {
      await sleep(150);
      state = await js(READ_STATE);
      if (state.summary && state.busy !== 'true' && state.commentPanel && state.commentsMeta) break;
    }
    ok(!!state && state.summary === true && state.busy !== 'true', '扫描结束并显示报告');
    if (state) {
      console.log('  摘要统计: ' + JSON.stringify(state.stats));
      console.log('  内容包: ' + JSON.stringify(state.cards.map((c) => ({ name: c.name, cls: c.cls, findingCount: c.findingCount }))));
    }
    ok(!!state && state.cardCount === 5, '报告列出 5 个已启用内容包（实际 ' + (state ? state.cardCount : '?') + '）');
    ok(!!state && JSON.stringify(state.stats) === JSON.stringify([
      { value: '5', label: '内容包' },
      { value: '11', label: '已读取文件' },
      { value: '1', label: '高关注' },
      { value: '2', label: '需复核' },
      { value: '0', label: '提示' }
    ]), '摘要统计：5 个内容包、11 个已读取文件、高/中/提示 1/2/0', state ? JSON.stringify(state.stats) : '');
    ok(!!state && state.buttonTexts.some((x) => x.includes('重新检测')), '检测完成后按钮变为「重新检测」');
    ok(!!state && !state.empty, '有报告后不再显示空状态');
    ok(!!state && state.scopeButtons[0].checked === 'true' && state.scopeButtons[1].checked === 'false' &&
      state.manualHintText.includes('已启用'), '检测完成后范围选择与报告一致（已启用）');

    const cards = state ? state.cards : [];
    const badCard = cards.find((c) => c.name === 'UI Test Mod');
    const cleanCard = cards.find((c) => c.name === 'Clean UI Mod');
    const pluginCard = cards.find((c) => c.name === 'Plugin UI Sample');
    const dlcCard = cards.find((c) => c.name === 'Home & Harbor Expansion');
    ok(!!badCard && badCard.cls.includes('tone-high') && badCard.findings.length === 2 &&
      badCard.text.includes('Lua 调用 os.execute') && badCard.text.includes('Lua 以写入模式打开文件'),
      '合成样本显示 high 结论，并列出 os.execute 与 io.open 两条命中');
    ok(!!badCard && badCard.findingCount === 2 &&
      badCard.findings.some((f) => f.includes('Lua 调用 os.execute') && f.includes('Scripts/sample.lua:2') && f.includes('os.execute("echo ui")')) &&
      badCard.findings.some((f) => f.includes('Lua 以写入模式打开文件') && f.includes('Scripts/sample.lua:3')),
      '命中的规则显示可解释的规则名称、文件路径/行号和代码摘录');
    ok(!!cleanCard && cleanCard.cls.includes('tone-clear') && cleanCard.findings.length === 0 &&
      cleanCard.text.includes('未命中当前规则') && cleanCard.text.includes('这不等于安全'),
      '干净样本显示未命中当前规则，同时强调这不等于安全');
    ok(!!pluginCard && pluginCard.cls.includes('tone-medium') && pluginCard.findings.length === 1 &&
      pluginCard.text.includes('需复核 1') &&
      pluginCard.text.includes('PluginInfo 声明了会加载的插件程序集（会在游戏中运行自定义代码）') &&
      pluginCard.text.includes('PluginInfo.xml') && pluginCard.text.includes('Plugins/Plugin.dll') &&
      !pluginCard.text.includes('未命中当前规则'),
      '声明了插件程序集的样本显示需复核、规则标题、PluginInfo.xml 与程序集路径');
    ok(!!dlcCard && dlcCard.badges.includes('DLC') && dlcCard.text.includes('Home & Harbor Expansion'),
      'DLC 也作为内容包被扫描并明确标为 DLC');
    ok(!!state && state.dlcBadge, '安全报告里的 DLC 卡片带 DLC badge');
    ok(!!state && state.findingHigh && state.findingMedium && state.findingsCount === 3,
      '报告给 high / medium 正确着色（共 3 条命中）');
    const wsCard = cards.find((c) => c.name === 'Workshop UI Sample');
    ok(!!wsCard && wsCard.badges.includes('工坊'), '工坊样本被列为工坊内容包');
    ok(!cards.some((c) => c.name.includes('Disabled Local UI Sample') ||
      c.name.includes('Disabled Workshop UI Sample') || c.name.includes('Installed Only UI Sample')),
      '已启用报告不包含未启用的本地 / 工坊样本');
    ok(JSON.stringify(commentRequests) === JSON.stringify([['2222222222']]),
      '手动检测后只对已扫描的工坊 mod 发评论状态请求（' + JSON.stringify(commentRequests) + '）');
    ok(!!state && state.commentPanel === true && state.commentsMeta.includes('评论区检测时间'), '有工坊 mod 时显示评论区面板与检测时间');
    ok(!!state && state.commentOpen && state.commentError === '' &&
      state.commentText.includes('评论区可见') && state.commentText.includes('页面上有评论区标记') &&
      state.commentText.includes('这不能说明评论内容可信'), '工坊卡片显示评论区状态与参考提示（不能说评论可信）');
    ok(!!state && !state.commentText.includes('来自缓存'), '桩返回的未缓存结果不会谎称来自缓存');
    ok(!!state && !!state.commentCategory && state.commentCategory.cls.includes('is-ready') &&
      !state.commentCategory.cls.includes('has-items') && state.commentCategory.count === '0 个工坊 mod' &&
      state.commentCategory.filter === null && state.commentClosedBadgeCount === 0 &&
      state.commentCategory.desc.includes('无法确认') && state.commentCategory.desc.includes('不计入此类别'),
      '评论区可见（open）不归入「未开评论区」：类别存在但计数为 0，无筛选按钮或卡片徽标');
    ok(!!state && state.limitsText.includes('不执行代码') && state.limitsText.includes('不反编译 DLL/EXE') &&
      state.limitsText.includes('PluginInfo 声明') && state.limitsText.includes('可能漏报'),
      '底部局限说明：不执行、不反编译、仅按 PluginInfo 声明报告、可能漏报/误报');

    const cfgAfter = fs.readFileSync(CFG, 'utf8');
    ok(cfgAfter === cfgBefore, '检测没有改动 config_player.xml（只读）');
    ok(!fs.existsSync(CFG + '.bak'), '检测没有生成 config 备份或写操作');

    /* ---------- 新功能：高关注 / 需复核统计框是筛选按钮 ---------- */
    let live = state;
    ok(!!live && JSON.stringify(live.statButtons) === JSON.stringify([
      { value: '1', label: '高关注', pressed: 'false', disabled: false },
      { value: '2', label: '需复核', pressed: 'false', disabled: false }
    ]) && live.stats.length === 5 && live.filterHint.includes('点击「高关注」或「需复核」') &&
      live.filterHint.includes('两项可同时选') && !live.filterClear,
      '高关注与需复核统计框是可切换的筛选按钮，初始没有筛选并显示使用提示');

    ok(await clickStat('高关注'), '点击「高关注」统计按钮');
    live = await waitState((s) => s.statButtons[0].pressed === 'true');
    let onlyHigh = live.cards[0];
    ok(live.cardCount === 1 && onlyHigh && onlyHigh.name === 'UI Test Mod' &&
      onlyHigh.findingCount === 1 && JSON.stringify(onlyHigh.findingSeverities) === JSON.stringify(['high']) &&
      onlyHigh.findings[0].includes('Lua 调用 os.execute') &&
      live.findingsCount === 1 && live.filterStatus.includes('仅显示：高关注 · 1 个内容包 / 1 条命中') &&
      live.statButtons[0].pressed === 'true' && live.statButtons[1].pressed === 'false' && live.filterClear,
      '点高关注只显示对应内容包和高关注命中；需复核命中不混入，按钮 aria-pressed=true');
    ok(live.statButtons[0].value === '1' && live.statButtons[1].value === '2',
      '筛选不改变顶部统计数字（仍显示全局数量）');

    ok(await clickStat('需复核'), '筛选高关注时再点「需复核」');
    live = await waitState((s) => s.statButtons.every((b) => b.pressed === 'true'));
    ok(live.cardCount === 2 && live.findingsCount === 3 &&
      (() => {
        const both = live.cards.find((c) => c.name === 'UI Test Mod');
        const plugin = live.cards.find((c) => c.name === 'Plugin UI Sample');
        return !!both && both.findingCount === 2 &&
          JSON.stringify(both.findingSeverities) === JSON.stringify(['high', 'medium']) &&
          !!plugin && plugin.findingCount === 1 &&
          JSON.stringify(plugin.findingSeverities) === JSON.stringify(['medium']);
      })() &&
      live.filterStatus.includes('高关注 + 需复核') && live.filterStatus.includes('2 个内容包 / 3 条命中'),
      '两项筛选可同时生效：2 个内容包保留两类命中（UI Test Mod 2 条 + Plugin 1 条）');

    ok(await clickStat('高关注'), '再次点击「高关注」取消该类筛选');
    live = await waitState((s) => s.statButtons[0].pressed === 'false' && s.statButtons[1].pressed === 'true');
    ok(live.cardCount === 2 && live.findingsCount === 2 &&
      live.cards.every((c) => c.findingSeverities.every((sev) => sev === 'medium')) &&
      live.filterStatus.includes('仅显示：需复核 · 2 个内容包 / 2 条命中'),
      '取消高关注后只剩需复核筛选与对应的 medium 命中');

    ok(await clickStat('需复核'), '再次点击「需复核」取消全部筛选');
    live = await waitState((s) => s.statButtons.every((b) => b.pressed === 'false') && !s.filterClear);
    ok(live.cardCount === 5 && live.findingsCount === 3 && live.filterStatus === '' && live.filterHint !== '',
      '全部取消后恢复 5 个内容包与 3 条命中的完整列表');

    ok(await clickStat('需复核') && await clickFilterClear(), '激活筛选后点「清除筛选」');
    live = await waitState((s) => s.statButtons.every((b) => b.pressed === 'false') && s.cardCount === 5);
    ok(!!live && live.cardCount === 5 && live.filterStatus === '' && !!live.filterHint,
      '「清除筛选」立即恢复完整列表');

    /* ---------- 新功能：单个 mod 加入白名单（立即重算统计，可移出） ---------- */
    ok(!fs.existsSync(WHITELIST_FILE) && live.whitelistPanel === false && live.whitelistAddCount === 4 &&
      !live.cards.find((c) => c.key === 'dlc:Home & Harbor').hasWhitelistAdd,
      '初始没有白名单；已扫描的本地 / 工坊 mod 有加入按钮，DLC 不提供加入白名单');
    ok(await clickAddWhitelist('local:uibad'), '点 UI Test Mod 的「加入白名单」');
    live = await waitState((s) => s.cardCount === 4 && s.whitelistPanel && s.whitelistCount === '1');
    ok(live.cardCount === 4 && !live.cards.some((c) => c.key === 'local:uibad') &&
      !live.cards.some((c) => c.name === 'UI Test Mod') && live.whitelistPanel && live.whitelistCount === '1',
      '加入后该 mod 从结果列表消失，出现安全白名单入口（数量 1）');
    const wlDisk = readWhitelistDisk();
    ok(!!wlDisk && wlDisk.version === 1 && Array.isArray(wlDisk.items) && wlDisk.items.length === 1 &&
      wlDisk.items[0].key === 'local:uibad' && wlDisk.items[0].name === 'UI Test Mod' &&
      typeof wlDisk.items[0].addedAt === 'number' && wlDisk.items[0].addedAt > 0,
      '白名单写入隔离 userData/security/whitelist.json（保存 key、名称与 addedAt）');
    ok(live.whitelistItems.length === 1 && live.whitelistItems[0].name === 'UI Test Mod' &&
      live.whitelistItems[0].key === 'local:uibad' && live.whitelistItems[0].removeLabel === '将「UI Test Mod」移出白名单',
      '白名单面板列出名称 / key，并提供带名称的移出按钮');
    ok(live.whitelistDesc.includes('白名单只是你的本地标记') && live.whitelistDesc.includes('仍会被扫描') &&
      live.whitelistDesc.includes('移出后会立即恢复显示'),
      '白名单说明强调：只是本地标记、不代表安全，mod 仍会被扫描');
    ok(JSON.stringify(live.stats) === JSON.stringify([
      { value: '4', label: '内容包' },
      { value: '9', label: '已读取文件' },
      { value: '0', label: '高关注' },
      { value: '1', label: '需复核' },
      { value: '0', label: '提示' }
    ]), '白名单隐藏后立即重算内容包 / 文件 / 三类命中统计（4 / 9 / 0 / 1 / 0）', JSON.stringify(live.stats));
    ok(live.statButtons[0].value === '0' && live.statButtons[0].disabled === true &&
      live.statButtons[1].value === '1' && live.statButtons[1].disabled === false,
      '重算后数量为 0 的高关注按钮禁用，仍有 1 条的需复核保持可点');
    ok(live.whitelistOpen === false && await clickWhitelistSummary(), '白名单入口默认折叠，点击可展开');
    live = await waitState((s) => s.whitelistOpen === true);
    ok(live.whitelistOpen === true, '白名单展开后可见说明和移出按钮');
    await extraShot('enabled-whitelist-open');

    ok(await clickStat('需复核'), '白名单生效后再点「需复核」');
    live = await waitState((s) => s.statButtons[1].pressed === 'true');
    ok(live.cardCount === 1 && live.cards[0].name === 'Plugin UI Sample' &&
      JSON.stringify(live.cards[0].findingSeverities) === JSON.stringify(['medium']),
      '白名单后的筛选只包含剩余内容包（只剩 Plugin UI Sample）');
    ok(await clickStat('需复核'), '取消需复核筛选');
    live = await waitState((s) => s.statButtons[1].pressed === 'false');
    ok(live.cardCount === 4, '取消筛选后显示剩余 4 个内容包');

    /* ---------- 白名单持久化：离开再回页面仍在，重新扫描后仍被隐藏 ---------- */
    ok(await clickNav('合集'), '带着白名单离开安全页');
    await sleep(500);
    ok(await clickNav('安全检查'), '再次进入安全页');
    live = await waitState((s) => s.exists && s.whitelistPanel && s.whitelistCount === '1' && s.summary === false, 50);
    ok(live.summary === false && live.empty === true && live.cardCount === 0 && live.whitelistPanel &&
      live.whitelistCount === '1' && live.whitelistItems[0].key === 'local:uibad',
      '重新进入页面尚未扫描也从磁盘读出白名单（1 项），仍不自动扫描');

    ok(await clickSecurityBtn('开始检测'), '白名单持久化后再次扫描已启用范围');
    live = null;
    for (let i = 0; i < 100; i++) {
      await sleep(150);
      live = await js(READ_STATE);
      if (live.summary && live.busy !== 'true' && live.commentPanel && live.commentsMeta) break;
    }
    ok(!!live && live.summary && live.busy !== 'true' && live.cardCount === 4 &&
      !live.cards.some((c) => c.key === 'local:uibad') && live.whitelistPanel && live.whitelistCount === '1' &&
      JSON.stringify(live.stats) === JSON.stringify([
        { value: '4', label: '内容包' }, { value: '9', label: '已读取文件' },
        { value: '0', label: '高关注' }, { value: '1', label: '需复核' }, { value: '0', label: '提示' }
      ]), '重新扫描后已持久化的白名单仍生效（UI Test Mod 被隐藏、统计仍为 4 / 9 / 0 / 1 / 0）');
    ok(commentRequests.length === 2 && JSON.stringify(commentRequests) === JSON.stringify([
      ['2222222222'], ['2222222222']
    ]), '白名单只影响展示；每次已启用扫描仍对原始工坊样本请求一次评论区状态');

    ok(await clickWhitelistSummary(), '重新进入后展开含持久化条目的白名单');
    live = await waitState((s) => s.whitelistOpen === true);
    ok(await clickWhitelistRemove('local:uibad'), '点「UI Test Mod」的移出按钮');
    live = await waitState((s) => !s.whitelistPanel && s.cardCount === 5 && s.statButtons[0].value === '1');
    ok(!live.whitelistPanel && live.whitelistCount === '' && live.cardCount === 5 &&
      !!live.cards.find((c) => c.key === 'local:uibad') &&
      JSON.stringify(live.stats) === JSON.stringify([
        { value: '5', label: '内容包' }, { value: '11', label: '已读取文件' },
        { value: '1', label: '高关注' }, { value: '2', label: '需复核' }, { value: '0', label: '提示' }
      ]), '移出后 UI Test Mod 立即回到列表，统计恢复为 5 / 11 / 1 / 2 / 0（无需重扫）');
    ok(commentRequests.length === 2 && live.whitelistAddCount === 4,
      '移出白名单不改动原报告或发起新扫描，原评论状态仍保留');
    const emptyDisk = readWhitelistDisk();
    ok(!!emptyDisk && Array.isArray(emptyDisk.items) && emptyDisk.items.length === 0,
      '移出最后一项后 whitelist.json 保留空名单（items=[]）');

    if (SHOT) {
      try {
        fs.mkdirSync(path.dirname(SHOT), { recursive: true });
        const img = await win.webContents.capturePage();
        fs.writeFileSync(SHOT, img.toPNG());
        console.log('  截图: ' + SHOT + ' (' + img.getSize().width + 'x' + img.getSize().height + ')');
      } catch (e) {
        console.log('  截图失败（不影响功能断言）: ' + e.message);
      }
    }

    /* ---------- 切换到未启用：先清空，不自动扫描，不请求评论区 ---------- */
    ok(await clickScope('未启用'), '点击「未启用」范围选项');
    await sleep(200);
    const picked = await js(READ_STATE);
    ok(picked.scopeButtons[1].checked === 'true' && picked.scopeButtons[0].checked === 'false' &&
      picked.scopeButtons[1].active && !picked.scopeButtons[0].active,
      '范围选择切到未启用');
    ok(picked.summary === false && picked.cardCount === 0 && picked.empty === true &&
      picked.buttonTexts.some((x) => x.includes('开始检测')) && !picked.buttonTexts.some((x) => x.includes('重新检测')),
      '切换范围后清掉已启用报告和旧评论区结果，按钮回到开始检测（不自动重扫）');
    ok(picked.manualHintText.includes('当前范围：本地与工坊 Mod 库里未启用的内容包（不含 DLC，不查询评论区）') &&
      picked.manualHintText.includes('只在你点按钮时运行'), '未启用范围的说明写明排除 DLC / 不查评论区');
    ok(commentRequests.length === 2, '只切换范围不会发评论区请求');

    /* ---------- 未启用范围：扫描本地 + 工坊库，跳过已启用和 DLC ---------- */
    ok(await clickSecurityBtn('开始检测'), '切到未启用后点击「开始检测」');
    state = null;
    for (let i = 0; i < 100; i++) {
      await sleep(150);
      state = await js(READ_STATE);
      if (state.summary && state.busy !== 'true' && state.commentPanel) break;
    }
    ok(!!state && state.summary === true && state.busy !== 'true', '未启用范围扫描结束并显示报告');
    if (state) {
      console.log('  未启用摘要: ' + JSON.stringify(state.stats));
      console.log('  未启用内容包: ' + JSON.stringify(state.cards.map((c) => ({ name: c.name, cls: c.cls, findingCount: c.findingCount }))));
    }
    ok(!!state && state.cardCount === 5, '未启用报告列出 5 个样本（实际 ' + (state ? state.cardCount : '?') + '）');
    ok(!!state && JSON.stringify(state.stats) === JSON.stringify([
      { value: '5', label: '内容包' },
      { value: '16', label: '已读取文件' },
      { value: '3', label: '高关注' },
      { value: '9', label: '需复核' },
      { value: '0', label: '提示' }
    ]), '未启用摘要：5 个内容包、16 个已读取文件、高/中/提示 3/9/0', state ? JSON.stringify(state.stats) : '');
    const dcards = state ? state.cards : [];
    const dLocal = dcards.find((c) => c.name === 'Disabled Local UI Sample');
    const dWs = dcards.find((c) => c.name === 'Disabled Workshop UI Sample');
    const dOnly = dcards.find((c) => c.name === 'Installed Only UI Sample');
    const dMany = dcards.find((c) => c.name === 'Many Review UI Sample');
    const dFour = dcards.find((c) => c.name === 'Four Review UI Sample');
    ok(!!dLocal && dLocal.badges.includes('本地') && dLocal.cls.includes('tone-high') &&
      dLocal.findings.some((f) => f.includes('Lua 调用 os.execute') && f.includes('Scripts/disabled.lua:2') &&
        f.includes('echo disabled ui')),
      '未启用的本地样本被扫描并显示规则标题、文件行号与摘录');
    ok(!!dWs && dWs.badges.includes('工坊') && dWs.cls.includes('tone-high') && dWs.findingCount === 1 &&
      dWs.findings.some((f) => f.includes('Lua 调用 os.execute') && f.includes('Scripts/ws-disabled.lua:1')),
      '未启用的工坊样本从游戏 Installed 副本扫描并命中');
    ok(!!dOnly && dOnly.badges.includes('工坊') && dOnly.findings.length === 0 &&
      dOnly.text.includes('未命中当前规则'), '仅 Installed 里残留的未启用工坊样本也会列出');
    ok(!!state && !state.dlcBadge &&
      !dcards.some((c) => c.name === 'Home & Harbor Expansion' || c.name === 'UI Test Mod' ||
        c.name === 'Clean UI Mod' || c.name === 'Plugin UI Sample' || c.name === 'Workshop UI Sample'),
      '未启用报告不包含任何已启用样本或 DLC');
    ok(!!state && state.findingHigh && state.findingMedium && state.findingsCount === 11,
      '未启用报告给 high / medium 正确着色；折叠后当前显示 11 条命中（完整共 12 条）');
    ok(JSON.stringify(commentRequests) === JSON.stringify([['2222222222'], ['2222222222']]),
      '未启用扫描不会新增工坊评论区请求（' + JSON.stringify(commentRequests) + '）');
    ok(!!state && state.scopeButtons[1].checked === 'true' && state.commentPanel === true &&
      state.commentsMeta === '' && state.commentHintText.includes('未启用范围只做离线静态扫描，不查询工坊评论区') &&
      !state.commentText.includes('评论区可见'),
      '未启用范围明确提示不查评论区，不沿用已启用范围的评论结果');

    /* ---------- 新功能：一个 mod 的需复核命中超过 4 条才折叠 ---------- */
    ok(!!dMany && dMany.cls.includes('tone-high') && dMany.badges.includes('高关注 1') &&
      dMany.badges.includes('需复核 5') && dMany.findingCount === 5 && dMany.fold &&
      dMany.fold.text === '展开其余 1 条需复核' && dMany.fold.expanded === 'false' &&
      dMany.findingSeverities.filter((sev) => sev === 'high').length === 1 &&
      dMany.findingSeverities.filter((sev) => sev === 'medium').length === 4 &&
      dMany.findings.some((f) => f.includes('Lua 调用 os.execute')) &&
      dMany.findings.some((f) => f.includes('Lua 读取并执行其它脚本')),
      '需复核 5 条的 mod 默认只显示前 4 条，第 5 条被折叠；同一张卡的高关注命中照常显示');
    ok(!!dFour && dFour.cls.includes('tone-medium') && dFour.findings.length === 4 && dFour.fold === null &&
      dFour.findingSeverities.every((sev) => sev === 'medium'),
      '恰好 4 条需复核的 mod 全部显示，没有展开/折叠按钮（边界 4 不折叠）');
    ok(!!state && state.foldToggles.length === 1 && state.findingsCount === 11 &&
      state.findingHigh && state.findingMedium,
      '只对超过 4 条的 1 个 mod 显示折叠按钮；当前可见命中 11 条（完整应有 12 条）');

    ok(await clickFold('local:uidisabledmany'), '点「展开其余 1 条需复核」');
    state = await waitState((s) => {
      const c = s.cards.find((x) => x.key === 'local:uidisabledmany');
      return !!(c && c.fold && c.fold.expanded === 'true');
    });
    let changedMany = state.cards.find((x) => x.key === 'local:uidisabledmany');
    ok(!!changedMany && changedMany.findingCount === 6 && changedMany.fold.text === '收起需复核' &&
      changedMany.fold.expanded === 'true' &&
      changedMany.findingSeverities.filter((sev) => sev === 'medium').length === 5 &&
      changedMany.findingSeverities.filter((sev) => sev === 'high').length === 1 &&
      state.findingsCount === 12,
      '展开后显示全部 5 条需复核（加 1 条高关注），按钮变为「收起需复核」且 aria-expanded=true');

    ok(await clickFold('local:uidisabledmany'), '再次点折叠按钮收起');
    state = await waitState((s) => {
      const c = s.cards.find((x) => x.key === 'local:uidisabledmany');
      return !!(c && c.fold && c.fold.expanded === 'false');
    });
    changedMany = state.cards.find((x) => x.key === 'local:uidisabledmany');
    ok(!!changedMany && changedMany.findingCount === 5 && changedMany.fold.text === '展开其余 1 条需复核' &&
      state.findingsCount === 11,
      '再次点击可折叠回前 4 条需复核，按钮恢复展开提示');

    /* ---------- 新功能：统计按钮筛选与折叠组合（4 vs 5 边界仍成立） ---------- */
    ok(await clickStat('高关注'), '未启用报告点「高关注」筛选');
    state = await waitState((s) => s.statButtons[0].pressed === 'true');
    ok(state.cardCount === 3 && state.findingsCount === 3 && state.foldToggles.length === 0 &&
      state.cards.every((c) => c.findingCount === 1 &&
        JSON.stringify(c.findingSeverities) === JSON.stringify(['high'])) &&
      state.cards.some((c) => c.name === 'Many Review UI Sample') &&
      !state.cards.some((c) => c.name === 'Four Review UI Sample' || c.name === 'Installed Only UI Sample') &&
      state.filterStatus === '仅显示：高关注 · 3 个内容包 / 3 条命中' &&
      state.statButtons[0].value === '3' && state.statButtons[1].value === '9',
      '未启用范围点高关注只显示 3 个高关注 mod / 3 条高关注命中；折叠按钮不适用于该筛选');

    ok(await clickStat('需复核'), '高关注筛选生效时再点「需复核」');
    state = await waitState((s) => s.statButtons.every((b) => b.pressed === 'true'));
    ok(state.cardCount === 4 && state.findingsCount === 11 &&
      !state.cards.some((c) => c.name === 'Installed Only UI Sample') &&
      state.filterStatus.includes('高关注 + 需复核') &&
      state.filterStatus.includes('4 个内容包 / 12 条命中') &&
      state.cards.find((c) => c.key === 'local:uidisabledmany').fold.expanded === 'false',
      '两项同时筛选显示 4 个内容包 / 12 条命中；需复核 5 条的 mod 仍默认折叠为 4 条');
    if (EXTRA_SHOT_DIR) {
      await js("(() => { const c = document.querySelector('.security-mod[data-mod-key=\"local:uidisabledmany\"]'); if (c) c.scrollIntoView({ block: 'start' }); return !!c; })()");
      await sleep(100);
      await extraShot('disabled-filter-fold');
    }

    ok(await clickStat('高关注'), '取消高关注筛选，只保留需复核');
    state = await waitState((s) => s.statButtons[0].pressed === 'false' && s.statButtons[1].pressed === 'true');
    ok(state.cardCount === 2 && state.findingsCount === 8 &&
      state.cards.every((c) => c.findingSeverities.every((sev) => sev === 'medium')) &&
      state.filterStatus === '仅显示：需复核 · 2 个内容包 / 9 条命中',
      '只筛需复核时显示 Many / Four 两个内容包；折叠后可见 8 条，状态提示共有 9 条命中');

    ok(await clickFold('local:uidisabledmany'), '在需复核筛选下展开 5 条');
    state = await waitState((s) => {
      const c = s.cards.find((x) => x.key === 'local:uidisabledmany');
      return !!(c && c.fold && c.fold.expanded === 'true');
    });
    ok(state.cardCount === 2 && state.findingsCount === 9 &&
      state.cards.find((c) => c.key === 'local:uidisabledmany').findingCount === 5,
      '需复核筛选下也可展开：9 条 medium 命中全部可见');

    ok(await clickStat('高关注'), '展开后增加高关注筛选');
    state = await waitState((s) => s.statButtons.every((b) => b.pressed === 'true'));
    ok(state.findingsCount === 11 &&
      state.cards.find((c) => c.key === 'local:uidisabledmany').fold.expanded === 'false',
      '切换筛选会回到默认折叠（仍可见高关注），不会把展开状态带过去');

    ok(await clickFilterClear(), '清除全部严重度筛选');
    state = await waitState((s) => s.statButtons.every((b) => b.pressed === 'false') && s.cardCount === 5);
    ok(state.cardCount === 5 && state.findingsCount === 11 && state.filterHint !== '' &&
      state.foldToggles.length === 1 && state.foldToggles[0].expanded === 'false',
      '清除筛选恢复 5 个内容包；折叠回到默认 4 条预览');

    /* ---------- 新功能：批量加入白名单（只选当前筛选结果，可取消 / 可撤销） ---------- */
    ok(state.whitelistPanel === false && state.selectionMode === false && state.whitelistAddCount === 5,
      '未启用范围的 5 个本地 / 工坊样本均可加入白名单，此时名单为空');
    ok(await clickStat('需复核'), '筛选出 2 个需复核内容包以测试批量白名单');
    state = await waitState((s) => s.statButtons[1].pressed === 'true');
    ok(state.cardCount === 2 && state.bulkButton &&
      state.bulkButton.text.includes('批量加入白名单') && !state.bulkButton.disabled,
      '筛选后工具条提供可用的「批量加入白名单」');
    ok(await clickBulk('批量加入白名单'), '点「批量加入白名单」进入勾选模式');
    state = await waitState((s) => s.selectionMode === true);
    ok(state.selectionMode && state.whitelistTools && state.bulkButton === null &&
      state.selectionCheckboxCount === 2 && state.selectionCheckedCount === 0 &&
      state.selectionCount === '已选 0 项' && state.whitelistAddCount === 0 &&
      state.cards.every((c) => c.hasCheckbox && !c.hasWhitelistAdd && !c.selected) &&
      state.whitelistToolButtons.some((b) => b.text.includes('加入白名单（0）') && b.disabled),
      '勾选模式只给当前 2 个结果挂复选框并隐藏单条按钮；未选时加入按钮禁用');

    ok(await clickCheckbox('local:uidisabledmany'), '勾选 Many Review UI Sample');
    state = await waitState((s) => s.selectionCheckedCount === 1);
    ok(state.selectionCheckedCount === 1 && state.selectionCount === '已选 1 项' &&
      state.cards.find((c) => c.key === 'local:uidisabledmany').selected === true &&
      state.cards.find((c) => c.key === 'local:uidisabledmany').checkboxChecked === true &&
      state.cards.find((c) => c.key === 'local:uidisabledfour').selected === false &&
      state.whitelistToolButtons.some((b) => b.text.includes('加入白名单（1）') && !b.disabled),
      '勾选一个 mod：卡片高亮，已选数量 / 批量按钮改为 1，未选的另一个不受影响');

    ok(await clickCheckbox('local:uidisabledmany'), '再次点击取消勾选');
    state = await waitState((s) => s.selectionCheckedCount === 0);
    ok(state.selectionCheckedCount === 0 && state.selectionCount === '已选 0 项' &&
      state.whitelistToolButtons.some((b) => b.text.includes('加入白名单（0）') && b.disabled),
      '取消勾选后计数和禁用状态回到初始');

    ok(await clickWhitelistTool('全选当前结果'), '点「全选当前结果」');
    state = await waitState((s) => s.selectionCheckedCount === 2);
    ok(state.selectionCheckedCount === 2 && state.selectionCount === '已选 2 项' &&
      state.cards.every((c) => c.hasCheckbox && c.selected && c.checkboxChecked) &&
      state.whitelistToolButtons.some((b) => b.text.includes('取消全选') && !b.disabled),
      '「全选当前结果」只勾选当前筛选出的两个 mod，按钮变为「取消全选」');

    ok(await clickWhitelistTool('取消批量选择'), '点「取消批量选择」退出勾选模式');
    state = await waitState((s) => !s.selectionMode && !s.whitelistTools);
    ok(state.selectionCheckboxCount === 0 && state.selectionCount === '' &&
      state.cardCount === 2 && state.whitelistAddCount === 2 && state.whitelistPanel === false,
      '取消批量选择会清空勾选并回到普通卡片按钮，不写入白名单');
    const diskAfterCancel = readWhitelistDisk();
    ok(!!diskAfterCancel && Array.isArray(diskAfterCancel.items) && diskAfterCancel.items.length === 0,
      '取消批量选择没有写入任何白名单项');

    ok(await clickBulk('批量加入白名单'), '重新进入勾选模式并准备批量加入');
    state = await waitState((s) => s.selectionMode === true);
    ok(await clickWhitelistTool('全选当前结果'), '再次「全选当前结果」');
    state = await waitState((s) => s.selectionCheckedCount === 2);
    ok(await clickWhitelistTool('加入白名单（2）'), '点「加入白名单（2）」提交');
    state = await waitState((s) => s.whitelistCount === '2' && !s.selectionMode);
    const bulkNames = state.whitelistItems.map((x) => x.name).sort().join('|');
    ok(state.whitelistPanel && state.whitelistCount === '2' && state.whitelistItems.length === 2 &&
      bulkNames === 'Four Review UI Sample|Many Review UI Sample' &&
      state.whitelistItems.some((x) => x.key === 'local:uidisabledmany') &&
      state.whitelistItems.some((x) => x.key === 'local:uidisabledfour'),
      '一次提交 2 条白名单，两条名称 / key 都出现在白名单面板');
    const bulkDisk = readWhitelistDisk();
    ok(!!bulkDisk && bulkDisk.version === 1 && bulkDisk.items.length === 2 &&
      bulkDisk.items.map((x) => x.key).sort().join('|') === 'local:uidisabledfour|local:uidisabledmany',
      '批量添加把两条持久化写入 whitelist.json（去重，含 key / name / addedAt）');
    ok(state.cardCount === 0 && state.findingsCount === 0 && state.empty === true &&
      state.statButtons[1].pressed === 'true' && state.statButtons[1].value === '0' &&
      state.statButtons[1].disabled === false && state.filterClear === true &&
      state.filterStatus === '仅显示：需复核 · 0 个内容包 / 0 条命中' &&
      JSON.stringify(state.stats) === JSON.stringify([
        { value: '3', label: '内容包' }, { value: '5', label: '已读取文件' },
        { value: '2', label: '高关注' }, { value: '0', label: '需复核' }, { value: '0', label: '提示' }
      ]),
      '批量加入后剩余 3 个内容包重算统计为 3 / 5 / 2 / 0 / 0；需复核筛选无结果并给出空状态');
    ok(await clickStat('需复核'), '需复核数量归零后仍可点击已激活的按钮取消筛选');
    state = await waitState((s) => s.statButtons[1].pressed === 'false' && s.cardCount === 3);
    ok(state.cardCount === 3 && !state.cards.some((c) => c.name === 'Many Review UI Sample' ||
      c.name === 'Four Review UI Sample') && state.filterHint !== '' &&
      state.whitelistCount === '2' && state.whitelistAddCount === 3,
      '取消需复核筛选后显示剩余 3 个未白名单内容包，白名单仍保留 2 项');

    ok(await clickWhitelistSummary(), '展开含 2 项的白名单入口以撤销');
    state = await waitState((s) => s.whitelistOpen === true);
    ok(await clickWhitelistRemove('local:uidisabledmany'), '从白名单移出 Many Review UI Sample');
    state = await waitState((s) => s.whitelistCount === '1' && s.cardCount === 4);
    const manyRestored = state.cards.find((c) => c.key === 'local:uidisabledmany');
    ok(!!manyRestored && manyRestored.findingCount === 5 && manyRestored.fold &&
      manyRestored.fold.text === '展开其余 1 条需复核' &&
      !state.cards.some((c) => c.key === 'local:uidisabledfour') &&
      JSON.stringify(state.stats) === JSON.stringify([
        { value: '4', label: '内容包' }, { value: '11', label: '已读取文件' },
        { value: '3', label: '高关注' }, { value: '5', label: '需复核' }, { value: '0', label: '提示' }
      ]) && state.findingsCount === 7 && state.whitelistOpen === true &&
      state.whitelistItems[0].name === 'Four Review UI Sample',
      '移出一条后它立即恢复显示和折叠预览（4 条），统计同步变为 4 / 11 / 3 / 5 / 0，另一条仍在白名单');

    ok(await clickWhitelistRemove('local:uidisabledfour'), '再移出 Four Review UI Sample');
    state = await waitState((s) => !s.whitelistPanel && s.cardCount === 5);
    ok(!state.whitelistPanel && state.cardCount === 5 && state.whitelistAddCount === 5 &&
      state.findingsCount === 11 && state.cards.some((c) => c.key === 'local:uidisabledfour') &&
      JSON.stringify(state.stats) === JSON.stringify([
        { value: '5', label: '内容包' }, { value: '16', label: '已读取文件' },
        { value: '3', label: '高关注' }, { value: '9', label: '需复核' }, { value: '0', label: '提示' }
      ]),
      '全部移出后白名单入口消失，5 个内容包和 5 / 16 / 3 / 9 / 0 的原始统计完全恢复');
    const diskAfterTwo = readWhitelistDisk();
    ok(!!diskAfterTwo && Array.isArray(diskAfterTwo.items) && diskAfterTwo.items.length === 0,
      '移出全部后 whitelist.json 落盘为空名单');

    /* ---------- 新功能：全部命中白名单时的专用空状态与全选批量 ---------- */
    ok(await clickBulk('批量加入白名单'), '不加筛选直接点「批量加入白名单」');
    state = await waitState((s) => s.selectionMode === true);
    ok(state.selectionCheckboxCount === 5, '未筛选时勾选模式为 5 个可加入的内容包提供复选框');
    ok(await clickWhitelistTool('全选当前结果'), '点「全选当前结果」选中 5 个');
    state = await waitState((s) => s.selectionCheckedCount === 5);
    ok(state.selectionCheckedCount === 5 && state.selectionCount === '已选 5 项' &&
      state.whitelistToolButtons.some((b) => b.text.includes('加入白名单（5）') && !b.disabled),
      '全选后可一次性把 5 个内容包加入白名单');
    ok(await clickWhitelistTool('加入白名单（5）'), '点「加入白名单（5）」');
    state = await waitState((s) => s.whitelistCount === '5' && s.cardCount === 0 && s.empty === true);
    ok(state.whitelistCount === '5' && state.whitelistItems.length === 5 &&
      state.emptyText.includes('当前检测结果中的内容包都已加入白名单') &&
      state.emptyText.includes('移出后会立即恢复显示') && state.bulkButton === null &&
      state.selectionMode === false && state.findingsCount === 0 &&
      JSON.stringify(state.stats) === JSON.stringify([
        { value: '0', label: '内容包' }, { value: '0', label: '已读取文件' },
        { value: '0', label: '高关注' }, { value: '0', label: '需复核' }, { value: '0', label: '提示' }
      ]),
      '全部加入后显示专用空状态（不是「没有内容包」），统计归零，白名单面板保留 5 项');
    const diskAll = readWhitelistDisk();
    ok(!!diskAll && diskAll.items.length === 5, '5 条批量白名单全部持久化');

    let removeAllOk = true;
    for (let expected = 4; expected >= 0; expected--) {
      const clicked = await js(
        '(() => { const b = document.querySelector(".security-whitelist-item button"); if (!b || b.disabled) return false; b.click(); return true; })()'
      );
      if (!clicked) { removeAllOk = false; break; }
      state = await waitState((s) => expected === 0
        ? !s.whitelistPanel && s.cardCount === 5
        : s.whitelistCount === String(expected));
      const good = expected === 0
        ? !state.whitelistPanel && state.cardCount === 5
        : state.whitelistCount === String(expected);
      if (!good) { removeAllOk = false; break; }
    }
    const diskAfterAllRemoved = readWhitelistDisk();
    ok(removeAllOk && state.cardCount === 5 && state.whitelistAddCount === 5 && state.findingsCount === 11 &&
      JSON.stringify(state.stats) === JSON.stringify([
        { value: '5', label: '内容包' }, { value: '16', label: '已读取文件' },
        { value: '3', label: '高关注' }, { value: '9', label: '需复核' }, { value: '0', label: '提示' }
      ]) && !!diskAfterAllRemoved && diskAfterAllRemoved.items.length === 0,
      '从空状态逐项移出：5 个内容包全部恢复显示，统计回到基线，落盘名单清空');

    /* ---------- 切回已启用：清空未启用报告，仍不自动扫描 ---------- */
    ok(await clickScope('已启用'), '切回「已启用」');
    await sleep(200);
    const back = await js(READ_STATE);
    ok(back.scopeButtons[0].checked === 'true' && back.scopeButtons[1].checked === 'false' &&
      back.summary === false && back.cardCount === 0 && back.empty === true &&
      back.buttonTexts.some((x) => x.includes('开始检测')) && !back.buttonTexts.some((x) => x.includes('重新检测')),
      '切回已启用也清空未启用报告，按钮回到开始检测（不自动扫描）');
    ok(commentRequests.length === 2, '切回已启用不会凭空请求评论区');

    /* ---------- 离开再回来：状态清空，仍然不自动扫描 ---------- */
    ok(await clickNav('合集'), '离开安全页去合集');
    await sleep(400);
    ok(await clickNav('安全检查'), '再次回到安全页');
    await sleep(800);
    const reentered = await js(READ_STATE);
    ok(reentered.summary === false && reentered.empty === true && reentered.cardCount === 0 &&
      reentered.buttonTexts.some((x) => x.includes('开始检测')) &&
      reentered.scopeButtons[0].checked === 'true' && reentered.scopeButtons[1].checked === 'false' &&
      reentered.scopeLabel === '检测范围',
      '再进入安全页恢复空状态和默认已启用范围，不会自动重扫');

    /* ---------- 新类别：未开评论区（独立于高关注 / 需复核的优先检查提醒） ---------- */
    commentState = 'closed';
    ok(await clickSecurityBtn('开始检测'), '把评论状态桩切为 closed 后再次点「开始检测」');
    state = await waitState((s) => !!s.summary && s.busy !== 'true' && !!s.commentCategory && s.commentCategory.cls.includes('is-ready'));
    ok(!!state && state.summary === true && state.busy !== 'true' && state.commentsMeta.includes('评论区检测时间'),
      'closed 评论结果返回并显示评论区检测时间');
    ok(!!state && JSON.stringify(state.stats) === JSON.stringify([
      { value: '5', label: '内容包' }, { value: '11', label: '已读取文件' },
      { value: '1', label: '高关注' }, { value: '2', label: '需复核' }, { value: '0', label: '提示' }
    ]) && JSON.stringify(state.statButtons) === JSON.stringify([
      { value: '1', label: '高关注', pressed: 'false', disabled: false },
      { value: '2', label: '需复核', pressed: 'false', disabled: false }
    ]) && state.findingsCount === 3,
      '「未开评论区」不并入高关注或需复核：静态统计仍为 1 / 2 / 0，不增加 finding 数');
    const closedWs = state.cards.find((c) => c.name === 'Workshop UI Sample');
    ok(!!state && state.commentClosed && !state.commentOpen && state.commentClosedBadgeCount === 1 &&
      !!closedWs && closedWs.cls.includes('has-no-comments-category') && closedWs.cls.includes('tone-clear') &&
      !closedWs.cls.includes('tone-high') && closedWs.badges.includes('未开评论区') &&
      closedWs.text.includes('未见评论区（可能已关闭）') && closedWs.text.includes('不代表已确认病毒'),
      '仅工坊样本卡片标为「未开评论区」提醒类别，仍保留 tone-clear 与谨慎说明，不被伪装成高关注 finding');
    const category = state.commentCategory;
    ok(!!category && category.cls.includes('has-items') && category.cls.includes('is-ready') &&
      category.count === '1 个工坊 mod' && category.desc.includes('建议先打开工坊页检查') &&
      category.desc.includes('不等于已确认病毒或恶意') && category.filter &&
      category.filter.text === '只看未开评论区' && category.filter.pressed === 'false' &&
      state.commentHintText.includes('未开评论区') && state.commentHintText.includes('不等于已确认恶意'),
      '摘要下方显示独立「未开评论区」类别：1 个工坊 mod、优先检查说明和只看按钮；评论区说明同步更新');
    await extraShot('comment-category-closed');
    await js('(() => { const el = document.querySelector(".security-mod.has-no-comments-category"); if (el) el.scrollIntoView({ block: "center" }); return true; })()');
    await sleep(250);
    await extraShot('comment-category-closed-card');

    ok(await js('(() => { const b = document.querySelector(".security-no-comments-filter"); if (!b) return false; b.click(); return true; })()'),
      '点「只看未开评论区」类别筛选');
    state = await waitState((s) => !!s.commentCategory && !!s.commentCategory.filter && s.commentCategory.filter.pressed === 'true');
    ok(!!state && state.cardCount === 1 && state.cards[0].name === 'Workshop UI Sample' && state.findingsCount === 0 &&
      state.statButtons.every((b) => b.pressed === 'false' && !b.disabled) &&
      state.filterStatus === '仅显示：未开评论区 · 1 个内容包 / 0 条命中' &&
      state.commentCategory.cls.includes('has-items') && state.commentCategory.filter.pressed === 'true',
      '只看此类别只保留未见评论区的工坊样本（即使静态 finding 为 0），筛选状态 / aria-pressed 正确');

    ok(await clickStat('高关注'), '未开评论区筛选激活时再点「高关注」');
    state = await waitState((s) => s.statButtons[0].pressed === 'true' && !!s.commentCategory && !!s.commentCategory.filter && s.commentCategory.filter.pressed === 'true');
    const bothHigh = state.cards.find((c) => c.name === 'UI Test Mod');
    const bothClosed = state.cards.find((c) => c.name === 'Workshop UI Sample');
    ok(!!state && state.cardCount === 2 && state.findingsCount === 1 &&
      !!bothHigh && JSON.stringify(bothHigh.findingSeverities) === JSON.stringify(['high']) &&
      !!bothClosed && bothClosed.findingCount === 0 && bothClosed.cls.includes('has-no-comments-category') &&
      state.filterStatus === '仅显示：高关注 + 未开评论区 · 2 个内容包 / 1 条命中' &&
      JSON.stringify(state.stats.map((x) => x.value)) === JSON.stringify(['5', '11', '1', '2', '0']),
      '两个类别可同时筛选：高关注 mod 只显示 high 静态命中，未开评论区 mod 照常保留提醒，全局统计不变');

    ok(await clickFilterClear(), '用通用「清除筛选」同时取消两个类别');
    state = await waitState((s) => s.cardCount === 5 && s.findingsCount === 3 && !!s.commentCategory && !!s.commentCategory.filter && s.commentCategory.filter.pressed === 'false');
    ok(state.cardCount === 5 && state.findingsCount === 3 && state.filterStatus === '' &&
      state.statButtons.every((b) => b.pressed === 'false') && state.commentCategory.cls.includes('has-items') &&
      state.commentCategory.count === '1 个工坊 mod' && state.commentCategory.filter.text === '只看未开评论区' &&
      state.commentCategory.filter.pressed === 'false',
      '清除筛选恢复全部 5 个内容包；未开评论区类别仍在，筛选按钮回到未按下状态');

    ok(await clickAddWhitelist('workshop:2222222222'), '将该未开评论区的工坊样本加入白名单');
    state = await waitState((s) => s.cardCount === 4 && s.whitelistCount === '1' && s.commentClosedBadgeCount === 0 && s.commentCategory === null);
    ok(state.cardCount === 4 && state.commentClosedBadgeCount === 0 && state.commentCategory === null &&
      !state.cards.some((c) => c.name === 'Workshop UI Sample') &&
      JSON.stringify(state.stats.map((x) => x.value)) === JSON.stringify(['4', '9', '1', '2', '0']),
      '加入白名单后该工坊样本和它的「未开评论区」类别一起隐藏，不改变静态命中统计');

    ok(await clickWhitelistSummary(), '展开白名单准备移出该工坊样本');
    state = await waitState((s) => s.whitelistOpen === true);
    ok(await clickWhitelistRemove('workshop:2222222222'), '从白名单移出未见评论区的工坊样本');
    state = await waitState((s) => s.cardCount === 5 && !s.whitelistPanel && !!s.commentCategory);
    ok(state.cardCount === 5 && !state.whitelistPanel && state.commentClosedBadgeCount === 1 &&
      state.commentCategory.cls.includes('has-items') && state.commentCategory.count === '1 个工坊 mod' &&
      state.commentCategory.filter && state.commentCategory.filter.pressed === 'false' &&
      state.findingsCount === 3 && JSON.stringify(state.stats.map((x) => x.value)) === JSON.stringify(['5', '11', '1', '2', '0']),
      '移出白名单后「未开评论区」类别和卡片徽标立即恢复，提醒状态仍然独立于静态 finding');

    ok(errors.length === 0, '渲染进程没有报错', errors.join(' | '));
  } catch (e) {
    fail++;
    console.log('EXCEPTION: ' + (e && e.stack ? e.stack : e));
  } finally {
    console.log('\n=== ' + (fail === 0 ? '全部通过' : fail + ' 项失败') + '（' + pass + ' 通过 / ' + fail + ' 失败）===');
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { console.log('cleanup ignored: ' + e.message); }
    app.exit(fail === 0 ? 0 : 1);
  }
});
