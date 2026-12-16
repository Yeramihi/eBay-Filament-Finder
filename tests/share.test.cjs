const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
function setup(extra={}){
  const context={URL,Intl,console,...extra};
  vm.createContext(context);
  for(const name of ['variants','share'])vm.runInContext(fs.readFileSync(`${__dirname}/../js/${name}.js`,'utf8'),context);
  return context.EbayShare;
}
const row={url:'https://www.ebay.co.uk/itm/Example/123456789012?var=111&_trkparms=secret&mkcid=1#tracking',id:'987654321012',title:'PLA filament',label:'Yellow 1 kg',amount:10,total:13,postage:3,currency:'GBP',inStock:true};
const attribution='🔍 Found with eBay Filament Finder – a free Chrome extension.';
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
  assert.match(draft.text,/Selected variant: Yellow 1 kg/);assert.match(draft.text,/Estimated £8.00 for one item/);
  assert.match(draft.text,/code: SAVE20/);assert.match(draft.text,/Delivery cost is unknown/);assert.match(draft.text,/out of stock/);assert.match(draft.text,/Prices checked:/);assert.doesNotMatch(draft.text,/2026-12-16T/);
  const bulk=api.prepare({...row,title:'PLA filament Buy 3 get 1 free'},format);
  assert.match(bulk.text,/Estimated .*per item when buying 4/);assert.match(bulk.text,/Buy 4, pay for 3/);
  const auction=api.prepare({...row,isAuction:true},format);assert.match(auction.text,/current bid/);
  const unknown=api.prepare({...row,amount:undefined,total:undefined,postage:undefined,inStock:undefined},format);assert.doesNotMatch(unknown.text,/Estimated/);assert.match(unknown.text,/Check availability/);assert.doesNotMatch(unknown.text,/£0.00/);
});
test('share composers use edited content and encoded parameters without publishing or arbitrary redirects',()=>{
  const api=setup(),deal=api.prepare(row,format),text='My find & why? #PLA\nExtra details + coupon';
  const destinations=api.destinations(deal,text);
  const byName=name=>new URL(destinations.find(item=>item.name===name).url);
  assert.equal(byName('Facebook').searchParams.get('u'),deal.url);assert.equal(byName('Facebook').searchParams.has('quote'),false);
  assert.equal(byName('Reddit').searchParams.get('title'),'My find & why? #PLA');assert.equal(byName('Reddit').searchParams.get('text'),text+'\n\n🔗 '+deal.url+'\n\n'+attribution);assert.equal(byName('Reddit').searchParams.get('type'),'TEXT');assert.equal(byName('Reddit').searchParams.get('selftext'),'true');
  assert.equal(byName('Snapchat').searchParams.get('link'),deal.url);
  assert.equal(byName('WhatsApp').searchParams.get('text'),text+'\n\n🔗 '+deal.url+'\n\n'+attribution);
  assert.equal(byName('Telegram').searchParams.get('text'),text+'\n\n'+attribution);assert.equal(byName('Telegram').searchParams.get('url'),deal.url);
  assert.equal(byName('Instagram').href,'https://www.instagram.com/');
  for(const name of ['Facebook','Reddit','Snapchat','Instagram'])assert.equal(destinations.find(item=>item.name===name).copyFirst,true);
  for(const name of ['WhatsApp','Telegram'])assert.ok(!destinations.find(item=>item.name===name).copyFirst);
  assert.equal(api.destinations(deal,'x'.repeat(1000)).find(item=>item.name==='Reddit').url.includes('title='+'x'.repeat(301)),false);
});

