const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const context={URL,Intl,Map,Set,WeakMap,console};
vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/variants.js`,'utf8'),context);
const api=context.EbayVariants;
const row=(amount=10,extra={})=>({id:'1',label:'PLA',title:'Filament',amount,currency:'GBP',postage:0,total:amount,inStock:true,...extra});
function banner(text) {return [JSON.stringify({SME_BANNER:{_type:'SMEBannerModule',htmlMessage:text,offerUrl:{action:{URL:'https://www.ebay.co.uk/str/example?_tab=sales'}}}})];}
function subtitle(text) {return `<main id=mainContent><h1>Filament</h1><div class=x-item-title__subTitle>${text}</div></main>`;}
test('coded buy-four-get-one banner captures quantity, code and saving cap',()=>{
  const rows=api.withBannerOffers([row(9.99)],banner('BUY 4, GET 1 <span>FREE</span> WITH <span>UKCREA3DPRINT25</span> (Max £100 off)'));
  const estimate=api.spoolEstimate(rows[0]);
  assert.equal(estimate.offer.spools,5);assert.equal(estimate.offer.code,'UKCREA3DPRINT25');assert.equal(estimate.offer.maxSaving,100);
  assert.equal(estimate.amount,7.99);assert.equal(api.totalEstimate(rows[0]).amount,9.99);
  assert.match(api.spoolTooltip(rows[0],estimate),/Maximum saving: £100.00 per order/);
  assert.match(api.spoolLabel(rows[0]),/UKCREA3DPRINT25/);
});
test('banner saving cap is applied once and carried through mixed averages',()=>{
  const rows=api.withBannerOffers([row(250)],banner('BUY 4, GET 1 FREE WITH CAP100 (Max £100 off)'));
  assert.equal(api.spoolEstimate(rows[0]).amount,230);
  const average=api.matchingAverage(rows);assert.equal(average.amount,230);assert.equal(average.offer.cheapest.total,1150);
});
test('JAYO title and banner describe one offer; subtitle code gives a conditional 48 percent price',()=>{
  const coupon=api.getCoupon(subtitle('🎁20% off Code: FRIGHTNIGHT20✅PLA Classic-Black £15.99'));
  assert.equal(coupon.percent,20);assert.equal(coupon.code,'FRIGHTNIGHT20');assert.equal(coupon.source,'subtitle');
  const rows=api.withBannerOffers([row(10,{title:'【Buy 5 Pay 3】 JAYO PLA',coupon})],banner('BUY 3, GET 2 <span>FREE</span> (add 5 to basket)'));
  assert.equal(api.spoolEstimate(rows[0]).amount,4.8);
  assert.equal(api.totalEstimate(rows[0]).amount,8);
  assert.equal(api.matchingAverage(rows).amount,4.8);
  assert.equal(api.spoolEstimate(rows[0]).offer.spools,5);
  assert.match(api.priceTooltip(rows[0]),/seller’s subtitle/);
  assert.match(api.spoolTooltip(rows[0],api.spoolEstimate(rows[0])),/whether offers combine/);
});
test('same subtitle copied twice deduplicates, and purchase-panel coupon takes precedence',()=>{
  const markup=subtitle('20% off Code: FRIGHTNIGHT20');
  assert.equal(api.getCoupon(markup+markup).percent,20);
  const main='<main id="mainContent"><div data-testid="x-coupon" class="x-coupon">£5.00 off with code SAVE5</div><div class="x-item-title__subTitle">20% off Code: FRIGHTNIGHT20</div></main>';
  assert.equal(api.getCoupon(main).amount,5);assert.equal(api.getCoupon(main).code,'SAVE5');
});
test('DOM and worker subtitle paths agree',()=>{
  const text='🎁20% off Code: FRIGHTNIGHT20✅PLA Classic-Black £15.99';
  const dom={querySelectorAll:selector=>selector.includes('subTitle')?[{textContent:text}]:[]};
  assert.deepEqual(JSON.parse(JSON.stringify(api.getCoupon(dom))),JSON.parse(JSON.stringify(api.getCoupon(subtitle(text)))));
});
test('unmarked descriptions, recommendations and scripts cannot supply a coupon',()=>{
  assert.equal(api.getCoupon('<div class="x-item-title__subTitle">20% off Code: FALSE</div>'),null);
  assert.equal(api.getCoupon('<main id=mainContent><script>20% off Code: FALSE</script><div>20% off Code: FALSE</div></main>'),null);
  assert.equal(api.getCoupon(subtitle('20% off Code: ONE and 30% off Code: TWO')),null);
});
test('an additional coupon is not stacked with a code-required banner offer',()=>{
  const rows=api.withBannerOffers([row(10,{coupon:{percent:20,code:'ANOTHER'}})],banner('BUY 4, GET 1 FREE WITH CODE5'));
  assert.equal(api.spoolEstimate(rows[0]).amount,8);assert.equal(api.spoolEstimate(rows[0]).coupon,null);
});
test('invalid basket quantities, ambiguous caps and unrelated banners are ignored',()=>{
  assert.equal(api.getBannerOffer(banner('BUY 3, GET 2 FREE (add 4 to basket)')),null);
  assert.equal(api.getBannerOffer(banner('BUY 4, GET 1 FREE (Max unknown off)')),null);
  assert.equal(api.getBannerOffer(banner('UP TO 5% OFF WITH MULTI-BUY')),null);
  assert.equal(api.getBannerOffer(banner('BUY 4, GET 1 FREE WITH CODE (Max £100 off)')),null);
});

test('minimum order estimate and order sort distinguish spend from per-item offer price',()=>{
  const buyFour=row(10,{title:'Filament Buy 4 Pay 3'});
  const buyTen=row(11.67,{title:'Filament Buy 6 Get 4 Free'});
  const four=api.spoolEstimate(buyFour),ten=api.spoolEstimate(buyTen);
  assert.equal(four.orderQuantity,4);assert.equal(four.orderTotal,30);assert.equal(four.amount,7.5);
  assert.equal(ten.orderQuantity,10);assert.equal(ten.orderTotal,70.02);assert.equal(ten.amount,7);
  assert.ok(api.compareSpool(buyTen,buyFour,true)<0,'the ten-spool offer has the lower per-spool price');
  assert.ok(api.compareSpoolOrder(buyFour,buyTen,true)<0,'the four-item offer has the lower minimum spend');
  assert.match(api.spoolTooltip(buyFour,four),/Estimated minimum order spend: £30\.00 for 4 items/);
});

test('minimum order totals include the applicable coupon and known postage once',()=>{
  const coupon={percent:20};
  const rowWithOffer=row(10,{title:'Filament Buy 4 Pay 3',postage:2,total:12,coupon});
  const estimate=api.spoolEstimate(rowWithOffer);
  assert.equal(estimate.orderTotal,26);
  assert.equal(estimate.orderQuantity,4);
});

test('regular bulk offers are capped to the selected variant stock',()=>{
  const fourInStock=row(10,{title:'Filament Buy 3 Get 5 Free',availableQuantity:4});
  const estimate=api.spoolEstimate(fourInStock);
  assert.equal(estimate.offer,null);assert.equal(estimate.amount,10);assert.equal(estimate.orderQuantity,1);
  assert.equal(estimate.stockCapped,true);
  assert.match(api.spoolTooltip(fourInStock,estimate),/4 available for this variant/);
});

test('stock-limited percentage tiers use the best quantity the variant can satisfy',()=>{
  const message='10% off 2 · 15% off 3 · 20% off 4 or more items';
  const rowWithStock=api.withBannerOffers([row(10,{availableQuantity:3})],banner(message))[0];
  const estimate=api.spoolEstimate(rowWithStock);
  assert.equal(estimate.offer.spools,3);assert.equal(estimate.offer.percent,15);assert.equal(estimate.amount,8.5);
  assert.equal(estimate.stockCapped,true);
  assert.match(api.spoolTooltip(rowWithStock,estimate),/offers requiring more items were not applied/);
});

test('seller-wide bundle tiers are skipped unless this variant has a confirmed stock count',()=>{
  const message='10% off 2 · 15% off 3 · 20% off 4 or more items';
  const sellerTerms='Bundle discounts apply at checkout to eligible items from this seller.';
  const unknown=api.withBannerOffers([row(10)],banner(message),sellerTerms)[0];
  const unknownEstimate=api.spoolEstimate(unknown);
  assert.equal(unknownEstimate.offer,null);assert.equal(unknownEstimate.orderQuantity,1);
  assert.equal(unknownEstimate.stockOfferBlocked,true);
  assert.match(api.spoolTooltip(unknown,unknownEstimate),/seller-wide offer was not applied/);
  assert.equal(api.matchingAverage([unknown]).offer.quantity,4,'mixed bulk keeps its existing conditional seller-offer estimate');

  const fetchedHtml=api.withBannerOffers([row(10)],banner(message),'<script>"SME_BANNER":{"_type":"SMEBannerModule"}</script>')[0];
  assert.equal(api.spoolEstimate(fetchedHtml).offer,null,'scan HTML is seller-wide even without the rendered explanatory text');

  const three=api.withBannerOffers([row(10,{availableQuantity:3})],banner(message),sellerTerms)[0];
  const threeEstimate=api.spoolEstimate(three);
  assert.equal(threeEstimate.offer.spools,3);assert.equal(threeEstimate.offer.percent,15);

  const one=api.withBannerOffers([row(10,{availableQuantity:1})],banner(message),sellerTerms)[0];
  const oneEstimate=api.spoolEstimate(one);
  assert.equal(oneEstimate.offer,null);assert.equal(oneEstimate.orderQuantity,1);
  assert.equal(oneEstimate.stockCapped,true);
});

test('unknown stock does not discard a valid bulk offer',()=>{
  const item=row(10,{title:'Filament Buy 4 Pay 3'});
  const estimate=api.spoolEstimate(item);
  assert.equal(estimate.offer.spools,4);assert.equal(estimate.amount,7.5);assert.equal(estimate.stockCapped,false);
  assert.equal(estimate.stockUnknown,true);
  assert.match(api.spoolTooltip(item,estimate),/offer quantity could not be verified/);
});

test('eBay volume pricing falls back to the best tier within available stock',()=>{
  const script=JSON.stringify({VOLUME_PRICING:{_type:'VolumePricingViewModel',mskuVariationMap:{'1':{entries:[
    {paramValue:{quantitySelected:2,binModel:{price:{value:{value:9,currency:'GBP'}}}}},
    {paramValue:{quantitySelected:4,binModel:{price:{value:{value:7,currency:'GBP'}}}}}
  ]}}}});
  const rowWithTiers=api.withVolumePricing([row(10,{id:'1',availableQuantity:3})],[script])[0];
  const estimate=api.spoolEstimate(rowWithTiers);
  assert.equal(estimate.offer.spools,2);assert.equal(estimate.amount,9);assert.equal(estimate.orderTotal,18);
  assert.equal(estimate.stockCapped,true);
});

test('variant model stock counts and listing availability text are attached only to the matching variant',()=>{
  const script=JSON.stringify({variationsMap:{'1':{quantity:{available:2,sold:3,outOfStock:false}},'2':{quantity:{outOfStock:true}}},
    variationCombinations:{a:'1',b:'2'},menuItemMap:{a:{valueName:'Blue'},b:{valueName:'Red'}}});
  const rows=api.getRows([script]);
  assert.equal(rows[0].availableQuantity,2);assert.equal(rows[1].availableQuantity,0);
  const page={querySelector:selector=>selector.includes('availability')?{textContent:'Only 1 left'}:null,
    querySelectorAll:selector=>selector.includes('.x-sku')?[{value:'Blue'}]:[]};
  const refreshed=api.withCurrentAvailability([{id:'blue',values:['Blue']},{id:'red',values:['Red']}],page);
  assert.equal(refreshed[0].availableQuantity,1);assert.equal(refreshed[1].availableQuantity,undefined);
  assert.equal(api.currentAvailability({querySelector:()=>({textContent:'More than 10 available'})}).availableQuantity,11);
  assert.equal(api.currentAvailability({querySelector:()=>({textContent:'Limited quantity available'})}),null);
});
test('listing selection follows the URL variant ID before stale controls and falls back to controls',()=>{
  const rows=[{id:'123',values:['PLA','Blue']},{id:'456',values:['PETG','Red']}];
  const page={querySelectorAll:()=>[{value:'PETG'},{value:'Red'}]};
  assert.equal(api.selectedVariant(rows,page,'https://www.ebay.co.uk/itm/1?var=123'),rows[0]);
  assert.equal(api.selectedVariant(rows,page,'https://www.ebay.co.uk/itm/1?var=456'),rows[1]);
  assert.equal(api.selectedVariant(rows,{querySelectorAll:()=>[{value:'Select'},{value:''}]},'https://www.ebay.co.uk/itm/1?var=123'),rows[0]);
  assert.equal(api.selectedVariant(rows,{querySelectorAll:()=>[{value:'Select'}]},'https://www.ebay.co.uk/itm/1'),null);
});
test('listing selection follows live eBay control values after an in-place variant change',()=>{
  const rows=[{id:'123',values:['PETG','PETG Lemon Yellow']},{id:'456',values:['PLA Classic','PLA Classic Sunny Orange']}];
  const controls=[{value:'PETG'},{value:'PETG Lemon Yellow'}];
  const page={querySelectorAll:()=>controls};
  assert.equal(api.selectedVariant(rows,page,'https://www.ebay.co.uk/itm/1?var=123'),rows[0]);
  controls[0].value='PLA Classic';controls[1].value='PLA Classic Sunny Orange';
  assert.equal(api.selectedVariant(rows,page,'https://www.ebay.co.uk/itm/1?var=456'),rows[1]);
});
test('legacy percentage and fixed vouchers still work with missing or explicit codes',()=>{
  const html=text=>`<main id=mainContent><div class=x-coupon data-testid=x-coupon>${text}</div></main>`;
  assert.equal(api.getCoupon(html('10% off with code TEN')).percent,10);
  assert.equal(api.getCoupon(html('10% off with code')).percent,10);
  const coupon=api.getCoupon(html('£5.00 off with code FIVE'));
  assert.equal(api.spoolEstimate(row(10,{title:'Buy 5 Pay 3',coupon})).amount,5);
});

test('percentage coupon cap corrects the Flashforge 699 price to 624',()=>{
  const html='<main id=mainContent><div class=x-coupon data-testid=x-coupon><span>20% off with code TREATMORE20</span><span>Ends 18 Nov • Max £75.00</span></div></main>';
  const coupon=api.getCoupon(html),priced=row(699,{coupon});
  assert.equal(coupon.maxSaving,75);assert.equal(coupon.capCurrency,'GBP');
  assert.equal(api.totalEstimate(priced).amount,624);assert.equal(api.spoolEstimate(priced).amount,624);
  assert.equal(api.totalEstimate(priced).saving,75);assert.match(api.couponLabel(coupon),/max £75.00/);
});
test('caps are applied once per multi-buy order and consistently in averages',()=>{
  const coupon={percent:20,code:'CAP75',maxSaving:75,capCurrency:'GBP'};
  const priced=row(100,{title:'Buy 5 Pay 3',coupon});
  assert.equal(api.spoolEstimate(priced).amount,48); // subtotal 300, saving 60 below cap
  const expensive=row(200,{title:'Buy 5 Pay 3',coupon});
  assert.equal(api.spoolEstimate(expensive).amount,105); // subtotal 600, saving capped at 75
  assert.equal(api.matchingAverage([expensive]).amount,105);
  assert.match(api.spoolTooltip(expensive,api.spoolEstimate(expensive)),/once per order, not per item/);
});
test('coupon cap handles smaller purchases, postage, fixed discounts and currency safety',()=>{
  const capped={percent:20,maxSaving:75,capCurrency:'GBP'};
  assert.equal(api.totalEstimate(row(100,{coupon:capped})).amount,80);
  assert.equal(api.totalEstimate(row(699,{coupon:capped,postage:10,total:709})).amount,634);
  assert.equal(api.totalEstimate(row(100,{coupon:{amount:20,currency:'GBP',maxSaving:10,capCurrency:'GBP'}})).amount,90);
  assert.equal(api.totalEstimate(row(699,{coupon:{...capped,capCurrency:'USD'}})).coupon,null);
});
test('DOM cap parsing agrees with worker markup and ambiguous caps are rejected',()=>{
  const text='20% off with code TREATMORE20 Ends 18 Nov • Max £75.00';
  const dom={querySelectorAll:selector=>selector.includes('x-coupon')?[{textContent:text}]:[]};
  assert.equal(api.getCoupon(dom).maxSaving,75);
  assert.equal(api.getCoupon(subtitle('20% off Code: SAVE Maximum discount: £25')).maxSaving,25);
  assert.equal(api.getCoupon(subtitle('20% off Code: SAVE Max unknown')),null);
});

test('mixed average applies coupon-only discounts and caps instead of raw item prices',()=>{
  const coupon={percent:20,maxSaving:75,capCurrency:'GBP'};
  assert.equal(api.matchingAverage([row(699,{coupon})]).amount,624);
  assert.equal(api.matchingAverage([row(15,{coupon}),row(16,{coupon})]).amount,12.4);
  assert.equal(api.matchingAverage([row(100,{coupon,postage:10,total:110})]).amount,90);
});
test('mixed average includes fixed coupons and per-variant offers even when quantities differ',()=>{
  const coupon={amount:5,currency:'GBP'};
  assert.equal(api.matchingAverage([row(10,{coupon}),row(20,{coupon})]).amount,10);
  const rows=[row(10,{title:'Buy 5 Pay 3'}),row(10,{title:'Buy 4 Pay 3'})];
  assert.equal(api.matchingAverage(rows).amount,6.75);assert.equal(api.matchingAverage(rows).offer,null);
});

test('percentage quantity tiers from the YOUSU banner reduce bulk price at four items',()=>{
  const htmlMessage='<SPAN STYLE="COLOR:#DD1E31">10%</SPAN> off 2 · <SPAN STYLE="COLOR:#DD1E31">15%</SPAN> off 3 · <SPAN STYLE="COLOR:#DD1E31">20%</SPAN> off 4 or more items';
  const rows=api.withBannerOffers([row(14.85,{singleItem:true,title:'YOUSU Dual Colour Matte PLA 3D Printer Filament'})],banner(htmlMessage));
  const estimate=api.spoolEstimate(rows[0]);
  assert.equal(estimate.recognised,true);
  assert.equal(estimate.amount,11.88);
  assert.equal(estimate.offer.spools,4);
  assert.equal(estimate.offer.percent,20);
  assert.match(api.spoolLabel(rows[0]),/Requires 4/);
  assert.match(api.spoolTooltip(rows[0],estimate),/20%/);
  assert.equal(api.displayTotal(rows[0],value=>String(value)),api.displayTotal(row(14.85),value=>String(value)));
});
test('percentage banners select one tier, include postage once and reject ambiguous terms',()=>{
  const script=banner('10% off 2 · 15% off 3 · 20% off 4 or more items');
  assert.equal(api.spoolEstimate(api.withBannerOffers([row(10,{postage:4,total:14})],script)[0]).amount,9);
  for(const text of ['10% off 2 · 15% off 2','100% off 4','20% off 0','20% off 4 with CODE','20% off 4 (Max £5 off)']) {
    assert.equal(api.getBannerOffer(banner(text)),null,text);
  }
});
