'use strict';
// All URLs are data only. No fixture is retrieved or opened.
function samples(name) {
  const [n,k,shared]={
    small:[3,20,20],mixed:[100,100,95],sparse:[100,100,0],ocr:[20,10,10],
    long:[20,100,100],edge:[3,0,0],wide:[60,100,60]
  }[name];
  return Array.from({length:n},(_,i)=>{
    const itemId=String(900000+i), attributes={};
    for(let j=0;j<k;j++){
      const key=j<shared?'共用'+j:'独有'+i+'项'+j;
      attributes[key]=name==='long'?'测😀&"'.repeat(100):j%2?'固定值':'取值'+(i%2);
    }
    const p={itemId,url:'https://item.taobao.com/item.htm?id='+itemId,title:'虚构样品'+i,group:'样例',
      price:10+i,selectedOptions:['蓝色'],capturedAt:'2026-01-01T00:00:00Z',attributes};
    if(name==='edge') Object.assign(p,{
      title:'<演示> "🍃" '+i,price:i?null:0,shop:'@测试',notes:"=表格\r\n多行, \"引号\"",
      attributes:[{先空:'',备注:'  +SUM(99)',空:'',特殊:'"&😀'},
        {第二:'0',先空:'后来有值',空:''},{尾:'\n字',备注:'<script>',空:''}][i],
      lastSeen:{at:p.capturedAt,currency:'CNY',price:0}
    });
    if(name==='ocr'||name==='edge'){
      p.detailImageUrls=Array.from({length:name==='ocr'?20:2},(_,j)=>'https://img.test.alicdn.com/mock-'+i+'-'+j+'.jpg');
      p.ocr=p.detailImageUrls.map(url=>({url,text:name==='ocr'?'图文😀&'.repeat(1200):'核对 <&>'}));
      p.evidence=[p.detailImageUrls[1]];
      p.imageReview={evidence:[1],notes:'第 2 张 "&"',unknown:['待核实']};
    }
    return p;
  });
}
module.exports={samples};
