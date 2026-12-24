#!/usr/bin/env node
'use strict';
// Local reader. No page execution, browser access or network requests.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function latest(folders = [path.join(os.homedir(),'Downloads'), process.cwd(), path.join(process.cwd(),'exports')]) {
  const matches=[];
  for (const dir of new Set(folders)) {
    let entries;
    try {
      if(!fs.lstatSync(path.resolve(dir)).isDirectory()) continue;
      entries=fs.readdirSync(dir,{withFileTypes:true});
    } catch(e) {
      if(e.code==='ENOENT' || e.code==='ENOTDIR') continue;
      throw e;
    }
    for(const f of entries) {
      if(!f.isFile() || !/^(?:pickbench|tao-compare)-\d{17}(?: \(\d+\))?\.json$/i.test(f.name)) continue;
      const file=path.join(dir,f.name);
      // A file may disappear or become a link between listing and inspection.
      const info=fs.lstatSync(file,{throwIfNoEntry:false});
      if(info?.isFile()) matches.push({file,mtime:info.mtimeMs});
    }
  }
  return matches.sort((a,b)=>b.mtime-a.mtime)[0]?.file;
}
const MAX_ITEMS = 100;
const MAX_IMAGES = 100;
const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isNonNegativeNumber = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isStringArray = v => Array.isArray(v) && v.every(item => typeof item === 'string');