function panelHarness({writeText=async()=>{},activation=true,sendMessage}={}){
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.attributes={};this.style={};this.isConnected=true;this._text='';}
    append(...nodes){for(const child of nodes){child.parent=this;this.children.push(child);}}
    replaceChildren(){this.children=[];}
    set textContent(value){this._text=value;this.children=[];}
    get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
    setAttribute(key,value){this.attributes[key]=value;}
    addEventListener(type,callback){this.listeners[type]=callback;}
    removeEventListener(type){delete this.listeners[type];}
    getBoundingClientRect(){return {left:100,bottom:150,width:390,height:500};}
    getRootNode(){let node=this;while(node.parent)node=node.parent;return node;}
    showPopover(){}
    remove(){this.parent.children=this.parent.children.filter(node=>node!==this);this.isConnected=false;}
    focus(){this.focused=true;}
    select(){this.selected=true;}
    find(predicate){for(const child of this.children){if(predicate(child))return child;const match=child.find(predicate);if(match)return match;}}
    async click(){return this.listeners.click({preventDefault(){},stopPropagation(){}});}
  }
  const root=new Element('root'),window=new Element('window'),opened=[];
  window.open=(...args)=>opened.push(args);
  const api=setup({document:{createElement:tag=>new Element(tag)},window,navigator:{clipboard:{writeText},userActivation:{isActive:activation}},innerWidth:1200,innerHeight:900,MutationObserver:class{observe(){}disconnect(){}},...(sendMessage?{EbayRuntime:{onDispose(){},sendMessage}}:{})});
  const button=api.button(row,format);root.append(button);
  return {api,root,opened,async start(){await button.click();},find:name=>root.find(node=>node.textContent===name),draft:()=>root.find(node=>node.tag==='textarea'),status:()=>root.find(node=>node.className==='finder-share-status')};
}
test('copy-and-open buttons carry the edited full message before opening any platform',async()=>{
  for(const name of ['Facebook','Reddit','Snapchat','Instagram']){
    let copied,complete;
    const h=panelHarness({writeText:value=>{copied=value;return new Promise(resolve=>complete=resolve);}});
    await h.start();const draft=h.draft();draft.value='Edited price and coupon\nMy full message';draft.listeners.input();
    const pending=h.find(`${name} · copy + open`).click();
    assert.equal(copied,'Edited price and coupon\nMy full message\n\n🔗 https://www.ebay.co.uk/itm/123456789012?var=987654321012\n\n'+attribution);
    assert.equal(h.opened.length,0,'never open before copying completes');
    complete();await pending;assert.equal(h.opened.length,1);assert.equal(h.opened[0][2],'noopener,noreferrer');
    assert.match(h.status().textContent,/Message and link copied/);assert.ok(h.find(`Open ${name}`));
    if(name==='Reddit')assert.equal(new URL(h.opened[0][0]).searchParams.get('text'),copied);
  }
});
test('clipboard failure and expired popup gestures preserve an explicit open link without claiming a copy',async()=>{
  const failed=panelHarness({writeText:async()=>{throw Error('Permission denied');}});await failed.start();
  await failed.find('Facebook · copy + open').click();assert.equal(failed.opened.length,0);assert.match(failed.status().textContent,/Clipboard unavailable/);assert.equal(failed.draft().selected,true);assert.ok(failed.find('Open Facebook'));
  const delayed=panelHarness({activation:false});await delayed.start();await delayed.find('Instagram · copy + open').click();
  assert.equal(delayed.opened.length,0);assert.match(delayed.status().textContent,/copied/);assert.equal(delayed.find('Open Instagram').href,'https://www.instagram.com/');
});
test('closing while copying cancels opening the destination',async()=>{
  let complete;
  const h=panelHarness({writeText:()=>new Promise(resolve=>complete=resolve)});await h.start();
  const pending=h.find('Snapchat · copy + open').click();h.api.close();complete();await pending;assert.equal(h.opened.length,0);
});

