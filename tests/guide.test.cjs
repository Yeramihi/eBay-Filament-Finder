const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
test('toolbar context menu and sidebar message both open the bundled guide',async()=>{
  let install,click,message;const menus=[],tabs=[];
  const event=()=>({addListener(){}});
  const chrome={runtime:{id:'test-extension',onMessage:{addListener:fn=>message=fn},onInstalled:{addListener:fn=>install=fn},getManifest:()=>({version:'1.4'}),getURL:p=>'chrome-extension://test-extension/'+p},
    tabs:{create:async details=>tabs.push(details),onUpdated:event(),onRemoved:event(),onActivated:event()},windows:{onRemoved:event()},storage:{local:{get:async()=>({}),set:async()=>{}}},
    contextMenus:{removeAll:async()=>{},create:(details,callback)=>{menus.push(details);callback();},onClicked:{addListener:fn=>click=fn}}};
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/background.js`,'utf8'),{chrome,importScripts(){},console,URL,Map,Date});
  install({reason:'install'});await new Promise(r=>setTimeout(r,0));
  const menu=menus.find(m=>m.title==='User guide');assert.ok(menu);assert.equal(menu.contexts[0],'action');
  click({menuItemId:menu.id},{});await new Promise(r=>setTimeout(r,0));
  let response;
  assert.equal(message({type:'open-finder-guide'},{id:'test-extension'},r=>response=r),true);
  await new Promise(r=>setTimeout(r,0));assert.equal(response.opened,true);
  assert.equal(tabs.length,2);
  assert.ok(tabs.every(t=>t.url==='chrome-extension://test-extension/html/guide.html'));
  message({type:'open-finder-guide'},{id:'other-extension'},()=>{});
  assert.equal(tabs.length,2);
});
test('guide retains its sort screenshots and documents the current separate type and direction controls',()=>{
  const html=fs.readFileSync(`${__dirname}/../html/guide.html`,'utf8');
  const screenshots=[...html.matchAll(/<img src="\.\.\/images\/guide\/((?:search|listing)-(?:title|label|total|spool|average)-(?:asc|desc)\.jpg)"/g)].map(m=>m[1]);
  assert.equal(screenshots.length,16);assert.equal(new Set(screenshots).size,16);
  for(const filename of screenshots)assert.ok(fs.statSync(`${__dirname}/../images/guide/${filename}`).size>1000);
  assert.match(html,/Bulk: item price/);assert.match(html,/Bulk: minimum spend required/);assert.match(html,/separate <strong>↑<\/strong> or <strong>↓<\/strong>/);
});

test('release pages link only to bundled images and valid local anchors',()=>{
  for(const page of ['guide','whats-new']) {
    const html=fs.readFileSync(`${__dirname}/../html/${page}.html`,'utf8');
    for(const [,path] of html.matchAll(/(?:src|href)="(\.\.\/[^"#]+)"/g))assert.ok(fs.existsSync(`${__dirname}/../html/${path}`),path);
    const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
    for(const [,id] of html.matchAll(/href="#([^"]+)"/g))assert.ok(ids.has(id),`${page}: ${id}`);
    assert.ok(!/<script(?! src="\.\.\/js\/guide\.js" defer><\/script>)|onerror=|onclick=/i.test(html),'documentation uses only its bundled external script');
  }
});
test('guide covers current modes, cache, separate views, coupons and full-data filtering',()=>{
  const html=fs.readFileSync(`${__dirname}/../html/guide.html`,'utf8');
  for(const id of ['modes','cache','views','prices','sorting','settings','performance'])assert.ok(html.includes(`id="${id}"`));
  for(const name of ['Background','Visible tabs','Mixed','Always show all cached data','Purge all cache','Clear remembered missing listings','Search results view','Listing page view','Never dropped','Retry cache save'])assert.ok(html.includes(name),name);
  assert.ok(html.includes('not copied into the filters'));assert.ok(html.includes('all loaded in-memory rows'));
  assert.ok(!html.includes('before offers, coupons and postage'));assert.ok(!html.includes('copies your current eBay search'));
});

test('all bundled page titles and release documentation match the manifest version',()=>{
  const version=JSON.parse(fs.readFileSync(`${__dirname}/../manifest.json`,'utf8')).version;
  for(const file of fs.readdirSync(`${__dirname}/../html`).filter(name=>name.endsWith('.html'))) {
    const html=fs.readFileSync(`${__dirname}/../html/${file}`,'utf8');
    const title=/<title>(.*?)<\/title>/.exec(html)?.[1];
    assert.ok(title?.includes(version),`${file} title must include ${version}`);
  }
  for(const page of ['guide','whats-new']) {
    const html=fs.readFileSync(`${__dirname}/../html/${page}.html`,'utf8');
    assert.ok(html.includes(`Version ${version}`) || html.includes(`VERSION ${version}`));
    assert.ok(!/version 1\.4|VERSION 1\.4|USER GUIDE · 1\.4/i.test(html));
    if(page==='guide')for(const term of ['Automatic scan','Auctions','Not recognised types','512','View','Remove from cache']) assert.ok(html.includes(term),`${page}: ${term}`);
  }
  const guide=fs.readFileSync(`${__dirname}/../html/guide.html`,'utf8');
  assert.ok(!guide.includes('There is no initial automatic scan'));
  assert.ok(!guide.includes('Matching ignores case and uses text fragments'));
});

test('version 1.6 documentation explains stock-capped bulk and live variant selection',()=>{
  const guide=fs.readFileSync(`${__dirname}/../html/guide.html`,'utf8');
  const release=fs.readFileSync(`${__dirname}/../html/whats-new.html`,'utf8');
  for(const text of ['known stock count caps','same variant','Click anywhere on a variant tile','Mixed bulk average is a comparison','does not infer product weight'])assert.ok(guide.includes(text),text);
  for(const text of ['STOCK-AWARE BULK','Bulk: minimum spend required','Click anywhere on a variant tile','Gemini Nano product analysis','price-per-kilogram sorting'])assert.ok(release.includes(text),text);
});

test('guide search handles collapsed content, literal input, clearing and current-section navigation',()=>{
  class Element {
    constructor(text=''){this.textContent=text;this.children=[];this.attributes={};this.events={};this.top=0;}
    addEventListener(name,fn){this.events[name]=fn;}
    append(child){this.children.push(child);}
    replaceChildren(){this.children=[];}
    setAttribute(name,value){this.attributes[name]=value;}
    getAttribute(name){return this.attributes[name];}
    removeAttribute(name){delete this.attributes[name];}
    getBoundingClientRect(){return {top:this.top,height:70};}
    focus(){this.focused=true;}
    querySelector(){return new Element(this.title);}
    querySelectorAll(){return this.panels||[];}
  }
  const input=new Element(),results=new Element(),status=new Element();
  const panel=new Element('Coupon saving cap');
  const first=new Element('Prices Coupon saving cap'),second=new Element('Scanning visible tabs');
  Object.assign(first,{id:'prices',title:'Prices',top:100,panels:[panel]});
  Object.assign(second,{id:'modes',title:'Scanning',top:700});
  const links=[first,second].map(section=>{const link=new Element();link.attributes.href='#'+section.id;return link;});
  const document={getElementById:id=>({'guide-search':input,'guide-search-results':results,'guide-search-status':status}[id]),
    querySelectorAll:selector=>selector.startsWith('main')?[first,second]:links,
    querySelector:()=>new Element(),createElement:()=>new Element(),addEventListener(){},documentElement:{scrollHeight:2000}};
  const window={scrollY:0,innerHeight:600,events:{},addEventListener(name,fn){this.events[name]=fn;},requestAnimationFrame(fn){this.frame=fn;}};
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/guide.js`,'utf8'),{document,window});
  input.value='COUPON cap';input.events.input();
  assert.equal(results.children.length,1);assert.equal(results.children[0].children[0].href,'#prices');
  results.children[0].children[0].events.click();assert.equal(panel.open,true);assert.equal(first.focused,true);
  input.value='<img onerror=alert(1)>';input.events.input();assert.equal(results.children.length,0);assert.match(status.textContent,/No matching/);
  input.value='  ';input.events.input();assert.equal(results.hidden,true);assert.equal(status.textContent,'');
  first.top=-100;window.scrollY=200;window.events.scroll();window.frame();assert.equal(links[0].attributes['aria-current'],'location');
  second.top=80;window.events.scroll();window.frame();assert.equal(links[1].attributes['aria-current'],'location');assert.equal(links[0].attributes['aria-current'],undefined);
  second.top=300;window.scrollY=1400;window.events.scroll();window.frame();assert.equal(links[1].attributes['aria-current'],'location');
});
