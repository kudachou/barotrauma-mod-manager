/**
 * 社区风险源（纯 Node）：固定 GitHub raw 地址、严格校验、last-good 本地缓存。
 *
 * feed 只是声明式数据，不执行、不把其中任何文本当作指令或 HTML。
 * 这里的「社区风险标记」来自公开 GitHub Issue 的自动汇总，不是人工确认的病毒结论。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FEED_URL = 'https://raw.githubusercontent.com/kudachou/barotrauma-mod-manager/main/community/feed.json';
const REPORT_URL = 'https://github.com/kudachou/barotrauma-mod-manager/issues/new?template=community-risk-report.yml';
const MAX_FEED_BYTES = 1024 * 1024;
const MAX_FEED_ENTRIES = 2000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const FEED_STATUS = 'community-flagged';

function codedError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

function invalid(message) {
  return codedError('INVALID_FEED', '社区风险源格式无效：' + message);
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function canonicalIso(v, what) {
  if (typeof v !== 'string' || v.length > 40) throw invalid(what + ' 不是 ISO 时间');
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) throw invalid(what + ' 不是 ISO 时间');
  let iso;
  try { iso = new Date(ms).toISOString(); } catch { throw invalid(what + ' 不是 ISO 时间'); }
  if (iso !== v) throw invalid(what + ' 必须是 UTC ISO 时间');
  return ms;
}

function intInRange(v, min, max, what) {
  if (!Number.isSafeInteger(v) || v < min || v > max) throw invalid(what + ' 超出范围');
  return v;
}

/** 严格校验并把 feed 规范化为新对象；校验失败会整个拒绝（保留上一份缓存）。 */
function validateCommunityFeed(raw) {
  if (!isPlainObject(raw)) throw invalid('顶层必须是对象');
  if (raw.schemaVersion !== 1) throw invalid('不支持的 schemaVersion');
  const generatedAtMs = canonicalIso(raw.generatedAt, 'generatedAt');
  const threshold = intInRange(raw.threshold, 2, 100, 'threshold');
  const windowDays = intInRange(raw.windowDays, 1, 3650, 'windowDays');
  if (!Array.isArray(raw.entries)) throw invalid('entries 必须是数组');
  if (raw.entries.length > MAX_FEED_ENTRIES) throw invalid('entries 超过上限');
  const seen = new Set();
  const entries = raw.entries.map((e, i) => {
    const p = 'entries[' + i + ']';
    if (!isPlainObject(e)) throw invalid(p + ' 必须是对象');
    if (typeof e.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(e.fingerprint)) {
      throw invalid(p + '.fingerprint 必须是小写 64 位十六进制');
    }
    if (seen.has(e.fingerprint)) throw invalid(p + '.fingerprint 重复');
    seen.add(e.fingerprint);
    if (e.status !== FEED_STATUS) throw invalid(p + '.status 未知');
    const reportCount = intInRange(e.reportCount, threshold, 1000000, p + '.reportCount');
    const firstMs = canonicalIso(e.firstReportedAt, p + '.firstReportedAt');
    const lastMs = canonicalIso(e.lastReportedAt, p + '.lastReportedAt');
    if (firstMs > lastMs) throw invalid(p + ' 的首报时间晚于末报时间');
    if (lastMs > generatedAtMs) throw invalid(p + ' 的末报时间晚于 generatedAt');
    if (!Array.isArray(e.workshopIds) || e.workshopIds.length < 1 || e.workshopIds.length > 20) {
      throw invalid(p + '.workshopIds 数量无效');
    }
    const workshopIds = [];
    const wsSeen = new Set();
    for (const id of e.workshopIds) {
      if (typeof id !== 'string' || !/^[0-9]{1,20}$/.test(id)) throw invalid(p + '.workshopIds 含有非法 id');
      if (!wsSeen.has(id)) { wsSeen.add(id); workshopIds.push(id); }
    }
    if (!Array.isArray(e.issueNumbers) || e.issueNumbers.length < 1 || e.issueNumbers.length > 50) {
      throw invalid(p + '.issueNumbers 数量无效');
    }
    const issueNumbers = [];
    const issueSeen = new Set();
    for (const n of e.issueNumbers) {
      if (!Number.isSafeInteger(n) || n < 1 || n > 900719925474 || issueSeen.has(n)) {
        throw invalid(p + '.issueNumbers 含有非法编号');
      }
      issueSeen.add(n);
      issueNumbers.push(n);
    }
    if (issueNumbers.length > reportCount) throw invalid(p + ' 的 issueNumbers 多于 reportCount');
    return {
      fingerprint: e.fingerprint,
      status: FEED_STATUS,
      reportCount,
      firstReportedAt: e.firstReportedAt,
      lastReportedAt: e.lastReportedAt,
      workshopIds,
      issueNumbers
    };
  });
  return { schemaVersion: 1, generatedAt: raw.generatedAt, threshold, windowDays, entries };
}

function serializeCommunityFeed(feed) {
  const normalized = validateCommunityFeed(feed);
  return JSON.stringify(normalized, null, 2) + '\n';
}

/** 返回当前仍在滚动窗口内的标记（按该 feed 的 generatedAt/windowDays 计算，不信任过期缓存）。 */
function activeCommunityEntries(feed, nowMs = Date.now()) {
  if (!feed) return [];
  const cutoff = nowMs - feed.windowDays * 24 * 60 * 60 * 1000;
  return feed.entries.filter((e) => {
    const last = Date.parse(e.lastReportedAt);
    return Number.isFinite(last) && last >= cutoff && e.reportCount >= feed.threshold && e.status === FEED_STATUS;
  });
}

