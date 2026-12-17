/**
 * 安全检查（P0）：离线、只读、确定性的静态扫描 + 工坊评论区状态。
 *
 * 设计边界（与界面上的声明一致）：
 *  - 必须由用户手动点按钮触发，按所选范围（scope）只读扫描：
 *    enabled = config_player.xml 当前启用的内容包；disabled = 本地与工坊 Mod 库里未启用的内容包（不含 DLC）。
 *    未启用范围只做离线文件扫描，不查询工坊评论区。
 *  - 不执行 mod 里的任何代码，不跟随符号链接，不改动游戏目录 / mod 文件。
 *  - 规则是正则匹配，命中的只是「可疑写法」线索，**不是恶意 / 安全的结论**。
 *  - 不覆盖：反编译、混淆还原、压缩包内容、内存行为、评论内容。DLL / EXE 只扫高信号字符串；
 *    另外按 filelist → PluginInfo → MainAssemblyInfo 的声明，把实际存在的插件程序集标为需复核。
 *  - 结果大小、读取字节、单文件大小均有上限；达到上限会把 stats.truncated 标出来。
 */
'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { stripBom, parseFilelist, scanDir } = require('./mods');
const { readAppliedPackages, decodeXmlEntities } = require('./config');

const LIMITS = Object.freeze({
  maxEntriesPerMod: 12000,
  maxTextBytes: 8 * 1024 * 1024,
  maxBinaryBytes: 24 * 1024 * 1024,
  maxFindingsPerMod: 160,
  maxExcerptChars: 240,
  maxLinesPerFinding: 5,
  maxCommentIds: 50,
  commentCacheTtlMs: 10 * 60 * 1000
});

/* ----------------------------- 规则表 ----------------------------- */

const TEXT_EXTS = new Set([
  '.lua', '.cs', '.fs', '.vb', '.ps1', '.bat', '.cmd', '.sh', '.vbs', '.js', '.ts',
  '.xml', '.json', '.cfg', '.ini', '.yml', '.yaml', '.toml'
]);
const BINARY_EXTS = new Set(['.dll', '.exe', '.so', '.dylib', '.node', '.ocx', '.sys']);
const EXECUTABLE_EXTS = new Set([
  '.exe', '.msi', '.msix', '.scr', '.com', '.pif', '.cpl', '.hta', '.bat', '.cmd',
  '.ps1', '.vbs', '.vbe', '.jse', '.wsf', '.wsh', '.jar', '.lnk', '.reg'
]);
const CONFIG_XML_NAMES = new Set(['filelist.xml', 'plugininfo.xml', 'modconfig.xml']);

const CODE_CS = ['.cs', '.fs', '.vb'];
const CODE_LUA = ['.lua'];
const CODE_SCRIPTS = ['.ps1', '.bat', '.cmd', '.vbs', '.js', '.ts', '.lua', '.cs', '.fs', '.vb'];
const ALL_TEXT = null; // 适用于全部 TEXT_EXTS

/**
 * 每条规则：id 是给界面做翻译的稳定主键；severity 只用 high / medium / info 三档。
 * 这里故意把「能力」和「结论」分开：例如调用 PowerShell 不等于恶意，但值得复核。
 */
