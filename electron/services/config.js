const fs = require('node:fs');
const path = require('node:path');
const { stripBom, parseFilelist } = require('./mods');
const { ID_RE } = require('./openinsteam');

/** name 必须是 root 的直接子项（不带 .. / 绝对路径 / 盘符跳转） */
function isInside(root, name) {
  const base = path.resolve(String(root || '.'));
  const target = path.resolve(base, String(name == null ? '' : name));
  return target !== base && target.startsWith(base + path.sep);
}

function toSlash(p) {
  return String(p).replace(/\\/g, '/');
}

/**
 * 备份文件名：**固定一个** `<config_player.xml>.bak`，每次应用直接覆盖。
 *
 * 老版本用的是 `.bak-<时间戳>`，应用一次生成一个 —— 用户点了十几次之后游戏目录里
 * 就躺了二十个备份文件（每个 6~11 KB），把游戏根目录搞得一团糟。用户明确要求
 * 只留一个、每次替换。备份仍然存在，只是不再累积。
 */
function backupPathOf(cfgPath) {
  return `${cfgPath}.bak`;
}

/**
 * 清掉历史遗留的 `.bak-<YYYYMMDD-HHMMSS>` 备份（旧版本留下的）。
 * 只认我们自己那个时间戳格式，其它名字一律不碰。
 * @returns {string[]} 被删掉的文件名（用于在界面上如实汇报）
 */
