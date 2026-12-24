'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { audit, isSafeLocalFilePath, REASONS } = require('../tools/check-images.cjs');

const CLI_PATH = path.resolve(__dirname, '..', 'tools', 'check-images.cjs');

function makeItem(overrides = {}) {
  return {
    title: 'Synthetic Product',
    url: 'https://example.invalid/item/1',
    itemId: 'syn-1',
    selectedOptions: ['default'],
    ...overrides,
  };
}

function makeList(items, schema = 'pickbench/2') {
  return {
    schema,
    count: items.length,
    items,
  };
}

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
}

test('audit passes valid synthetic items and treats missing optional fields as empty', () => {
  const data = makeList([
    makeItem({
      detailImageUrls: ['https://img.example.invalid/1a.jpg', 'https://img.example.invalid/1b.jpg'],
      evidence: ['https://img.example.invalid/1a.jpg'],
      ocr: [{ url: 'https://img.example.invalid/1b.jpg', text: 'Synthetic OCR text' }],
    }),
    makeItem({
      itemId: 'syn-2',
      // detailImageUrls, evidence, ocr omitted
    }),
    makeItem({
      itemId: 'syn-3',
      detailImageUrls: [],
      evidence: [],
      ocr: [],
    }),
  ]);

  assert.deepEqual(audit(data), { items: 3, issues: [] });
});

test('audit detects all six fixed reasons once per item in deterministic order without leaking text or URLs', () => {
  const secretUrl = 'https://secret.example.invalid/private-url.jpg';
  const secretText = 'CONFIDENTIAL_OCR_CONTENT_12345';
  const validUrl = 'https://img.example.invalid/ok.jpg';

  const data = makeList([
    makeItem({
      detailImageUrls: [validUrl],
      evidence: [secretUrl, secretUrl, 'https://other.example.invalid/x.jpg'],
      ocr: [
        null,
        { url: validUrl },
        { url: '', text: secretText },
        { url: secretUrl, text: secretText },
        { url: secretUrl, text: '   \t\n\u3000' },
        { url: validUrl, text: '' },
      ],
    }),
  ]);

  const result = audit(data);
  assert.deepEqual(result, {
    items: 1,
    issues: REASONS.map((reason) => ({ item: 1, reason })),
  });

  // Ensure every issue has strictly { item, reason } keys and no URL or OCR text leaks
  for (const issue of result.issues) {
    assert.deepEqual(Object.keys(issue).sort(), ['item', 'reason']);
  }
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes(secretUrl), false);
  assert.equal(serialized.includes(secretText), false);
  assert.equal(serialized.includes(validUrl), false);
});

test('audit checks each item only against its own detailImageUrls and does not compare across items', () => {
  const imgA = 'https://img.example.invalid/a.jpg';
  const imgB = 'https://img.example.invalid/b.jpg';
  const sharedImg = 'https://img.example.invalid/shared.jpg';

  const data = makeList([
    makeItem({
      itemId: 'syn-1',
      detailImageUrls: [imgA, sharedImg],
      evidence: [imgA, sharedImg],
      ocr: [{ url: sharedImg, text: 'item 1 text' }],
    }),
    makeItem({
      itemId: 'syn-2',
      detailImageUrls: [imgB, sharedImg],
      // imgA belongs to item 1, NOT item 2 -> must report missing_evidence & missing_ocr
      // sharedImg is allowed on both items without being treated as cross-item duplicate
      evidence: [sharedImg, imgA],
      ocr: [
        { url: sharedImg, text: 'item 2 text' },
        { url: imgA, text: 'borrowed url' },
      ],
    }),
  ]);

  assert.deepEqual(audit(data), {
    items: 2,
    issues: [
      { item: 2, reason: 'missing_evidence' },
      { item: 2, reason: 'missing_ocr' },
    ],
  });
});