const RULE_DEFS = [
  { id: 'lua.os.execute', severity: 'high', exts: CODE_LUA, test: /\bos\s*\.\s*execute\b/ },
  { id: 'lua.io.popen', severity: 'high', exts: CODE_LUA, test: /\bio\s*\.\s*popen\b/ },
  { id: 'lua.package.loadlib', severity: 'high', exts: CODE_LUA, test: /\bpackage\s*\.\s*loadlib\b/ },
  { id: 'lua.loadstring', severity: 'medium', exts: CODE_LUA, test: /\bload(?:string)?\s*\(/ },
  { id: 'lua.dofile', severity: 'medium', exts: CODE_LUA, test: /\b(?:dofile|loadfile)\s*\(/ },
  { id: 'lua.io.write', severity: 'medium', exts: CODE_LUA, test: /\bio\s*\.\s*open\s*\([^\n]*,\s*['"][wa]/ },
  { id: 'lua.os.modify', severity: 'medium', exts: CODE_LUA, test: /\bos\s*\.\s*(?:remove|rename)\s*\(/ },
  { id: 'luacs.process', severity: 'high', exts: CODE_LUA, test: /\bCL\s*\.\s*System\s*\.\s*Diagnostics\s*\.\s*Process(?:StartInfo)?\b/ },
  { id: 'luacs.assembly', severity: 'high', exts: CODE_LUA, test: /\bCL\s*\.\s*System\s*\.\s*Reflection\s*\.\s*Assembly\b/ },
  { id: 'luacs.network', severity: 'medium', exts: CODE_LUA, test: /\bCL\s*\.\s*System\s*\.\s*Net\s*\.\s*(?:Http\s*\.\s*HttpClient|WebClient|WebRequest|HttpWebRequest)\b/ },
  { id: 'luacs.registry', severity: 'medium', exts: CODE_LUA, test: /\bCL\s*\.\s*Microsoft\s*\.\s*Win32\s*\.\s*Registry(?:Key)?\b/ },
  { id: 'luacs.filesystem', severity: 'medium', exts: CODE_LUA, test: /\bCL\s*\.\s*System\s*\.\s*IO\s*\.\s*(?:File|FileStream|StreamWriter|Directory)\b/ },
  { id: 'dotnet.process', severity: 'high', exts: CODE_CS, test: /\bProcess\s*\.\s*Start\b|\bnew\s+ProcessStartInfo\b/ },
  { id: 'dotnet.assembly', severity: 'high', exts: CODE_CS, test: /\bAssembly\s*\.\s*(?:Load|LoadFrom|LoadFile|LoadWithPartialName)\b|\bAssemblyLoadContext\b/ },
  { id: 'dotnet.network', severity: 'medium', exts: CODE_CS, test: /\b(?:HttpClient|WebClient|WebRequest|HttpWebRequest)\b/ },
  { id: 'dotnet.registry', severity: 'medium', exts: CODE_CS, test: /\bRegistry\s*\.\s*(?:CurrentUser|LocalMachine|ClassesRoot|CurrentConfig)\b/ },
  { id: 'dotnet.file-write', severity: 'medium', exts: CODE_CS, test: /\b(?:File|Directory)\s*\.\s*(?:WriteAll\w+|AppendAll\w+|Delete|Copy|Move|Replace|CreateDirectory)\b|\bnew\s+FileStream\b/ },
  { id: 'dotnet.pinvoke', severity: 'medium', exts: CODE_CS, test: /\bDllImport(?:Attribute)?\b/ },
  { id: 'script.encoded-command', severity: 'high', exts: ALL_TEXT, test: /\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]{0,120}\s-(?:enc(?:odedcommand)?|e)\b|-EncodedCommand\b/i },
  { id: 'script.invoke-expression', severity: 'high', exts: CODE_SCRIPTS, test: /\b(?:Invoke-Expression|Invoke-Command)\b|\bIEX\s*\(|\bDownloadString\s*\(|\bDownloadFile\s*\(/i },
  { id: 'script.certutil', severity: 'high', exts: ALL_TEXT, test: /\bcertutil(?:\.exe)?\b[^\n]{0,80}(?:-urlcache|-decode)\b/i },
  { id: 'ioc.webhook-discord', severity: 'high', exts: ALL_TEXT, test: /(?:https?:\/\/)?(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/i },
  { id: 'ioc.telegram-bot', severity: 'high', exts: ALL_TEXT, test: /https?:\/\/api\.telegram\.org\/bot\d+:[\w-]+/i },
  { id: 'ioc.steam-credentials', severity: 'high', exts: ALL_TEXT, test: /\bloginusers\.vdf\b|\bssfn[0-9a-z_]*\b|\bSteam[\\/]config[\\/]config\.vdf\b/i },
  { id: 'ioc.raw-ip-url', severity: 'medium', exts: ALL_TEXT, test: /https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/ },
  { id: 'obfuscation.base64', severity: 'info', exts: CODE_SCRIPTS, test: /['"][A-Za-z0-9+/]{300,}={0,2}['"]/ }
];

/** 只对 filelist.xml / PluginInfo.xml / ModConfig.xml 生效：属性路径指向 mod 目录外 */
const CONFIG_PATH_DEF = {
  id: 'config.path-outside',
  severity: 'medium',
  test: /\b(?:file|path|assembly|dll|directory|folder)\s*=\s*['"][^'"]*(?:\.\.[\\/]|[A-Za-z]:[\\/]|\\\\|file:\/\/|https?:\/\/)/i
};

const RULE_SEVERITIES = {};
for (const r of RULE_DEFS) RULE_SEVERITIES[r.id] = r.severity;
RULE_SEVERITIES[CONFIG_PATH_DEF.id] = CONFIG_PATH_DEF.severity;
RULE_SEVERITIES['file.executable'] = 'medium';
RULE_SEVERITIES['file.masquerade'] = 'medium';
RULE_SEVERITIES['plugin.assembly'] = 'medium';

/** 二进制不做 API 名单扫描，只找高信号字面量（避免框架自带 DLL 大量误报） */
const BINARY_NEEDLES = [
  { rule: 'ioc.webhook-discord', needles: ['discord.com/api/webhooks/', 'discordapp.com/api/webhooks/'] },
  { rule: 'ioc.telegram-bot', needles: ['api.telegram.org/bot'] },
  { rule: 'ioc.steam-credentials', needles: ['loginusers.vdf', 'ssfn'] },
  { rule: 'script.encoded-command', needles: ['-EncodedCommand'] },
  { rule: 'script.certutil', needles: ['certutil -urlcache', 'certutil.exe -urlcache', 'certutil -decode'] }
];
for (const group of BINARY_NEEDLES) {
  group.bufs = [];
  for (const n of group.needles) {
    group.bufs.push(Buffer.from(n, 'latin1'));
    group.bufs.push(Buffer.from(n, 'utf16le'));
  }
}

/* ----------------------------- 扫描工具 ----------------------------- */

function emptyStats() {
  return {
    scannedFiles: 0,
    luaFiles: 0,
    csFiles: 0,
    binaryFiles: 0,
    otherTextFiles: 0,
    skippedFiles: 0,
    unreadableFiles: 0,
    bytesRead: 0,
    truncated: false
  };
}

function emptyCounts() {
  return { high: 0, medium: 0, info: 0 };
}

function makeExcerpt(line) {
  const s = String(line == null ? '' : line).replace(/\s+/g, ' ').trim();
  return s.length > LIMITS.maxExcerptChars ? s.slice(0, LIMITS.maxExcerptChars - 1) + '…' : s;
}

function textRulesFor(ext, basename) {
  const out = [];
  for (const r of RULE_DEFS) {
    if (r.exts === ALL_TEXT || (Array.isArray(r.exts) && r.exts.includes(ext))) out.push(r);
  }
  if (ext === '.xml' && CONFIG_XML_NAMES.has(String(basename || '').toLowerCase())) {
    out.push(CONFIG_PATH_DEF);
  }
  return out;
}

function looksLikeExecutable(buf) {
  if (!buf || buf.length < 2) return false;
  if (buf[0] === 0x4d && buf[1] === 0x5a) return true; // MZ / PE
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true; // ELF
  if (buf.length >= 4 && buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) return true; // Mach-O 64 LE
  return false;
}

/** 递归列出普通文件；跳过符号链接（含 Windows 目录联接，Dirent 会报 isSymbolicLink）。 */
async function collectFiles(root) {
  const files = [];
  let truncated = false;
  const stack = [{ abs: root, rel: '' }];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(cur.abs, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const dirs = [];
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const rel = cur.rel ? cur.rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        dirs.push({ abs: path.join(cur.abs, e.name), rel });
      } else if (e.isFile()) {
        if (files.length >= LIMITS.maxEntriesPerMod) {
          truncated = true;
          break;
        }
        files.push({ rel, abs: path.join(cur.abs, e.name), name: e.name, ext: path.extname(e.name).toLowerCase() });
      }
    }
    if (truncated) break;
    for (let i = dirs.length - 1; i >= 0; i--) stack.push(dirs[i]);
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { files, truncated };
}

const PLUGIN_REF_ATTR = /\bfile\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const PLUGIN_PATH_ATTR = /\bassemblypath\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

/** 只把 %ModDir% / 相对引用解析成 mod 内规范相对路径；绝对路径、盘符、UNC、../ 越界一律丢弃。 */
function modRelativeRef(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return null;
  try { s = decodeXmlEntities(s); } catch { return null; }
  s = s.replace(/\\/g, '/');
  if (s.includes('\0')) return null;
  let fromModDir = false;
  if (/^%ModDir%/i.test(s)) {
    fromModDir = true;
    s = s.replace(/^%ModDir%/i, '');
  }
  if (fromModDir) s = s.replace(/^\/+/, '');
  if (!s || s.startsWith('/')) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return null;
  const norm = path.posix.normalize(s);
  if (!norm || norm === '.' || norm === '..' || norm.startsWith('../')) return null;
  return norm;
}

function blankXmlComments(text) {
  return String(text).replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\r\n]/g, ' '));
}

async function readModTextFile(file) {
  if (!file) return null;
  try {
    const st = await fsp.lstat(file.abs);
    if (st.isSymbolicLink() || !st.isFile() || st.size > LIMITS.maxTextBytes) return null;
    return stripBom((await fsp.readFile(file.abs)).toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * 与游戏的「自定义代码」警告对齐：filelist.xml 的 PluginInfo 会加载插件清单，
 * 清单里 MainAssemblyInfo 指向实际存在的二进制时，说明该内容包声明了会加载的插件程序集。
 * 只解析 XML，不执行代码、不反编译，也不评价程序集行为；每个插件清单汇总为一条需复核。
 */
async function collectPluginAssemblyFindings(files) {
  const byRel = new Map();
  for (const f of files) byRel.set(f.rel.toLowerCase(), f);
  const filelist = byRel.get('filelist.xml');
  if (!filelist) return [];
  const filelistText = await readModTextFile(filelist);
  if (!filelistText) return [];

  const manifests = new Map();
  const cleanFilelist = blankXmlComments(filelistText);
  for (const m of cleanFilelist.matchAll(/<PluginInfo\b[^>]*>/gi)) {
    const attr = PLUGIN_REF_ATTR.exec(m[0]);
    if (!attr) continue;
    const rel = modRelativeRef(attr[1] != null ? attr[1] : attr[2]);
    const f = rel ? byRel.get(rel.toLowerCase()) : null;
    if (f && f.ext === '.xml') manifests.set(f.rel.toLowerCase(), f);
  }

  const out = [];
  for (const manifest of manifests.values()) {
    const text = await readModTextFile(manifest);
    if (!text) continue;
    const clean = blankXmlComments(text);
    const assemblies = [];
    const seen = new Set();
    for (const m of clean.matchAll(/<MainAssemblyInfo\b[^>]*>/gi)) {
      const attr = PLUGIN_PATH_ATTR.exec(m[0]);
      if (!attr) continue;
      const rel = modRelativeRef(attr[1] != null ? attr[1] : attr[2]);
      const target = rel ? byRel.get(rel.toLowerCase()) : null;
      if (!target || !BINARY_EXTS.has(target.ext)) continue;
      const key = target.rel.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      assemblies.push(target.rel);
    }
    if (!assemblies.length) continue;
    let excerpt = assemblies.join(' · ');
    if (excerpt.length > LIMITS.maxExcerptChars) excerpt = excerpt.slice(0, LIMITS.maxExcerptChars - 1) + '…';
    out.push({
      rule: 'plugin.assembly', severity: RULE_SEVERITIES['plugin.assembly'],
      file: manifest.rel, line: null, lines: [], count: 1, excerpt
    });
  }
  return out;
}

/**
 * 扫描一个已经确定好的 mod 目录（纯 Node、异步）。供 scanSecurity 和自检直接调用。
 * info: { source: 'workshop'|'local'|'dlc'|'unknown', id, folder, name, modVersion, gameVersion }
 */
async function scanModDirectory(dir, info = {}) {
  const source = info.source || 'local';
  const id = String(info.id != null ? info.id : info.folder != null ? info.folder : '');
  const folder = String(info.folder != null ? info.folder : id);
  const base = {
    key: source + ':' + id,
    source,
    id,
    folder,
    name: info.name || folder || id,
    modVersion: info.modVersion || null,
    gameVersion: info.gameVersion || null,
    path: dir || ''
  };
  const stats = emptyStats();
  const fail = (state, error) => ({
    ...base, state, error, findings: [], counts: emptyCounts(), stats
  });

  if (!dir) return fail('missing', '目录为空');
  let lst;
  try {
    lst = await fsp.lstat(dir);
  } catch {
    return fail('missing', '目录不存在或无法读取');
  }
  if (lst.isSymbolicLink()) return fail('failed', '不扫描符号链接目录');
  if (!lst.isDirectory()) return fail('failed', '不是目录');

  const { files, truncated } = await collectFiles(dir);
  if (truncated) stats.truncated = true;

  const findings = [];
  let stopFurther = false;

  const pushFinding = (f) => {
    if (findings.length >= LIMITS.maxFindingsPerMod) {
      stats.truncated = true;
      stopFurther = true;
      return;
    }
    findings.push(f);
  };

  for (const file of files) {
    if (stopFurther) break;
    const ext = file.ext;
    const isText = TEXT_EXTS.has(ext);
    const isBinary = BINARY_EXTS.has(ext);

    // 可执行 / 脚本扩展：只看文件名就报告（是否恶意看后续内容与上下文，不要当结论）
    if (EXECUTABLE_EXTS.has(ext)) {
      pushFinding({
        rule: 'file.executable', severity: RULE_SEVERITIES['file.executable'], file: file.rel,
        line: null, lines: [], count: 1, excerpt: file.name
      });
      if (stopFurther) break;
    }
    if (!isText && !isBinary) {
      stats.skippedFiles++;
      continue;
    }

    let st;
    try {
      st = await fsp.lstat(file.abs);
    } catch {
      stats.unreadableFiles++;
      stats.skippedFiles++;
      continue;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      stats.skippedFiles++;
      continue;
    }
    const maxBytes = isBinary ? LIMITS.maxBinaryBytes : LIMITS.maxTextBytes;
    if (st.size > maxBytes) {
      stats.skippedFiles++;
      stats.truncated = true;
      continue;
    }

    let buf;
    try {
      buf = await fsp.readFile(file.abs);
    } catch {
      stats.unreadableFiles++;
      stats.skippedFiles++;
      continue;
    }

    stats.scannedFiles++;
    stats.bytesRead += buf.length;

    if (isBinary) {
      stats.binaryFiles++;
      const hits = new Map();
      for (const group of BINARY_NEEDLES) {
        let count = 0;
        for (const needleBuf of group.bufs) {
          if (buf.indexOf(needleBuf) !== -1) count++;
        }
        if (count > 0) hits.set(group.rule, { count, needle: group.needles[0] });
      }
      for (const [rule, hit] of hits) {
        pushFinding({
          rule, severity: RULE_SEVERITIES[rule] || 'medium', file: file.rel,
          line: null, lines: [], count: hit.count, excerpt: hit.needle
        });
        if (stopFurther) break;
      }
      continue;
    }

    // ---- 文本类 ----
    if (ext === '.lua') stats.luaFiles++;
    else if (ext === '.cs' || ext === '.fs' || ext === '.vb') stats.csFiles++;
    else stats.otherTextFiles++;

    if (looksLikeExecutable(buf)) {
      pushFinding({
        rule: 'file.masquerade', severity: RULE_SEVERITIES['file.masquerade'], file: file.rel,
        line: null, lines: [], count: 1, excerpt: makeExcerpt(file.name)
      });
      continue;
    }

    const text = stripBom(buf.toString('utf8'));
    const lines = text.split(/\r?\n/);
    const rules = textRulesFor(ext, file.name);
    const groups = new Map();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      for (const r of rules) {
        if (!r.test.test(line)) continue;
        let g = groups.get(r.id);
        if (!g) {
          g = { rule: r.id, severity: r.severity, file: file.rel, line: i + 1, lines: [], count: 0, excerpt: makeExcerpt(line) };
          groups.set(r.id, g);
        }
        g.count++;
        if (g.lines.length < LIMITS.maxLinesPerFinding) g.lines.push(i + 1);
      }
    }
    // 按规则表顺序输出：高关注规则在前还是按表顺序？统一在最后排序。
    for (const g of groups.values()) {
      pushFinding(g);
      if (stopFurther) break;
    }
  }

  // 主扫描之后再看插件声明，避免程序集条目挤掉正文里的高信号命中。
  // 官方 DLC 自带游戏官方程序集（如 Home & Harbor），不是用户自定义代码，不套用这条规则。
  if (!stopFurther && source !== 'dlc') {
    for (const f of await collectPluginAssemblyFindings(files)) pushFinding(f);
  }

  const counts = emptyCounts();
  for (const f of findings) counts[f.severity]++;
  const rank = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) =>
    (rank[a.severity] - rank[b.severity]) ||
    (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
    ((a.line || 0) - (b.line || 0)) ||
    (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0)
  );
  return { ...base, state: 'scanned', error: null, findings, counts, stats };
}

/** 目录名必须是 root 的直接子项，不允许 .. / 分隔符 */
function safeJoinChild(root, name) {
  const base = path.resolve(String(root || '.'));
  const raw = String(name == null ? '' : name);
  if (!raw || raw === '.' || raw === '..' || /[\\/]/.test(raw)) return null;
  const target = path.resolve(base, raw);
  if (!target.startsWith(base + path.sep)) return null;
  return target;
}

function readFilelistInfo(dir) {
  try {
    const info = parseFilelist(path.join(dir, 'filelist.xml'));
    return info || null;
  } catch {
    return null;
  }
}

/** 安全检查的两个范围；非法值一律按 enabled 处理（兼容旧调用） */
function normalizeScope(value) {
  return value === 'disabled' ? 'disabled' : 'enabled';
}

/**
 * 未启用的内容包：本地 + 工坊库，排除 config_player.xml 当前启用的键。
 * 工坊顺序与 scanAll 一致（已订阅 → 仅 Installed 的残留 → 本地）。
 * DLC 是游戏官方内容，不在 Mod 库里，也不是用户可启用的 mod，不参与未启用范围。
 */
function listDisabledEntries(settings, applied) {
  const s = settings || {};
  const appliedKeys = new Set();
  for (const e of (applied && applied.entries) || []) {
    if (!e || !e.type) continue;
    if (e.type === 'workshop') appliedKeys.add('workshop:' + String(e.id || ''));
    else if (e.type === 'local') appliedKeys.add('local:' + String(e.name || ''));
  }

  const out = [];
  const seen = new Set();
  const add = (type, id) => {
    if (!id) return;
    const key = type + ':' + id;
    if (seen.has(key) || appliedKeys.has(key)) return;
    seen.add(key);
    out.push(type === 'workshop' ? { type: 'workshop', id } : { type: 'local', name: id });
  };

  const subscribed = new Set();
  for (const m of scanDir('workshop', s.workshopModsDir || '')) {
    subscribed.add(m.id);
    add('workshop', m.id);
  }
  // Steam 已下载、游戏 Installed 里还留着但不在订阅目录的：和 Mod 库一样算未启用候选。
  for (const m of scanDir('workshop', s.installedWorkshopDir || '')) {
    if (!subscribed.has(m.id)) add('workshop', m.id);
  }
  for (const m of scanDir('local', s.localModsDir || '')) add('local', m.id);
  return out;
}

/**
 * 按 options.scope 扫描：enabled（默认）= config_player.xml 当前启用的条目；
 * disabled = 本地 / 工坊 Mod 库里未启用的条目（排除已启用的键；不含 DLC）。
 * 读不到 config 时返回 available=false + 原因，不抛异常（界面会显示）。
 */
async function scanSecurity(settings, options = {}) {
  const started = Date.now();
  const s = settings || {};
  const scope = normalizeScope(options && typeof options === 'object' ? options.scope : options);
  const report = {
    generatedAt: started,
    durationMs: 0,
    scope,
    available: false,
    reason: null,
    mods: [],
    counts: emptyCounts(),
    fileCount: 0,
    limits: { ...LIMITS }
  };

  let applied;
  try {
    applied = readAppliedPackages(s);
  } catch (e) {
    report.reason = String((e && e.message) || e);
    report.durationMs = Date.now() - started;
    return report;
  }
  report.available = !!(applied && applied.available);
  report.reason = (applied && applied.reason) || null;
  if (!report.available) {
    report.durationMs = Date.now() - started;
    return report;
  }

  const entries = scope === 'disabled'
    ? listDisabledEntries(s, applied)
    : (applied.entries || []);
  const seen = new Set();
  let unknownSeq = 0;
  for (const e of entries) {
    if (!e || !e.type) continue;
    if (e.type === 'workshop') {
      const id = String(e.id || '');
      if (!/^\d+$/.test(id)) continue;
      if (seen.has('workshop:' + id)) continue;
      seen.add('workshop:' + id);
      const dir = s.installedWorkshopDir ? path.join(String(s.installedWorkshopDir), id) : '';
      const fi = dir ? readFilelistInfo(dir) : null;
      const r = await scanModDirectory(dir, {
        source: 'workshop', id, folder: id, name: (fi && fi.name) || '#' + id,
        modVersion: fi && fi.modVersion, gameVersion: fi && fi.gameVersion
      });
      report.mods.push(r);
    } else if (e.type === 'local') {
      const name = String(e.name || '');
      const key = 'local:' + name;
      if (seen.has(key)) continue;
      seen.add(key);
      const dir = s.localModsDir ? safeJoinChild(s.localModsDir, name) : '';
      if (!dir) {
        report.mods.push({
          key, source: 'local', id: name, folder: name, name, modVersion: null, gameVersion: null, path: '',
          state: 'failed', error: '非法的本地 mod 名称', findings: [], counts: emptyCounts(), stats: emptyStats()
        });
        continue;
      }
      const fi = readFilelistInfo(dir);
      const r = await scanModDirectory(dir, {
        source: 'local', id: name, folder: name, name: (fi && fi.name) || name,
        modVersion: fi && fi.modVersion, gameVersion: fi && fi.gameVersion
      });
      report.mods.push(r);
    } else if (e.type === 'dlc') {
      const folder = String(e.folder || '');
      const key = 'dlc:' + folder;
      if (!folder || seen.has(key)) continue;
      seen.add(key);
      const dir = s.gameDir ? safeJoinChild(path.join(String(s.gameDir), 'DLC'), folder) : '';
      const fi = dir ? readFilelistInfo(dir) : null;
      const r = await scanModDirectory(dir, {
        source: 'dlc', id: folder, folder, name: (fi && fi.name) || e.name || folder,
        modVersion: fi && fi.modVersion, gameVersion: fi && fi.gameVersion
      });
      report.mods.push(r);
    } else {
      unknownSeq++;
      const label = String(e.path || '未知内容包');
      report.mods.push({
        key: 'unknown:' + unknownSeq, source: 'unknown', id: 'unknown-' + unknownSeq, folder: '',
        name: label, modVersion: null, gameVersion: null, path: '',
        state: 'failed', error: '未识别的内容包路径', findings: [], counts: emptyCounts(), stats: emptyStats()
      });
    }
  }

  for (const m of report.mods) {
    report.fileCount += m.stats ? m.stats.scannedFiles : 0;
    for (const sev of ['high', 'medium', 'info']) report.counts[sev] += m.counts ? m.counts[sev] || 0 : 0;
  }
  // 未启用库动辄上百个包：把需要先看的命中放前面（同级保持库顺序），无命中的扫描结果次之，
  // 缺文件 / 扫描失败的排最后。已启用范围仍保持游戏 config 的加载顺序。
  if (scope === 'disabled') {
    const rank = (m) => {
      if (!m || m.state !== 'scanned') return 4;
      if (m.counts.high > 0) return 0;
      if (m.counts.medium > 0) return 1;
      if (m.counts.info > 0) return 2;
      return 3;
    };
    report.mods.sort((a, b) => rank(a) - rank(b));
  }
  report.durationMs = Date.now() - started;
  return report;
}

/* --------------------------- 工坊评论区状态 --------------------------- */

const COMMENT_OPEN_RE = /class\s*=\s*["'][^"']*\bcommentthread_(?:comment|commentarea)\w*/i;
const COMMENT_ID_RE = /id\s*=\s*["']commentthread_/i;
const ITEM_TITLE_RE = /class\s*=\s*["'][^"']*\bworkshopItemTitle\b/i;

/**
 * 只判断「页面上看不看得到评论区」，不读评论内容。
 *  - open：出现评论线程的元素；
 *  - closed：确认是正常条目页（有 workshopItemTitle）但完全找不到评论线程标记；
 *            评论区关闭、页面布局变化、被地区/年龄门槛影响都可能长这样，所以 UI 只能说
 *            「未见评论区（可能已关闭）」，不能当风险结论；
 *  - unknown：拿不到正常条目页（网络失败、Steam 限流返回空壳页等），不下判断。
 */
function parseCommentSection(html) {
  const t = String(html || '');
  if (!t.trim()) return { state: 'unknown', reason: 'empty-response' };
  if (COMMENT_OPEN_RE.test(t) || COMMENT_ID_RE.test(t)) return { state: 'open', reason: null };
  if (!ITEM_TITLE_RE.test(t)) return { state: 'unknown', reason: 'no-item-page' };
  return { state: 'closed', reason: 'no-comment-markup' };
}

function commentCachePath(dir) {
  return path.join(dir, 'comments.json');
}

function readCommentCache(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(commentCachePath(dir), 'utf8'));
    if (j && j.version === 1 && j.entries && typeof j.entries === 'object') return j.entries;
  } catch {
    /* 首次 / 文件损坏：从空缓存开始 */
  }
  return {};
}

function writeCommentCache(dir, entries) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    // 只保留最近 500 条、90 天内的，避免缓存文件无限长
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const kept = {};
    const ids = Object.keys(entries).sort((a, b) => (entries[b].fetchedAt || 0) - (entries[a].fetchedAt || 0));
    for (const id of ids.slice(0, 500)) {
      if (!entries[id] || (entries[id].fetchedAt || 0) < cutoff) continue;
      kept[id] = entries[id];
    }
    fs.writeFileSync(commentCachePath(dir), JSON.stringify({ version: 1, entries: kept }), 'utf8');
  } catch {
    /* 缓存写不进去不影响本次检测 */
  }
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 检查一组工坊条目的评论区状态。必须由 IPC handler 手动调用；只请求公开页面。
 * options: { cacheDir, fetchText, force, now, delayMs, timeoutMs }（自检全部可注入，不联网）
 */
async function checkComments(ids, options = {}) {
  const now = options.now || Date.now();
  const list = [];
  const seen = new Set();
  for (const x of Array.isArray(ids) ? ids : []) {
    const id = String(x);
    if (!/^\d{1,20}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    if (list.length >= LIMITS.maxCommentIds) break;
    list.push(id);
  }

  const cacheDir = options.cacheDir || '';
  const cache = cacheDir ? readCommentCache(cacheDir) : {};
  let cacheChanged = false;
  let fetchText = options.fetchText || null;
  if (!fetchText && list.length) {
    try {
      fetchText = require('./workshopsync').fetchText;
    } catch (e) {
      fetchText = null;
    }
  }
  const results = [];
  let networkCalls = 0;
  const ttl = options.maxAgeMs != null ? options.maxAgeMs : LIMITS.commentCacheTtlMs;

  for (const id of list) {
    const c = cache[id];
    const fresh = c && now - (c.fetchedAt || 0) < ttl;
    if (fresh && !options.force) {
      results.push({ id, state: c.state, reason: c.reason || null, fetchedAt: c.fetchedAt, cached: true, error: null });
      continue;
    }
    if (!fetchText) {
      results.push({ id, state: 'unknown', reason: 'fetch-unavailable', fetchedAt: now, cached: false, error: '无法发起网络请求' });
      continue;
    }
    if (networkCalls > 0) await delay(options.delayMs != null ? options.delayMs : 250);
    networkCalls++;
    let html;
    try {
      html = await fetchText('https://steamcommunity.com/sharedfiles/filedetails/?id=' + id, options.timeoutMs || 25000);
    } catch (e) {
      results.push({ id, state: 'unknown', reason: 'network-error', fetchedAt: now, cached: false, error: String((e && e.message) || e) });
      continue;
    }
    const parsed = parseCommentSection(html);
    const r = { id, state: parsed.state, reason: parsed.reason, fetchedAt: now, cached: false, error: null };
    results.push(r);
    if (parsed.state !== 'unknown') {
      cache[id] = { state: parsed.state, reason: parsed.reason, fetchedAt: now };
      cacheChanged = true;
    }
  }

  if (cacheDir && cacheChanged) writeCommentCache(cacheDir, cache);
  return { checkedAt: now, results };
}

module.exports = {
  LIMITS,
  RULE_SEVERITIES,
  SECURITY_SCOPES: Object.freeze(['enabled', 'disabled']),
  scanModDirectory,
  scanSecurity,
  normalizeScope,
  parseCommentSection,
  checkComments
};
