'use strict';
// Run separately from node --test. Offline, with an intercepted empty fixture.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync(path.join(__dirname,'../pickbench.user.js'),'utf8');
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const smallOnly=process.argv.includes('--small');
async function run() {
  const browser=await chromium.launch({headless:true,args:['--enable-precise-memory-info'],
    executablePath:process.env.PICKBENCH_CHROMIUM || (fs.existsSync(chrome)?chrome:undefined)});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:862},offline:true});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const fixture='https://item.taobao.com/item.htm?id=900000';
    await page.route('**/*',route=>{
      if(route.request().url()===fixture) return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'});
      errors.push('unexpected request');return route.abort();
    });
    await page.goto(fixture);
    await page.evaluate(()=>{
      const attach=Element.prototype.attachShadow;
      Element.prototype.attachShadow=function(opts){
        const root=attach.call(this,opts);
        if(this.id==='pickbench-2') window.root=root;
        return root;
      };
      const memory=new Map();
      Object.assign(window,{
        GM_listValues:()=>[...memory.keys()],GM_getValue:k=>structuredClone(memory.get(k)),
        GM_addValueChangeListener:(_,fn)=>window.remote=()=>fn('',null,null,true),
        GM_registerMenuCommand:()=>{},GM_setClipboard:t=>window.clip=t,
        GM_setValue:(k,v)=>memory.set(k,structuredClone(v)), GM_deleteValue:k=>memory.delete(k),
        seed(n,k,shared=false,extra=false){
          memory.clear();
          for(let i=0;i<n;i++){
            const itemId=String(900000+i), attributes={};
            for(let j=0;j<k;j++) attributes[shared?'共同'+j:'项目'+i+'-'+j]='值'+j;
            if(extra) attributes['X'.repeat(60)]='测试';
            const key='pb2:product:'+JSON.stringify(['item.taobao.com',itemId,'',['蓝']]);
            memory.set(key,{itemId,title:'虚构样品'+i,group:'演示',
              url:'https://item.taobao.com/item.htm?id='+itemId,price:i+10,selectedOptions:['蓝'],
              detailImageUrls:extra && i===42?['https://img.test.alicdn.com/mock.jpg']:[],
              capturedAt:new Date(Date.UTC(2026,0,1,0,i)).toISOString(),attributes});
          }
        },
        get:s=>root.querySelector(s), act:name=>get('[data-do="'+name+'"]').click()
      });
    });
    await page.addScriptTag({content:source});
    const bench=async(n,k)=>page.evaluate(async({n,k})=>{
      seed(n,k);
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const timings={}, heaps=[];
      async function time(key,fn){
        await frame();
        const start=performance.now();
        fn();
        await frame();
        (timings[key]??=[]).push(+(performance.now()-start).toFixed(1));
        heaps.push(performance.memory.usedJSHeapSize);
        const body=get('tbody');
        if(!body || (body.rows.length-1)*n>4000) throw Error('Field budget exceeded');
      }
      for(let i=0;i<21;i++){
        await time('open',()=>act('list'));
        await time('filter',()=>get('[data-mode="todo"]').click());
        if(n===100) {
          if(get('#field-range').textContent!=='字段 1–40 / 10003' || !get('.gaps').textContent.startsWith('990000 格'))
            throw Error('Incorrect totals');
          for(const [key,name] of [['jumpFull','项目55-55'],['jumpLast','项目99-99']]) {
            await time(key,()=>{
              get('#field-query').value=name;
              act('find-field');
              if(get('tbody .located th')?.textContent!==name) throw Error('Wrong row');
            });
          }
        }
        get('[data-mode="all"]').click();
        act('close');
      }
      const summary={n,k,peakSampledHeapMiB:Math.round(Math.max(...heaps)/1048576)};
      for(const [key,values] of Object.entries(timings)){
        const ms=values.slice(1).sort((a,b)=>a-b);
        summary[key]={p50:ms[9],p95:ms[18],ms};
      }
      return summary;
    },{n,k});
    console.log(JSON.stringify(await bench(3,6)));
    if(!smallOnly){
      // Verify the actual boundary and replacement before constructing the sparse case.
      await page.evaluate(()=>{
        const check=(ok,label)=>{if(!ok)throw Error(label);};
        for(const k of [73,74,75]){
          seed(50,k,true);act('list');
          check(!!get('#field-query')===(k===75),'Threshold');
          check(get('tbody').rows.length===Math.min(80,k+6)+1,'Segment size');
          if(k<75) act('close');
        }
        const head=get('thead'), first=get('tbody tr'), box=get('.scroll');
        box.scrollLeft=1200;
        act('next-fields');
        check(!first.isConnected && get('thead')===head && box.scrollLeft===1200,'Replace only rows');
        check(get('#field-range').textContent==='字段 81–81 / 81' && get('tbody').rows.length===2,'Final row');
        check(get('[data-do=next-fields]').disabled,'Last boundary');
        act('prev-fields');
        check(get('[data-do=prev-fields]').disabled,'First boundary');
        const input=get('#field-query');
        input.value='共同7';
        const enter=flag=>input.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter',isComposing:flag}));
        enter(true);check(!get('tr.located'),'IME');
        enter(false);check(get('tr.located th').textContent==='共同7','Exact match first');
        enter(false);check(get('tr.located th').textContent==='共同70','Next match');
        input.value='<img>';enter(false);
        check(get('#field-result').textContent.includes('未找到') && !get('tr.located'),'No match');
        act('next-fields');
        get('thead [data-do=amend][data-n="42"]').click();
        act('back');
        check(get('#field-range').textContent==='字段 81–81 / 81' && root.activeElement.dataset.n==='42','Editor focus');
        get('[data-do=remove][data-n="42"]').click();
        check(get('thead strong') && !get('.segments'),'Removal below threshold');
        act('undo');
        check(get('#field-range').textContent==='字段 81–81 / 81' && root.activeElement.dataset.n==='42','Undo');
        remote();
        check(get('#field-range').textContent==='字段 81–81 / 81','Remote refresh');
        act('ai');act('back');
        check(get('#field-range').textContent==='字段 81–81 / 81','AI return');
        get('[data-mode="todo"]').click();
        check(!get('.segments') && get('tbody').rows.length===4,'Filter before segmentation');
        get('[data-mode="all"]').click();
        act('close');
      });
      console.log('PASS 3950 / 4000 / 4050 cells, navigation, search, undo, refresh, AI return');
      console.log(JSON.stringify(await bench(100,100)));
      await page.setViewportSize({width:320,height:700});
      await page.evaluate(()=>{
        seed(50,90,true,true);act('list');
        const input=get('#field-query');
        input.value='x'.repeat(60);
        act('find-field');
        if(get('dialog').scrollWidth>get('dialog').clientWidth+1 ||
           get('tr.located th')?.textContent!=='X'.repeat(60)) throw Error('Long name overflow');
        get('[data-do=images][data-n="42"]').click();
        if(get('#title')?.value!=='虚构样品42') throw Error('Wrong image editor');
        act('back');
        if(root.activeElement.dataset.do!=='images' || root.activeElement.dataset.n!=='42' ||
           get('#field-query').value!=='x'.repeat(60)) throw Error('Image return');
        act('close');act('list');
        if(get('#field-query').value || !get('[data-do=prev-fields]').disabled) throw Error('Position retained after close');
      });
      console.log('PASS 320px long field, image editor, clear on close');
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
