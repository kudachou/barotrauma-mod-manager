import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type {
  SecurityComments,
  SecurityCommentResult,
  SecurityReport,
  SecurityScope,
  SecurityScanMod,
  SecurityCommunityEntry,
  SecurityCommunityFeed,
  SecurityCommunityState,
  SecuritySeverity,
  SecurityWhitelistEntry
} from '../types';
import { getLang, t, type TKey } from '../i18n';
import { IconAlert, IconChevron, IconShield } from './Icons';

/** 规则 id → 标题 key。security.js 新增规则时，这里和 i18n/security.ts 要一起补；
 *  没补也会显示「未分类的规则命中 · 原始 id」，不会崩。 */
const RULE_KEYS: Record<string, TKey> = {
  'lua.os.execute': 'security.rule.lua.os.execute',
  'lua.io.popen': 'security.rule.lua.io.popen',
  'lua.package.loadlib': 'security.rule.lua.package.loadlib',
  'lua.loadstring': 'security.rule.lua.loadstring',
  'lua.dofile': 'security.rule.lua.dofile',
  'lua.io.write': 'security.rule.lua.io.write',
  'lua.os.modify': 'security.rule.lua.os.modify',
  'luacs.process': 'security.rule.luacs.process',
  'luacs.assembly': 'security.rule.luacs.assembly',
  'luacs.network': 'security.rule.luacs.network',
  'luacs.registry': 'security.rule.luacs.registry',
  'luacs.filesystem': 'security.rule.luacs.filesystem',
  'dotnet.process': 'security.rule.dotnet.process',
  'dotnet.assembly': 'security.rule.dotnet.assembly',
  'dotnet.network': 'security.rule.dotnet.network',
  'dotnet.registry': 'security.rule.dotnet.registry',
  'dotnet.file-write': 'security.rule.dotnet.file-write',
  'dotnet.pinvoke': 'security.rule.dotnet.pinvoke',
  'script.encoded-command': 'security.rule.script.encoded-command',
  'script.invoke-expression': 'security.rule.script.invoke-expression',
  'script.certutil': 'security.rule.script.certutil',
  'ioc.webhook-discord': 'security.rule.ioc.webhook-discord',
  'ioc.telegram-bot': 'security.rule.ioc.telegram-bot',
  'ioc.steam-credentials': 'security.rule.ioc.steam-credentials',
  'ioc.raw-ip-url': 'security.rule.ioc.raw-ip-url',
  'config.path-outside': 'security.rule.config.path-outside',
  'obfuscation.base64': 'security.rule.obfuscation.base64',
  'file.executable': 'security.rule.file.executable',
  'file.masquerade': 'security.rule.file.masquerade',
  'plugin.assembly': 'security.rule.plugin.assembly'
};

const SEV_KEYS: Record<SecuritySeverity, TKey> = {
  high: 'security.severity.high',
  medium: 'security.severity.medium',
  info: 'security.severity.info'
};

const SEV_ORDER: SecuritySeverity[] = ['high', 'medium', 'info'];
const FILTERABLE_SEVERITIES: SecuritySeverity[] = ['high', 'medium'];
/** 「未开评论区」是独立的页面结构提醒类别，不是静态扫描严重度。 */
const NO_COMMENTS_FILTER = 'no-comments' as const;
type SecurityAttentionFilter = SecuritySeverity | typeof NO_COMMENTS_FILTER;
const FILTER_LABEL_ORDER: SecurityAttentionFilter[] = ['high', 'medium', NO_COMMENTS_FILTER];
/** 每个 mod 默认最多展示的需复核命中；高关注 / 提示不受折叠影响。 */
const REVIEW_PREVIEW = 4;
const COMMUNITY_REPO_URL = 'https://github.com/kudachou/barotrauma-mod-manager';
const COMMUNITY_REPORT_URL = COMMUNITY_REPO_URL + '/issues/new?template=community-risk-report.yml';
const COMMUNITY_ISSUE_URL = COMMUNITY_REPO_URL + '/issues/';

type FingerprintView = {
  state: 'busy' | 'ok' | 'error';
  fingerprint?: string;
  error?: string;
};

const SUMMARY_KEYS: Record<SecuritySeverity, TKey> = {
  high: 'security.summary.high',
  medium: 'security.summary.medium',
  info: 'security.summary.info'
};

const SOURCE_KEYS: Record<SecurityScanMod['source'], TKey> = {
  workshop: 'security.source.workshop',
  local: 'security.source.local',
  dlc: 'security.source.dlc',
  unknown: 'security.source.unknown'
};

const COMMENT_STATE_KEYS: Record<SecurityCommentResult['state'], TKey> = {
  open: 'security.comments.state.open',
  closed: 'security.comments.state.closed',
  unknown: 'security.comments.state.unknown'
};

const COMMENT_HINT_KEYS: Record<SecurityCommentResult['state'], TKey> = {
  open: 'security.comments.hint.open',
  closed: 'security.comments.hint.closed',
  unknown: 'security.comments.hint.unknown'
};

type Tone = 'high' | 'medium' | 'info' | 'clear' | 'muted';

function toneOf(m: SecurityScanMod): { cls: Tone; key: TKey } {
  if (m.state === 'missing') return { cls: 'muted', key: 'security.state.missing' };
  if (m.state === 'failed') return { cls: 'muted', key: 'security.state.failed' };
  if (m.counts.high > 0) return { cls: 'high', key: 'security.state.high' };
  if (m.counts.medium > 0) return { cls: 'medium', key: 'security.state.medium' };
  if (m.counts.info > 0) return { cls: 'info', key: 'security.state.info' };
  return { cls: 'clear', key: 'security.state.clear' };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function fmtTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { hour12: false });
}