function pruneLegacyBackups(cfgPath) {
  const dir = path.dirname(cfgPath);
  const base = path.basename(cfgPath);
  const legacy = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.bak-\\d{8}-\\d{6}$`);
  const removed = [];
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return removed;
  }
  for (const n of names) {
    if (!legacy.test(n)) continue;
    try {
      fs.rmSync(path.join(dir, n), { force: true });
      removed.push(n);
    } catch {
      // 删不掉（占用/权限）不影响本次应用，下次再试
    }
  }
  return removed;
}

function escapeAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** XML 属性值里的实体还原（游戏写路径时会把 & 写成 &amp;、把中文等写成 &#...;） */
function decodeXmlEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

/** 把 config 里的 package path 解析成绝对路径；相对路径按游戏根目录解析 */
function packageAbsPath(rawPath, settings) {
  const decoded = decodeXmlEntities(rawPath).replace(/\\/g, '/');
  if (path.isAbsolute(decoded) || /^[A-Za-z]:\//.test(decoded)) return path.resolve(decoded);
  const gameDir = settings && settings.gameDir ? path.resolve(String(settings.gameDir)) : '';
  return gameDir ? path.resolve(gameDir, decoded) : null;
}

/**
 * 判断 config 里的一个包路径是不是游戏的 DLC 内容包。
 *
 * 不靠 DLC 名字（Home & Harbor / 未来的其它 DLC 都一样）：
 *   - 已知 gameDir 时，只认 `<gameDir>/DLC/<文件夹>/filelist.xml` 这个结构；
 *     LocalMods 里恰好叫 DLC 的文件夹不会被误判。
 *   - 没给 gameDir 时（部分纯函数自检 / 旧调用）退回路径形态判断，但排除
 *     LocalMods / WorkshopMods / Installed 下的同名目录。
 * 返回 DLC 文件夹名（已反转义），不是 DLC 返回 null。
 */
function classifyDlcPath(rawPath, settings) {
  const p = decodeXmlEntities(rawPath).replace(/\\/g, '/');
  const parts = p.split('/').filter(Boolean);
  if (parts.length < 3) return null;
  if (parts[parts.length - 1].toLowerCase() !== 'filelist.xml') return null;
  const folder = parts[parts.length - 2];
  if (!folder || folder === '.' || folder === '..') return null;

  const gameDir = settings && settings.gameDir ? path.resolve(String(settings.gameDir)) : '';
  if (gameDir) {
    const abs = packageAbsPath(p, settings);
    if (abs) {
      const rel = path.relative(gameDir, abs);
      const inside = rel && !rel.startsWith('..') && !path.isAbsolute(rel);
      if (inside) {
        const segs = rel.split(path.sep);
        return segs.length === 3 &&
          segs[0].toLowerCase() === 'dlc' &&
          segs[1] === folder &&
          segs[2].toLowerCase() === 'filelist.xml'
          ? folder
          : null;
      }
    }
  }
  if (parts[parts.length - 3].toLowerCase() !== 'dlc') return null;
  const before = parts.length >= 4 ? parts[parts.length - 4].toLowerCase() : '';
  if (before === 'localmods' || before === 'workshopmods' || before === 'installed') return null;
  return folder;
}

/** DLC 内容包在 config_player.xml 里的路径（与本地 mod 一样尽量写相对路径） */
function dlcModPath(settings, folder) {
  const gameDir = settings && settings.gameDir ? String(settings.gameDir) : '';
  const abs = gameDir ? path.join(gameDir, 'DLC', folder, 'filelist.xml') : '';
  if (gameDir && abs) {
    const rel = path.relative(path.resolve(gameDir), path.resolve(abs));
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return toSlash(rel);
  }
  return toSlash(abs);
}

/** 按游戏自己的写法生成 <contentpackages> 段（沿用原文件的换行风格与缩进） */
function buildContentPackagesBlock(packages, eol, indent) {
  const NL = eol || '\n';
  const I = indent == null ? '  ' : indent;
  const L = [
    `${I}<contentpackages>`,
    `${I}  <!--Vanilla-->`,
    `${I}  <corepackage`,
    `${I}    path="Content/ContentPackages/Vanilla.xml" />`,
    `${I}  <regularpackages>`
  ];
  for (const p of packages) {
    const comment = String(p.comment || '')
      .replace(/--+/g, '-')
      .replace(/[\r\n]+/g, ' ')
      .trim();
    if (comment) L.push(`${I}    <!--${comment}-->`);
    L.push(`${I}    <package`);
    L.push(`${I}      path="${escapeAttr(p.path)}" />`);
  }
  L.push(`${I}  </regularpackages>`);
  L.push(`${I}</contentpackages>`);
  return L.join(NL);
}

const BOM = '\uFEFF';

/**
 * 本地 mod 在 config_player.xml 里的写法。
 *
 * **必须写成游戏自己的相对形式** `LocalMods/<文件夹>/filelist.xml`。
 *
 * 游戏是按 `LocalMods/` 这个前缀来认本地 mod 的（Barotrauma.dll 里
 * "LocalMods"、"LocalMods/" 是独立字符串，配置里游戏自己写的也是这个形式）。
 * 写绝对路径（`D:/Steam/.../LocalMods/xxx/filelist.xml`）游戏认不出来 ——
 * 表现就是：mod 明明在启用列表里，进游戏却没有被启用。
 *
 * 只有 LocalMods 确实位于游戏目录内时才用相对写法；放在别处（用户自定义路径）
 * 就只能退回绝对路径，那种情况游戏本来也找不到。
 */
function localModPath(settings, name) {
  const gameDir = settings.gameDir || '';
  const localDir = settings.localModsDir || '';
  const abs = path.join(localDir, name, 'filelist.xml');

  if (gameDir && localDir) {
    const rel = path.relative(gameDir, abs);
    // 没往上跳（不以 .. 开头）且确实是相对路径 → 用游戏的写法
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return toSlash(rel);
  }
  return toSlash(abs);
}


/**
 * 把合集应用到游戏：只替换 config_player.xml 里的 contentpackages 段，其余设置**逐字节**保留
 * （包括 BOM 和换行风格）。写之前先备份到固定的 `<config>.bak`（覆盖上一次），
 * 并顺手清理旧版本堆下来的 `.bak-<时间戳>`。
 */
function applyToGame(settings, entries) {
  const cfgPath = settings.configPlayerPath;
  if (!cfgPath || !fs.existsSync(cfgPath)) {
    throw new Error(`找不到 config_player.xml：${cfgPath || '(未设置)'}`);
  }

  const buf = fs.readFileSync(cfgPath);
  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const raw = stripBom(buf.toString('utf8'));
  // 沿用原文件的行尾风格与 <contentpackages> 的缩进，保证区域外一个字节都不动
  const eol = /\r\n/.test(raw) ? '\r\n' : '\n';
  const indentMatch = raw.match(/([ \t]*)<contentpackages>/i);
  const indent = indentMatch ? indentMatch[1] : '  ';

  if (!/<contentpackages>[\s\S]*?<\/contentpackages>/i.test(raw)) {
    throw new Error('config_player.xml 里没有 <contentpackages> 段，已中止（未修改任何文件）');
  }

  const packages = [];
  const missing = [];
  for (const e of entries || []) {
    if (!e) continue;
    if (e.type === 'workshop') {
      if (!e.id) continue;
      /*
       * id 会拼成 `Installed\<id>\filelist.xml` 写进游戏配置，而合集可能来自别人发来的
       * xml / json 文件 —— 那两个入口对 id 不设限（纯文本入口才有 \d{5,20} 下限）。
       * 这里卡一道：不是纯数字就跳过，别把越界路径写进 config_player.xml。
       */
      if (!ID_RE.test(String(e.id))) {
        missing.push(e.name || `#${e.id}`);
        continue;
      }
      const p = path.join(settings.installedWorkshopDir || '', String(e.id), 'filelist.xml');
      if (!fs.existsSync(p)) missing.push(e.name || `#${e.id}`);
      packages.push({ comment: e.name || `#${e.id}`, path: toSlash(p) });
    } else if (e.type === 'local') {
      if (!e.name) continue;
      // 本地 mod 用文件夹名，同样可能带着 .. 之类的相对段进来
      if (!isInside(settings.localModsDir, e.name)) {
        missing.push(e.name);
        continue;
      }
      const abs = path.join(settings.localModsDir || '', e.name, 'filelist.xml');
      if (!fs.existsSync(abs)) missing.push(e.name);
      packages.push({ comment: e.name, path: localModPath(settings, e.name) });
    }
  }

  /*
   * 保留当前已经启用的 DLC 内容包。
   *
   * 合集文件（ModLists/*.xml）里只记录 Workshop / Local 条目；DLC 由游戏自己装、
   * 自己启用。以前的 applyToGame 会整个重写 <contentpackages>，把 DLC 条目一起删掉，
   * 这就是工坊用户要求“支持 DLC”的核心问题。
   * 这里只保留 config 里本来就有的 DLC 条目（不自动启用未启用的 DLC），
   * 并放在普通 mod 之后，保持游戏自己的写法：DLC/<文件夹>/filelist.xml。
   */
  const existingBlock = (raw.match(/<contentpackages>[\s\S]*?<\/contentpackages>/i) || [''])[0];
  const existingNoComments = existingBlock.replace(/<!--[\s\S]*?-->/g, '');
  const dlcPackages = [];
  const seenDlc = new Set();
  const pkgRe = /<package\b[^>]*\bpath\s*=\s*"([^"]*)"/gi;
  let pm;
  while ((pm = pkgRe.exec(existingNoComments))) {
    const folder = classifyDlcPath(pm[1], settings);
    if (!folder) continue;
    const decoded = toSlash(decodeXmlEntities(pm[1]));
    const dedupe = decoded.toLowerCase();
    if (seenDlc.has(dedupe)) continue;
    seenDlc.add(dedupe);
    let comment = folder;
    try {
      const abs = packageAbsPath(pm[1], settings);
      if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        const info = parseFilelist(abs);
        if (info && info.name) comment = info.name;
      }
    } catch {
      /* 读不到 DLC 名字就用文件夹名做注释 */
    }
    dlcPackages.push({ comment, path: decoded });
  }
  const userCount = packages.length;
  for (const p of dlcPackages) packages.push(p);

  const block = buildContentPackagesBlock(packages, eol, indent);
  // 连同该行原有的缩进一起替换，避免生成块自带缩进造成重复缩进
  const replaced = raw.replace(/[ \t]*<contentpackages>[\s\S]*?<\/contentpackages>/i, block);
  const out = hasBom ? BOM + replaced : replaced;

  // 旧版遗留的时间戳备份，顺手清掉
  const prunedBackups = pruneLegacyBackups(cfgPath);

  // 内容没变就别动文件：反复点「应用到游戏」不会把备份覆盖成"已应用之后"的状态
  if (replaced === raw) {
    return {
      backup: null,
      backupName: null,
      changed: false,
      missing,
      count: userCount,
      dlcCount: dlcPackages.length,
      preservedDlcs: dlcPackages.map((p) => p.comment),
      prunedBackups
    };
  }

  const backup = backupPathOf(cfgPath);
  fs.copyFileSync(cfgPath, backup);
  fs.writeFileSync(cfgPath, out, 'utf8');

  return {
    backup,
    backupName: path.basename(backup),
    changed: true,
    missing,
    count: userCount,
    dlcCount: dlcPackages.length,
    preservedDlcs: dlcPackages.map((p) => p.comment),
    prunedBackups
  };
}

