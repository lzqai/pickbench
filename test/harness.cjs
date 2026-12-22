'use strict';
const { readFileSync }=require('node:fs');
const path=require('node:path');
const { JSDOM, VirtualConsole }=require('jsdom');
const source=readFileSync(path.resolve(__dirname,'../pickbench.user.js'),'utf8');
const url='https://detail.tmall.com/item.htm?id=10002&skuId=90007';
function harness({html='<h1>样例款</h1>', location=url, storage = new Map(), lines='', mockVisible=true}={}) {
  const dom=new JSDOM(html,{url:location,runScripts:'outside-only',virtualConsole:new VirtualConsole()});
  const w=dom.window;
  let shadow, clipboard;
  const attach=w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow=function(opts){shadow=attach.call(this,opts);return shadow;};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  if (mockVisible) w.Element.prototype.getClientRects=function(){return this.closest('[hidden]')?[]:[{height:16,width:32}];};
  Object.defineProperty(w.document.body,'innerText',{get:()=>lines || w.document.body.textContent,configurable:true});
  Object.assign(w,{
    GM_setValue:(k,v)=>storage.set(k,structuredClone(v)),GM_getValue:(k,d)=>storage.has(k)?structuredClone(storage.get(k)):d,
    GM_deleteValue:k=>storage.delete(k),GM_listValues:()=>[...storage.keys()],
    GM_setClipboard:text=>{clipboard=text;},GM_addValueChangeListener:()=>{},GM_registerMenuCommand:()=>{},confirm:()=>true
  });
  // Expose the functions only inside this isolated test world. Never inject hooks in the distributed file.
  w.eval(source.replace(/\}\)\(\);\s*$/,'window.api={productURL,imageURL,capture,normalize,identity,readAll,exportJSON,parseBackup,report,exportCSV,refreshed,writeChanges,toAI,issues,ocrImport,matrix,parseAmount,uiState};})();'));
  const get=s=>shadow.querySelector(s);
  return {dom,w,get,api:w.api,storage,shadow,clip:()=>clipboard,click:(key,i=0)=>{
    const el=shadow.querySelectorAll('[data-do="'+key+'"]')[i];
    if(!el)throw Error(key+' button missing. '+get('#message')?.textContent);
    el.click();
  },finish:()=>w.close()};
}
module.exports={harness,source,url};