test('audit reports duplicate_evidence, duplicate_ocr, empty_ocr, and invalid_ocr individually', () => {
  const img1 = 'https://img.example.invalid/1.jpg';
  const data = makeList([
    makeItem({
      detailImageUrls: [img1],
      evidence: [img1, img1],
    }),
    makeItem({
      detailImageUrls: [img1],
      ocr: [
        { url: img1, text: 'first' },
        { url: img1, text: 'second' },
      ],
    }),
    makeItem({
      detailImageUrls: [img1],
      ocr: [{ url: img1, text: '   ' }],
    }),
    makeItem({
      detailImageUrls: [img1],
      ocr: [{ url: img1, text: 42 }],
    }),
    makeItem({
      detailImageUrls: [img1],
      ocr: 'not-an-array',
    }),
  ]);

  assert.deepEqual(audit(data), {
    items: 5,
    issues: [
      { item: 1, reason: 'duplicate_evidence' },
      { item: 2, reason: 'duplicate_ocr' },
      { item: 3, reason: 'empty_ocr' },
      { item: 4, reason: 'invalid_ocr' },
      { item: 5, reason: 'invalid_ocr' },
    ],
  });
});

test('audit treats missing detailImageUrls as empty so any evidence or ocr URL is missing', () => {
  const data = makeList([
    makeItem({
      evidence: ['https://img.example.invalid/only.jpg'],
      ocr: [{ url: 'https://img.example.invalid/only.jpg', text: 'ok' }],
    }),
  ]);

  assert.deepEqual(audit(data), {
    items: 1,
    issues: [
      { item: 1, reason: 'missing_evidence' },
      { item: 1, reason: 'missing_ocr' },
    ],
  });
});

test('isSafeLocalFilePath allows local paths and rejects empty, UNC, remote, and tilde paths', () => {
  assert.equal(isSafeLocalFilePath('list.json'), true);
  assert.equal(isSafeLocalFilePath('./sub/list.json'), true);
  assert.equal(isSafeLocalFilePath('C:\\temp\\list.json'), true);
  assert.equal(isSafeLocalFilePath('C:/temp/list.json'), true);

  assert.equal(isSafeLocalFilePath(''), false);
  assert.equal(isSafeLocalFilePath('   '), false);
  assert.equal(isSafeLocalFilePath(undefined), false);
  assert.equal(isSafeLocalFilePath('\\\\server\\share\\list.json'), false);
  assert.equal(isSafeLocalFilePath('//server/share/list.json'), false);
  assert.equal(isSafeLocalFilePath('\\\\?\\C:\\list.json'), false);
  assert.equal(isSafeLocalFilePath('\\\\.\\C:\\list.json'), false);
  assert.equal(isSafeLocalFilePath('https://example.invalid/list.json'), false);
  assert.equal(isSafeLocalFilePath('http://example.invalid/list.json'), false);
  assert.equal(isSafeLocalFilePath('file:///C:/list.json'), false);
  assert.equal(isSafeLocalFilePath('smb://server/share/list.json'), false);
  assert.equal(isSafeLocalFilePath('~/Downloads/list.json'), false);
  assert.equal(isSafeLocalFilePath('~\\Downloads\\list.json'), false);
  assert.equal(isSafeLocalFilePath('list.json\0.txt'), false);
});