function read(file=latest()) {
  if(!file) throw Error('未找到清单。请传入 JSON 或已粘贴文本的路径。');
  const folder=path.dirname(path.resolve(file));
  const info=fs.lstatSync(folder).isDirectory() && fs.lstatSync(file);
  if(!info || !info.isFile() || info.size>32*1024*1024 || !/\.(?:json|txt)$/i.test(file)) throw Error('仅支持 32 MB 以内的普通 JSON、TXT 文件。');
  let data;
  try {
    data=JSON.parse(fs.readFileSync(file,'utf8').trim());
  } catch {
    throw Error('清单 JSON 格式无效，无法解析。');
  }
  if(!isPlainObject(data) || !['pickbench/2','tao-compare/1'].includes(data.schema))
    throw Error('清单版本错误：仅支持 pickbench/2 或 tao-compare/1。');
  if(!Array.isArray(data.items) || !Number.isInteger(data.count) || data.count!==data.items.length || data.count<1 || data.count>MAX_ITEMS)
    throw Error('清单数量错误：count 须为 1 至 100 的整数且与 items 数量一致。');
  for (const p of data.items) {
    if(!isPlainObject(p) || typeof p.title!=='string' || typeof p.url!=='string' || typeof p.itemId!=='string')
      throw Error('存在无效的商品记录：缺少有效的 title、url 或 itemId。');
    if(!isStringArray(p.selectedOptions))
      throw Error('存在无效的商品记录：selectedOptions 须为字符串数组。');
    if(p.detailImageUrls!=null && (!isStringArray(p.detailImageUrls) || p.detailImageUrls.length>MAX_IMAGES))
      throw Error('存在无效的商品记录：detailImageUrls 须为不超过 100 项的字符串数组。');
    if(p.evidence!=null && (!isStringArray(p.evidence) || p.evidence.length>MAX_IMAGES))
      throw Error('存在无效的商品记录：evidence 须为不超过 100 项的字符串数组。');
    if(p.price!=null && !isNonNegativeNumber(p.price))
      throw Error('存在无效的商品记录：price 须为非负有限数字。');
    if(p.priceRange!=null) {
      if(p.price!=null) throw Error('存在无效的商品记录：price 与 priceRange 不能同时设置。');
      if(!Array.isArray(p.priceRange) || p.priceRange.length!==2 ||
          !isNonNegativeNumber(p.priceRange[0]) || !isNonNegativeNumber(p.priceRange[1]) ||
          p.priceRange[0]>p.priceRange[1])
        throw Error('存在无效的商品记录：priceRange 须为递增或相等的两个非负有限数字。');
    }
    if(p.imageReview!=null && !isPlainObject(p.imageReview))
      throw Error('存在无效的商品记录：imageReview 须为对象。');
    if(p.ocr!=null && (!Array.isArray(p.ocr) || p.ocr.length>MAX_IMAGES))
      throw Error('存在无效的商品记录：ocr 须为不超过 100 项的数组。');
  }
  return data;
}
// Mirror the userscript's imageURL for known stores only. Other references stay
// opaque so offline checks never merge arbitrary URLs that differ by query.
const imageHosts = [
  [/^(?:item\.taobao\.com|h5\.m\.taobao\.com|detail\.tmall\.(?:com|hk)|detail\.1688\.com)$/, ['alicdn.com']],
  [/^item\.(?:jd\.com|jd\.hk|m\.jd\.com)$/, ['360buyimg.com','jd.com']],
  [/^mobile\.yangkeduo\.com$/, ['pinduoduo.com','pddpic.com','yangkeduo.com']],
  [/^product\.suning\.com$/, ['suning.cn','suning.com']],
  [/^detail\.vip\.com$/, ['vipstatic.com','vipshop.com']],
  [/^haohuo\.jinritemai\.com$/, ['byteimg.com','douyinpic.com','ecombdimg.com']],
  [/^www\.amazon\.(?:com|co\.jp|co\.uk|de|fr|it|es|ca|com\.au)$/, ['media-amazon.com','ssl-images-amazon.com','images-amazon.com']],
];
function imageIndex(p) {
  const host=URL.parse(p.url)?.hostname;
  const domains=imageHosts.find(([pattern])=>pattern.test(host))?.[1];
  function key(raw) {
    if (!domains || typeof raw!=='string' || raw.length>2000) return raw;
    const u=URL.parse(raw,'https://invalid.invalid/');
    if (!u || !/^https?:$/.test(u.protocol) || u.port || u.username || u.password ||
        !domains.some(d=>u.hostname===d || u.hostname.endsWith('.'+d)) ||
        !/\.(?:avif|jpe?g|png|webp|gif)(?:![-\w]+)?$/i.test(u.pathname)) return raw;
    const url='https://'+u.hostname+u.pathname;
    return url.length<=2000 ? url : raw;
  }
  // Leave the original list intact for OCR's physical file positions.
  const urls=(p.detailImageUrls || []).filter(url=>typeof url==='string' && url.trim());
  return {images:[...new Set(urls.map(key))],key};
}
function imageSummary(p) {
  const {images,key}=imageIndex(p);
  // An explicit empty array means the user cleared old checks.
  const refs=p.evidence==null ? p.imageReview?.evidence : p.evidence.map(url=>images.indexOf(key(url))+1);
  const checkedImages=Array.isArray(refs) ?
    [...new Set(refs.filter(n=>Number.isInteger(n) && n>=1 && n<=images.length))] : undefined;
  const imageReview=p.imageReview && Object.fromEntries(Object.entries(p.imageReview).filter(([k])=>k!=='sources'));
  // The summary must not also advertise stale or explicitly cleared legacy numbers.
  if (Array.isArray(imageReview?.evidence)) imageReview.evidence=checkedImages;
  return {detailImageCount:images.length,checkedImages,imageReview};
}
// Derive defaults only when the product route agrees with both recorded IDs.
// Unknown links remain readable, but cannot supply a missing currency.
const amazonCurrencies={com:'USD','co.jp':'JPY','co.uk':'GBP',de:'EUR',fr:'EUR',it:'EUR',es:'EUR',ca:'CAD','com.au':'AUD'};
function productRoute(item, url=URL.parse(item.url)) {
  if (!url || item.url.length>3000 || url.protocol!=='https:' || url.port || url.username || url.password) return;
  const {hostname:h,pathname:p,searchParams:q}=url;
  const digits=(...names)=>names.map(name=>q.get(name)).find(v=>/^\d{1,32}$/.test(v)) || '';
  function match(id,sku='',hostname=h,currency='CNY') {
    if (id) return {hostname,currency,matches:id===item.itemId && sku===(item.skuId ?? '')};
  }
  const mobile=h==='h5.m.taobao.com';
  if ((mobile && p==='/awp/core/detail.htm') ||
      (['item.taobao.com','detail.tmall.com','detail.tmall.hk'].includes(h) && p==='/item.htm'))
    return match(digits('id'),digits('skuId','skuid','sku_id'),mobile?'item.taobao.com':h);
  let m;
  if (['item.jd.com','item.jd.hk','item.m.jd.com'].includes(h) &&
      (m=p.match(/^\/(?:(product)\/)?([A-Za-z0-9_-]{4,64})\.html$/))) {
    const numeric=/^\d+$/.test(m[2]);
    if (m[1] || numeric) return match(m[2],numeric?m[2]:digits('skuId','sku'),h==='item.m.jd.com'?'item.jd.com':h);
  }
  if (h==='detail.1688.com' && (m=p.match(/^\/offer\/(\d{1,32})\.html$/)))
    return match(m[1],digits('skuId','sku_id'));
  if (h==='mobile.yangkeduo.com' && p==='/goods.html') return match(digits('goods_id'),digits('sku_id'));
  if (h==='haohuo.jinritemai.com' && p==='/views/product/item2') return match(digits('id'),digits('sku_id'));
  if (h==='product.suning.com' && (m=p.match(/^\/(\d{1,24})\/(\d{1,30})\.html$/)))
    return match(m[1]+'-'+m[2],m[2]);
  if (h==='detail.vip.com' && (m=p.match(/^\/detail-(\d{1,30})-(\d{1,30})\.html$/)))
    return match(m[1]+'-'+m[2]);
  const tld=h.startsWith('www.amazon.') ? h.slice(11) : '';
  if (Object.hasOwn(amazonCurrencies,tld) && (m=p.match(/^\/(?:(?:[^/]+\/)?dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/i))) {
    const id=m[1].toUpperCase();
    return match(id,id,h,amazonCurrencies[tld]);
  }
}
function productDefaults(item,url) {
  const route=productRoute(item,url);
  if (route?.matches) return {hostname:route.hostname,currency:route.currency};
}
const trimmed=value=>typeof value==='string' ? value.trim() : value;
function priceFields(p) {
  const route=productDefaults(p);
  const manual=p.editedAt && p.manual==null && p.priceLabel==='手动校正';
  return {
    currency:trimmed(p.currency) ?? route?.currency,
    priceLabel:trimmed(p.priceLabel) ?? (route && '页面价'),
    priceSource:manual ? '手工校正' : trimmed(p.priceSource) ?? (route && '页面'),
  };
}
function brief(data) {
  return {schema:data.schema,exportedAt:data.exportedAt,count:data.count,items:data.items.map(p=>({
    platform:p.platform,itemId:p.itemId,skuId:p.skuId,title:trimmed(p.title),shop:trimmed(p.shop),
    selectedOptions:[...new Set((p.selectedOptions ?? []).map(trimmed).filter(Boolean))],
    price:p.price,priceRange:p.priceRange,...priceFields(p),
    attributes:p.attributes,manualAttrs:p.manualAttrs,capturedAt:p.capturedAt,...imageSummary(p),
    ocrCount:p.ocr?.length||0,note:trimmed(p.note??(typeof p.notes==='string'?p.notes:undefined)),decision:p.decision,check:p.check
  }))};
}
if (require.main===module) {
  try {
    const data=read(process.argv[2]);
    console.log(JSON.stringify(brief(data),null,2));
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
module.exports={latest,read,brief,imageIndex,productDefaults,productRoute,priceFields};
