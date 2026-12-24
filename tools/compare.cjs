#!/usr/bin/env node
'use strict';
// Offline list comparator. No browser access, network requests, or directory scanning.
const path = require('node:path');
const { read, productDefaults, productRoute, priceFields } = require('./read.cjs');

const ERR_USAGE = '用法错误：请传入两个本地清单文件路径。';
const ERR_INVALID_PATH = '路径无效：仅支持非空本地文件路径。';
const ERR_READ_FAILED = '读取清单失败：请检查本地清单文件与格式。';
const ERR_INVALID_LIST = '清单结构无效：缺少商品列表。';
const ERR_INVALID_IDENTITY = '清单比较失败：存在无效的商品身份。';
const ERR_DUPLICATE_KEY = '清单比较失败：同一清单存在重复的商品匹配键。';
const ERR_COMPARE_FAILED = '清单比较失败。';

const currencies = new Set(['CNY', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'HKD']);

class CompareError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CompareError';
  }
}

const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
// Apply the import limits before trimming. A malformed price can still be
// inspected offline, but should never be reported as a price change.
const comparableAmount = item => item.priceRange == null &&
  typeof item.price === 'number' && item.price >= 0 && item.price <= 1e10 &&
  (item.currency == null || (typeof item.currency === 'string' && item.currency.length <= 4)) &&
  (item.priceLabel == null || (typeof item.priceLabel === 'string' && item.priceLabel.length <= 60));

function isSafeLocalFilePath(file) {
  if (typeof file !== 'string') return false;
  const trimmed = file.trim();
  if (!trimmed || file.includes('\0')) return false;
  if (/^[\\/]{2}/.test(file) || /^[\\/]{2}/.test(trimmed)) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(file) || /^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(trimmed)) return false;
  if (/^~(?:[\\/]|$)/.test(file) || /^~(?:[\\/]|$)/.test(trimmed)) return false;
  const resolved = path.resolve(file);
  if (/^[\\/]{2}/.test(resolved)) return false;
  return true;
}

function extractItems(list) {
  if (Array.isArray(list)) return list;
  if (isPlainObject(list) && Array.isArray(list.items)) return list.items;
  throw new CompareError(ERR_INVALID_LIST);
}

function normalizeOptions(item) {
  const hasCaptured =
    Object.prototype.hasOwnProperty.call(item, 'capturedOptions') &&
    item.capturedOptions !== undefined;
  const raw = hasCaptured ? item.capturedOptions : item.selectedOptions;
  if (!Array.isArray(raw) || raw.length > 16) {
    throw new CompareError(ERR_INVALID_IDENTITY);
  }
  // Mirror the userscript's strings() before identity(): trim and deduplicate first.
  const options = new Set();
  for (const opt of raw) {
    if (typeof opt !== 'string' || opt.length > 160) {
      throw new CompareError(ERR_INVALID_IDENTITY);
    }
    const trimmed = opt.trim();
    if (trimmed) options.add(trimmed);
  }
  return [...options].map(opt => opt
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ue000-\uf8ff]/g, ' ')
    .replace(/\s+/g, ' ').trim()).sort();
}

function buildKey(item) {
  if (!isPlainObject(item)) {
    throw new CompareError(ERR_INVALID_IDENTITY);
  }
  if (typeof item.url !== 'string' || item.url.trim() === '') {
    throw new CompareError(ERR_INVALID_IDENTITY);
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(item.url);
  } catch {
    throw new CompareError(ERR_INVALID_IDENTITY);
  }
  if ((parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') || !parsedUrl.hostname) {
    throw new CompareError(ERR_INVALID_IDENTITY);
  }

  if (
    typeof item.itemId !== 'string' ||
    item.itemId.length === 0 ||
    item.itemId.trim() !== item.itemId ||
    /[\r\n\0]/.test(item.itemId)
  ) {
    throw new CompareError(ERR_INVALID_IDENTITY);
  }

  let skuId = '';
  if (item.skuId !== undefined && item.skuId !== null) {
    if (
      typeof item.skuId !== 'string' ||
      (item.skuId !== '' && item.skuId.trim() !== item.skuId) ||
      /[\r\n\0]/.test(item.skuId)
    ) {
      throw new CompareError(ERR_INVALID_IDENTITY);
    }
    skuId = item.skuId;
  }

  const options = normalizeOptions(item);
  const host = productDefaults(item, parsedUrl)?.hostname ?? parsedUrl.hostname;
  return JSON.stringify([host, item.itemId, skuId, options]);
}

function comparePrice(beforeItem, afterItem) {
  if (!comparableAmount(beforeItem) || !comparableAmount(afterItem)) {
    return 'incomparable';
  }
  // A matching host and recorded IDs can hide a conflicting product link.
  // Preserve explicit-price comparisons for pairs from unrecognized stores.
  const beforeRoute = productRoute(beforeItem), afterRoute = productRoute(afterItem);
  if ((beforeRoute || afterRoute) && !(beforeRoute?.matches && afterRoute?.matches)) {
    return 'incomparable';
  }
  const before = priceFields(beforeItem), after = priceFields(afterItem);
  if (!currencies.has(before.currency) || before.currency !== after.currency) {
    return 'incomparable';
  }
  if (before.priceLabel?.replace(/\s+/g, ' ') !== after.priceLabel?.replace(/\s+/g, ' ')) {
    return 'incomparable';
  }
  if (afterItem.price > beforeItem.price) return 'up';
  if (afterItem.price < beforeItem.price) return 'down';
  return 'same';
}

function indexItems(items) {
  const map = new Map();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const key = buildKey(item);
    if (map.has(key)) {
      throw new CompareError(ERR_DUPLICATE_KEY);
    }
    map.set(key, { row: i + 1, item });
  }
  return map;
}

function compare(before, after) {
  const beforeItems = extractItems(before);
  const afterItems = extractItems(after);

  const beforeIndex = indexItems(beforeItems);
  const afterIndex = indexItems(afterItems);

  const added = [];
  const matched = [];

  for (const [key, afterEntry] of afterIndex.entries()) {
    const beforeEntry = beforeIndex.get(key);
    if (!beforeEntry) {
      added.push(afterEntry.row);
    } else {
      matched.push({
        before: beforeEntry.row,
        after: afterEntry.row,
        status: comparePrice(beforeEntry.item, afterEntry.item),
      });
    }
  }

  const removed = [];
  for (const [key, beforeEntry] of beforeIndex.entries()) {
    if (!afterIndex.has(key)) {
      removed.push(beforeEntry.row);
    }
  }

  return { added, removed, matched };
}

function runCli(argv) {
  if (argv.length !== 2) {
    console.error(ERR_USAGE);
    process.exitCode = 1;
    return;
  }

  const [beforeFile, afterFile] = argv;
  if (!isSafeLocalFilePath(beforeFile) || !isSafeLocalFilePath(afterFile)) {
    console.error(ERR_INVALID_PATH);
    process.exitCode = 1;
    return;
  }

  let beforeData;
  let afterData;
  try {
    beforeData = read(beforeFile);
    afterData = read(afterFile);
  } catch {
    console.error(ERR_READ_FAILED);
    process.exitCode = 1;
    return;
  }

  try {
    const result = compare(beforeData, afterData);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(err instanceof CompareError ? err.message : ERR_COMPARE_FAILED);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  runCli(process.argv.slice(2));
}

module.exports = { compare, buildKey, isSafeLocalFilePath, CompareError };
