'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness,source,url}=require('./harness.cjs');
const cases=[
  ['淘宝','https://item.taobao.com/item.htm?id=12345&skuId=456&spm=abc', '12345', '456',
    '<h1 class="mainTitle">圆领棉上衣</h1><div class="mainPrice">券后 ¥89.90 原价 110</div><div data-vid="7" class="selected">墨绿</div><ul id="J_AttrUL"><li>材质：棉</li></ul>',89.9,'CNY','墨绿','材质'],
  ['天猫',url,'10002','90007',
    '<h1>儿童雨伞</h1><div class="priceWrap">到手价 ￥ 23 . 50</div><div class="skuItem selected">蓝色</div><div class="paramItem"><span>直径</span><span>90cm</span></div>',23.5,'CNY','蓝色','直径'],
  ['天猫国际','https://detail.tmall.hk/item.htm?id=99988&skuid=33','99988','33',
    '<h1>护手霜礼盒</h1><div class="priceText">￥299.00</div><div data-pvid="88" class="active">六支装</div><div id="attributes"><li>产地：法国</li></div>',299,'CNY','六支装','产地'],
  ['京东','https://item.jd.com/10987654321.html?source=ignored','10987654321','10987654321',
    '<div class="sku-name">机械键盘</div><div class="summary-price"><div class="p-price">￥ 1,299.00</div></div><div id="choose-attrs"><div class="item selected">茶轴</div></div><div class="Ptable"><dl><dt>键数</dt><dd>89</dd></dl></div>',1299,'CNY','茶轴','键数'],
  ['京东','https://item.jd.com/product/TestOnly_Red-1.html','TestOnly_Red-1','',
    '<div class="sku-name-title">样例手机</div><div class="p-price"><span class="price">登录查看到手价</span></div><ul class="parameter2"><li>机身内存：256GB</li></ul>',null,'CNY',null,'机身内存'],
  ['1688','https://detail.1688.com/offer/10000011.html?skuId=2153','10000011','2153',
    '<div class="offer-title">纸杯批发</div><div class="price-list">¥25.00 10 盒起 ¥18.00 100 盒起</div><div class="sku-item active">60只</div><table class="attributes-table"><tr><th>材质</th><td>纸</td></tr></table>',null,'CNY','60只','材质'],
  ['拼多多','https://mobile.yangkeduo.com/goods.html?goods_id=5551002&sku_id=6789&share_token=ignore','5551002','6789',
    '<div class="goodsName_x">抽纸组合装</div><div class="groupPrice_x">拼单价 ¥19.8</div><div class="sku-item selected">三层</div><ul class="goods-params"><li>规格：12包</li></ul>',19.8,'CNY','三层','规格'],
  ['苏宁易购','https://product.suning.com/000000/185200.html','000000-185200','185200',
    '<div class="proinfo-title"><h1>蒸汽烤箱</h1></div><div id="mainPrice">¥699</div><div class="proattr-radio"><span class="selected">银色</span></div><table id="itemParameter"><tr><td>容量</td><td>30L</td></tr></table>',699,'CNY','银色','容量'],
  ['唯品会','https://detail.vip.com/detail-1777-6918711233889249157.html','1777-6918711233889249157','',
    '<h1 class="pib-title-detail">羊毛衫</h1><span class="pbox-price">￥258</span><div class="pi-attr-box"><span class="z-selected">L</span></div><div class="dc-parameter"><li>季节：冬</li></div>',258,'CNY','L','季节'],
  ['抖音商城','https://haohuo.jinritemai.com/views/product/item2?id=3000000000000000001&from=ignore','3000000000000000001','',
    '<h1 class="productTitle">小夜灯</h1><div class="salePrice">活动价 ¥29.99</div><div class="sku"><div class="selected">暖黄</div></div><ul class="product-params"><li>功率：3W</li></ul>',29.99,'CNY','暖黄','功率'],
  ['亚马逊 COM','https://www.amazon.com/Model-A/dp/B001234567/ref=ad?tag=test','B001234567','B001234567',
    '<h1 id="productTitle">Desk lamp</h1><div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">$27.99</span></span></div><div id="twister"><span class="selection">Olive</span></div><table id="productDetails_techSpec_section_1"><tr><th>Power</th><td>3W</td></tr></table>',27.99,'USD','Olive','Power'],
  ['亚马逊 DE','https://www.amazon.de/gp/product/B009999999','B009999999','B009999999',
    '<span id="productTitle">Kamera</span><div class="priceToPay"><span class="a-offscreen">1.239,95 €</span></div><dl id="detailBullets_feature_div"><li>Brand: Muster</li></dl>',1239.95,'EUR',null,'Brand']
];
for (const [platform,location,id,sku,html,price,currency,option,attr] of cases) {
  test(platform+' · '+id, t=>{
    const f=harness({html,location}); t.after(f.finish);
    const p=f.api.normalize(f.api.capture());
    assert.equal(p.platform,platform);assert.equal(p.itemId,id);assert.equal(p.skuId,sku);
    assert.equal(p.price,price);assert.equal(p.currency,currency);
    if(option) assert.ok(p.selectedOptions.includes(option));
    assert.ok(p.attributes[attr],attr);
    if(p.site==='ali') assert.equal(p.priceRange.join(','),'18,25');
    assert.doesNotMatch(p.url,/spm|tag=|share_token|source|ignored|ref=|from=/);
    f.click('add');
    assert.equal(f.api.readAll().length,1,f.get('#message').textContent);
    assert.equal(f.api.productURL(p.url).itemId,id);
  });
}
test('narrow match rules and product IDs, no global script or request grants',t=>{
  const f=harness();t.after(f.finish);
  assert.doesNotMatch(source,/@connect|@require|GM_xmlhttpRequest|XMLHttpRequest|fetch\(|unsafeWindow|document\.cookie|localStorage/);
  for (const u of ['http://item.jd.com/2345.html','https://item.jd.com/404.html','https://bad.tmall.com/item.htm?id=2','https://item.taobao.com/item.htm?id=x','https://www.amazon.com/orders','https://login@item.jd.com/12345.html','https://www.amazon.de.evil.com/dp/B001234567','https://detail.vip.com/cart.html','https://item.taobao.com/']) assert.equal(f.api.productURL(u),null);
  for (const tld of ['co.jp','com','de','co.uk','es','fr','it','ca','com.au']) {
    for (const path of ['dp/','Example/dp/','gp/product/']) {
      const address='https://www.amazon.'+tld+'/'+path+'B000001111';
      assert.ok(f.api.productURL(address));
      assert.ok(source.split('\n').some(l=>l.includes('@match') && new RegExp('^'+l.split(/\s+/).at(-1).replaceAll('.','\\.').replaceAll('*','.*')+'$').test(address)));
    }
  }
});
test('parameter order and selected tags, never include buyer information or arbitrary text',t=>{
  const f=harness({html:'<title>纯棉上衣-天猫</title><div data-vid="2" class="valueItem isSelected">深蓝</div><div data-vid="4">其他</div><div hidden class="skuItem selected">隐藏</div>',
    lines:'纯棉上衣\n券后 89.9\n原价 109\n配送至 XX街道 13812345678\n用户评价\n柔软（19）\n匿名买家\n参数信息\n纯棉\n面料\n圆领\n领型\n品牌\n示例厂牌\n图文详情\n无关信息'}); t.after(f.finish);
  const p=f.api.capture();assert.equal(p.price,89.9);assert.equal(p.originalPrice,109);
  assert.equal(p.attributes.面料,'纯棉');assert.equal(p.attributes.品牌,'示例厂牌');
  assert.equal(p.selectedOptions.join(' '),'深蓝');assert.equal(p.reviewTags[0],'柔软 19');
  assert.doesNotMatch(JSON.stringify(p),/街道|13812345678|匿名买家|无关信息|隐藏|其他/);
});
test('reject generic shells, verification pages and unrelated offers',t=>{
  for(const title of ['拼多多','商品详情','登录','Amazon.com','Robot Check','安全验证']) {
    const f=harness({html:'<title>'+title+'</title><div class="recommend"><h1>无关款</h1><div class="mainPrice">¥1</div></div>'});t.after(f.finish);
    assert.throws(()=>f.api.capture());
  }
});
test('conditional and range prices cannot turn into a single price',t=>{
  for(const [text,range] of [['￥19.9 - ￥39.9','19.9,39.9'],['¥69 起','69,69'],['预售定金 ¥10','10,10'],['原价 199',''],['登录查看到手价','']]) {
    const f=harness({html:'<h1 class="mainTitle">样例夹克</h1><div class="priceWrap">'+text+'</div>'});t.after(f.finish);
    const p=f.api.capture();assert.equal(p.price,null);assert.equal(p.priceRange?.join(',') || '',range);
  }
});
test('structured public product is a reference, skip ambiguous multi-offer prices',t=>{
  for(const [offers,price] of [[{price:'19.90',priceCurrency:'CNY'},19.9],[[{price:8},{price:10}],null]]) {
    const ld={'@type':'Product',name:'示例商品',brand:{name:'示例'},offers};
    const f=harness({html:'<script type="application/ld+json">'+JSON.stringify(ld)+'</script>'});t.after(f.finish);
    const p=f.api.capture();assert.equal(p.price,price);
    if(price!==null) assert.ok(f.api.issues(f.api.normalize(p)).includes('核对参考价'));
  }
});

test('mobile and global aliases map to the expected product, excluding deep-link trackers', t=>{
  const f=harness();t.after(f.finish);
  const map=[
    ['https://h5.m.taobao.com/awp/core/detail.htm?id=12121&skuId=778&track=x','https://item.taobao.com/item.htm?id=12121&skuId=778'],
    ['https://item.m.jd.com/product/12121.html?sku=0','https://item.jd.com/12121.html'],
    ['https://item.jd.hk/12121.html?track=x','https://item.jd.hk/12121.html'],
    ['https://www.amazon.co.jp/dp/B001234567/ref=sample','https://www.amazon.co.jp/dp/B001234567']
  ];
  for (const [raw,canonical] of map)assert.equal(f.api.productURL(raw).url,canonical);
});
test('ignore neighboring prices and coupon amounts. Do not use a gated SEO price as a checkout price',t=>{
  const jd=harness({location:'https://item.jd.com/product/demo_001.html',
    html:'<div class="sku-name">演示电话</div><div class="itemInfo-wrap"><div class="price-seo">¥300</div></div><div class="youLikeItem"><div class="p-price"><div class="price">¥2</div></div></div>',lines:'演示电话\n登录查看到手价'});
  t.after(jd.finish);assert.equal(jd.api.capture().price,null);
  const tao=harness({html:'<div class="mainTitle">套装样例</div><div class="priceInfo">优惠券 ¥10</div>'});
  t.after(tao.finish);assert.equal(tao.api.capture().price,null);
});
