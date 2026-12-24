'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {harness}=require('./harness.cjs');
const {samples}=require('./export-samples.cjs');

function parsed(api,items){
  return api.parseBackup({schema:'pickbench/2',count:items.length,items});
}
function expand(text,n){
  const missing=[];
  if(text!=='无') for(const part of text.split('、')){
    assert.match(part,/^(?:\d{2}|100)(?:–(?:\d{2}|100))?$/);
    const [lo,hi=lo]=part.split('–').map(Number);
    assert.ok(lo>0 && hi<=n && lo<=hi);
    for(let x=lo;x<=hi;x++)missing.push(x);
  }
  return missing;
}
function verify(api,items,sparse){
  const rows=parsed(api,items),n=rows.length;
  const expected=api.matrix(rows);
  const dom=new JSDOM(api.report(rows));
  try{
    const d=dom.window.document;
    assert.equal(d.querySelector('details,script,img,iframe,object,[hidden]'),null);
    assert.equal(!!d.querySelector('table.compact'),sparse);
    const nav=d.querySelectorAll('nav a');
    assert.equal(nav.length,n);
    rows.forEach((p,i)=>{
      assert.equal(Number(nav[i].querySelector('b').textContent),i+1);
      const article=d.querySelector(nav[i].getAttribute('href'));
      assert.ok(article.querySelector('h3').textContent.includes(p.title));
      assert.deepEqual(Array.from(article.querySelectorAll('a[target]'),a=>a.href),[p.url,...p.detailImageUrls]);
      assert.deepEqual(Array.from(article.querySelectorAll('.ocr-label + pre'),e=>e.textContent),Array.from(p.ocr,r=>r.text));
    });
    const ordinary=expected.filter(f=>!sparse||f.kind!=='attr');
    const lineCount=new Map();
    for(const table of d.querySelectorAll('table.compare')){
      const start=Number(table.dataset.start)-1;
      const cols=[...table.tHead.rows[0].cells].slice(1);
      assert.ok(start>=0 && start<n && start%4===0);
      assert.equal(cols.length,Math.min(n-start,4));
      cols.forEach((c,j)=>{
        assert.equal(Number(c.querySelector('b').textContent),start+j+1);
        assert.equal(c.querySelector('div').textContent,rows[start+j].title);
      });
      const lines=table.tBodies[0].rows;
      assert.ok(lines.length<=40);
      let at=lineCount.get(start)||0;
      for(const line of lines){
        const f=ordinary[at++];
        assert.equal(line.dataset.kind,f.kind);
        assert.equal(line.cells[0].textContent,(f.kind==='attr'?'参数 · ':'')+f.name);
        assert.equal(line.cells.length,cols.length+1);
        for(let j=0;j<cols.length;j++){
          const cell=line.cells[j+1],v=f.values[start+j];
          assert.equal(cell.classList.contains('missing'),!v);
          // HTML parsing normalizes CRLF and CR to LF.
          assert.equal(cell.textContent,(v||'未提供').replace(/\r\n?/g,'\n'));
        }
      }
      lineCount.set(start,at);
    }
    assert.deepEqual([...lineCount],Array.from({length:Math.ceil(n/4)},(_,i)=>[4*i,ordinary.length]));
    if(sparse){
      const attrs=expected.filter(f=>f.kind==='attr');
      let at=0;
      for(const body of d.querySelectorAll('table.compact tbody')){
        assert.ok(body.rows.length<=40);
        for(const row of body.rows){
          const f=attrs[at++];
          assert.equal(row.cells[0].textContent,f.name);
          const values=Array.from(row.cells[1].children,c=>[Number(c.firstElementChild.textContent),c.lastChild.data.slice(1)]);
          assert.deepEqual(values,Array.from(f.values,(v,i)=>[i+1,v]).filter(([,v])=>v));
          assert.deepEqual(expand(row.cells[2].textContent,n),Array.from(f.values,(v,i)=>v?0:i+1).filter(Boolean));
        }
      }
      assert.equal(at,attrs.length);
    }
  } finally {dom.window.close();}
}
test('ordinary blocks and sparse ranges reconstruct every field and product in matrix order',t=>{
  const f=harness();t.after(f.finish);
  verify(f.api,samples('edge'),false);
  const items=samples('wide').slice(0,9);
  for(const p of items)p.title='重复标题';
  verify(f.api,items,false);
  const sparse=samples('sparse').slice(0,20);
  sparse.forEach((p,i)=>{
    p.attributes=Object.fromEntries(Object.entries(p.attributes).slice(0,15));
    p.note='原始备注'+i;
    p.attributes['备注']='—';
    if([0,3,5,19].includes(i))p.attributes['</th><script>']='0';
    if(i===2)p.attributes[' 规格 & ']='未提供';
  });
  verify(f.api,sparse,true);
});
test('compact mode requires more than 4,000 slots and at least 70% missing',t=>{
  const f=harness();t.after(f.finish);
  const items=samples('sparse').slice(0,10);
  for(const p of items)p.attributes=Object.fromEntries(Object.entries(p.attributes).slice(0,40));
  const compact=rows=>f.api.report(parsed(f.api,rows)).includes('class="compact"');
  assert.equal(compact(items),false);
  items[0].attributes.extra='1';
  assert.equal(compact(items),true);
  const threshold=samples('small').concat(samples('mixed').slice(3,20));
  threshold.forEach((p,i)=>{
    p.attributes={};
    for(let j=0;j<250;j++)if((i+j)%20<6)p.attributes['键'+j]='值';
  });
  assert.equal(compact(threshold),true);
  threshold[0].attributes['键6']='另一个值';
  assert.equal(compact(threshold),false);
});
test('100 × 100 disjoint attributes retain all values and 990,000 missing positions without a dense DOM',t=>{
  const f=harness();t.after(f.finish);
  const rows=parsed(f.api,samples('sparse'));
  const html=f.api.report(rows);
  assert.equal(html.match(/class="compact"/g).length,250);
  const lines=html.matchAll(/<tr><th scope="row">([^<]+)<\/th><td><div><b>(\d+)<\/b> ([^<]+)<\/div><\/td><td>([^<]+)<\/td><\/tr>/g);
  let count=0;
  for(const [i,row] of rows.entries()){
    const gaps=Array.from({length:100},(_,j)=>j+1).filter(x=>x!==i+1);
    for(const [key,value] of Object.entries(row.attributes)){
      const [,name,number,text,missing]=lines.next().value;
      assert.deepEqual([name,Number(number),text],[key,i+1,value]);
      assert.deepEqual(expand(missing,100),gaps);
      count++;
    }
  }
  assert.equal(count,10000);
  assert.ok(lines.next().done);
});
