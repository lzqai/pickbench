'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {harness}=require('./harness.cjs');
const demo=require('../examples/demo.json');

function setup(t){
  const f=harness();t.after(f.finish);
  const rows=f.api.parseBackup(demo);
  rows[0].shop='虚构店';rows[0].note='私用 <img src="x"> & "引号"\n换行';
  rows[0].imageReview={notes:'图中标注',unknown:['核实领口']};
  rows[2].group='其他组';
  f.api.writeChanges(rows);f.click('list');
  const groups=f.get('#groups');
  groups.value=rows[0].group;groups.dispatchEvent(new f.w.Event('change',{bubbles:true}));
  f.text=()=>f.get('#ai-text').textContent;
  return f;
}
const payload=text=>JSON.parse(text.slice(text.indexOf('\n')+1));

test('default copy matches the published example and excludes both optional keys',t=>{
  const f=harness();t.after(f.finish);
  const example=readFileSync(require.resolve('../examples/copy-for-ai.txt'),'utf8').trimEnd();
  const rows=f.api.parseBackup(demo);
  assert.equal(f.api.toAI(rows),example);
  f.api.writeChanges(rows);f.click('list');f.click('ai');
  assert.equal(f.get('#ai-text').textContent,example);
  assert.equal(f.clip(),undefined);
  f.click('copy-ai');assert.equal(f.clip(),example);
});

test('copy scope follows the group, not the table filter; only explicit fields are included',t=>{
  const f=setup(t), before=JSON.stringify([...f.storage]);
  for(const mode of [1,2]){
    f.click('mode',mode);assert.doesNotMatch(f.get('tbody').textContent,/领型/);
    for(const notes of [false,true])for(const links of [false,true]){
      const previous=f.clip();f.click('ai');
      assert.equal(f.get('#ai-notes').checked,false);assert.equal(f.get('#ai-links').checked,false);
      assert.doesNotMatch(f.text(),/私用|叠穿备选|商品链接|备注|https:/);
      if(notes)f.get('#ai-notes').click();
      if(links)f.get('#ai-links').click();
      assert.equal(f.clip(),previous);
      const text=f.text(), rows=payload(text);
      assert.equal(rows.length,2);assert.equal(rows[0].参数.领型,'圆领');
      assert.equal(rows[0].图片结论,'图中标注');assert.ok(rows[0].待核实.includes('核实领口'));
      for(const row of rows){
        assert.equal('备注' in row,notes);assert.equal('商品链接' in row,links);
      }
      if(notes)assert.equal(rows[0].备注,f.api.readAll()[0].note);
      if(links){assert.equal(rows[0].商品链接,demo.items[0].url);assert.equal(rows[1].商品链接,'示例数据');}
      assert.equal(f.get('#ai-text img, #ai-text a'),null);
      f.click('copy-ai');assert.equal(f.clip(),text);
      assert.equal(f.get('#groups').value,demo.items[0].group);
      assert.equal(f.get('.chosen').dataset.mode,mode===1?'diff':'todo');
    }
  }
  assert.equal(JSON.stringify([...f.storage]),before);
});

test('cancel, Escape and close discard choices without touching the previous clipboard',t=>{
  const f=setup(t);f.click('ai');f.click('copy-ai');const first=f.clip();
  for(const action of ['back','escape','close']){
    f.click('ai');f.get('#ai-notes').click();f.get('#ai-links').click();
    if(action==='escape')f.get('dialog').dispatchEvent(new f.w.Event('cancel',{cancelable:true}));
    else f.click(action);
    if(action==='close')f.click('list');
    assert.ok(f.get('[data-do="ai"]'));assert.equal(f.clip(),first);
    f.click('ai');assert.equal(f.text(),first);f.click('back');
  }
});

test('unchecking removes optional fields immediately and unrelated groups do not interrupt copying',t=>{
  const f=setup(t);f.click('ai');
  const initial=f.text();
  f.get('#ai-links').click();f.get('#ai-notes').click();
  assert.equal(f.shadow.querySelectorAll('#ai-text mark').length,4);
  f.get('#ai-notes').click();f.get('#ai-links').click();
  assert.equal(f.text(),initial);assert.equal(f.get('[data-do="ai-next"]').hidden,true);
  f.api.writeChanges([{...f.api.readAll()[2],note:'其他组的新备注'}]);
  f.click('copy-ai');assert.equal(f.clip(),initial);
});

test('stale group blocks writing and a clipboard error preserves the preview for retry',t=>{
  const f=setup(t);f.click('ai');f.get('#ai-notes').click();
  f.api.writeChanges([{...f.api.readAll()[0],note:'其他标签页更新'}]);
  f.click('copy-ai');assert.equal(f.clip(),undefined);
  assert.match(f.get('#message').textContent,/重新核对/);
  f.click('ai');assert.doesNotMatch(f.text(),/其他标签页更新/);
  f.get('#ai-notes').click();const text=f.text();assert.match(text,/其他标签页更新/);
  const write=f.w.GM_setClipboard;
  f.w.GM_setClipboard=()=>{throw Error('拒绝写入')};
  f.click('copy-ai');assert.equal(f.clip(),undefined);assert.equal(f.text(),text);
  assert.match(f.get('#message').textContent,/复制失败/);
  f.w.GM_setClipboard=write;f.click('copy-ai');assert.equal(f.clip(),text);
});
