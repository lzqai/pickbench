'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {harness}=require('./harness.cjs');

const a='https://img.test.alicdn.com/a.jpg', b='https://img.test.alicdn.com/b.jpg';
function sample(id, evidence, oldNumbers) {
  return {
    title:'演示商品 '+id,itemId:String(id),url:'https://item.taobao.com/item.htm?id='+id,
    capturedAt:'2026-12-24T00:00:00Z',detailImageUrls:[a+'?demo=1',a,b],evidence,
    imageReview:{notes:'示例 <图> & 备注',evidence:oldNumbers}
  };
}

test('HTML references and review numbers agree after changing, clearing or restoring evidence',t=>{
  const f=harness();t.after(f.finish);
  const items=[sample(11,[b],[1]),sample(12,[],[1]),sample(13,undefined,[3]),sample(14,undefined,[2,2,1])];
  for(const schema of ['tao-compare/1','pickbench/2']) {
    const rows=f.api.parseBackup({schema,count:items.length,items});
    const before=JSON.stringify(rows);
    const doc=new JSDOM(f.api.report(rows));t.after(()=>doc.window.close());
    assert.equal(doc.window.document.querySelector('details,[hidden]'),null);
    const records=[...doc.window.document.querySelectorAll('article.source')];
    assert.equal(records.length,4);
    const expected=[[2],[],[],[2,1]];
    for(const [i,record] of records.entries()) {
      const review=JSON.parse(record.querySelector('pre').textContent);
      assert.deepEqual(review.evidence,expected[i]);
      assert.equal(review.notes,items[i].imageReview.notes);
      const marked=[...record.querySelectorAll('a')].filter(el=>el.textContent.startsWith('✓'));
      assert.deepEqual(marked.map(el=>el.textContent),expected[i].slice().sort().map(n=>'✓ 图 '+n));
    }
    assert.equal(JSON.stringify(rows),before);
  }
});

test('reopening the editor shows the same saved evidence numbers as the report and AI preview',t=>{
  const f=harness();t.after(f.finish);
  f.api.writeChanges([sample(15,[a],[1])]);
  f.click('list');f.click('amend');
  f.get('input.evidence[value="0"]').click();
  f.get('input.evidence[value="1"]').click();
  f.click('save');f.click('amend');
  const rows=f.api.readAll();
  const report=new JSDOM(f.api.report(rows));t.after(()=>report.window.close());
  assert.deepEqual(JSON.parse(f.get('.details pre').textContent).evidence,[2]);
  assert.deepEqual(JSON.parse(report.window.document.querySelector('article.source pre').textContent).evidence,[2]);
  const text=f.api.toAI(rows);
  assert.deepEqual(JSON.parse(text.slice(text.indexOf('\n')+1))[0].已核对图片序号,[2]);
  assert.deepEqual([...rows[0].imageReview.evidence],[1]);
});
