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
  assert.ok(draft.text.endsWith('Found using eBay Filament Finder - a free Chrome extension.'));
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
  assert.equal(byName('Reddit').searchParams.get('title'),'My find & why? #PLA');assert.equal(byName('Reddit').searchParams.get('text'),text+'\n\n'+deal.url);assert.equal(byName('Reddit').searchParams.get('type'),'TEXT');assert.equal(byName('Reddit').searchParams.get('selftext'),'true');
  assert.equal(byName('Snapchat').searchParams.get('link'),deal.url);
  assert.equal(byName('WhatsApp').searchParams.get('text'),text+'\n\n'+deal.url);
  assert.equal(byName('Telegram').searchParams.get('text'),text);assert.equal(byName('Telegram').searchParams.get('url'),deal.url);
  assert.equal(byName('Instagram').href,'https://www.instagram.com/');
  for(const name of ['Facebook','Reddit','Snapchat','Instagram'])assert.equal(destinations.find(item=>item.name===name).copyFirst,true);
  for(const name of ['WhatsApp','Telegram'])assert.ok(!destinations.find(item=>item.name===name).copyFirst);
  assert.equal(api.destinations(deal,'x'.repeat(1000)).find(item=>item.name==='Reddit').url.includes('title='+'x'.repeat(301)),false);
});

function panelHarness({writeText=async()=>{},activation=true}={}){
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
  const api=setup({document:{createElement:tag=>new Element(tag)},window,navigator:{clipboard:{writeText},userActivation:{isActive:activation}},innerWidth:1200,innerHeight:900,MutationObserver:class{observe(){}disconnect(){}}});
  const button=api.button(row,format);root.append(button);
  return {api,root,opened,async start(){await button.click();},find:name=>root.find(node=>node.textContent===name),draft:()=>root.find(node=>node.tag==='textarea'),status:()=>root.find(node=>node.className==='finder-share-status')};
}
test('copy-and-open buttons carry the edited full message before opening any platform',async()=>{
  for(const name of ['Facebook','Reddit','Snapchat','Instagram']){
    let copied,complete;
    const h=panelHarness({writeText:value=>{copied=value;return new Promise(resolve=>complete=resolve);}});
    await h.start();const draft=h.draft();draft.value='Edited price and coupon\nMy full message';draft.listeners.input();
    const pending=h.find(`${name} · copy + open`).click();
    assert.equal(copied,'Edited price and coupon\nMy full message\n\nhttps://www.ebay.co.uk/itm/123456789012?var=987654321012');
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
