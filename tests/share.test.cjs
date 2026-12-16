const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
function setup(){
  const context={URL,Intl,console};
  vm.createContext(context);
  for(const name of ['variants','share'])vm.runInContext(fs.readFileSync(`${__dirname}/../js/${name}.js`,'utf8'),context);
  return context.EbayShare;
}
const row={url:'https://www.ebay.co.uk/itm/Example/123456789012?var=111&_trkparms=secret&mkcid=1#tracking',id:'987654321012',title:'PLA filament',label:'Yellow 1 kg',amount:10,total:13,postage:3,currency:'GBP',inStock:true};
const format=value=>Number.isFinite(value.amount)?`£${value.amount.toFixed(2)}`:'Unknown';

test('shared links select the exact variant and omit tracking, fragments and invalid IDs',()=>{
  const api=setup();
  assert.equal(api.prepare(row,format).url,'https://www.ebay.co.uk/itm/123456789012?var=987654321012');
  assert.equal(api.prepare({...row,singleItem:true},format).url,'https://www.ebay.co.uk/itm/123456789012');
  assert.equal(api.prepare({...row,url:undefined},format,'https://www.ebay.com/itm/123456789012').url,'https://www.ebay.com/itm/123456789012?var=987654321012');
  assert.equal(api.prepare({...row,id:undefined},format).url,'https://www.ebay.co.uk/itm/123456789012?var=111');
  for(const url of ['javascript:alert(1)','https://ebay.co.uk.evil.test/itm/123','https://evil.test/itm/123','http://www.ebay.com/itm/123','https://www.ebay.com/sch/foo'])assert.equal(api.prepare({...row,url},format),null,url);
  assert.equal(api.prepare({...row,hiddenPreview:true},format),null);
});
test('drafts explain conditional prices, unknown postage, stock, bulk quantity and snapshot age',()=>{
  const api=setup();
  const draft=api.prepare({...row,coupon:{percent:20,code:'SAVE20'},postage:undefined,total:undefined,outOfStock:true,inStock:false,fetchedAt:Date.UTC(2026,11,16)},format);
  assert.match(draft.text,/Variant: Yellow 1 kg/);assert.match(draft.text,/Individual purchase estimate: £8.00/);
  assert.match(draft.text,/Code: SAVE20/);assert.match(draft.text,/Postage unknown/);assert.match(draft.text,/Out of stock/);assert.match(draft.text,/2026-12-16T00:00:00.000Z/);
  const bulk=api.prepare({...row,title:'PLA filament Buy 3 get 1 free'},format);
  assert.match(bulk.text,/Bulk estimate: .*per listed item/);assert.match(bulk.text,/Requires 4/);
  const auction=api.prepare({...row,isAuction:true},format);assert.match(auction.text,/Current bid estimate/);
  const unknown=api.prepare({...row,amount:undefined,total:undefined,postage:undefined,inStock:undefined},format);assert.match(unknown.text,/Unknown/);assert.match(unknown.text,/Availability unknown/);assert.doesNotMatch(unknown.text,/£0.00/);
});
test('share composers use edited content and encoded parameters without publishing or arbitrary redirects',()=>{
  const api=setup(),deal=api.prepare(row,format),text='My find & why? #PLA\nExtra details + coupon';
  const destinations=api.destinations(deal,text);
  const byName=name=>new URL(destinations.find(item=>item.name===name).url);
  assert.equal(byName('Facebook').searchParams.get('u'),deal.url);assert.equal(byName('Facebook').searchParams.has('quote'),false);
  assert.equal(byName('Reddit').searchParams.get('title'),'My find & why? #PLA');assert.equal(byName('Reddit').searchParams.get('url'),deal.url);
  assert.equal(byName('Snapchat').searchParams.get('link'),deal.url);
  assert.equal(byName('WhatsApp').searchParams.get('text'),text+'\n\n'+deal.url);
  assert.equal(byName('Telegram').searchParams.get('text'),text);assert.equal(byName('Telegram').searchParams.get('url'),deal.url);
  assert.equal(byName('Instagram · paste manually').href,'https://www.instagram.com/');
  assert.equal(api.destinations(deal,'x'.repeat(1000)).find(item=>item.name==='Reddit').url.includes('title='+'x'.repeat(301)),false);
});
