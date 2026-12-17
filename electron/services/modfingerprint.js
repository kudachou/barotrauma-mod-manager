/**
 * 社区风险源使用的内容指纹（纯 Node，只读）。
 *
 * bmm-behavior-v1：对 mod 内会影响行为的文件内容做 SHA-256；其它资源只把
 * 相对路径和大小纳入摘要。这样同一份代码即使换了安装目录也会得到相同指纹，
 * 而修改脚本 / 程序集 / 配置会改变指纹。图片、音频等纯资源的内容不参与摘要，
 * 所以换封面不会让已有社区标记失效；这不是整个目录的字节级归档校验和。
 *
 * 社区 Issue 中要求填写的也是这个值。算法或扩展名集合一旦改变必须升级版本，
 * 不能悄悄沿用 v1，否则已有举报会对不上。
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const ALGORITHM = 'bmm-behavior-v1';
const LIMITS = Object.freeze({
  maxEntries: 50000,
  maxHashedBytes: 512 * 1024 * 1024
});

// 与 security.js 的 TEXT_EXTS / BINARY_EXTS / EXECUTABLE_EXTS 保持同一组行为文件。
// 不直接互相 require，保证指纹算法可单独测试和长期稳定。
const BEHAVIOR_EXTENSIONS = Object.freeze([
  '.lua', '.cs', '.fs', '.vb', '.ps1', '.bat', '.cmd', '.sh', '.vbs', '.js', '.ts',
  '.xml', '.json', '.cfg', '.ini', '.yml', '.yaml', '.toml',
  '.dll', '.exe', '.so', '.dylib', '.node', '.ocx', '.sys',
  '.msi', '.msix', '.scr', '.com', '.pif', '.cpl', '.hta', '.vbe', '.jse', '.wsf',
  '.wsh', '.jar', '.lnk', '.reg'
]);
const BEHAVIOR_SET = new Set(BEHAVIOR_EXTENSIONS);

function codedError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

function isBehaviorFile(name) {
  return BEHAVIOR_SET.has(path.extname(String(name || '')).toLowerCase());
}

function hashFileInto(hash, abs, expectedSize) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const stream = fs.createReadStream(abs);
    let settled = false;
    const fail = (e) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      reject(e);
    };
    stream.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > expectedSize || bytes > LIMITS.maxHashedBytes) {
        fail(codedError('FINGERPRINT_CHANGED', '文件在计算指纹时发生了变化，请重试'));
        return;
      }
      hash.update(chunk);
    });
    stream.on('error', (e) => fail(codedError('FINGERPRINT_READ_FAILED', '无法读取 mod 文件：' + e.message)));
    stream.on('end', () => {
      if (settled) return;
      if (bytes !== expectedSize) {
        fail(codedError('FINGERPRINT_CHANGED', '文件在计算指纹时发生了变化，请重试'));
        return;
      }
      settled = true;
      resolve(bytes);
    });
  });
}

async function fingerprintDirectory(dir) {
  if (typeof dir !== 'string' || !dir.trim()) {
    throw codedError('FINGERPRINT_INVALID_PATH', 'mod 目录为空，无法生成内容指纹');
  }
  const root = path.resolve(dir);
  let rootStat;
  try {
    rootStat = await fsp.lstat(root);
  } catch {
    throw codedError('FINGERPRINT_MISSING', 'mod 目录不存在或无法读取，无法生成内容指纹');
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw codedError('FINGERPRINT_NOT_DIR', '只能为普通 mod 目录生成内容指纹');
  }

  const files = [];
  const stack = [{ abs: root, rel: '' }];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(current.abs, { withFileTypes: true });
    } catch (e) {
      throw codedError('FINGERPRINT_READ_FAILED', '无法读取 mod 目录：' + e.message);
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const dirs = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue; // 不跟随符号链接 / Windows junction
      const rel = current.rel ? current.rel + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        dirs.push({ abs: path.join(current.abs, entry.name), rel });
        continue;
      }
      if (!entry.isFile()) continue;
      if (files.length >= LIMITS.maxEntries) {
        throw codedError('FINGERPRINT_TOO_LARGE', 'mod 文件超过 ' + LIMITS.maxEntries + ' 个，无法生成完整内容指纹');
      }
      let st;
      try {
        st = await fsp.lstat(path.join(current.abs, entry.name));
      } catch (e) {
        throw codedError('FINGERPRINT_READ_FAILED', '无法读取 mod 文件：' + e.message);
      }
      if (st.isSymbolicLink() || !st.isFile()) continue;
      files.push({ rel, abs: path.join(current.abs, entry.name), name: entry.name, size: st.size, behavior: isBehaviorFile(entry.name) });
    }
    for (let i = dirs.length - 1; i >= 0; i--) stack.push(dirs[i]);
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  let behaviorBytes = 0;
  for (const f of files) {
    if (!f.behavior) continue;
    behaviorBytes += f.size;
    if (behaviorBytes > LIMITS.maxHashedBytes) {
      throw codedError('FINGERPRINT_TOO_LARGE', '脚本 / 程序集 / 配置总大小超过 512 MB，无法生成内容指纹');
    }
  }

  const hash = crypto.createHash('sha256');
  hash.update(ALGORITHM + '\0', 'utf8');
  let hashedFiles = 0;
  let bytes = 0;
  for (const f of files) {
    if (!f.behavior) {
      hash.update('resource\0' + f.rel + '\0' + f.size + '\0', 'utf8');
      continue;
    }
    hash.update('behavior\0' + f.rel + '\0' + f.size + '\0', 'utf8');
    bytes += await hashFileInto(hash, f.abs, f.size);
    hash.update('\0', 'utf8');
    hashedFiles++;
  }

  return {
    fingerprint: hash.digest('hex'),
    algorithm: ALGORITHM,
    files: files.length,
    hashedFiles,
    bytes
  };
}

module.exports = {
  ALGORITHM,
  BEHAVIOR_EXTENSIONS,
  LIMITS,
  isBehaviorFile,
  fingerprintDirectory
};