/** 只有真正扫描过、且 key 稳定可持久化的本地 / 工坊 mod 才允许标记为安全。 */
function canWhitelistMod(m: SecurityScanMod): boolean {
  return m.state === 'scanned' && (m.source === 'workshop' || m.source === 'local');
}

/** 客户端也按滚动窗口过滤：即使 GitHub 定时任务长期没跑，过期报告也不会继续显示。 */
function activeCommunityEntries(feed: SecurityCommunityFeed | null, now = Date.now()): SecurityCommunityEntry[] {
  if (!feed) return [];
  const cutoff = now - feed.windowDays * 24 * 60 * 60 * 1000;
  return feed.entries.filter((e) => {
    const last = Date.parse(e.lastReportedAt);
    return Number.isFinite(last) && last >= cutoff && e.reportCount >= feed.threshold;
  });
}

/** 只读核对指纹、复制到剪贴板；真正的举报必须在浏览器里的 GitHub Issue 表单手动完成。 */
function ReportHelp({
  m,
  fingerprint,
  onRequestFingerprint
}: {
  m: SecurityScanMod;
  fingerprint: FingerprintView | undefined;
  onRequestFingerprint: () => Promise<string>;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  async function copyFingerprint() {
    setCopied(false);
    setCopyError(null);
    try {
      const value = fingerprint?.fingerprint || (await onRequestFingerprint());
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch (e) {
      setCopyError(errorText(e));
    }
  }
  return (
    <details className="security-report-help">
      <summary>{t('security.community.report.title')}</summary>
      <div className="security-report-help-body">
        <p className="security-report-help-desc">{t('security.community.report.desc')}</p>
        <div className="security-report-id">
          {t('security.community.report.workshopId')}
          <code>{m.id}</code>
        </div>
        {fingerprint?.fingerprint && (
          <div className="security-report-fingerprint">
            {t('security.community.report.fingerprint')}
            <code>{fingerprint.fingerprint}</code>
          </div>
        )}
        <div className="security-report-actions">
          <button
            type="button"
            className="btn sm security-report-copy"
            onClick={() => void copyFingerprint()}
            disabled={fingerprint?.state === 'busy'}
          >
            {fingerprint?.state === 'busy'
              ? t('security.community.report.fingerprinting')
              : t('security.community.report.copy')}
          </button>
          <button
            type="button"
            className="btn sm security-report-open"
            onClick={() => void api.openExternal(COMMUNITY_REPORT_URL)}
          >
            {t('security.community.report.open')}
          </button>
        </div>
        {copied && (
          <div className="security-report-hint" role="status">
            {t('security.community.report.copied')}
          </div>
        )}
        {copyError && (
          <div className="security-report-error" role="alert">
            {t('security.community.report.copyError', { error: copyError })}
          </div>
        )}
        {!copyError && fingerprint?.state === 'error' && (
          <div className="security-report-error">
            {t('security.community.report.fingerprintError', { error: fingerprint.error || '' })}
          </div>
        )}
      </div>
    </details>
  );
}

interface ModCardProps {
  m: SecurityScanMod;
  comment: SecurityCommentResult | undefined;
  /** 高关注 / 需复核筛选；空数组 = 显示全部严重度。 */
  activeSeverities: SecuritySeverity[];
  reviewExpanded: boolean;
  onToggleReview: () => void;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  onWhitelist: () => void;
  whitelistBusy: boolean;
  communityEntry: SecurityCommunityEntry | null;
  fingerprint: FingerprintView | undefined;
  onRequestFingerprint: () => Promise<string>;
}

function ModCard({
  m,
  comment,
  activeSeverities,
  reviewExpanded,
  onToggleReview,
  selectionMode,
  selected,
  onToggleSelect,
  onWhitelist,
  whitelistBusy,
  communityEntry,
  fingerprint,
  onRequestFingerprint
}: ModCardProps) {
  const tone = toneOf(m);
  const scanned = m.state === 'scanned';
  const commentApplicable = m.source === 'workshop' && scanned;
  const commentsClosed = commentApplicable && comment?.state === 'closed';
  const selectable = canWhitelistMod(m);

  // 先把严重度筛选应用到命中列表，再对需复核做每 mod 的 4 条预览。
  // security.js 已将命中按 高关注 → 需复核 → 提示 排序；这里仍显式判断严重度，不依赖位置。
  let mediumSeen = 0;
  const visibleFindings = m.findings.filter((f) => {
    if (activeSeverities.length > 0 && !activeSeverities.includes(f.severity)) return false;
    if (f.severity === 'medium') {
      mediumSeen++;
      if (!reviewExpanded && mediumSeen > REVIEW_PREVIEW) return false;
    }
    return true;
  });
  const mediumTotal = m.findings.filter((f) => f.severity === 'medium').length;
  const mediumVisible =
    activeSeverities.length === 0 || activeSeverities.includes('medium');
  const canFold = mediumVisible && mediumTotal > REVIEW_PREVIEW;
  const hiddenReview = mediumTotal - REVIEW_PREVIEW;

  return (
    <article
      className={
        'security-mod tone-' +
        tone.cls +
        (selected && selectionMode ? ' is-selected' : '') +
        (communityEntry ? ' has-community-risk' : '') +
        (commentsClosed ? ' has-no-comments-category' : '')
      }
      data-mod-key={m.key}
    >
      <div className="security-mod-head">
        <div className="security-mod-main">
          {selectionMode && selectable && (
            <label
              className="security-select-box"
              title={t('security.whitelist.selectOne', { name: m.name })}
            >
              <input
                type="checkbox"
                checked={selected}
                onChange={onToggleSelect}
                disabled={whitelistBusy}
                aria-label={t('security.whitelist.selectOne', { name: m.name })}
              />
            </label>
          )}
          <div className="security-mod-title">
            <div className="security-mod-name">{m.name}</div>
            <div className="security-mod-meta">
              <span className={'badge src-' + m.source}>{t(SOURCE_KEYS[m.source])}</span>
              {commentsClosed && (
                <span className="badge comment-category">
                  {t('security.comments.category.label')}
                </span>
              )}
              {m.modVersion && <span className="badge ver">v{m.modVersion}</span>}
              {m.folder && m.folder !== m.name && (
                <span className="security-mod-folder">{m.folder}</span>
              )}
              {scanned &&
                SEV_ORDER.filter((s) => m.counts[s] > 0).map((s) => (
                  <span key={s} className={'badge sev-' + s}>
                    {t(SEV_KEYS[s])} {m.counts[s]}
                  </span>
                ))}
            </div>
          </div>
        </div>
        <div className="security-mod-side">
          <span className={'badge security-state state-' + tone.cls}>{t(tone.key)}</span>
          {selectable && !selectionMode && (
            <button
              type="button"
              className="btn sm security-whitelist-add"
              onClick={onWhitelist}
              disabled={whitelistBusy}
              aria-label={t('security.whitelist.addOne', { name: m.name })}
            >
              <IconShield size={13} />
              {t('security.whitelist.add')}
            </button>
          )}
        </div>
      </div>

      {communityEntry && (
        <div className="security-community-hit" role="note">
          <div className="security-community-hit-head">
            <span className="badge security-community-hit-badge">
              <IconAlert size={13} />
              {t('security.community.hit.badge')}
            </span>
            <span className="security-community-hit-count">
              {t('security.community.hit.count', { count: communityEntry.reportCount })}
            </span>
          </div>
          <div className="security-community-hit-meta">
            {t('security.community.hit.lastReported', {
              time: fmtTime(Date.parse(communityEntry.lastReportedAt))
            })}
          </div>
          <div className="security-community-hit-evidence">
            <span>{t('security.community.hit.evidence')}</span>
            {communityEntry.issueNumbers.map((n) => (
              <button
                key={n}
                type="button"
                className="security-community-issue"
                aria-label={t('security.community.hit.openIssue', { number: n })}
                onClick={() => void api.openExternal(COMMUNITY_ISSUE_URL + n)}
              >
                #{n}
              </button>
            ))}
          </div>
          <div className="security-community-hit-hint">{t('security.community.hit.hint')}</div>
        </div>
      )}

      {!scanned ? (
        <div className="security-mod-error">{m.error || t(tone.key)}</div>
      ) : (
        <>
          <div className="security-mod-stats">
            {t('security.stats.summary', {
              files: m.stats.scannedFiles,
              lua: m.stats.luaFiles,
              cs: m.stats.csFiles,
              binary: m.stats.binaryFiles
            })}
          </div>
          {(m.stats.truncated || m.stats.unreadableFiles > 0) && (
            <div className="security-mod-warnings">
              {m.stats.truncated && (
                <span className="security-warning">{t('security.stats.truncated')}</span>
              )}
              {m.stats.unreadableFiles > 0 && (
                <span className="security-warning">
                  {t('security.stats.unreadable', { n: m.stats.unreadableFiles })}
                </span>
              )}
            </div>
          )}

          {m.findings.length === 0 ? (
            <div className="security-mod-clear">
              <div>{t('security.findings.none')}</div>
              <div className="security-mod-clear-hint">{t('security.findings.noneHint')}</div>
            </div>
          ) : (
            <>
              {visibleFindings.length > 0 && (
                <ul className="security-findings">
                  {visibleFindings.map((f) => {
                    const ruleKey = RULE_KEYS[f.rule];
                    const originalIndex = m.findings.indexOf(f);
                    return (
                      <li
                        key={
                          f.rule +
                          ':' +
                          f.file +
                          ':' +
                          (f.line === null ? '' : f.line) +
                          ':' +
                          originalIndex
                        }
                        className={'security-finding sev-' + f.severity}
                      >
                        <div className="security-finding-head">
                          <span className={'badge sev-' + f.severity}>
                            {t(SEV_KEYS[f.severity])}
                          </span>
                          <span className="security-finding-rule">
                            {ruleKey
                              ? t(ruleKey)
                              : t('security.rule.unknown') + ' · ' + f.rule}
                          </span>
                          {f.count > 1 && (
                            <span className="security-finding-count">
                              {t('security.findings.occurrences', { n: f.count })}
                            </span>
                          )}
                        </div>
                        <div className="security-finding-loc">
                          <code>{f.file + (f.line === null ? '' : ':' + f.line)}</code>
                        </div>
                        {f.excerpt && (
                          <pre className="security-finding-excerpt">{f.excerpt}</pre>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {canFold && (
                <div className="security-findings-more">
                  <button
                    type="button"
                    className="security-fold-toggle"
                    aria-expanded={reviewExpanded}
                    onClick={onToggleReview}
                  >
                    <IconChevron size={14} />
                    {reviewExpanded
                      ? t('security.findings.collapseReview')
                      : t('security.findings.expandReview', { count: hiddenReview })}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {commentApplicable && comment && (
        <div
          className={'security-comment comment-' + comment.state}
          title={comment.error || comment.reason || undefined}
        >
          <div className="security-comment-head">
            <span className={'badge comment-' + comment.state}>
              {t(COMMENT_STATE_KEYS[comment.state])}
            </span>
            {comment.cached && (
              <span className="security-comment-cached">{t('security.comments.cached')}</span>
            )}
          </div>
          <div className="security-comment-hint">{t(COMMENT_HINT_KEYS[comment.state])}</div>
          {comment.error && <div className="security-comment-hint">{comment.error}</div>}
        </div>
      )}
      {m.source === 'workshop' && scanned && (
        <ReportHelp
          m={m}
          fingerprint={fingerprint}
          onRequestFingerprint={onRequestFingerprint}
        />
      )}
    </article>
  );
}

function WhitelistPanel({
  items,
  busy,
  onRemove
}: {
  items: SecurityWhitelistEntry[];
  busy: boolean;
  onRemove: (key: string) => void;
}) {
  return (
    <details className="security-whitelist-panel">
      <summary className="security-whitelist-summary">
        <IconChevron size={14} className="security-whitelist-chevron" />
        <span className="security-whitelist-summary-main">
          <IconShield size={15} />
          {t('security.whitelist.title')}
          <span className="security-whitelist-count">{items.length}</span>
        </span>
        <span className="security-whitelist-summary-hint">
          {t('security.whitelist.manageHint')}
        </span>
      </summary>
      <div className="security-whitelist-body">
        <p className="security-whitelist-desc">{t('security.whitelist.desc')}</p>
        <ul className="security-whitelist-items">
          {items.map((entry) => (
            <li className="security-whitelist-item" key={entry.key}>
              <span className="security-whitelist-name">{entry.name}</span>
              <code className="security-whitelist-key">{entry.key}</code>
              <button
                type="button"
                className="btn sm security-whitelist-remove"
                onClick={() => onRemove(entry.key)}
                disabled={busy}
                aria-label={t('security.whitelist.removeOne', { name: entry.name })}
              >
                {t('security.whitelist.remove')}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function CommunityPanel({
  state,
  loading,
  error,
  activeCount,
  matchedCount,
  hasReport,
  onRefresh
}: {
  state: SecurityCommunityState | null;
  loading: boolean;
  error: string | null;
  activeCount: number;
  matchedCount: number;
  hasReport: boolean;
  onRefresh: () => void;
}) {
  const feed = state && state.available ? state.feed : null;
  const status = loading && !state
    ? 'loading'
    : feed
      ? state!.stale ? 'stale' : state!.source === 'cache' ? 'cache' : 'network'
      : 'unavailable';
  const detail = error || (state && state.error) || null;
  return (
    <section className="security-community-panel" data-state={status} aria-busy={loading}>
      <div className="security-community-head">
        <div className="security-community-title">
          <IconShield size={15} />
          <span>{t('security.community.title')}</span>
          <span className="badge security-community-badge">{t('security.community.badge')}</span>
        </div>
        <div className="security-community-actions">
          <button
            type="button"
            className="btn sm security-community-refresh"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? t('security.community.refreshing') : t('security.community.refresh')}
          </button>
          <button
            type="button"
            className="btn sm security-community-report-link"
            onClick={() => void api.openExternal(COMMUNITY_REPORT_URL)}
          >
            {t('security.community.openForm')}
          </button>
        </div>
      </div>
      <p className="security-community-desc">{t('security.community.desc')}</p>
      {status === 'loading' && (
        <div className="security-community-status">{t('security.community.loading')}</div>
      )}
      {status === 'unavailable' && (
        <div className="security-community-status">{t('security.community.unavailable')}</div>
      )}
      {feed && state && (status === 'network' || status === 'cache' || status === 'stale') && (
        <>
          <div className={'security-community-status state-' + status}>
            {status === 'network'
              ? t('security.community.status.network', { time: fmtTime(Date.parse(feed.generatedAt)) })
              : status === 'stale'
                ? t('security.community.status.stale', { time: fmtTime(state.fetchedAt || 0) })
                : t('security.community.status.cache', { time: fmtTime(state.fetchedAt || 0) })}
          </div>
          <div className="security-community-policy">
            {t('security.community.policy', {
              threshold: feed.threshold,
              days: feed.windowDays,
              count: activeCount
            })}
          </div>
          {hasReport && (
            <div className="security-community-matched">
              {matchedCount > 0
                ? t('security.community.matched', { count: matchedCount })
                : t('security.community.noMatch')}
            </div>
          )}
        </>
      )}
      {!hasReport && feed && status !== 'loading' && (
        <div className="security-community-scan-hint">{t('security.community.scanHint')}</div>
      )}
      {detail && (
        <div className="security-community-error" role="status">
          {t('security.community.error', { error: detail })}
        </div>
      )}
      {state && state.cacheError && (
        <div className="security-community-error" role="status">
          {t('security.community.cacheError', { error: state.cacheError })}
        </div>
      )}
    </section>
  );
}

export default function SecurityView() {
  const [scope, setScope] = useState<SecurityScope>('enabled');
  const [report, setReport] = useState<SecurityReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [comments, setComments] = useState<SecurityComments | null>(null);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [whitelist, setWhitelist] = useState<SecurityWhitelistEntry[] | null>(null);
  const [whitelistError, setWhitelistError] = useState<string | null>(null);
  const [whitelistBusy, setWhitelistBusy] = useState(false);
  const [selectingWhitelist, setSelectingWhitelist] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [attentionFilter, setAttentionFilter] = useState<SecurityAttentionFilter[]>([]);
  const [expandedReview, setExpandedReview] = useState<string[]>([]);
  const [community, setCommunity] = useState<SecurityCommunityState | null>(null);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [fingerprints, setFingerprints] = useState<Record<string, FingerprintView>>({});
  const communityReqRef = useRef(0);
  const fingerprintEpochRef = useRef(0);
  const fingerprintCacheRef = useRef(new Map<string, string>());
  const fingerprintPendingRef = useRef(new Map<string, Promise<string>>());
  /** 每次手动检测的序号：旧的异步结果回来时若序号已变，不再写进状态 */
  const seqRef = useRef(0);
  const runningRef = useRef(false);

  // 白名单来自 userData；页面打开时读一次，之后的增删都以主进程返回的名单为准。
  useEffect(() => {
    let cancelled = false;
    api
      .getSecurityWhitelist()
      .then((items) => {
        if (cancelled) return;
        setWhitelist(Array.isArray(items) ? items : []);
      })
      .catch((e) => {
        if (cancelled) return;
        setWhitelist([]);
        setWhitelistError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 社区风险源只读、可离线降级；打开安全页或点检测会尝试获取最新 feed，失败仍显示上次缓存。
  useEffect(() => {
    void loadCommunity(false);
    return () => { communityReqRef.current++; };
  }, []);

  // 只有工坊 ID 出现在 feed 里的已扫描 mod 才需要核对内容指纹，避免对每个大 mod 都读盘。
  useEffect(() => {
    if (!report || !report.available || !community || !community.available || !community.feed) return;
    const entries = activeCommunityEntries(community.feed);
    const ids = new Set<string>();
    for (const e of entries) for (const id of e.workshopIds) ids.add(id);
    if (ids.size === 0) return;
    for (const m of report.mods) {
      if (m.source === 'workshop' && m.state === 'scanned' && ids.has(m.id)) {
        void requestFingerprint(m).catch(() => {});
      }
    }
  }, [report, community]);

  async function loadCommunity(force: boolean) {
    const req = ++communityReqRef.current;
    setCommunityLoading(true);
    setCommunityError(null);
    try {
      const next = await api.getSecurityCommunityFeed(force);
      if (req !== communityReqRef.current) return;
      setCommunity(next || null);
    } catch (e) {
      if (req !== communityReqRef.current) return;
      setCommunityError(errorText(e));
    } finally {
      if (req === communityReqRef.current) setCommunityLoading(false);
    }
  }

  function clearFingerprints() {
    fingerprintEpochRef.current++;
    fingerprintCacheRef.current.clear();
    fingerprintPendingRef.current.clear();
    setFingerprints({});
  }

  function requestFingerprint(m: SecurityScanMod): Promise<string> {
    const cached = fingerprintCacheRef.current.get(m.key);
    if (cached) return Promise.resolve(cached);
    const pending = fingerprintPendingRef.current.get(m.key);
    if (pending) return pending;
    const epoch = fingerprintEpochRef.current;
    setFingerprints((prev) => ({ ...prev, [m.key]: { state: 'busy' } }));
    const p = api.securityModFingerprint(m.path)
      .then((res: { fingerprint?: string }) => {
        const fp = res && typeof res.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(res.fingerprint)
          ? res.fingerprint
          : null;
        if (!fp) throw new Error(t('security.community.report.invalidFingerprint'));
        if (epoch === fingerprintEpochRef.current) {
          fingerprintCacheRef.current.set(m.key, fp);
          setFingerprints((prev) => ({ ...prev, [m.key]: { state: 'ok', fingerprint: fp } }));
        }
        return fp;
      })
      .catch((e: unknown) => {
        if (epoch === fingerprintEpochRef.current) {
          setFingerprints((prev) => ({
            ...prev,
            [m.key]: { state: 'error', error: errorText(e) }
          }));
        }
        throw e;
      });
    fingerprintPendingRef.current.set(m.key, p);
    void p.then(
      () => { if (fingerprintPendingRef.current.get(m.key) === p) fingerprintPendingRef.current.delete(m.key); },
      () => { if (fingerprintPendingRef.current.get(m.key) === p) fingerprintPendingRef.current.delete(m.key); }
    );
    return p;
  }

  function resetResultInteractions() {
    setSelectingWhitelist(false);
    setSelectedKeys([]);
    setAttentionFilter([]);
    setExpandedReview([]);
  }

  function changeScope(next: SecurityScope) {
    if (scanning || next === scope) return;
    // 旧范围的报告 / 评论区结果不能带到新范围；还未返回的评论区请求也一并作废。
    seqRef.current++;
    setScope(next);
    setReport(null);
    setScanError(null);
    setComments(null);
    setCommentsError(null);
    setCommentsLoading(false);
    resetResultInteractions();
    clearFingerprints();
  }

  async function runScan(forScope: SecurityScope) {
    if (runningRef.current) return;
    runningRef.current = true;
    const seq = ++seqRef.current;
    setScanning(true);
    setScanError(null);
    setComments(null);
    setCommentsError(null);
    setCommentsLoading(false);
    resetResultInteractions();
    void loadCommunity(false);

    try {
      const rep = await api.securityScan(forScope);
      if (seq !== seqRef.current) return;
      clearFingerprints();
      setReport(rep);
      setScanning(false);
      runningRef.current = false;

      // 未启用范围只做离线静态扫描，不批量请求工坊评论区。
      // 白名单只影响展示与统计；报告和评论区检查仍按原始扫描结果生成。
      if (forScope !== 'enabled') return;
      const ids = rep.mods
        .filter((m) => m.source === 'workshop' && m.state === 'scanned')
        .map((m) => m.id);
      if (ids.length === 0) return;

      setCommentsLoading(true);
      try {
        const c = await api.checkSecurityComments(ids);
        if (seq !== seqRef.current) return;
        setComments(c);
      } catch (e) {
        if (seq !== seqRef.current) return;
        setCommentsError(errorText(e));
      } finally {
        if (seq === seqRef.current) setCommentsLoading(false);
      }
    } catch (e) {
      if (seq !== seqRef.current) return;
      setScanError(errorText(e));
      setScanning(false);
      runningRef.current = false;
    }
  }

  async function addWhitelist(mods: SecurityScanMod[]) {
    if (mods.length === 0 || whitelistBusy) return;
    setWhitelistBusy(true);
    setWhitelistError(null);
    try {
      const updated = await api.addSecurityWhitelist(
        mods.map((m) => ({ key: m.key, name: m.name }))
      );
      setWhitelist(Array.isArray(updated) ? updated : []);
      setSelectedKeys([]);
      setSelectingWhitelist(false);
      setExpandedReview((prev) => prev.filter((key) => !mods.some((m) => m.key === key)));
    } catch (e) {
      setWhitelistError(errorText(e));
    } finally {
      setWhitelistBusy(false);
    }
  }

  async function removeWhitelist(key: string) {
    if (whitelistBusy) return;
    setWhitelistBusy(true);
    setWhitelistError(null);
    try {
      const updated = await api.removeSecurityWhitelist([key]);
      setWhitelist(Array.isArray(updated) ? updated : []);
    } catch (e) {
      setWhitelistError(errorText(e));
    } finally {
      setWhitelistBusy(false);
    }
  }

  function toggleAttentionFilter(s: SecurityAttentionFilter) {
    setAttentionFilter((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
    setSelectedKeys([]);
    setExpandedReview([]);
  }

  function clearAttentionFilters() {
    setAttentionFilter([]);
    setSelectedKeys([]);
    setExpandedReview([]);
  }

  function toggleReview(key: string) {
    setExpandedReview((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
    );
  }

  function toggleSelect(key: string) {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
    );
  }

  const whitelistItems = whitelist || [];
  const whitelistKeys = new Set(whitelistItems.map((e) => e.key));
  // 报告保留原始命中；界面只统计和展示未在用户白名单里的 mod。移出白名单会立即重新出现。
  const activeMods = report ? report.mods.filter((m) => !whitelistKeys.has(m.key)) : [];
  const reportScope: SecurityScope = report?.scope === 'disabled' ? 'disabled' : 'enabled';
  const commentsEnabled = reportScope === 'enabled';
  const commentById = new Map<string, SecurityCommentResult>();
  if (comments) for (const r of comments.results) commentById.set(r.id, r);
  // 只有已启用的已扫描工坊 mod 才有评论区检查结果；其余来源、未启用范围、
  // open / unknown / 检测失败都不归入「未开评论区」。它是单独类别，不改原始严重度计数。
  const isClosedCommentMod = (m: SecurityScanMod): boolean =>
    commentsEnabled &&
    m.source === 'workshop' &&
    m.state === 'scanned' &&
    commentById.get(m.id)?.state === 'closed';
  const closedCommentCount = activeMods.filter(isClosedCommentMod).length;
  const activeSeverities = attentionFilter.filter(
    (s): s is SecuritySeverity => s !== NO_COMMENTS_FILTER
  );
  const visibleCounts: Record<SecuritySeverity, number> = { high: 0, medium: 0, info: 0 };
  let visibleFileCount = 0;
  for (const m of activeMods) {
    visibleFileCount += m.stats.scannedFiles;
    for (const s of SEV_ORDER) visibleCounts[s] += m.counts[s] || 0;
  }
  // 类别之间是并集：例如「高关注 + 未开评论区」会同时列出两类 mod。
  // 若同时选了严重度，卡片内仍只显示命中所选严重度的静态 finding。
  const filteredMods = activeMods.filter((m) =>
    attentionFilter.length === 0 ||
    attentionFilter.some((s) =>
      s === NO_COMMENTS_FILTER ? isClosedCommentMod(m) : (m.counts[s] || 0) > 0
    )
  );
  let filteredFindingCount = 0;
  for (const m of filteredMods) {
    for (const f of m.findings) {
      if (activeSeverities.length === 0 || activeSeverities.includes(f.severity)) {
        filteredFindingCount++;
      }
    }
  }
  const hasWorkshop = activeMods.some((m) => m.source === 'workshop' && m.state === 'scanned');
  const filteredSelectable = filteredMods.filter(canWhitelistMod);
  const allFilteredSelected =
    filteredSelectable.length > 0 &&
    filteredSelectable.every((m) => selectedKeys.includes(m.key));
  const selectedMods = activeMods.filter((m) => selectedKeys.includes(m.key) && canWhitelistMod(m));
  const communityEntries = community && community.available ? activeCommunityEntries(community.feed) : [];
  const communityEntryByFingerprint = new Map(communityEntries.map((e) => [e.fingerprint, e]));
  const communityByMod = new Map<string, SecurityCommunityEntry>();
  for (const m of activeMods) {
    const fp = fingerprints[m.key];
    if (m.source === 'workshop' && m.state === 'scanned' && fp?.state === 'ok' && fp.fingerprint) {
      const entry = communityEntryByFingerprint.get(fp.fingerprint);
      if (entry) communityByMod.set(m.key, entry);
    }
  }
  const filterLevels = FILTER_LABEL_ORDER.filter((s) => attentionFilter.includes(s))
    .map((s) => t(s === NO_COMMENTS_FILTER ? 'security.comments.category.label' : SEV_KEYS[s]))
    .join(' + ');
  const noCommentsFilterActive = attentionFilter.includes(NO_COMMENTS_FILTER);
  const commentsCategoryState = comments ? 'ready' : commentsError ? 'error' : 'checking';
  const commentsCategoryMessage = comments
    ? t(closedCommentCount > 0 ? 'security.comments.category.desc' : 'security.comments.category.zero')
    : commentsError
      ? t('security.comments.category.error')
      : t('security.comments.category.loading');

  return (
    <div className="security" aria-busy={scanning}>
      <section className="security-disclaimer">
        <div className="security-disclaimer-icon">
          <IconShield size={22} />
        </div>
        <div>
          <div className="security-disclaimer-title">{t('security.disclaimerTitle')}</div>
          <div className="security-disclaimer-body">{t('security.disclaimerBody')}</div>
        </div>
      </section>

      <section className="security-bar">
        <div className="security-scope">
          <span className="security-scope-label" id="security-scope-label">
            {t('security.scope.label')}
          </span>
          <div className="seg security-scope-seg" role="radiogroup" aria-labelledby="security-scope-label">
            {(['enabled', 'disabled'] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={scope === s}
                className={scope === s ? 'active' : ''}
                disabled={scanning}
                onClick={() => changeScope(s)}
              >
                {t(s === 'enabled' ? 'security.scope.enabled' : 'security.scope.disabled')}
              </button>
            ))}
          </div>
        </div>
        <button
          className="btn primary"
          onClick={() => void runScan(scope)}
          disabled={scanning}
          aria-busy={scanning}
        >
          <IconShield size={15} />
          {scanning
            ? t('security.scanning')
            : report
              ? t('security.rescanBtn')
              : t('security.scanBtn')}
        </button>
        <div className="security-bar-hint">
          {t('security.manualHint')}{' '}
          {t(scope === 'enabled' ? 'security.scope.hint.enabled' : 'security.scope.hint.disabled')}
        </div>
      </section>

      {scanError && (
        <div className="security-alert" role="alert">
          <IconAlert size={17} />
          <div>
            <div className="security-alert-title">{t('security.scanFailedTitle')}</div>
            <div className="security-error-detail">{scanError}</div>
          </div>
        </div>
      )}

      {whitelistError && (
        <div className="security-alert" role="alert">
          <IconAlert size={17} />
          <div>
            <div className="security-alert-title">{t('security.whitelist.errorTitle')}</div>
            <div className="security-error-detail">{whitelistError}</div>
          </div>
        </div>
      )}

      {whitelistItems.length > 0 && (
        <WhitelistPanel
          items={whitelistItems}
          busy={whitelistBusy}
          onRemove={(key) => void removeWhitelist(key)}
        />
      )}

      <CommunityPanel
        state={community}
        loading={communityLoading}
        error={communityError}
        activeCount={communityEntries.length}
        matchedCount={communityByMod.size}
        hasReport={!!report && report.available}
        onRefresh={() => void loadCommunity(true)}
      />

      {!report && scanning && (
        <div className="security-wait">
          <IconShield size={26} />
          <div>
            <div className="security-wait-title">{t('security.scanning')}</div>
            <div className="security-wait-sub">{t('security.scanningHint')}</div>
          </div>
        </div>
      )}

      {!report && !scanning && !scanError && (
        <div className="security-empty">
          <IconShield size={30} />
          <div className="security-empty-title">{t('security.emptyTitle')}</div>
          <div>{t('security.emptyHint')}</div>
        </div>
      )}

      {report && !report.available && (
        <div className="security-alert" role="alert">
          <IconAlert size={17} />
          <div>
            <div className="security-alert-title">{t('security.configUnavailable')}</div>
            <div>{report.reason || t('security.configFallback')}</div>
          </div>
        </div>
      )}

      {report && report.available && (
        <>
          <div className="security-scan-meta">
            {t('security.lastScan', {
              time: fmtTime(report.generatedAt),
              seconds: (report.durationMs / 1000).toFixed(1)
            })}
          </div>

          <div className="security-summary">
            <div className="security-stat">
              <span className="security-stat-value">{activeMods.length}</span>
              <span className="security-stat-label">{t('security.summary.mods')}</span>
            </div>
            <div className="security-stat">
              <span className="security-stat-value">{visibleFileCount}</span>
              <span className="security-stat-label">{t('security.summary.files')}</span>
            </div>
            {SEV_ORDER.map((s) => {
              const count = visibleCounts[s];
              if (FILTERABLE_SEVERITIES.includes(s)) {
                const pressed = attentionFilter.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    className={
                      'security-stat security-stat-btn' + (count > 0 ? ' sev-' + s : '')
                    }
                    aria-pressed={pressed}
                    title={t('security.filter.hint')}
                    disabled={count === 0 && !pressed}
                    onClick={() => toggleAttentionFilter(s)}
                  >
                    <span className="security-stat-value">{count}</span>
                    <span className="security-stat-label">{t(SUMMARY_KEYS[s])}</span>
                  </button>
                );
              }
              return (
                <div
                  key={s}
                  className={'security-stat' + (count > 0 ? ' sev-' + s : '')}
                >
                  <span className="security-stat-value">{count}</span>
                  <span className="security-stat-label">{t(SUMMARY_KEYS[s])}</span>
                </div>
              );
            })}
          </div>

          {commentsEnabled && hasWorkshop && activeMods.length > 0 && (
            <section
              className={
                'security-no-comments-category' +
                (closedCommentCount > 0 ? ' has-items' : '') +
                ' is-' + commentsCategoryState
              }
              aria-label={t('security.comments.category.label')}
            >
              <div className="security-no-comments-main">
                <div className="security-no-comments-head">
                  <span className="security-no-comments-title">
                    {t('security.comments.category.label')}
                  </span>
                  <span className="security-no-comments-count">
                    {comments
                      ? t('security.comments.category.count', { count: closedCommentCount })
                      : commentsError
                        ? '—'
                        : '…'}
                  </span>
                </div>
                <div className="security-no-comments-desc">{commentsCategoryMessage}</div>
              </div>
              {comments && (closedCommentCount > 0 || noCommentsFilterActive) && (
                <button
                  type="button"
                  className="btn sm security-no-comments-filter"
                  aria-pressed={noCommentsFilterActive}
                  title={t('security.comments.category.filterHint')}
                  onClick={() => toggleAttentionFilter(NO_COMMENTS_FILTER)}
                >
                  {t('security.comments.category.filter')}
                </button>
              )}
            </section>
          )}

          {report.mods.length === 0 ? (
            <div className="security-empty">
              <IconShield size={30} />
              <div className="security-empty-title">
                {t(reportScope === 'disabled' ? 'security.noMods.disabled' : 'security.noMods')}
              </div>
            </div>
          ) : activeMods.length === 0 ? (
            <div className="security-empty">
              <IconShield size={30} />
              <div className="security-empty-title">{t('security.whitelist.allHidden')}</div>
              <div>{t('security.whitelist.allHiddenHint')}</div>
            </div>
          ) : (
            <>
              <div className="security-results-bar">
                <div className="security-filter-state">
                  {attentionFilter.length > 0 ? (
                    <>
                      <span className="security-filter-status">
                        {t('security.filter.status', {
                          levels: filterLevels,
                          mods: filteredMods.length,
                          findings: filteredFindingCount
                        })}
                      </span>
                      <button
                        type="button"
                        className="security-filter-clear"
                        onClick={clearAttentionFilters}
                      >
                        {t('security.filter.clear')}
                      </button>
                    </>
                  ) : (
                    <span className="security-filter-hint">{t('security.filter.hint')}</span>
                  )}
                </div>

                {selectingWhitelist ? (
                  <div
                    className="security-whitelist-tools"
                    role="group"
                    aria-label={t('security.whitelist.bulk')}
                  >
                    <span className="security-selection-count">
                      {t('security.whitelist.selected', { count: selectedKeys.length })}
                    </span>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() =>
                        setSelectedKeys(
                          allFilteredSelected ? [] : filteredSelectable.map((m) => m.key)
                        )
                      }
                      disabled={whitelistBusy || filteredSelectable.length === 0}
                    >
                      {allFilteredSelected
                        ? t('security.whitelist.deselectAll')
                        : t('security.whitelist.selectAll')}
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => {
                        setSelectingWhitelist(false);
                        setSelectedKeys([]);
                      }}
                      disabled={whitelistBusy}
                    >
                      {t('security.whitelist.cancel')}
                    </button>
                    <button
                      type="button"
                      className="btn sm primary"
                      onClick={() => void addWhitelist(selectedMods)}
                      disabled={whitelistBusy || selectedMods.length === 0}
                    >
                      <IconShield size={13} />
                      {t('security.whitelist.addSelected', { count: selectedMods.length })}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => setSelectingWhitelist(true)}
                    disabled={whitelistBusy || filteredSelectable.length === 0}
                  >
                    <IconShield size={13} />
                    {t('security.whitelist.bulk')}
                  </button>
                )}
              </div>

              {filteredMods.length === 0 ? (
                <div className="security-empty">
                  <IconAlert size={26} />
                  <div className="security-empty-title">{t('security.filter.empty')}</div>
                </div>
              ) : (
                <>
                  {hasWorkshop && (
                    <section className="security-comment-panel">
                      <div className="security-comment-panel-title">
                        {t('security.comments.title')}
                      </div>
                      {commentsEnabled ? (
                        <>
                          <div className="hint">{t('security.comments.hint')}</div>
                          {commentsLoading && (
                            <div className="security-comment-status">
                              {t('security.comments.loading')}
                            </div>
                          )}
                          {commentsError && (
                            <div className="security-comment-error">
                              {t('security.comments.error', { error: commentsError })}
                            </div>
                          )}
                          {comments && (
                            <div className="security-comment-meta">
                              {t('security.comments.checkedAt', {
                                time: fmtTime(comments.checkedAt)
                              })}
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="hint">{t('security.comments.disabledScope')}</div>
                      )}
                    </section>
                  )}
                  {!hasWorkshop && (
                    <div className="security-scan-meta">{t('security.comments.none')}</div>
                  )}

                  <div className="security-mods">
                    {filteredMods.map((m, i) => (
                      <ModCard
                        key={m.key + ':' + i}
                        m={m}
                        comment={commentById.get(m.id)}
                        activeSeverities={activeSeverities}
                        reviewExpanded={expandedReview.includes(m.key)}
                        onToggleReview={() => toggleReview(m.key)}
                        selectionMode={selectingWhitelist}
                        selected={selectedKeys.includes(m.key)}
                        onToggleSelect={() => toggleSelect(m.key)}
                        onWhitelist={() => void addWhitelist([m])}
                        whitelistBusy={whitelistBusy}
                        communityEntry={communityByMod.get(m.key) || null}
                        fingerprint={fingerprints[m.key]}
                        onRequestFingerprint={() => requestFingerprint(m)}
                      />
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      <section className="security-limits">
        <div className="security-limits-title">{t('security.limits.title')}</div>
        <p>{t('security.limits.body')}</p>
      </section>
    </div>
  );
}
