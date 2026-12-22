#!/usr/bin/env node
'use strict';
// Local reader. No page execution, browser access or network requests.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function latest(folders = [path.join(os.homedir(),'Downloads'), process.cwd(), path.join(process.cwd(),'exports')]) {
  const matches=[];
  for (const dir of new Set(folders)) {
    if(!fs.existsSync(dir)) continue;
    for(const f of fs.readdirSync(dir,{withFileTypes:true})) {
      if(!f.isFile() || !/^(?:pickbench|tao-compare)-\d{17}(?: \(\d+\))?\.json$/i.test(f.name)) continue;
      const file=path.join(dir,f.name);
      matches.push({file,mtime:fs.statSync(file).mtimeMs});
    }
  }
  return matches.sort((a,b)=>b.mtime-a.mtime)[0]?.file;
}
function read(file=latest()) {
  if(!file) throw Error('未找到清单。请传入 JSON 或已粘贴文本的路径。');
  const info=fs.lstatSync(file);
  if(!info.isFile() || info.size>32*1024*1024 || !/\.(?:json|txt)$/i.test(file)) throw Error('仅支持 32 MB 以内的普通 JSON、TXT 文件。');
  const data=JSON.parse(fs.readFileSync(file,'utf8').trim());
  if(!['pickbench/2','tao-compare/1'].includes(data?.schema) || !Array.isArray(data.items) || data.count!==data.items.length || data.count>100)
    throw Error('清单版本或数量错误。');
  for (const p of data.items) {
    if(typeof p?.title!=='string' || typeof p?.url!=='string' || typeof p.itemId!=='string' ||
        !Array.isArray(p.selectedOptions) || !Array.isArray(p.detailImageUrls??[]) || p.detailImageUrls?.length>100 ||
        (p.price!=null && (!Number.isFinite(p.price)||p.price<0))) throw Error('存在无效的商品记录。');
  }
  return data;
}
function brief(data) {
  return {schema:data.schema,exportedAt:data.exportedAt,count:data.count,items:data.items.map(p=>({
    platform:p.platform,itemId:p.itemId,skuId:p.skuId,title:p.title,shop:p.shop,selectedOptions:p.selectedOptions,
    price:p.price,priceLabel:p.priceLabel,priceRange:p.priceRange,currency:p.currency,priceSource:p.priceSource,
    attributes:p.attributes,manualAttrs:p.manualAttrs,capturedAt:p.capturedAt,detailImageCount:p.detailImageUrls?.length||0,
    checkedImages:p.evidence?.map(v=>p.detailImageUrls?.indexOf(v)+1).filter(Boolean),
    imageReview:p.imageReview && Object.fromEntries(Object.entries(p.imageReview).filter(([k])=>k!=='sources')),
    ocrCount:p.ocr?.length||0,note:p.note,decision:p.decision,check:p.check
  }))};
}
if (require.main===module) {
  try {
    const data=read(process.argv[2]);
    console.log(JSON.stringify(brief(data),null,2));
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
module.exports={latest,read,brief};
