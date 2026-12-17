/**
 * 安全检查白名单：把用户确认安全的 mod 记在 userData/security/whitelist.json。
 *
 * 设计边界：
 *  - 白名单是用户自己的标记，不是安全认证；不会修改 mod 文件或跳过扫描。
 *  - key 与安全报告的 key 一致：workshop:<数字> / local:<目录名> / dlc:<目录名>。
 *  - 批量添加按 key 去重，重复添加不改变原来的 addedAt；显示名可刷新。
 *  - 纯 Node、目录参数由调用方传入，便于在临时目录里做自检。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_KEY_LENGTH = 320;
const MAX_NAME_LENGTH = 160;
const MAX_BATCH = 5000;

function normalizeKey(value) {
  if (typeof value !== 'string') return '';
  const key = value.trim();
  if (!key || key.length > MAX_KEY_LENGTH || /[\u0000-\u001f\u007f]/.test(key)) return '';
  if (!/^(?:workshop:\d+|local:.+|dlc:.+)$/.test(key)) return '';
  return key;
}

function cleanName(value, fallback) {
  const name = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return name || fallback;
}

function emptyData() {
  return { version: 1, items: [] };
}

function loadData(filePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(String(filePath), 'utf8'));
    const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : [];
    const items = [];
    const seen = new Set();
    for (const e of list) {
      if (!e || typeof e !== 'object') continue;
      const key = normalizeKey(e.key);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      items.push({
        key,
        name: cleanName(e.name, key),
        addedAt: Number.isFinite(e.addedAt) ? e.addedAt : 0
      });
    }
    return { version: 1, items };
  } catch {
    // 没有文件 / 文件损坏都从空名单开始；写入时再如实报错。
    return emptyData();
  }
}

function saveData(filePath, data) {
  const f = String(filePath);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ version: 1, items: data.items }, null, 2), 'utf8');
}

function getWhitelist(filePath) {
  return loadData(filePath).items;
}

function addWhitelist(filePath, entries) {
  if (!Array.isArray(entries)) throw new Error('白名单条目必须是数组');
  if (entries.length > MAX_BATCH) throw new Error('单次白名单批量不能超过 ' + MAX_BATCH + ' 项');

  const data = loadData(filePath);
  const byKey = new Map(data.items.map((x) => [x.key, x]));
  let changed = false;
  let nextAt = Date.now();

  for (const raw of entries) {
    const isObj = raw && typeof raw === 'object';
    const key = normalizeKey(isObj ? raw.key : raw);
    if (!key) continue;
    const hasName = isObj && typeof raw.name === 'string' && cleanName(raw.name, '') !== '';
    const existing = byKey.get(key);
    if (existing) {
      if (hasName) {
        const name = cleanName(raw.name, key);
        if (existing.name !== name) { existing.name = name; changed = true; }
      }
      continue;
    }
    const name = hasName ? cleanName(raw.name, key) : key;
    const item = { key, name, addedAt: nextAt++ };
    byKey.set(key, item);
    data.items.push(item);
    changed = true;
  }

  if (changed) saveData(filePath, data);
  return data.items;
}

function removeWhitelist(filePath, keys) {
  const list = Array.isArray(keys) ? keys : [keys];
  const drop = new Set(list.map(normalizeKey).filter(Boolean));
  if (!drop.size) return getWhitelist(filePath);
  const data = loadData(filePath);
  const before = data.items.length;
  data.items = data.items.filter((x) => !drop.has(x.key));
  if (data.items.length !== before) saveData(filePath, data);
  return data.items;
}

module.exports = { getWhitelist, addWhitelist, removeWhitelist, normalizeKey, MAX_BATCH };
