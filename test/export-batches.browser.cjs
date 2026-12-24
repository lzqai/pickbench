'use strict';
// Headless, offline, intercepted fixtures and temporary browser downloads only.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {samples}=require('./export-samples.cjs');
const {createHash}=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'../pickbench.user.js'),'utf8');
fs.mkdirSync('reports',{recursive:true});
const out=fs.mkdtempSync(path.join(path.resolve('reports'),'export-check-'));
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const fixture='https://item.taobao.com/item.htm?id=900000';
const errors=[],downloads=[];
async function run(){
  console.log(out);
  const browser=await chromium.launch({headless:true,args:['--enable-precise-memory-info'],
    executablePath:process.env.PICKBENCH_CHROMIUM || (fs.existsSync(chrome)?chrome:undefined)});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:862},offline:true,locale:'zh-CN',timezoneId:'UTC'});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('download',d=>downloads.push(d.suggestedFilename()));
    await page.route('**/*',r=>{
      if(r.request().url()===fixture) return r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'});
      errors.push('unexpected request');return r.abort();
    });
    await page.goto(fixture);
    await page.evaluate(()=>{
      const attach=Element.prototype.attachShadow, memory=new Map(), D=Date;
      window.Date=class extends D {constructor(...args){super(...(args.length?args:['2026-01-02T03:04:05Z']));}};
      Element.prototype.attachShadow=function(opts){
        const root=attach.call(this,opts);
        if(this.id==='pickbench-2') window.root=root;
        return root;
      };
      Object.assign(window,{
        GM_listValues:()=>[...memory.keys()],GM_getValue:k=>structuredClone(memory.get(k)),
        GM_registerMenuCommand:()=>{},GM_addValueChangeListener:(_,fn)=>window.remote=()=>fn('',null,null,true),
        get:s=>root.querySelector(s), act:name=>get('[data-do="'+name+'"]').click(),
        group:value=>{get('#groups').value=value;get('#groups').dispatchEvent(new Event('change',{bubbles:true}));},
        seed:items=>{
          if(get('dialog').open) act('close');
          memory.clear();
          items.forEach((p,i)=>memory.set('pb2:product:'+i,p));
          act('list');
        },
        frame:()=>new Promise(resolve=>requestAnimationFrame(resolve))
      });
      // Measure whole JS turns (dispatch and all scheduled export callbacks), not just generator steps.
      const timeout=window.setTimeout, NativeBlob=Blob;
      let trace;
      const longTasks=[];
      new PerformanceObserver(list=>longTasks.push(...list.getEntries().map(e=>[e.startTime,e.duration]))).observe({type:'longtask'});
      window.Blob=class extends NativeBlob {
        constructor(parts,options){
          const t=performance.now();
          super(parts,options);
          if(trace && options?.type) trace.merge=performance.now()-t;
        }
      };
      window.setTimeout=(fn,delay,...args)=>{
        if(fn.name!=='runExport') return timeout(fn,delay,...args);
        return timeout(()=>{
          const t=performance.now();
          fn(...args);
          if(trace) trace.slices.push(performance.now()-t);
        },delay);
      };
      window.measure=async format=>{
        await frame();await frame();
        trace={slices:[],start:performance.now()};
        act(format);
        trace.slices.push(performance.now()-trace.start);
        if(!get('[data-do=cancel-export]')) throw Error('Progress missing');
        while(get('[data-do=save-export]')?.hidden) {
          if(performance.now()-trace.start>15000) throw Error('Timed out');
          await frame();
        }
        const end=performance.now();
        const heap=Math.round(performance.memory.usedJSHeapSize/1048576);
        const started=performance.now();
        act('cancel-export');
        const cancel=performance.now()-started;
        await frame();await frame();
        const result={total:end-trace.start,max:Math.max(...trace.slices),turns:trace.slices.length,
          merge:trace.merge,cancel,heap,long:longTasks.filter(([at])=>at>=trace.start-1 && at<=end).map(([,ms])=>ms)};
        trace=null;
        return result;
      };
    });
    await page.addScriptTag({content:source});
    const seed=name=>page.evaluate(items=>seed(items),samples(name));
    const ready=()=>page.waitForFunction(()=>window.get('[data-do=save-export]')?.hidden===false);
    const click=name=>page.evaluate(name=>act(name),name);
    await seed('small');
    const pending=page.waitForEvent('download');
    await click('csv');await pending;
    assert.equal(downloads.length,1);
    await page.setViewportSize({width:320,height:700});
    await page.evaluate(items=>{seed(items);group('样例');get('[data-mode=todo]').click();act('next-fields');act('html');},
      [...samples('mixed').slice(0,99),{...samples('mixed')[99],group:'组外'}]);
    await ready();
    const fits=()=>page.evaluate(()=>{
      const box=get('#export-job'),dlg=get('dialog');
      return dlg.scrollWidth<=dlg.clientWidth+1 && box.getBoundingClientRect().bottom<=innerHeight && get('.scroll').clientHeight>95;
    });
    assert.ok(await fits());
    await page.screenshot({path:path.join(out,'ready-320.png')});
    await page.evaluate(()=>group('组外'));
    assert.ok(await page.evaluate(()=>get('#export-job').hidden));
    await page.evaluate(()=>{group('样例');act('csv');group('组外');});
    assert.ok(await page.evaluate(()=>get('#export-job').hidden));
    await page.evaluate(()=>{group('样例');act('html');remote();});
    assert.ok(await page.evaluate(()=>get('#export-job').hidden));
    await page.evaluate(()=>{act('csv');act('cancel-export');act('csv');get('[data-mode=all]').click();});
    await ready();
    await page.evaluate(()=>remote());
    assert.ok(await page.evaluate(()=>get('#export-job').hidden));
    await page.setViewportSize({width:1280,height:862});
    await page.evaluate(()=>{get('[data-mode=todo]').click();act('next-fields');act('csv');});
    await ready();
    const selected=page.waitForEvent('download');
    await click('save-export');
    const text=fs.readFileSync(await (await selected).path(),'utf8');
    assert.equal(text.trimEnd().split('\r\n').length,100);
    assert.ok(text.includes('参数·共用0') && text.includes('参数·独有98项99'));
    assert.ok(!text.includes('虚构样品99') && !text.includes('独有99项'));
    await click('close');
    await page.evaluate(()=>{act('list');group('');});
    await seed('mixed');
    for(const [type,hash] of [['csv','28e866696fce0d396bf7fa843cd5f3ad78572bc865e5efddd7195a704adfcb2f'],
      ['html','bb874491e347ade7b15d397d0b924c28db72617d3e272e378d9b7cf3272082fe']]){
      await page.evaluate(type=>{get('[data-mode=todo]').click();act('next-fields');act(type);},type);
      await ready();
      const pending=page.waitForEvent('download');
      await click('save-export');
      const file=await pending;
      assert.equal(createHash('sha256').update(fs.readFileSync(await file.path())).digest('hex'),hash);
    }
    assert.equal(downloads.length,4);
    console.log('PASS automatic and manual downloads, filtered segment, byte parity, cancellation, group, remote, 320px');
    const data={browser:browser.version(),sha256:createHash('sha256').update(source).digest('hex'),cases:[]};
    for(const [name,formats] of [['mixed',['csv','html']],['long',['csv','html']],['ocr',['html']]]){
      await seed(name);
      for(const format of formats) {
        const rows=[];
        for(let i=0;i<21;i++){
          const row=await page.evaluate(format=>measure(format),format);
          if(i) rows.push(row);
        }
        const metrics={};
        for(const key of ['total','max','turns','merge','cancel','heap']){
          const sorted=rows.map(r=>r[key]).sort((a,b)=>a-b);
          metrics[key]=[9,18,19].map(i=>+sorted[i].toFixed(2));
        }
        const long=rows.flatMap(r=>r.long);
        data.cases.push({name,format,metrics,long,rows});
        console.log(name,format,JSON.stringify(metrics),'long tasks',long);
      }
    }
    assert.equal(downloads.length,4);
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(out,'performance.json'),JSON.stringify(data,null,2));
    assert.ok(data.cases.every(c=>c.metrics.max[2]<=50 && !c.long.length && c.metrics.cancel[1]<=100),'Check main-thread latency');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
