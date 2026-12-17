/**
 * 社区风险链路的纯 Node 自检：内容指纹、Issue 正文解析、阈值/去重/窗口聚合、
 * feed 严格校验、固定 URL 拉取失败时的 last-good 缓存降级。全部使用合成数据，不联网。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { freshDir } = require('./_tmpdir.cjs');
const { fingerprintDirectory, isBehaviorFile, ALGORITHM } = require('../electron/services/modfingerprint.js');
const cr = require('../electron/services/communityrisk.js');
const agg = require('./community-feed.cjs');

const ROOT = path.join(__dirname, '..');
const TMP = freshDir(path.join(ROOT, 'tmp-test'));
let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  PASS  ' + label); }
  else { fail++; console.log('  FAIL  ' + label + (extra !== undefined ? ' — ' + extra : '')); }
}
function put(abs, data) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
}
const NOW = Date.parse('2027-01-10T00:00:00.000Z');
const DAY = 86400000;
const FP_A = 'a'.repeat(64);
const FP_B = 'b'.repeat(64);
const iso = (ms) => new Date(ms).toISOString();
function bodyOf(opts = {}) {
  const fmt = opts.format !== undefined ? opts.format : agg.REPORT_FORMAT;
  const fp = opts.fp !== undefined ? opts.fp : FP_A;
  const id = opts.id !== undefined ? opts.id : '1234567890';
  const category = opts.category !== undefined ? opts.category : agg.CATEGORIES[0];
  const evidence = opts.evidence !== undefined ? opts.evidence : 'Synthetic evidence: Scripts/example.lua loads a remote payload.';
  const mark = opts.checked === false ? ' ' : 'x';
  return '### 报告格式\n\n' + fmt + '\n\n### 工坊 ID\n\n' + id + '\n\n### 内容指纹\n\n' + fp +
    '\n\n### 问题类别\n\n' + category + '\n\n### 判断依据\n\n' + evidence +
    '\n\n### 确认\n\n- [' + mark + '] 我确认这是基于实际安装的文件或可复现行为作出的风险举报，不是针对作者的攻击；我知道「社区多人举报」不等于已确认病毒。\n';
}
function issue(num, author, createdMs, opts = {}) {
  return {
    number: num, state: opts.state || 'open', pull_request: opts.pr ? {} : undefined,
    created_at: iso(createdMs), body: opts.body !== undefined ? opts.body : bodyOf(opts),
    user: { login: author, type: opts.bot ? 'Bot' : 'User' }
  };
}
function makeFeed(entries = [], extra = {}) {
  return { schemaVersion: 1, generatedAt: iso(NOW), threshold: 3, windowDays: 90, entries, ...extra };
}
function entry(overrides = {}) {
  return { fingerprint: FP_A, status: 'community-flagged', reportCount: 3,
    firstReportedAt: iso(NOW - 2 * DAY), lastReportedAt: iso(NOW - DAY),
    workshopIds: ['1234567890'], issueNumbers: [1, 2, 3], ...overrides };
}
function throwsCode(fn, code) { try { fn(); return false; } catch (e) { return e.code === code || String(e.message).includes(code); } }

async function main() {
  console.log('[fingerprint]');
  const mod = path.join(TMP, 'mods', 'A');
  put(path.join(mod, 'filelist.xml'), '<contentpackage name="Synthetic" />\n');
  put(path.join(mod, 'Scripts', 'main.lua'), "local x = 'synthetic fingerprint sample'\nprint(x)\n");
  put(path.join(mod, 'Assets', 'cover.png'), Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
  const f1 = await fingerprintDirectory(mod);
  ok(/^[0-9a-f]{64}$/.test(f1.fingerprint) && f1.algorithm === ALGORITHM && iso(NOW).length === 24,
    '内容指纹是 64 位 SHA-256 十六进制，标明算法 bmm-behavior-v1');
  ok(f1.files === 3 && f1.hashedFiles === 2 && f1.bytes > 0,
    '遍历全部文件；完整读取脚本/配置等行为文件（' + JSON.stringify(f1) + '）');
  ok(isBehaviorFile('Scripts/X.LUA') && isBehaviorFile('Plugins/Server.dll') && !isBehaviorFile('Assets/cover.png') && isBehaviorFile('Readme.TXT') === false,
    '行为扩展名大小写不敏感，图片等纯资源不直接哈希内容');
  const f2 = await fingerprintDirectory(mod);
  ok(f1.fingerprint === f2.fingerprint, '同一目录重复计算指纹稳定');
  const copy = path.join(TMP, 'other-location', 'nested', 'copy');
  fs.cpSync(mod, copy, { recursive: true });
  ok((await fingerprintDirectory(copy)).fingerprint === f1.fingerprint, '复制到不同安装路径、不同目录名后指纹仍相同');
  put(path.join(copy, 'Assets', 'cover.png'), Buffer.from([8, 7, 6, 5, 4, 3, 2, 1]));
  ok((await fingerprintDirectory(copy)).fingerprint === f1.fingerprint, '只改纯图片内容且大小不变时指纹不变（风险内容未变）');
  put(path.join(copy, 'Scripts', 'main.lua'), "local x = 'synthetic fingerprint SAMPLE'\nprint(x)\n");
  const f3 = await fingerprintDirectory(copy);
  ok(f3.fingerprint !== f1.fingerprint && f3.bytes === f1.bytes, '同大小脚本内容变化会改变指纹（内容被完整哈希）');
  fs.copyFileSync(path.join(mod, 'Scripts', 'main.lua'), path.join(copy, 'Scripts', 'main.lua'));
  fs.renameSync(path.join(copy, 'Assets', 'cover.png'), path.join(copy, 'Assets', 'renamed.png'));
  ok((await fingerprintDirectory(copy)).fingerprint !== f1.fingerprint, '资源文件改名会改变摘要（路径纳入指纹）');
  const empty = path.join(TMP, 'mods', 'empty');
  fs.mkdirSync(empty, { recursive: true });
  const fe = await fingerprintDirectory(empty);
  ok(fe.files === 0 && fe.hashedFiles === 0 && fe.fingerprint !== f1.fingerprint, '空目录也有确定结果，不会与真实 mod 指纹碰撞');
  let missing = null; try { await fingerprintDirectory(path.join(TMP, 'missing-mod')); } catch (e) { missing = e; }
  ok(!!missing && missing.code === 'FINGERPRINT_MISSING', '不存在目录明确失败，不返回假指纹');

  console.log('[issue parser]');
  const p = agg.parseReportBody(bodyOf({ fp: FP_A.toUpperCase(), id: '1234567890' }));
  ok(p.ok && p.report.fingerprint === FP_A && p.report.workshopId === '1234567890' && p.report.category === agg.CATEGORIES[0],
    '解析 Issue Form 字段；内容指纹统一为小写，保留工坊 ID / 类别 / 证据');
  const plain = agg.parseReportBody('## Bug\n\nNormal bug report without any report-form sections.');
  ok(!plain.ok && plain.reason === 'not-report', '普通 bug Issue 不会被误当作风险举报');
  for (const [name, opts] of [
    ['错误报告格式', { format: 'other-v1' }], ['非法指纹', { fp: 'abc' }], ['非数字工坊 ID', { id: 'https://steam/123' }],
    ['未知问题类别', { category: 'I do not like this mod' }], ['空白判断依据', { evidence: '   ' }], ['未勾选确认', { checked: false }]
  ]) {
    const r = agg.parseReportBody(bodyOf(opts));
    ok(!r.ok && r.reason === 'invalid', '拒绝不合规举报：' + name);
  }
  ok(!agg.parseCommunityReport(issue(1, 'bot-user', NOW, { bot: true })).ok, 'GitHub Bot 账号报告不参与计数');
  ok(agg.parseCommunityReport(issue(2, 'User-A', NOW)).report.authorKey === 'user-a', 'GitHub 登录名不区分大小写地识别为同一账号');
  ok(!agg.parseCommunityReport(issue(3, 'User-A', NOW, { pr: true })).ok, 'Pull Request 不会被当作 Issue 报告');

  console.log('[aggregation]');
  let feed = agg.aggregateCommunityFeed({ issues: [issue(10, 'Alice', NOW - 10 * DAY), issue(11, 'Bob', NOW - 9 * DAY)], nowMs: NOW });
  ok(feed.entries.length === 0 && feed.schemaVersion === 1 && feed.threshold === 3 && feed.windowDays === 90, '两个独立账号不够阈值：不进入 feed');
  feed = agg.aggregateCommunityFeed({ issues: [issue(10, 'Alice', NOW - 10 * DAY), issue(11, 'Bob', NOW - 9 * DAY), issue(12, 'Carol', NOW - 8 * DAY)], nowMs: NOW });
  ok(feed.entries.length === 1 && feed.entries[0].reportCount === 3 && feed.entries[0].fingerprint === FP_A &&
    feed.entries[0].workshopIds[0] === '1234567890' && JSON.stringify(feed.entries[0].issueNumbers) === '[10,11,12]',
    '三个独立账号同一指纹达阈值：生成一条 community-flagged，含计数、工坊 ID、证据 Issue 编号');
  ok(feed.entries[0].firstReportedAt === iso(NOW - 10 * DAY) && feed.entries[0].lastReportedAt === iso(NOW - 8 * DAY) &&
    feed.generatedAt === iso(NOW), '首报、末报和生成时间均为 UTC ISO');
  const dupes = [issue(10, 'Alice', NOW - 10 * DAY), issue(13, 'alice', NOW - 1 * DAY), issue(11, 'Bob', NOW - 9 * DAY), issue(12, 'Carol', NOW - 8 * DAY), issue(14, 'Dave', NOW - 7 * DAY, { state: 'closed' }), issue(15, 'Eve', NOW - 100 * DAY), issue(16, 'Frank', NOW + 2 * DAY)];
  feed = agg.aggregateCommunityFeed({ issues: dupes, nowMs: NOW });
  ok(feed.entries.length === 1 && feed.entries[0].reportCount === 3 && JSON.stringify(feed.entries[0].issueNumbers) === '[10,11,12]',
    '同账号多开只算一次；closed、窗口外、未来时间的报告都不计数');
  const otherFp = [issue(20, 'A', NOW - 3 * DAY, { fp: FP_B, id: '999' }), issue(21, 'B', NOW - 2 * DAY, { fp: FP_B, id: '999' })];
  feed = agg.aggregateCommunityFeed({ issues: [issue(10, 'A', NOW - DAY), issue(11, 'B', NOW - DAY), ...otherFp], nowMs: NOW, threshold: 2 });
  ok(feed.entries.length === 2 && feed.entries.every((e) => e.reportCount >= 2) && feed.threshold === 2, '阈值可配置且按指纹分组，不把不同指纹的账号并在一起');
  const many = Array.from({ length: 25 }, (_, i) => issue(100 + i, 'Reporter' + i, NOW - (i + 1) * 3600000));
  feed = agg.aggregateCommunityFeed({ issues: many, nowMs: NOW });
  ok(feed.entries[0].reportCount === 25 && feed.entries[0].issueNumbers.length === 20 && feed.entries[0].issueNumbers.every((n) => Number.isSafeInteger(n)), '超过 20 个举报时 reportCount 保留完整计数，证据编号最多 20 个');
  ok(throwsCode(() => agg.aggregateCommunityFeed({ issues: [], nowMs: NOW, threshold: 1 }), 'threshold'), '非法阈值被拒绝');

  console.log('[feed validation and active window]');
  const valid = makeFeed([entry()]);
  ok(cr.validateCommunityFeed(valid).entries.length === 1 && cr.activeCommunityEntries(valid, NOW).length === 1, '合法 feed 通过校验，且窗口内条目有效');
  ok(cr.activeCommunityEntries(valid, NOW + 100 * DAY).length === 0, '窗口外的条目即使 feed 未重建也被客户端过滤');
  for (const [name, mutate] of [
    ['未知 schemaVersion', (f) => { f.schemaVersion = 2; }], ['非数组 entries', (f) => { f.entries = {}; }],
    ['大写指纹', (f) => { f.entries[0].fingerprint = FP_A.toUpperCase(); }], ['重复指纹', (f) => { f.entries.push({ ...f.entries[0] }); }],
    ['未知状态', (f) => { f.entries[0].status = 'confirmed-malware'; }], ['reportCount 低于阈值', (f) => { f.entries[0].reportCount = 2; }],
    ['非规范时间', (f) => { f.generatedAt = 'yesterday'; }], ['末报晚于生成时间', (f) => { f.entries[0].lastReportedAt = iso(NOW + DAY); }],
    ['非法工坊 ID', (f) => { f.entries[0].workshopIds = ['../../etc']; }], ['issueNumbers 重复', (f) => { f.entries[0].issueNumbers = [1, 1, 2]; }]
  ]) {
    const f = JSON.parse(JSON.stringify(valid)); mutate(f);
    ok(throwsCode(() => cr.validateCommunityFeed(f), 'INVALID_FEED'), '拒绝畸形 feed：' + name);
  }

  console.log('[fetch, cache, last-good fallback]');
  const cacheFile = path.join(TMP, 'cache', 'security', 'community-cache.json');
  const jsonResponse = (body, status = 200, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  let calls = 0;
  const goodFetch = async () => { calls++; return jsonResponse(valid, 200, { etag: '"v1"' }); };
  let st = await cr.getCommunityRiskFeed({ cacheFile, fetchImpl: goodFetch, now: () => NOW });
  ok(st.available && st.source === 'network' && !st.cached && st.feed.entries.length === 1 && st.error === null && calls === 1, '首次成功获取：拉取并严格校验 feed');
  const cached = cr.readCachedFeed(cacheFile);
  ok(!!cached && cached.fetchedAt === NOW && cached.etag === '"v1"' && cached.feed.entries[0].fingerprint === FP_A, '成功源保存到隔离路径的 last-good 缓存（含获取时间与 ETag）');
  const before = fs.readFileSync(cacheFile, 'utf8');
  st = await cr.getCommunityRiskFeed({ cacheFile, fetchImpl: async () => { throw new Error('should not fetch fresh cache'); }, now: () => NOW + 1000 });
  ok(st.available && st.source === 'cache' && st.cached && !st.stale && st.error === null && st.feed.entries.length === 1, 'TTL 内直接使用缓存，不发网络请求');
  st = await cr.getCommunityRiskFeed({ cacheFile, fetchImpl: async () => { throw new Error('offline'); }, now: () => NOW + cr.CACHE_TTL_MS + 1 });
  ok(st.available && st.source === 'cache' && st.stale && st.error.includes('offline') && st.feed.entries.length === 1 && st.fetchedAt === NOW, '网络失败且缓存过期：返回 last-good 并标记 stale + 错误，不丢数据');
  st = await cr.getCommunityRiskFeed({ cacheFile, force: true, fetchImpl: async () => jsonResponse('{bad json'), now: () => NOW + cr.CACHE_TTL_MS + 2 });
  ok(st.available && st.stale && st.source === 'cache' && st.feed.entries[0].fingerprint === FP_A, '响应损坏时保留旧缓存，不用坏数据覆盖');
  ok(fs.readFileSync(cacheFile, 'utf8') === before, '无效响应没有改动磁盘上的 last-good 缓存');
  st = await cr.getCommunityRiskFeed({ cacheFile: path.join(TMP, 'none', 'cache.json'), force: true, fetchImpl: async () => jsonResponse('denied', 403), now: () => NOW });
  ok(!st.available && st.source === 'none' && st.feed === null && st.error.includes('403'), '无缓存时 HTTP 403 → unavailable，不抛异常阻断安全页');
  st = await cr.getCommunityRiskFeed({ fetchImpl: async () => jsonResponse(Buffer.alloc(cr.MAX_FEED_BYTES + 1, 0x20)), now: () => NOW });
  ok(!st.available && st.error.includes('超过大小上限'), '超过 1 MiB 的响应在读取阶段被拒绝');
  st = await cr.getCommunityRiskFeed({ fetchImpl: async () => jsonResponse(JSON.stringify({ schemaVersion: 1, generatedAt: iso(NOW), threshold: 3, windowDays: 90, entries: [entry({ reportCount: 1 })] })), now: () => NOW });
  ok(!st.available && st.error.includes('格式无效'), '在线数据 schema 不合法时不可用（不静默接受）');

  console.log('[GitHub CLI input]');
  let seenAuth = '';
  const list = await agg.fetchOpenIssues({ token: 'synthetic-token', repository: 'owner/repo', fetchImpl: async (url, init) => { seenAuth = init.headers.Authorization; return jsonResponse([issue(1, 'A', NOW), { ...issue(2, 'B', NOW), pull_request: { url: 'x' } }]); } });
  ok(list.length === 1 && list[0].number === 1 && seenAuth === 'Bearer synthetic-token', 'GitHub Issues API 使用令牌仅拉取开放数据，并过滤 Pull Request');
  const out = path.join(TMP, 'out', 'feed.json');
  const cliFeed = await agg.main(['--out', out], { GITHUB_TOKEN: 'synthetic-token', GITHUB_REPOSITORY: 'owner/repo' }, { fetchImpl: async () => jsonResponse([issue(1, 'A', NOW), issue(2, 'B', NOW), issue(3, 'C', NOW)]), nowMs: NOW });
  ok(cliFeed.entries.length === 1 && fs.existsSync(out) && cr.readCachedFeed(out) === null && JSON.parse(fs.readFileSync(out, 'utf8')).entries[0].reportCount === 3, '工作流入口写出的 feed 有效，只含规范化字段（不写举报原文）');
  let missingToken = null; try { await agg.fetchOpenIssues({ token: '', repository: 'owner/repo' }); } catch (e) { missingToken = e; }
  ok(!!missingToken, '缺少 GitHub 令牌直接失败，不尝试写操作');
}

main().then(() => {
  console.log('\n=== ' + (fail === 0 ? '全部通过' : fail + ' 项失败') + '（' + pass + ' 通过 / ' + fail + ' 失败）===');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { console.log('cleanup ignored: ' + e.message); }
  process.exit(fail === 0 ? 0 : 1);
}).catch((e) => {
  console.error('EXCEPTION: ' + (e && e.stack ? e.stack : e));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