test('CLI exits 0 for clean synthetic list, 1 for anomalous list, and 2 for arg/read errors without leaking paths', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pickbench-check-images-'));
  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const cleanFile = path.join(tmpDir, 'clean.json');
  fs.writeFileSync(
    cleanFile,
    JSON.stringify(
      makeList([
        makeItem({
          detailImageUrls: ['https://img.example.invalid/1.jpg'],
          evidence: ['https://img.example.invalid/1.jpg'],
          ocr: [{ url: 'https://img.example.invalid/1.jpg', text: 'hello' }],
        }),
      ])
    ),
    'utf8'
  );

  const cleanRun = runCli([cleanFile]);
  assert.equal(cleanRun.status, 0);
  assert.equal(cleanRun.stderr, '');
  assert.deepEqual(JSON.parse(cleanRun.stdout), { items: 1, issues: [] });

  // Relative path invocation: node tools/check-images.cjs clean.json
  const relRun = runCli(['clean.json'], { cwd: tmpDir });
  assert.equal(relRun.status, 0);
  assert.equal(relRun.stderr, '');
  assert.deepEqual(JSON.parse(relRun.stdout), { items: 1, issues: [] });

  const badFile = path.join(tmpDir, 'issues.json');
  const secretUrl = 'https://secret.example.invalid/never-print.jpg';
  const secretText = 'SECRET_TEXT_DO_NOT_ECHO';
  fs.writeFileSync(
    badFile,
    JSON.stringify(
      makeList(
        [
          makeItem({
            detailImageUrls: ['https://img.example.invalid/1.jpg'],
            evidence: [secretUrl],
            ocr: [
              null,
              { url: 'https://img.example.invalid/1.jpg', text: '' },
              { url: secretUrl, text: secretText },
            ],
          }),
        ],
        'tao-compare/1'
      )
    ),
    'utf8'
  );

  const badRun = runCli([badFile]);
  assert.equal(badRun.status, 1);
  assert.equal(badRun.stderr, '');
  assert.deepEqual(JSON.parse(badRun.stdout), {
    items: 1,
    issues: [
      { item: 1, reason: 'missing_evidence' },
      { item: 1, reason: 'missing_ocr' },
      { item: 1, reason: 'empty_ocr' },
      { item: 1, reason: 'invalid_ocr' },
    ],
  });
  assert.equal(badRun.stdout.includes(secretUrl), false);
  assert.equal(badRun.stdout.includes(secretText), false);
  assert.equal(badRun.stdout.includes(badFile), false);

  // Directory path rejected with exit 2 and no path leak
  const dirRun = runCli([tmpDir]);
  assert.equal(dirRun.status, 2);
  assert.equal(dirRun.stdout, '');
  assert.ok(dirRun.stderr.trim().length > 0);
  assert.equal(dirRun.stderr.includes(tmpDir), false);

  // Missing argument (must not search Downloads or cwd)
  const noArgRun = runCli([]);
  assert.equal(noArgRun.status, 2);
  assert.equal(noArgRun.stdout, '');
  assert.ok(noArgRun.stderr.trim().length > 0);

  // Extra argument rejected
  const extraArgRun = runCli([cleanFile, 'extra.json']);
  assert.equal(extraArgRun.status, 2);
  assert.equal(extraArgRun.stdout, '');
  assert.equal(extraArgRun.stderr.includes(cleanFile), false);
  assert.equal(extraArgRun.stderr.includes('extra.json'), false);

  // Empty, UNC, remote, tilde paths rejected without echoing raw path
  const forbiddenInputs = [
    '',
    '   ',
    '\\\\secret-host\\share\\list.json',
    '//secret-host/share/list.json',
    'https://secret.example.invalid/list.json',
    'file:///C:/secret/list.json',
    '~/Downloads/secret-list.json',
  ];
  for (const input of forbiddenInputs) {
    const res = runCli([input]);
    assert.equal(res.status, 2);
    assert.equal(res.stdout, '');
    assert.ok(res.stderr.trim().length > 0);
    if (input.trim()) {
      assert.equal(res.stderr.includes(input.trim()), false);
    }
  }

  // Non-existent local file exits 2 and does not leak path
  const missingMarker = path.join(tmpDir, 'unique-missing-path-marker.json');
  const missingRun = runCli([missingMarker]);
  assert.equal(missingRun.status, 2);
  assert.equal(missingRun.stdout, '');
  assert.ok(missingRun.stderr.trim().length > 0);
  assert.equal(missingRun.stderr.includes('unique-missing-path-marker'), false);
  assert.equal(missingRun.stderr.includes(tmpDir), false);

  // Malformed JSON file exits 2 and does not leak path
  const brokenFile = path.join(tmpDir, 'unique-broken-marker.json');
  fs.writeFileSync(brokenFile, '{not valid json', 'utf8');
  const brokenRun = runCli([brokenFile]);
  assert.equal(brokenRun.status, 2);
  assert.equal(brokenRun.stdout, '');
  assert.ok(brokenRun.stderr.trim().length > 0);
  assert.equal(brokenRun.stderr.includes('unique-broken-marker'), false);
});
