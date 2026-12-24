#!/usr/bin/env node
'use strict';

// Offline image reference auditor. No network requests, no default directory scanning.
const path = require('node:path');
const { read, imageIndex } = require('./read.cjs');

const REASONS = Object.freeze([
  'missing_evidence',
  'missing_ocr',
  'duplicate_evidence',
  'duplicate_ocr',
  'empty_ocr',
  'invalid_ocr',
]);

const ERR_INVALID_ARGS = '参数错误：请提供单个非空本地清单文件路径。';
const ERR_READ_FAILED = '读取失败：清单无法读取或格式无效。';

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function isSafeLocalFilePath(file) {
  if (typeof file !== 'string') return false;
  const trimmed = file.trim();
  if (!trimmed) return false;
  if (/[\x00-\x1f\x7f]/.test(file)) return false;
  if (/^[/\\]{2}/.test(file) || /^[/\\]{2}/.test(trimmed)) return false;
  if (/^~(?:$|[/\\])/.test(trimmed)) return false;
  if (trimmed.includes('://')) return false;
  if (trimmed.includes(':')) {
    if (!/^[a-zA-Z]:[/\\]/.test(trimmed) || trimmed.indexOf(':', 2) !== -1) {
      return false;
    }
  }
  const resolved = path.resolve(file);
  if (/^[/\\]{2}/.test(resolved)) return false;
  return true;
}

function audit(data) {
  if (!isPlainObject(data) || !Array.isArray(data.items)) {
    throw new Error('清单数据结构无效。');
  }

  const issues = [];

  for (let i = 0; i < data.items.length; i += 1) {
    const record = data.items[i];
    if (!isPlainObject(record)) {
      throw new Error('清单数据结构无效。');
    }

    const itemIndex = i + 1;
    const found = new Set();

    const detailImageUrls = record.detailImageUrls == null ? [] : record.detailImageUrls;
    if (!Array.isArray(detailImageUrls)) {
      throw new Error('清单数据结构无效。');
    }
    const { images, key } = imageIndex(record);
    const detailSet = new Set(images);

    // Legacy image numbers refer to this item's distinct detail images, starting at 1.
    // An explicit evidence array (even an empty one) takes priority, as in backup import.
    const numbered = record.evidence == null && Array.isArray(record.imageReview?.evidence);
    const evidence = numbered ? record.imageReview.evidence : record.evidence ?? [];
    if (!Array.isArray(evidence)) {
      throw new Error('清单数据结构无效。');
    }
    const seenEvidence = new Set();
    for (const ref of evidence) {
      const url = numbered ? (Number.isInteger(ref) ? images[ref - 1] : undefined) : key(ref);
      if (typeof url !== 'string' || !detailSet.has(url)) {
        found.add('missing_evidence');
      }
      if (typeof url === 'string') {
        if (seenEvidence.has(url)) {
          found.add('duplicate_evidence');
        } else {
          seenEvidence.add(url);
        }
      }
    }

    if (record.ocr != null) {
      if (!Array.isArray(record.ocr)) {
        found.add('invalid_ocr');
      } else {
        const seenOcr = new Set();
        for (const entry of record.ocr) {
          if (
            !isPlainObject(entry) ||
            typeof entry.url !== 'string' ||
            entry.url.trim().length === 0 || entry.url.length > 2000 ||
            typeof entry.text !== 'string' || entry.text.length > 6000
          ) {
            found.add('invalid_ocr');
            continue;
          }
          const url = key(entry.url);
          if (!detailSet.has(url)) {
            found.add('missing_ocr');
          }
          if (seenOcr.has(url)) {
            found.add('duplicate_ocr');
          } else {
            seenOcr.add(url);
          }
          if (entry.text.trim().length === 0) {
            found.add('empty_ocr');
          }
        }
      }
    }

    for (const reason of REASONS) {
      if (found.has(reason)) {
        issues.push({ item: itemIndex, reason });
      }
    }
  }

  return {
    items: data.items.length,
    issues,
  };
}

function main(argv = process.argv.slice(2)) {
  if (!Array.isArray(argv) || argv.length !== 1 || !isSafeLocalFilePath(argv[0])) {
    console.error(ERR_INVALID_ARGS);
    process.exitCode = 2;
    return;
  }

  let data;
  try {
    data = read(argv[0]);
  } catch {
    console.error(ERR_READ_FAILED);
    process.exitCode = 2;
    return;
  }

  let result;
  try {
    result = audit(data);
  } catch {
    console.error(ERR_READ_FAILED);
    process.exitCode = 2;
    return;
  }

  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.issues.length > 0 ? 1 : 0;
}

if (require.main === module) {
  main();
}

module.exports = {
  REASONS,
  audit,
  isSafeLocalFilePath,
};
