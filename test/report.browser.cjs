'use strict';
// Offline A/B benchmark. Read the release from local Git without changing the worktree.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const {samples}=require('./export-samples.cjs');
const root=path.resolve(__dirname,'..');
const current=fs.readFileSync(path.join(root,'pickbench.user.js'),'utf8');
const base=execFileSync('git',['show','a9a5e2fed072568b14c757c312cf7c7fbab4a1c2:pickbench.user.js'],{cwd:root,encoding:'utf8',windowsHide:true});
const reports=path.resolve('reports');
fs.mkdirSync(reports,{recursive:true});
const out=fs.mkdtempSync(path.join(reports,'print-check-'));
const rounds=process.argv.includes('--quick')?2:10;
function serializer(src){
  function cut(start,end){
    const a=src.indexOf(start),b=src.indexOf(end,a+1);
    if(a<0||b<0)throw Error('Check script version');
    return src.slice(a,b);
  }
  const api=new Function(["'use strict';",cut('const VERSION =','const skip ='),
    cut('function productURL(','const currentProduct ='),cut('function assert(','const readAll ='),
    cut('const evidenceNumbers =','function toAI('),'return {parseBackup,report};'].join('\n'))();
  return items=>{
    const keys=new Set(items.flatMap(p=>Object.keys(p.attributes)));
    assert.ok((keys.size+13)*items.length<=15000);
    const rows=api.parseBackup({schema:'pickbench/2',count:items.length,items});
    return api.report(rows);
  };
}
const render={old:serializer(base),now:serializer(current)};
function fixture(n,k,unique=false,proof=false){
  return Array.from({length:n},(_,i)=>{
    const itemId=String(930000+i),attributes={};
    for(let j=0;j<k;j++)attributes[(unique?'款'+i:'')+'参数'+j]='值'+j;
    const item={itemId,url:'https://item.taobao.com/item.htm?id='+itemId,title:'虚构样品'+(i+1),attributes,
      group:'样例',price:10+i,selectedOptions:['蓝色'],capturedAt:'2026-01-01T00:00:00Z'};
    if(proof){
      item.note='NOTE'+i+'START'+'长备注'.repeat(850)+'NOTE'+i+'END';
      item.detailImageUrls=Array.from({length:6},(_,j)=>'https://img.test.alicdn.com/mock-'+i+'-'+j+'.jpg');
      item.evidence=[item.detailImageUrls[2]];
      item.imageReview={evidence:[1],notes:'REVIEW'+i};
      item.ocr=item.detailImageUrls.map((url,j)=>({url,text:'OCR'+i+'X'+j+'START'+'核对文字示例'.repeat(200)+'OCR'+i+'X'+j+'END'}));
    }
    return item;
  });
}
const references=fixture(3,12,false,true);
// Reopen the file without the application. Compare each product's actual values,
// links, review JSON and OCR against the old report, ignoring table order.
async function compareFiles(context,name,items){
  const page=await context.newPage();
  const url=pathToFileURL(path.join(out,name+'.html')).href;
  await page.route(url,r=>r.continue());
  function contents(){
    const sources=Array.from(document.querySelectorAll('details,article.source'),el=>({
      links:Array.from(el.querySelectorAll('a[target]'),a=>[a.textContent,a.href]),
      text:Array.from(el.querySelectorAll('p,pre'),e=>e.textContent),
      values:[]
    }));
    for(const table of document.querySelectorAll('table:not(.compact)')){
      const start=Number(table.dataset.start||1)-1;
      for(const row of table.tBodies[0].rows){
        const field=row.cells[0].textContent.replace(/^参数 · /,'');
        for(let j=1;j<row.cells.length;j++){
          const cell=row.cells[j];
          const missing=table.dataset.start ? cell.classList.contains('missing') : cell.textContent==='—';
          if(!missing)sources[start+j-1].values.push([field,cell.textContent]);
        }
      }
    }
    for(const row of document.querySelectorAll('.compact tbody tr')){
      for(const div of row.cells[1].children){
        sources[Number(div.firstElementChild.textContent)-1].values.push([row.cells[0].textContent,div.lastChild.data.slice(1)]);
      }
    }
    for(const source of sources)source.values.sort();
    return sources;
  }
  try{
    await page.setContent(render.old(items));
    const before=await page.evaluate(contents);
    await page.goto(url);
    assert.deepEqual(await page.evaluate(contents),before);
    if(name==='sparse-now'){
      await page.locator('nav a').last().click();
      assert.equal(await page.evaluate(()=>location.hash),'#source-20');
      await page.locator('#source-20 .back').click();
      assert.equal(await page.evaluate(()=>location.hash),'#top');
    }
  } finally {await page.close();}
}
async function capacity(){
  for(let i=0;i<15&&os.freemem()<1073741824;i++)await new Promise(r=>setTimeout(r,1000));
  assert.ok(os.freemem()>=1073741824,'Insufficient free memory');
}
async function run(){
  console.log(out);
  await capacity();
  const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser=await chromium.launch({headless:true,executablePath:process.env.PICKBENCH_CHROMIUM||(fs.existsSync(chrome)?chrome:undefined)});
  const errors=[];
  const data={sha256:createHash('sha256').update(current).digest('hex'),version:browser.version(),rounds,cases:[]};
  const context=await browser.newContext({offline:true,javaScriptEnabled:false,viewport:{width:1280,height:862},locale:'zh-CN'});
  await context.route('**/*',r=>{errors.push('unexpected request');return r.abort();});
  async function measure(html,old,save,format='A4'){
    await capacity();
    const page=await context.newPage();
    try{
      if(save && !old) fs.writeFileSync(path.join(out,save+'.html'),html);
      const start=performance.now();
      await page.setContent(html,{waitUntil:'load',timeout:15000});
      await page.evaluate(()=>document.querySelector('table').offsetHeight);
      const laid=performance.now();
      // Compare complete prints. The old template requires manually opening all disclosures.
      if(old) await page.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true));
      const shape=await page.evaluate(()=>({
        cells:document.querySelectorAll('td').length,sources:document.querySelectorAll('details[open],article.source').length,
        hidden:Array.from(document.querySelectorAll('pre')).filter(e=>e.getClientRects().length===0).length,
        nodes:document.getElementsByTagName('*').length
      }));
      const print=performance.now();
      const pdf=await page.pdf({format,margin:{top:'10mm',bottom:'10mm',left:'10mm',right:'10mm'}});
      const end=performance.now();
      if(save) fs.writeFileSync(path.join(out,save+'.pdf'),pdf);
      const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
      const session=await context.newCDPSession(page);
      const {usedSize,embedderHeapUsedSize}=await session.send('Runtime.getHeapUsage');
      await session.detach();
      if(save==='proof'){
        assert.equal(shape.hidden,0);
        assert.equal(shape.sources,3);
        assert.ok(pdf.toString('latin1').includes('img.test.alicdn.com'));
        await page.setViewportSize({width:320,height:700});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await page.screenshot({path:path.join(out,'mobile.png')});
        await page.locator('nav a').first().click();
        assert.equal(await page.evaluate(()=>location.hash),'#source-01');
      }
      return {...shape,open:+(laid-start).toFixed(2),print:+(end-print).toFixed(2),pages,usedSize,embedderHeapUsedSize};
    } finally {await page.close();}
  }
  try{
    await measure(render.old(fixture(3,12)),true);
    await measure(render.now(fixture(3,12)),false);
    for(const [id,items] of [['sparse',fixture(20,35,true)],['small',fixture(3,12)]]){
      const html={old:render.old(items),now:render.now(items)};
      const runs={old:[],now:[]};
      for(let i=0;i<rounds;i++){
        for(const version of i%2?['now','old']:['old','now']){
          const row=await measure(html[version],version==='old',i===0?id+'-'+version:null);
          assert.equal(row.sources,items.length);
          runs[version].push(row);
          console.log(id,version,i+1,row.open,row.print,row.pages);
        }
      }
      const medians={};
      for(const metric of ['open','print']){
        const median=v=>{
          const ms=runs[v].map(r=>r[metric]).sort((a,b)=>a-b);
          return (ms[rounds/2]+ms[rounds/2-1])/2;
        };
        const old=median('old'),now=median('now');
        medians[metric]={old,now,reduction:+((1-now/old)*100).toFixed(1)};
      }
      console.log(id,medians);
      data.cases.push({id,medians,runs});
    }
    data.proof=await measure(render.now(references),false,'proof');
    data.letter=await measure(render.now(references),false,'letter','Letter');
    data.wide=await measure(render.now(fixture(60,12)),false,'wide');
    data.edge=await measure(render.now(samples('edge')),false,'edge');
    for(const [id,items] of [['sparse-now',fixture(20,35,true)],['wide',fixture(60,12)],['proof',references],['edge',samples('edge')]]){
      await compareFiles(context,id,items);
      console.log('PASS offline file and content parity',id);
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(out,'timing.json'),JSON.stringify(data,null,2));
    console.log('PDF checks',data.proof,data.letter,data.wide);
    if(rounds>=10){
      const [large,small]=data.cases.map(c=>c.medians);
      assert.ok(large.open.reduction>=30 && large.print.reduction>=40,'Sparse performance targets');
      assert.ok(small.open.now-small.open.old<=20 && small.print.now-small.print.old<=20,'Small report regression');
    }
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