/**
 * 读取 config_player.xml 里当前**实际生效**的 mod（<contentpackages> 段）。
 *
 * 游戏应用合集时会把路径解析成绝对路径写进去，所以这里从路径反推：
 *   …/WorkshopMods/Installed/<纯数字 id>/filelist.xml → 工坊 mod
 *   …/LocalMods/<文件夹名>/filelist.xml               → 本地 mod
 * 反推只看路径形状，不依赖用户配置的目录位置 —— 他把 LocalMods 挪到别处也照样认得出来。
 */
function readAppliedPackages(settings) {
  const cfgPath = settings && settings.configPlayerPath;
  if (!cfgPath || !fs.existsSync(cfgPath)) {
    return { available: false, entries: [], reason: '找不到 config_player.xml' };
  }

  let raw;
  try {
    raw = stripBom(fs.readFileSync(cfgPath, 'utf8'));
  } catch (e) {
    return { available: false, entries: [], reason: String((e && e.message) || e) };
  }

  const block = raw.match(/<contentpackages>[\s\S]*?<\/contentpackages>/i);
  if (!block) {
    return {
      available: false,
      entries: [],
      reason: 'config_player.xml 里没有 <contentpackages> 段'
    };
  }

  const entries = [];
  const re = /<package\b[^>]*\bpath\s*=\s*"([^"]*)"/gi;
  let m;
  // 注掉的内容不算启用项（例如 <!-- <package path="..." /> -->）
  const blockNoComments = block[0].replace(/<!--[\s\S]*?-->/g, '');
  while ((m = re.exec(blockNoComments))) {
    const decoded = decodeXmlEntities(m[1]);
    const p = toSlash(decoded);
    const parts = p.split('/').filter(Boolean);
    const last = (parts[parts.length - 1] || '').toLowerCase();
    const parent = parts[parts.length - 2] || '';
    if (last === 'filelist.xml' && parent) {
      const dlcFolder = classifyDlcPath(m[1], settings);
      if (dlcFolder) {
        let name = dlcFolder;
        try {
          const abs = packageAbsPath(m[1], settings);
          if (abs && fs.existsSync(abs)) {
            const info = parseFilelist(abs);
            if (info && info.name) name = info.name;
          }
        } catch {
          /* 名字读不到就退回文件夹名 */
        }
        entries.push({ type: 'dlc', folder: dlcFolder, name });
      } else if (/^\d+$/.test(parent)) {
        entries.push({ type: 'workshop', id: parent });
      } else {
        entries.push({ type: 'local', name: parent });
      }
    } else {
      entries.push({ type: 'unknown', path: decoded });
    }
  }

  return { available: true, entries, reason: null };
}

module.exports = {
  applyToGame,
  buildContentPackagesBlock,
  readAppliedPackages,
  localModPath,
  backupPathOf,
  pruneLegacyBackups,
  escapeAttr,
  decodeXmlEntities,
  classifyDlcPath,
  dlcModPath,
  toSlash
};