test('identified products produce concise posts from the selected variant with exact bulk totals and attribution',()=>{
  const api=setup(),product={...row,amount:9.99,total:9.99,postage:0,title:'SUNLU PLA PETG ABS TPU filament Buy 3 Get 1 Free',label:'Silk Grey Silk PLA+ 1kg',brand:'SUNLU',filamentType:'Silk PLA+',colour:'Silk Grey',spoolWeight:'1kg',packSize:1,fetchedAt:Date.UTC(2026,11,16,13,41)};
  const post=api.prepare(product,format,undefined,{}, {locale:'en-GB',timeZone:'Europe/London'}).text;
  assert.ok(post.startsWith('🔥 Filament Deal – SUNLU Silk PLA+\n\n🎨 Colour: Silk Grey\n📦 Spool size: 1kg'));
  assert.match(post,/Estimated £9.99 for one spool/);
  assert.match(post,/Estimated £7.49 per spool when buying 4 \(£29.97 total\)/);
  assert.doesNotMatch(post,/£29.96|PETG|ABS|Selected variant|\*\*/);
  assert.match(post,/Prices checked: 16 December 2026 at 13:41 GMT\./);
  assert.ok(post.endsWith('\n\n'+attribution));
  assert.equal((post.match(/https:\/\//g)||[]).length,1);
  assert.equal(api.completeText(post,api.prepare(product,format).url),post);
});
test('coupons, saving caps, fixed vouchers and code-required bulk offers remain deterministic and are not repeated',()=>{
  const api=setup();
  const capped=api.prepare({...row,title:'Buy 4 Pay 3 PLA',postage:0,total:10,coupon:{percent:20,code:'SAVE20',maxSaving:2,capCurrency:'GBP'}},format).text;
  assert.match(capped,/Estimated £8.00 for one item/);assert.match(capped,/£7.00 per item when buying 4 \(£28.00 total\)/);
  assert.equal(capped.split('SAVE20').length-1,1);assert.equal(capped.split('20% off').length-1,1);assert.equal(capped.split('up to £2.00 off per order').length-1,1);
  const fixed=api.prepare({...row,title:'Buy 4 Pay 3 PLA',postage:0,total:10,coupon:{amount:5,currency:'GBP',code:'FIVE'}},format).text;
  assert.match(fixed,/£6.25 per item when buying 4 \(£25.00 total\)/);
  const banner=api.prepare({...row,postage:0,total:10,bannerOffer:{pay:3,free:1,spools:4,factor:.75,code:'BULK',maxSaving:1,currency:'GBP'},coupon:{percent:20,code:'SINGLE'}},format).text;
  assert.match(banner,/£9.75 per item when buying 4 \(£39.00 total\)/);assert.match(banner,/Bulk offer code: BULK/);assert.match(banner,/Single-item coupon code: SINGLE/);
});
test('browser locale, marketplace currency, local clock conventions and daylight saving are respected',()=>{
  const api=setup(),winter={...row,fetchedAt:Date.UTC(2026,11,16,13,41)};
  const us=api.prepare({...winter,url:'https://www.ebay.com/itm/123456789012',currency:'USD'},format,undefined,{}, {locale:'en-US',timeZone:'America/New_York'}).text;
  assert.match(us,/\$13.00/);assert.match(us,/December 16, 2026 at 8:41 AM EST/);assert.doesNotMatch(us,/£|T13:41/);
  const summer=api.prepare({...winter,fetchedAt:Date.UTC(2026,6,16,12,41)},format,undefined,{}, {locale:'en-GB',timeZone:'Europe/London'}).text;
  assert.match(summer,/13:41 (?:BST|GMT\+1)/);
  const german=api.prepare(winter,format,undefined,{}, {locale:'de-DE',timeZone:'Europe/Berlin'}).text;
  assert.match(german,/13,00\s*£/);assert.match(german,/14:41/);
});
test('unavailable attributes use original listing and variant; uncertain prices and inappropriate bulk sections are omitted',()=>{
  const api=setup(),post=api.prepare({...row,title:'PLA PETG ABS filament',label:'Yellow 1 kg',amount:null,total:null,currency:null,postage:null},format).text;
  assert.match(post,/🔥 Filament Deal – PLA PETG ABS filament/);assert.match(post,/Selected variant: Yellow 1 kg/);
  assert.doesNotMatch(post,/Colour:|Spool size:|Pack size:|Estimated|Coupon:|Prices checked:/);
  const packed=api.prepare({...row,productAttributes:{brand:'Maker',filamentType:'PLA',colour:'Blue',spoolWeight:'500g',packSize:2}},format).text;
  assert.match(packed,/Pack size: 2 spools/);assert.match(packed,/for one pack/);
  assert.doesNotMatch(api.prepare({...row,isAuction:true,title:'Buy 4 Pay 3 filament'},format).text,/when buying/);
});

test('sharing opens immediately during model checks/downloads and offers an explicit setup action',async()=>{
 let resolve;const messages=[];
 const h=panelHarness({sendMessage:message=>{messages.push(message);return message.type==='finder-share-attributes'?new Promise(done=>resolve=done):Promise.resolve({opened:true});}});
 await h.start();assert.match(h.draft().value,/🔥 Filament Deal/);assert.ok(h.find('Facebook · copy + open'));
 assert.match(h.find('Retrieving additional information…').className,/finder-share-retrieving/);
 assert.equal(messages[0].title,'PLA filament');assert.equal(messages[0].variant,'Yellow 1 kg');assert.equal(Object.hasOwn(messages[0],'amount'),false);
 resolve({state:'downloadable',attributes:null});await new Promise(done=>setTimeout(done,0));
 assert.equal(h.find('Set up local product details').hidden,false);
 await h.find('Set up local product details').click();assert.equal(messages[1].type,'finder-share-ai-setup');
 assert.match(h.draft().value,/Selected variant: Yellow 1 kg/);
});
test('late extraction never overwrites user edits; applying attributes cannot change prices or links',async()=>{
 let resolve;
 const h=panelHarness({sendMessage:()=>new Promise(done=>resolve=done)});await h.start();
 h.draft().value='My edited post';h.draft().listeners.input();
 resolve({state:'available',attributes:{brand:'SUNLU',filamentType:'PLA',colour:'Yellow',spoolWeight:'1kg',packSize:1,amount:1,url:'https://evil.test/'}});
 await new Promise(done=>setTimeout(done,0));assert.equal(h.draft().value,'My edited post');
 assert.equal(h.find('Replace with extracted details').hidden,false);await h.find('Replace with extracted details').click();
 assert.match(h.draft().value,/🔥 Filament Deal – SUNLU PLA/);assert.match(h.draft().value,/£13.00/);assert.match(h.draft().value,/var=987654321012/);assert.doesNotMatch(h.draft().value,/evil.test|£1.00/);assert.ok(h.draft().value.endsWith(attribution));
});
test('an already-copied fallback post is preserved when local extraction finishes',async()=>{
 let resolve;
 const h=panelHarness({sendMessage:()=>new Promise(done=>resolve=done)});await h.start();
 const original=h.draft().value;await h.find('Copy message + link').click();
 resolve({state:'available',attributes:{brand:'SUNLU',filamentType:'PLA'}});await new Promise(done=>setTimeout(done,0));
 assert.equal(h.draft().value,original);assert.equal(h.find('Replace with extracted details').hidden,false);
});

test('selected sort leads the post and only a code used for that price reaches the headline',()=>{
  const api=setup();
  const offer={...row,postage:0,total:10,bannerOffer:{pay:3,free:1,spools:4,factor:.75,code:'BULK',maxSaving:1,currency:'GBP'}};
  const prepare=(sortKey,average)=>api.prepare(offer,format,undefined,{}, {locale:'en-GB',sortKey,average});
  const bulk=prepare('spool');
  assert.match(bulk.title,/£9\.75 with code!$/);
  assert.match(bulk.prices[0],/buy 4, £39\.00 total/);
  assert.match(bulk.text,/Remember to use the code at checkout!/);
  const individual=prepare('total');
  assert.match(individual.prices[0],/£10\.00/);
  assert.doesNotMatch(individual.title,/with code/);
  const mixed=prepare('average',{amount:9.5,currency:'GBP',count:3,offer:{quantity:4,identical:true,code:'BULK'}});
  assert.match(mixed.title,/£9\.50 with code!$/);
  assert.match(mixed.prices[0],/across 3 matching variants \(buy 4 items of the same variant\)/);
});

test('selected variant supplies filament type without model extraction',()=>{
  assert.equal(setup().attributes({...row,label:'High Speed Matte PETG'}).filamentType,'High Speed Matte PETG');
});
