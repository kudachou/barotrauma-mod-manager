/**
 * 无人值守的社区风险汇总：读取开放 GitHub Issues 里由 Issue Form 产生的举报，
 * 按「内容指纹 + 独立 GitHub 账号 + 滚动时间窗口」汇总成声明式 feed。
 *
 * 安全边界：Issue 正文只是数据。这里不用 eval、不执行链接/代码、不把正文拼 shell，
 * 也不把举报原文写进 feed。只有通过表单格式校验的字段会进入内存与最终 JSON。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  FEED_STATUS,
  MAX_FEED_ENTRIES,
  validateCommunityFeed,
  serializeCommunityFeed
} = require('../electron/services/communityrisk.js');

const REPORT_FORMAT = 'community-risk-v1';
const DEFAULT_THRESHOLD = 3;
const DEFAULT_WINDOW_DAYS = 90;
const MAX_EVIDENCE_CHARS = 12000;
const MAX_ISSUE_NUMBERS = 20;
const CATEGORIES = Object.freeze([
  '疑似恶意代码或后门',
  '窃取账号、文件或隐私',
  '破坏游戏、存档或设备',
  '强制外联、下载或执行',
  '其他可疑行为'
]);

function splitSections(body) {
  const text = String(body == null ? '' : body).replace(/\r\n?/g, '\n');
  const sections = new Map();
  let current = null;
  let lines = [];
  const flush = () => {
    if (current !== null) sections.set(current, lines.join('\n').trim());
  };
  for (const line of text.split('\n')) {
    const m = /^###\s+(.+?)\s*$/.exec(line);
    if (m) {
      flush();
      current = m[1].trim();
      lines = [];
    } else if (current !== null) {
      lines.push(line);
    }
  }
  flush();
  return sections;
}

/** 解析 Issue Form 的正文；没有报告格式标记的普通 issue 返回 not-report。 */
function parseReportBody(body) {
  const text = String(body == null ? '' : body);
  if (!/^###\s+报告格式\s*$/m.test(text.replace(/\r\n?/g, '\n'))) return { ok: false, reason: 'not-report' };
  if (text.length > 200000) return { ok: false, reason: 'invalid', detail: '正文过长' };
  const s = splitSections(text);
  if ((s.get('报告格式') || '').trim() !== REPORT_FORMAT) return { ok: false, reason: 'invalid', detail: '报告格式不匹配' };
  const rawFingerprint = (s.get('内容指纹') || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(rawFingerprint)) return { ok: false, reason: 'invalid', detail: '内容指纹无效' };
  const workshopId = (s.get('工坊 ID') || '').trim();
  if (!/^[0-9]{1,20}$/.test(workshopId)) return { ok: false, reason: 'invalid', detail: '工坊 ID 无效' };
  const category = (s.get('问题类别') || '').trim();
  if (!CATEGORIES.includes(category)) return { ok: false, reason: 'invalid', detail: '问题类别无效' };
  const evidence = (s.get('判断依据') || '').trim();
  if (!evidence || evidence.length > MAX_EVIDENCE_CHARS || evidence === '_No response_') return { ok: false, reason: 'invalid', detail: '判断依据缺失或过长' };
  const confirm = s.get('确认') || '';
  if (!/^\s*-\s*\[[xX]\]\s+\S/m.test(confirm)) return { ok: false, reason: 'invalid', detail: '未勾选确认' };
  return {
    ok: true,
    report: { fingerprint: rawFingerprint.toLowerCase(), workshopId, category, evidence }
  };
}

function parseCommunityReport(issue) {
  if (!issue || typeof issue !== 'object' || issue.pull_request) return { ok: false, reason: 'not-report' };
  const parsed = parseReportBody(issue.body);
  if (!parsed.ok) return parsed;
  if (issue.state !== undefined && issue.state !== 'open') return { ok: false, reason: 'not-report' };
  const number = issue.number;
  if (!Number.isSafeInteger(number) || number < 1) return { ok: false, reason: 'invalid', detail: 'issue 编号无效' };
  const login = issue.user && typeof issue.user.login === 'string' ? issue.user.login.trim() : '';
  if (!login || login.length > 100) return { ok: false, reason: 'invalid', detail: '缺少报告账号' };
  if ((issue.user && issue.user.type === 'Bot') || /\[bot\]$/i.test(login)) return { ok: false, reason: 'bot' };
  const createdAtMs = Date.parse(issue.created_at);
  if (!Number.isFinite(createdAtMs)) return { ok: false, reason: 'invalid', detail: '创建时间无效' };
  return {
    ok: true,
    report: {
      fingerprint: parsed.report.fingerprint,
      workshopId: parsed.report.workshopId,
      category: parsed.report.category,
      authorKey: login.toLowerCase(),
      issueNumber: number,
      createdAtMs
    }
  };
}

/** 纯聚合：同一指纹只计独立账号，每人只算一次；只保留窗口内、开放的有效举报。 */
function aggregateCommunityFeed({ issues, nowMs = Date.now(), threshold = DEFAULT_THRESHOLD, windowDays = DEFAULT_WINDOW_DAYS }) {
  if (!Array.isArray(issues)) throw new Error('issues 必须是数组');
  if (!Number.isSafeInteger(nowMs)) throw new Error('nowMs 无效');
  if (!Number.isSafeInteger(threshold) || threshold < 2 || threshold > 100) throw new Error('threshold 必须在 2–100 之间');
  if (!Number.isSafeInteger(windowDays) || windowDays < 1 || windowDays > 3650) throw new Error('windowDays 必须在 1–3650 之间');
  const cutoff = nowMs - windowDays * 24 * 60 * 60 * 1000;
  const groups = new Map();
  for (const issue of issues) {
    if (!issue || issue.pull_request || (issue.state !== undefined && issue.state !== 'open')) continue;
    const parsed = parseCommunityReport(issue);
    if (!parsed.ok) continue;
    const r = parsed.report;
    if (r.createdAtMs < cutoff || r.createdAtMs > nowMs + 5 * 60 * 1000) continue;
    let g = groups.get(r.fingerprint);
    if (!g) {
      g = { byAuthor: new Map() };
      groups.set(r.fingerprint, g);
    }
    const prev = g.byAuthor.get(r.authorKey);
    if (!prev || r.createdAtMs < prev.createdAtMs || (r.createdAtMs === prev.createdAtMs && r.issueNumber < prev.issueNumber)) {
      g.byAuthor.set(r.authorKey, r);
    }
  }
  const entries = [];
  for (const [fingerprint, g] of groups) {
    if (g.byAuthor.size < threshold) continue;
    const chosen = Array.from(g.byAuthor.values());
    const times = chosen.map((r) => r.createdAtMs);
    const workshopIds = Array.from(new Set(chosen.map((r) => r.workshopId))).sort();
    const forEvidence = chosen.slice().sort((a, b) => (b.createdAtMs - a.createdAtMs) || (b.issueNumber - a.issueNumber));
    entries.push({
      fingerprint,
      status: FEED_STATUS,
      reportCount: g.byAuthor.size,
      firstReportedAt: new Date(Math.min(...times)).toISOString(),
      lastReportedAt: new Date(Math.max(...times)).toISOString(),
      workshopIds,
      issueNumbers: forEvidence.slice(0, MAX_ISSUE_NUMBERS).map((r) => r.issueNumber).sort((a, b) => a - b)
    });
  }
  entries.sort((a, b) => (b.reportCount - a.reportCount) ||
    (Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt)) ||
    (a.fingerprint < b.fingerprint ? -1 : a.fingerprint > b.fingerprint ? 1 : 0));
  if (entries.length > MAX_FEED_ENTRIES) throw new Error('达到阈值的指纹超过 feed 上限 ' + MAX_FEED_ENTRIES);
  const feed = { schemaVersion: 1, generatedAt: new Date(nowMs).toISOString(), threshold, windowDays, entries };
  return validateCommunityFeed(feed);
}

