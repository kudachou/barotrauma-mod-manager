/**
 * 端到端验证「社区风险标记」界面（隔离 userData / 合成游戏目录，不联网）：
 *   - 进入安全页读取风险源但不扫描、不计算指纹
 *   - 扫描后仅对 feed 中出现的工坊 ID 计算内容指纹并精确比对
 *   - 正确指纹显示社区多人举报、举报次数与证据 Issue；错误指纹/过期报告不显示
 *   - 刷新失败时保留 last-good；完全不可用时本地扫描照常显示
 *   - 「复制指纹」只写剪贴板并可在 GitHub 打开手动举报表单，软件不提交任何举报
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
const { fingerprintDirectory } = require('../electron/services/modfingerprint.js');
const TMP = freshDir(path.join(ROOT, 'tmp-test'));
const USERDATA = path.join(TMP, 'userdata');
const GAME = path.join(TMP, 'game');
const INSTALLED = path.join(TMP, 'installed');
const MODLISTS = path.join(TMP, 'modlists');
const SAVES = path.join(GAME, 'saves');
const CFG = path.join(GAME, 'config_player.xml');
const EXTRA_SHOT_DIR = process.env.BMM_UI_EXTRA_SHOT || '';

app.setName('bmm-community-ui-test');
app.setPath('userData', USERDATA);

const { registerLocalImgScheme, handleLocalImg } = require('../electron/protocol');
const services = require('../electron/services');
registerLocalImgScheme();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  PASS  ' + label); }
  else { fail++; console.log('  FAIL  ' + label + (extra !== undefined ? ' — ' + extra : '')); }
}
function put(abs, data) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data, 'utf8');
  return abs;
}
const WS_A = '2222222222';
const WS_B = '3333333333';
const WS_D = '4444444444';
const modDir = (id) => path.join(INSTALLED, id);
function fixtureMod(id, name, script) {
  put(path.join(modDir(id), 'filelist.xml'), '<contentpackage name="' + name + '" modversion="1.0" />\n');
  put(path.join(modDir(id), 'Scripts', 'main.lua'), script + '\n');
}
function fixtures() {
  for (const d of [USERDATA, GAME, INSTALLED, MODLISTS, SAVES]) fs.mkdirSync(d, { recursive: true });
  fixtureMod(WS_A, 'Community Confirmed Match', "print('community fixture A')");
  fixtureMod(WS_B, 'Community Fingerprint Mismatch', "print('community fixture B')");
  fixtureMod(WS_D, 'Community Expired Sample', "print('community fixture D')");
  put(CFG, [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<config language="Simplified Chinese" savepath="' + SAVES + '">',
    '  <contentpackages>',
    '    <corepackage path="Content/ContentPackages/Vanilla.xml" />',
    '    <regularpackages>',
    '      <package path="' + path.join(INSTALLED, WS_A, 'filelist.xml') + '" />',
    '      <package path="' + path.join(INSTALLED, WS_B, 'filelist.xml') + '" />',
    '      <package path="' + path.join(INSTALLED, WS_D, 'filelist.xml') + '" />',
    '    </regularpackages>',
    '  </contentpackages>',
    '</config>', ''
  ].join('\n'));
  put(path.join(USERDATA, 'settings.json'), JSON.stringify({
    gameDir: GAME, modListsDir: MODLISTS, localModsDir: path.join(GAME, 'LocalMods'),
    configPlayerPath: CFG, workshopModsDir: path.join(GAME, 'workshop'), installedWorkshopDir: INSTALLED
  }, null, 2));
}

const READ_STATE = [
  '(() => {',
  '  const q = (s) => document.querySelector(s);',
  '  const panel = q(".security-community-panel");',
  '  const cards = Array.from(document.querySelectorAll(".security-mod")).map((el) => {',
  '    const hit = el.querySelector(".security-community-hit");',
  '    const help = el.querySelector(".security-report-help");',
  '    const copy = el.querySelector(".security-report-copy");',
  '    const fpCode = el.querySelector(".security-report-fingerprint code");',
  '    return {',
  '      key: el.getAttribute("data-mod-key") || "",',
  '      name: ((el.querySelector(".security-mod-name") || {}).textContent || "").trim(),',
  '      text: el.textContent || "",',
  '      hasCommunity: !!hit,',
  '      communityText: hit ? hit.textContent || "" : "",',
  '      issues: hit ? Array.from(hit.querySelectorAll(".security-community-issue")).map((b) => ({ text: (b.textContent || "").trim(), label: b.getAttribute("aria-label") || "" })) : [],',
  '      help: help ? { open: !!help.open, summary: ((help.querySelector("summary") || {}).textContent || "").trim(), text: help.textContent || "", fingerprint: fpCode ? (fpCode.textContent || "").trim() : "", copyText: copy ? (copy.textContent || "").trim() : "", copyDisabled: !!(copy && copy.disabled), status: ((help.querySelector(".security-report-hint") || {}).textContent || "").trim(), error: ((help.querySelector(".security-report-error") || {}).textContent || "").trim() } : null,',
  '      findingCount: el.querySelectorAll(".security-finding").length',
  '    };',
  '  });',
  '  return {',
  '    exists: !!q(".security"), busy: q(".security") ? q(".security").getAttribute("aria-busy") : null,',
  '    panel: !!panel, state: panel ? panel.getAttribute("data-state") : "", title: ((q(".security-community-title") || {}).textContent || "").trim(), desc: ((q(".security-community-desc") || {}).textContent || "").trim(),',
  '    statusText: ((q(".security-community-status") || {}).textContent || "").trim(), policyText: ((q(".security-community-policy") || {}).textContent || "").trim(), matchedText: ((q(".security-community-matched") || {}).textContent || "").trim(), scanHint: ((q(".security-community-scan-hint") || {}).textContent || "").trim(), errors: Array.from(document.querySelectorAll(".security-community-error")).map((e) => (e.textContent || "").trim()).join(" | "),',
  '    refreshText: ((q(".security-community-refresh") || {}).textContent || "").trim(), refreshDisabled: !!((q(".security-community-refresh") || {}).disabled), reportLink: !!q(".security-community-report-link"),',
  '    cardCount: cards.length, cards, summary: !!q(".security-summary"), statTexts: Array.from(document.querySelectorAll(".security-stat-value")).map((e) => (e.textContent || "").trim()),',
  '    copiedFingerprint: window.__copiedFingerprint || ""',
  '  };',
  '})()'
].join('\n');

app.whenReady().then(async () => {
  let win = null;
  try {
    fixtures();
    handleLocalImg();
    services.registerIpc();
    const fpA = (await fingerprintDirectory(modDir(WS_A))).fingerprint;
    const fpD = (await fingerprintDirectory(modDir(WS_D))).fingerprint;
    ok(fpA !== fpD && /^[0-9a-f]{64}$/.test(fpA), '测试环境可独立计算出两个不同 mod 的内容指纹');

    const now = Date.now();
    const baseFeed = {
      schemaVersion: 1, generatedAt: new Date(now).toISOString(), threshold: 3, windowDays: 90,
      entries: [
        { fingerprint: fpA, status: 'community-flagged', reportCount: 3,
          firstReportedAt: new Date(now - 3 * 86400000).toISOString(), lastReportedAt: new Date(now - 3600000).toISOString(),
          workshopIds: [WS_A], issueNumbers: [41, 42, 43] },
        { fingerprint: 'f'.repeat(64), status: 'community-flagged', reportCount: 4,
          firstReportedAt: new Date(now - 4 * 86400000).toISOString(), lastReportedAt: new Date(now - 2 * 3600000).toISOString(),
          workshopIds: [WS_B], issueNumbers: [51] },
        { fingerprint: fpD, status: 'community-flagged', reportCount: 5,
          firstReportedAt: new Date(now - 200 * 86400000).toISOString(), lastReportedAt: new Date(now - 100 * 86400000).toISOString(),
          workshopIds: [WS_D], issueNumbers: [61, 62, 63, 64, 65] }
      ]
    };
    let communityMode = 'network';
    const communityCalls = [];
    ipcMain.removeHandler('security:community:get');
    ipcMain.handle('security:community:get', async (_evt, force) => {
      communityCalls.push(force === true);
      if (communityMode === 'unavailable') {
        return { available: false, source: 'none', cached: false, stale: false, feed: null, fetchedAt: null, checkedAt: Date.now(), error: 'offline-coverage-test', cacheError: null };
      }
      if (communityMode === 'stale') {
        return { available: true, source: 'cache', cached: true, stale: true, feed: baseFeed, fetchedAt: now - 3600000, checkedAt: Date.now(), error: 'offline-coverage-test', cacheError: null };
      }
      return { available: true, source: 'network', cached: false, stale: false, feed: baseFeed, fetchedAt: Date.now(), checkedAt: Date.now(), error: null, cacheError: null };
    });

    const fingerprintRequests = [];
    ipcMain.removeHandler('security:fingerprint');
    ipcMain.handle('security:fingerprint', async (_evt, dir) => {
      fingerprintRequests.push(dir);
      return fingerprintDirectory(dir);
    });
    const commentRequests = [];
    ipcMain.removeHandler('security:comments');
    ipcMain.handle('security:comments', async (_evt, ids) => {
      commentRequests.push(ids);
      const t = Date.now();
      return { checkedAt: t, results: ids.map((id) => ({ id, state: 'unknown', reason: 'stubbed', fetchedAt: t, cached: false, error: null })) };
    });
    const openedUrls = [];
    ipcMain.removeHandler('shell:openExternal');
    ipcMain.handle('shell:openExternal', async (_evt, url) => { openedUrls.push(url); });

    const errors = [];
    win = new BrowserWindow({
      width: 1440, height: 1100, show: false,
      webPreferences: { preload: path.join(ROOT, 'electron', 'preload.js'), contextIsolation: true, backgroundThrottling: false, offscreen: true }
    });
    win.webContents.on('console-message', (_e, level, message) => {
      if (message.includes('Electron Security Warning')) return;
      if (level >= 2) errors.push('[level ' + level + '] ' + message);
    });
    await win.loadFile(path.join(ROOT, 'dist', 'index.html'));
    await sleep(1800);
    ok(app.getPath('userData') === USERDATA, '使用隔离 userData，不接触真实配置');
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => {
      if (!EXTRA_SHOT_DIR) return;
      try { fs.mkdirSync(EXTRA_SHOT_DIR, { recursive: true }); fs.writeFileSync(path.join(EXTRA_SHOT_DIR, name + '.png'), (await win.webContents.capturePage()).toPNG()); } catch (e) { console.log('  额外截图失败（不影响断言）: ' + e.message); }
    };
    const waitState = async (pred, tries = 150) => {
      let s = null;
      for (let i = 0; i < tries; i++) { await sleep(100); s = await js(READ_STATE); if (pred(s)) return s; }
      return s;
    };
    const clickNav = (label) => js('(() => { const n = Array.from(document.querySelectorAll(".nav-item")).find((x) => x.textContent.includes(' + JSON.stringify(label) + ')); if (!n) return false; n.click(); return true; })()');
    const clickSelector = (sel) => js('(() => { const b = document.querySelector(' + JSON.stringify(sel) + '); if (!b || b.disabled) return false; b.click(); return true; })()');
    const clickCard = (key, sel) => js('(() => { const el = Array.from(document.querySelectorAll(".security-mod")).find((x) => x.getAttribute("data-mod-key") === ' + JSON.stringify(key) + '); const b = el && el.querySelector(' + JSON.stringify(sel) + '); if (!b || b.disabled) return false; b.click(); return true; })()');
    const card = (s, id) => s.cards.find((c) => c.key === 'workshop:' + id);
    const cfgBefore = fs.readFileSync(CFG, 'utf8');

    /* ---------- 进入安全页：只读取 feed，不扫描、不指纹、不提交 ---------- */
    ok(await clickNav('安全检查'), '进入安全检查页');
    let s = await waitState((x) => x.exists && x.panel && x.state === 'network' && !x.refreshDisabled);
    ok(!!s && s.panel && s.state === 'network' && s.cardCount === 0, '打开页面自动读取社区风险源，但不触发本地扫描');
    ok(s.title.includes('社区风险标记') && s.title.includes('非人工确认') && s.desc.includes('不是病毒结论') && s.desc.includes('不改变本地扫描统计'),
      '社区面板明确是社区举报、不是病毒结论、不改变本地扫描统计');
    ok(s.policyText.includes('3 个独立 GitHub 账号') && s.policyText.includes('90 天') && s.policyText.includes('2 条'),
      '面板展示阈值、窗口和有效标记数（过期报告不计为有效条目）', s.policyText);
    ok(s.scanHint.includes('检测后会核对') && s.refreshText.includes('刷新风险源') && s.reportLink,
      '未扫描时提示检测后核对，提供刷新和 GitHub 举报入口');
    ok(communityCalls.length > 0 && communityCalls.every((f) => f === false) && fingerprintRequests.length === 0 && openedUrls.length === 0,
      '初始只读 feed（force=false），没有扫描、指纹计算、打开外部链接或举报请求');
    await shot('community-before-scan');

    /* ---------- 扫描后按内容指纹精确匹配 ---------- */
    ok(await js('(() => { const b = Array.from(document.querySelectorAll(".security button")).find((x) => x.textContent.includes("开始检测")); if (!b || b.disabled) return false; b.click(); return true; })()'), '点「开始检测」');
    s = await waitState((x) => x.cardCount === 3 && !!card(x, WS_A) && card(x, WS_A).hasCommunity && x.matchedText.includes('1 个 mod'));
    ok(!!s && s.cardCount === 3 && s.busy !== 'true', '扫描完成并显示 3 个内容包');
    const a = s && card(s, WS_A), b = s && card(s, WS_B);
    let d = s && card(s, WS_D);
    ok(!!a && a.hasCommunity && a.communityText.includes('社区多人举报') && a.communityText.includes('3 个独立 GitHub 账号举报') &&
      a.communityText.includes('最近举报') && a.communityText.includes('不是已确认病毒'),
      '指纹匹配的卡片显示「社区多人举报」、独立账号数、最近举报时间与非确认声明');
    ok(!!a && a.issues.length === 3 && a.issues.map((x) => x.text).join(',') === '#41,#42,#43' && a.issues.every((x) => x.label.includes('证据 Issue')),
      '社区命中展示所有证据 Issue 编号和可访问名称');
    ok(s.matchedText.includes('1 个 mod') && s.policyText.includes('2 条'), '面板报告 1 个匹配 mod；feed 中含过期条目但当前有效标记只显示 2 条', s.matchedText + ' / ' + s.policyText);
    ok(!!b && !b.hasCommunity && !!d && !d.hasCommunity, '相同工坊 ID 但指纹不符不标记；指纹相符但报告已过期也不标记');
    ok(s.statTexts.length >= 5 && s.statTexts.slice(-3).every((v) => v === '0') && [...s.cards].every((c) => c.findingCount === 0),
      '社区标记独立于本地规则：这些干净样本的扫描统计仍全为 0，没有伪造扫描命中');
    const sortedRequests = fingerprintRequests.slice().sort();
    ok(sortedRequests.length === 2 && sortedRequests[0] === modDir(WS_A) && sortedRequests[1] === modDir(WS_B),
      '只为有效 feed 条目里的候选工坊 ID 计算指纹（222 和 333）；过期/未涉及的内容包不读盘', JSON.stringify(fingerprintRequests));
    ok([a, b, d].every((c) => c && c.help && !c.help.open && c.help.summary === '社区风险举报（手动）' && c.help.copyText === '复制指纹'),
      '每张已扫描工坊卡片底部有默认收起的「社区风险举报（手动）」和「复制指纹」');
    await shot('community-matched');

    /* ---------- 证据按钮只打开外部 GitHub 页面；风险源刷新/降级 ---------- */
    ok(await clickCard('workshop:' + WS_A, '.security-community-issue'), '点击证据 Issue 编号');
    await sleep(200);
    ok(openedUrls.length === 1 && openedUrls[0] === 'https://github.com/kudachou/barotrauma-mod-manager/issues/41',
      '证据按钮只调用外部浏览器打开对应 Issue，不在软件内提交或渲染 Issue 内容', JSON.stringify(openedUrls));
    ok(await clickSelector('.security-community-report-link'), '点击面板里的「在 GitHub 举报」');
    await sleep(200);
    ok(openedUrls.length === 2 && openedUrls[1].includes('/issues/new?template=community-risk-report.yml') && communityCalls.filter((x) => x === true).length === 0,
      '「在 GitHub 举报」只打开公开表单，不自动创建 Issue；此前只有非强制读取 feed');

    communityMode = 'stale';
    ok(await clickSelector('.security-community-refresh'), '风险源刷新（模拟网络失败但有缓存）');
    s = await waitState((x) => x.state === 'stale' && x.errors.includes('offline-coverage-test'));
    ok(!!s && s.state === 'stale' && s.statusText.includes('上次成功缓存') && s.errors.includes('offline-coverage-test') && s.cardCount === 3 && card(s, WS_A).hasCommunity,
      '刷新失败显示 stale 和错误，但保留上次成功缓存与社区标记，不打断本地结果');
    ok(communityCalls[communityCalls.length - 1] === true, '手动刷新以 force=true 请求最新 feed');
    await shot('community-stale');

    communityMode = 'unavailable';
    ok(await clickSelector('.security-community-refresh'), '风险源刷新（模拟无缓存的离线失败）');
    s = await waitState((x) => x.state === 'unavailable' && x.errors.includes('offline-coverage-test') && !x.refreshDisabled);
    ok(!!s && s.state === 'unavailable' && s.cardCount === 3 && s.cards.every((c) => !c.hasCommunity) && communityCalls[communityCalls.length - 1] === true,
      '风险源不可用时显示离线提示、不显示任何社区命中，但本地扫描结果和卡片仍在');
    ok(!!s && s.policyText === '' && s.matchedText === '', '不可用时清除旧 feed 状态，避免把缓存误标为网络最新');

    const requestsBeforeRestore = fingerprintRequests.length;
    communityMode = 'network';
    ok(await clickSelector('.security-community-refresh'), '风险源恢复后再次刷新');
    s = await waitState((x) => x.state === 'network' && x.matchedText.includes('1 个 mod') && card(x, WS_A) && card(s, WS_A).hasCommunity);
    ok(!!s && card(s, WS_A).hasCommunity && s.cardCount === 3 && communityCalls[communityCalls.length - 1] === true && fingerprintRequests.length === requestsBeforeRestore,
      '风险源恢复后立即恢复社区标记；已算过的指纹复用内存缓存，不重复读盘');

    /* ---------- 手动复制指纹：只是本地行为，绝不提交举报 ---------- */
    await js('(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value) => { window.__copiedFingerprint = value; } } }); return true; })()');
    ok(await clickCard('workshop:' + WS_D, '.security-report-help > summary'), '展开未命中的 D 卡片「社区风险举报（手动）」');
    s = await waitState((x) => !!card(x, WS_D) && card(x, WS_D).help.open);
    d = s && card(s, WS_D);
    ok(!!d && d.help.open && d.help.text.includes('软件不会上传或提交任何举报') && d.help.text.includes(WS_D),
      '手动举报辅助说明软件不上传、展示工坊 ID，位于默认折叠的卡片内', d && d.help.text.slice(0, 200));
    const dFpBefore = d.help.fingerprint;
    ok(dFpBefore === '' && fingerprintRequests.filter((p) => p === modDir(WS_D)).length === 0,
      '未命中当前有效 feed 的 mod 不会因打开帮助而被指纹计算');
    ok(await clickCard('workshop:' + WS_D, '.security-report-copy'), '点击「复制指纹」');
    s = await waitState((x) => { const c = x && card(x, WS_D); return !!c && c.help.fingerprint === fpD && c.help.status !== ''; });
    d = s && card(s, WS_D);
    ok(!!d && d.help.fingerprint === fpD && s.copiedFingerprint === fpD && d.help.status.includes('软件没有提交举报'),
      '「复制指纹」按需计算 bmm-behavior-v1 指纹并写入剪贴板，提示到 GitHub 手动粘贴且软件未提交举报', d && JSON.stringify({ fp: d.help.fingerprint, copied: s.copiedFingerprint, status: d.help.status }));
    ok(!!d && d.help.error === '' && !d.hasCommunity && fingerprintRequests.filter((p) => p === modDir(WS_D)).length === 1,
      '复制指纹不改变社区命中（过期报告仍未标记），也没有错误');
    ok(openedUrls.length === 2, '整个过程没有额外打开任何提交页面或调用举报上传通道（只有前面两个外链）');

    ok(errors.length === 0, '渲染进程没有报错', errors.join(' | '));
    ok(fs.readFileSync(CFG, 'utf8') === cfgBefore, '整个过程未改动游戏配置');
  } catch (e) {
    fail++;
    console.log('EXCEPTION: ' + (e && e.stack ? e.stack : e));
  } finally {
    console.log('\n=== ' + (fail === 0 ? '全部通过' : fail + ' 项失败') + '（' + pass + ' 通过 / ' + fail + ' 失败）===');
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { console.log('cleanup ignored: ' + e.message); }
    app.exit(fail === 0 ? 0 : 1);
  }
});
