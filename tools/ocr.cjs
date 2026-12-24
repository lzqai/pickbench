#!/usr/bin/env node
'use strict';
// The optional Windows helper returns an OCR overlay. It does not change the input file.
// Input over a pipe is image data only. No path, text or web content becomes executable code.
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {read}=require('./read.cjs');
const MAX_FILE=12*1024*1024;
const MAX_TOTAL=256*1024*1024;
const cdns=['alicdn.com','360buyimg.com','pddpic.com','suning.cn','vipstatic.com',
  'byteimg.com','douyinpic.com','ecombdimg.com','media-amazon.com','ssl-images-amazon.com','images-amazon.com'];
function publicImage(value) {
  if(typeof value!=='string' || value.length>2000) return false;
  try {
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password && !url.port &&
      !url.search && !url.hash && value===url.href && cdns.some(s=>url.hostname.endsWith('.'+s)) &&
      /\.(?:jpe?g|png|webp|gif|avif)(?:![-\w]+)?$/i.test(url.pathname);
  } catch {return false;}
}
function jobs(data,{alternates=false}={}) {
  const seen=new Map(), list=[];
  data.items.forEach((p,i)=>(p.detailImageUrls||[]).forEach((url,j)=>{
    if (!publicImage(url)) return;
    const hit=seen.get(url);
    if (!hit) {
      const job={url,item:i+1,number:j+1};
      seen.set(url,job);
      list.push(job);
    } else if (alternates) {
      (hit.alternates||=[]).push({item:i+1,number:j+1});
    }
  }));
  return list;
}
async function fetchImage(url) {
  if (!publicImage(url)) throw Error('图片链接不在支持范围内');
  const res=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
  if(!res.ok || !/^image\/(?:png|jpe?g|gif|webp|avif)(?:\s*;|$)/i.test(res.headers.get('content-type')||'') ||
      Number(res.headers.get('content-length'))>MAX_FILE) {
    await res.body?.cancel();
    throw Error('图片不支持或超过 12 MB');
  }
  const chunks=[];let size=0;
  for await (const chunk of res.body) {
    size+=chunk.length;
    if(size>MAX_FILE) throw Error('单张图片超过 12 MB');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function localImage(root,job) {
  const rootDir=path.resolve(root);
  const rootStat=fs.lstatSync(rootDir);
  if(rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw Error('不是本地目录');
  if(job?.alternates!==undefined && !Array.isArray(job.alternates)) throw Error('无效的图片位置');
  const locations=[job,...(job?.alternates||[])];
  for(const loc of locations) {
    if(!Number.isInteger(loc?.item) || loc.item<1 || !Number.isInteger(loc?.number) || loc.number<1)
      throw Error('无效的图片位置');
    const dir=path.join(rootDir,String(loc.item));
    let dirStat;
    try { dirStat=fs.lstatSync(dir); }
    catch(e) { if(e && e.code==='ENOENT') continue; throw e; }
    if(dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw Error('不是本地目录');
    const base=String(loc.number).padStart(3,'0');
    for(const ext of ['png','jpg','jpeg','webp','gif','avif']) {
      const file=path.join(dir,base+'.'+ext);
      let stat;
      try { stat=fs.lstatSync(file); }
      catch(e) { if(e && e.code==='ENOENT') continue; throw e; }
      if(stat.isSymbolicLink() || !stat.isFile() || stat.size>MAX_FILE) throw Error('图片不支持或超过 12 MB');
      const data=fs.readFileSync(file);
      if(data.length>MAX_FILE) throw Error('图片不支持或超过 12 MB');
      return data;
    }
  }
  return null;
}

// This command is constant. Windows.Media.Ocr uses an already installed recognizer.
const recognize=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$asTaskMethod=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Length -eq 1 -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1' } | Select-Object -First 1
function Wait-PickBenchOperation($Operation,[type]$Target) {
  $task=$asTaskMethod.MakeGenericMethod($Target).Invoke($null,@($Operation))
  return $task.GetAwaiter().GetResult()
}
$lang=[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag -like 'zh-Hans*' } | Select-Object -First 1
if ($null -eq $lang) { $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
else { $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang) }
if ($null -eq $engine) { throw 'No OCR language' }
[Console]::WriteLine((@{language=$engine.RecognizerLanguage.LanguageTag} | ConvertTo-Json -Compress))
while ($null -ne ($line=[Console]::ReadLine())) {
  $memory=$null
  $stream=$null
  $bitmap=$null
  try {
    $memory=[IO.MemoryStream]::new([Convert]::FromBase64String($line))
    $stream=[System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
    $decoder=Wait-PickBenchOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $max=[Windows.Media.Ocr.OcrEngine]::MaxImageDimension
    if($decoder.PixelWidth -gt $max -or $decoder.PixelHeight -gt $max -or [long]$decoder.PixelWidth*$decoder.PixelHeight -gt 25000000) { throw 'Image size' }
    $operation=$decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore)
    $bitmap=Wait-PickBenchOperation $operation ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result=Wait-PickBenchOperation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $text=($result.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine
    [Console]::WriteLine((@{text=$text} | ConvertTo-Json -Compress))
  } catch {
    [Console]::WriteLine((@{error=$_.Exception.GetType().Name} | ConvertTo-Json -Compress))
  } finally {
    if($bitmap) { $bitmap.Dispose() }
    if($stream) { $stream.Dispose() }
    if($memory) { $memory.Dispose() }
  }
}
`;
function engine() {
  const exe=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const child=spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',recognize],{windowsHide:true,shell:false});
  const lines=readline.createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  child.stderr.resume();
  child.on('error',()=>child.kill());
  child.stdin.on('error',()=>child.kill());
  async function result() {
    const abort=setTimeout(()=>child.kill(),45000);
    try {
      const {value,done}=await lines.next();
      if(done) throw Error('Windows OCR 无法启动或超时，请检查系统的语言包和本机策略。');
      return JSON.parse(value);
    } finally { clearTimeout(abort); }
  }
  return {ready:result, recognize(buffer){child.stdin.write(buffer.toString('base64')+'\n');return result();},
    close(){child.stdin.end();}};
}
async function main(args) {
  const [file,mode,localRoot]=args;
  const offline=mode==='--local';
  if(!file || !(offline ? args.length===3 : mode==='--fetch' && args.length===2))
    throw Error('用法：node tools/ocr.cjs 文件.json --local 图片目录   或   node tools/ocr.cjs 文件.json --fetch');
  if(process.platform!=='win32') throw Error('此可选工具需要 Windows 10/11 的本机 OCR。');
  const list=jobs(read(file),{alternates:offline});
  if(!list.length) throw Error('没有支持的详情图。请先展开图文详情，再次加入对比并导出。');
  if(list.length>300) throw Error('一次最多识别 300 张，请先在清单里分组导出。');
  const processOCR=engine(), images=[];
  let total=0, failed=0, language;
  try {
    ({language}=await processOCR.ready());
    console.error('Windows OCR · '+language+' · '+list.length+' 张候选图'+(offline?' · 只读本地':' · 匿名请求指定图片'));
    for (const job of list) {
      const label='商品 '+job.item+' 图 '+job.number;
      let bytes;
      try {
        bytes=offline ? localImage(localRoot,job) : await fetchImage(job.url);
        if(!bytes?.length) throw Error('未找到图片');
      } catch {
        console.error(label+' 读取失败');failed++;
        continue;
      }
      total+=bytes.length;
      if(total>MAX_TOTAL) {console.error('达到 256 MB 处理上限'); failed++; break;}
      const hit=await processOCR.recognize(bytes);
      if (hit.error) { console.error(label+' 解码或识别失败');failed++;continue; }
      const text=(hit.text||'').replace(/(?<=[\p{Script=Han}]) +(?=[\p{Script=Han}])/gu,'').trim().slice(0,6000);
      if(text) images.push({url:job.url,text});
      console.error(label+' · '+text.length+' 字符');
    }
  } finally {processOCR.close();}
  if(!images.length) throw Error('未得到可用文字，请检查图片格式和系统识别语言。');
  const overlay={schema:'pickbench-ocr/1',createdAt:new Date().toISOString(),language,images};
  const output=path.join(path.dirname(path.resolve(file)),'pickbench-ocr-'+Date.now()+'.json');
  const payload=JSON.stringify(overlay,null,2);
  if(Buffer.byteLength(payload)>32*1024*1024) throw Error('结果太大，请分组识别。');
  fs.writeFileSync(output,payload,{flag:'wx'});
  console.log('识别出文字 '+images.length+' 张，读取或识别失败 '+failed+' 张。逐项核对后使用。\n'+output);
}
if(require.main===module) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={jobs,publicImage,localImage};