async function fetchOpenIssues({ token, repository, fetchImpl = globalThis.fetch, maxPages = 100 }) {
  if (!token) throw new Error('缺少 GITHUB_TOKEN');
  if (typeof repository !== 'string' || !/^[^/\s]+\/[^/\s]+$/.test(repository)) throw new Error('GITHUB_REPOSITORY 无效');
  if (typeof fetchImpl !== 'function') throw new Error('当前环境没有 fetch');
  const all = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = 'https://api.github.com/repos/' + repository + '/issues?state=open&per_page=100&page=' + page;
    const res = await fetchImpl(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'barotrauma-mod-manager-community-feed'
      }
    });
    if (!res.ok) throw new Error('GitHub Issues API 返回 HTTP ' + res.status);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('GitHub Issues API 返回的不是数组');
    for (const issue of data) {
      if (issue && !issue.pull_request) all.push(issue);
    }
    if (data.length < 100) return all;
  }
  throw new Error('开放 issue 超过分页上限，已停止（请清理无关 issue）');
}

function envInt(env, key, fallback, min, max) {
  if (env[key] == null || env[key] === '') return fallback;
  const n = Number(env[key]);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(key + ' 必须是 ' + min + '–' + max + ' 的整数');
  return n;
}

async function main(argv = process.argv.slice(2), env = process.env, deps = {}) {
  let out = 'community/feed.json';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') {
      if (i + 1 >= argv.length) throw new Error('--out 缺少路径');
      out = argv[++i];
    } else {
      throw new Error('未知参数：' + argv[i]);
    }
  }
  const threshold = envInt(env, 'COMMUNITY_REPORT_THRESHOLD', DEFAULT_THRESHOLD, 2, 100);
  const windowDays = envInt(env, 'COMMUNITY_REPORT_WINDOW_DAYS', DEFAULT_WINDOW_DAYS, 1, 3650);
  const issues = await fetchOpenIssues({
    token: env.GITHUB_TOKEN,
    repository: env.GITHUB_REPOSITORY,
    fetchImpl: deps.fetchImpl || globalThis.fetch
  });
  const feed = aggregateCommunityFeed({ issues, nowMs: deps.nowMs || Date.now(), threshold, windowDays });
  const text = serializeCommunityFeed(feed);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, text, 'utf8');
  console.log('community-feed: ' + feed.entries.length + ' flagged fingerprints from ' + issues.length +
    ' open issues (threshold=' + threshold + ', windowDays=' + windowDays + ')');
  return feed;
}

if (require.main === module) {
  main().catch((e) => {
    console.error('community-feed failed: ' + (e && e.message ? e.message : e));
    process.exit(1);
  });
}

module.exports = {
  REPORT_FORMAT,
  DEFAULT_THRESHOLD,
  DEFAULT_WINDOW_DAYS,
  CATEGORIES,
  MAX_EVIDENCE_CHARS,
  splitSections,
  parseReportBody,
  parseCommunityReport,
  aggregateCommunityFeed,
  fetchOpenIssues,
  envInt,
  main
};