function readCachedFeed(file) {
  if (!file) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isPlainObject(raw) || raw.version !== 1) return null;
    if (!Number.isFinite(raw.fetchedAt) || raw.fetchedAt <= 0) return null;
    return {
      fetchedAt: raw.fetchedAt,
      etag: typeof raw.etag === 'string' ? raw.etag : null,
      feed: validateCommunityFeed(raw.feed)
    };
  } catch {
    return null;
  }
}

function writeCachedFeed(file, fetchedAt, feed, etag) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, fetchedAt, etag: etag || null, feed }), 'utf8');
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

async function readResponseTextLimited(response, maxBytes = MAX_FEED_BYTES) {
  const headers = response && response.headers;
  if (headers && typeof headers.get === 'function') {
    const n = Number(headers.get('content-length'));
    if (Number.isFinite(n) && n > maxBytes) throw codedError('FEED_TOO_LARGE', '社区风险源超过大小上限');
  }
  let buf;
  if (response && response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        total += chunk.length;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch {}
          throw codedError('FEED_TOO_LARGE', '社区风险源超过大小上限');
        }
        chunks.push(chunk);
      }
    } finally {
      try { reader.releaseLock(); } catch {}
    }
    buf = Buffer.concat(chunks, total);
  } else if (response && typeof response.arrayBuffer === 'function') {
    buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) throw codedError('FEED_TOO_LARGE', '社区风险源超过大小上限');
  } else {
    const text = String(response && typeof response.text === 'function' ? await response.text() : '');
    buf = Buffer.from(text, 'utf8');
    if (buf.length > maxBytes) throw codedError('FEED_TOO_LARGE', '社区风险源超过大小上限');
  }
  return buf.toString('utf8');
}

async function fetchCommunityFeedFromUrl(url = FEED_URL, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw codedError('FEED_FETCH_UNAVAILABLE', '当前环境无法请求社区风险源');
  const timeoutMs = Math.max(1, Number(options.timeoutMs) || FETCH_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (timer && typeof timer.unref === 'function') timer.unref();
  try {
    let response;
    try {
      response = await fetchImpl(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { Accept: 'application/json', 'User-Agent': 'barotrauma-mod-manager-community-risk' }
      });
    } catch (e) {
      if (controller.signal.aborted) throw codedError('FEED_TIMEOUT', '社区风险源请求超时');
      throw codedError('FEED_NETWORK', '无法连接社区风险源：' + (e && e.message ? e.message : String(e)));
    }
    if (!response || !response.ok) {
      throw codedError('FEED_HTTP', '社区风险源返回 HTTP ' + (response ? response.status : '无响应'));
    }
    let text;
    try {
      text = await readResponseTextLimited(response, options.maxBytes || MAX_FEED_BYTES);
    } catch (e) {
      if (e && e.code) throw e;
      if (controller.signal.aborted) throw codedError('FEED_TIMEOUT', '社区风险源请求超时');
      throw codedError('FEED_NETWORK', '读取社区风险源失败：' + (e && e.message ? e.message : String(e)));
    }
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw invalid('不是合法 JSON'); }
    return { feed: validateCommunityFeed(parsed), etag: response.headers && typeof response.headers.get === 'function' ? response.headers.get('etag') : null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 返回给渲染层的状态：
 * { available, source:'network'|'cache'|'none', cached, stale, feed, fetchedAt, checkedAt, error, cacheError }
 */
async function getCommunityRiskFeed(options = {}) {
  const now = typeof options.now === 'function' ? options.now() : Date.now();
  const cacheFile = typeof options.cacheFile === 'string' ? options.cacheFile : '';
  const force = options.force === true;
  const ttlMs = options.ttlMs != null ? Math.max(0, Number(options.ttlMs) || 0) : CACHE_TTL_MS;
  const cached = cacheFile ? readCachedFeed(cacheFile) : null;
  if (cached && !force && now - cached.fetchedAt >= 0 && now - cached.fetchedAt < ttlMs) {
    return { available: true, source: 'cache', cached: true, stale: false, feed: cached.feed, fetchedAt: cached.fetchedAt, checkedAt: now, error: null, cacheError: null };
  }
  try {
    const got = await fetchCommunityFeedFromUrl(options.url || FEED_URL, options);
    let cacheError = null;
    if (cacheFile) {
      try { writeCachedFeed(cacheFile, now, got.feed, got.etag); }
      catch (e) { cacheError = '无法保存社区风险源缓存：' + (e && e.message ? e.message : String(e)); }
    }
    return { available: true, source: 'network', cached: false, stale: false, feed: got.feed, fetchedAt: now, checkedAt: now, error: null, cacheError };
  } catch (e) {
    const message = e && e.message ? e.message : String(e);
    if (cached) {
      return { available: true, source: 'cache', cached: true, stale: true, feed: cached.feed, fetchedAt: cached.fetchedAt, checkedAt: now, error: message, cacheError: null };
    }
    return { available: false, source: 'none', cached: false, stale: false, feed: null, fetchedAt: null, checkedAt: now, error: message, cacheError: null };
  }
}

module.exports = {
  FEED_URL,
  REPORT_URL,
  MAX_FEED_BYTES,
  MAX_FEED_ENTRIES,
  CACHE_TTL_MS,
  FETCH_TIMEOUT_MS,
  FEED_STATUS,
  validateCommunityFeed,
  serializeCommunityFeed,
  activeCommunityEntries,
  readCachedFeed,
  readResponseTextLimited,
  fetchCommunityFeedFromUrl,
  getCommunityRiskFeed
};
