const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
function setup(){
  class Node {
    constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.style={};this.attrs={};this.events={};this.className='';this._text='';this.classList={contains:name=>this.className.split(/\s+/).includes(name),toggle:(name,yes)=>{const classes=new Set(this.className.split(/\s+/).filter(Boolean));if(yes)classes.add(name);else classes.delete(name);this.className=[...classes].join(' ');}};}
    append(...nodes){for(let node of nodes){if(typeof node==='string')node=new Node('#text');node.remove();node.parent=this;this.children.push(node);}}
    prepend(node){this.append(node);this.children.unshift(this.children.pop());}
    after(node){const parent=this.parent;if(!parent)return;node.remove();node.parent=parent;parent.children.splice(parent.children.indexOf(this)+1,0,node);}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=undefined;}
    replaceChildren(...nodes){for(const child of this.children)child.parent=undefined;this.children=[];this._text='';this.append(...nodes);}
    get childNodes(){return this.children;}
    get textContent(){return this._text+this.children.map(node=>node.textContent).join('');}
    set textContent(text){this.children=[];this._text=text;}
    setAttribute(name,value){this.attrs[name]=value;if(name==='id')this.id=value;}
    removeAttribute(name){delete this.attrs[name];}
    hasAttribute(name){return name in this.attrs;}
    matches(selector){return selector.split(',').some(raw=>{const part=raw.trim();if(part.startsWith('.'))return this.classList.contains(part.slice(1));if(part.startsWith('[')){const [,name,value]=part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/)||[];const current=name?.startsWith('data-')?this.dataset[name.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]:this.attrs[name];return current!==undefined&&(value===undefined||current===value);}return this.tagName===part.toUpperCase();});}
    querySelectorAll(selector){const parts=selector.split(' '),last=parts.pop(),found=[];const visit=node=>{for(const child of node.children){if(child.matches(last)&&(!parts.length||child.closest(parts.join(' '))))found.push(child);visit(child);}};visit(this);return found;}
    querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
    closest(selector){for(let node=this;node;node=node.parent)if(node.matches(selector))return node;return null;}
    getRootNode(){let root=this;while(root.parent)root=root.parent;return root;}
    addEventListener(type,handler){(this.events[type]||=[]).push(handler);}
    removeEventListener(type,handler){this.events[type]=(this.events[type]||[]).filter(callback=>callback!==handler);}
    fire(type,extra={}){const event={preventDefault(){this.defaultPrevented=true;},stopPropagation(){},composedPath:()=>[this,...(this.parent?[this.parent]:[])],...extra};for(const callback of [...(this.events[type]||[])])callback(event);}
    focus(){this.fire('focus');}
    showPopover(){this.open=true;}
    getBoundingClientRect(){return {left:10,top:10,bottom:34,width:320,height:220};}
  }
  const root=new Node('shadow-root'),window=new Node('window');
  const context={Option:function(text,value){const node=new Node('option');node.textContent=text;node.value=value;return node;},URL,Intl,console,setTimeout,clearTimeout,innerWidth:1280,innerHeight:720,window,document:{createElement:tag=>new Node(tag),createTextNode:text=>{const node=new Node('#text');node.textContent=text;return node;}},chrome:{runtime:{getURL:path=>'chrome-extension://fixture/'+path}},EbayRuntime:{onDispose(){}}};
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/variants.js`,'utf8'),context);
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/share.js`,'utf8'),context);
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/cards.js`,'utf8'),context);
  return {root,api:context.EbayCards,variants:context.EbayVariants};
}
test('photo details retain full calculations and nested tooltips without closing their parent',()=>{
  const {root,api,variants}=setup();
  const row={title:'Filament',label:'PLA red',singleItem:true,inStock:true,amount:10,currency:'GBP',postage:0,total:10,coupon:{percent:20},image:'https://example.com/photo.jpg'};
  const format=row=>'£'+row.amount.toFixed(2),card=api.entry(row,format);root.append(card);
  api.updateAverage(card,variants.matchingAverage([row]),format,'total');
  const info=card.querySelector('.photo-info');assert.equal(info.tagName,'BUTTON');
  info.fire('pointerenter');const parent=root.querySelector('.finder-photo-details');
  assert.ok(parent.open);assert.match(parent.textContent,/Individual purchase: £8.00/);assert.match(parent.textContent,/Mixed bulk average: £8.00/);
  assert.equal(parent.querySelector('.photo-info'),null,'the details panel must not recursively create another photo panel');
  const inner=parent.querySelector('.finder-info');inner.fire('pointerenter');
  const explanation=root.querySelector('.finder-tooltip');assert.ok(explanation.open);assert.ok(root.querySelector('.finder-photo-details'));
  root.fire('pointerdown',{composedPath:()=>[explanation,root]});assert.ok(root.querySelector('.finder-photo-details'),'clicks in a nested tooltip keep the parent open');
  inner.fire('keydown',{key:'Escape'});assert.equal(root.querySelector('.finder-tooltip'),null);assert.ok(root.querySelector('.finder-photo-details'));
  parent.querySelector('.photo-details-close').fire('click');assert.equal(root.querySelector('.finder-photo-details'),null,'returning focus to the corner icon must not reopen the panel');
});
test('photo details preserve listing-wide actions and close when virtual tiles are removed',()=>{
  const {root,api}=setup();let hidden;
  const row={url:'https://www.ebay.co.uk/itm/123',title:'Filament',label:'PLA',inStock:true,amount:10,currency:'GBP',postage:0,total:10};
  const card=api.entry(row,r=>'£'+r.amount,{search:true,hideListing:days=>hidden=days,clearCache(){},refresh(){}});root.append(card);
  const duration=card.querySelector('.hide-duration');duration.value='7';duration.fire('change');
  assert.match(card.querySelector('[data-action="visibility"]').attrs['aria-label'],/Hide from results for 1 week/);
  const group=card.querySelector('.finder-hide-controls');
  assert.equal(group.children[0].tagName,'LABEL');assert.equal(group.children[0].children.at(-1),duration);assert.equal(group.children[1].textContent,'Hide');
  card.querySelector('.photo-info').fire('click');const parent=root.querySelector('.finder-photo-details');
  assert.ok(parent.querySelector('.listing-cache-actions'));
  assert.equal(parent.querySelector('.hide-duration').value,'7');
  parent.querySelector('[data-action="visibility"]').fire('click');assert.equal(hidden,7);
  api.updateHidden(card,Date.now()+86400000);assert.equal(card.querySelector('.hide-duration-label').hidden,true);assert.equal(card.querySelector('[data-action="visibility"]').textContent,'Unhide');
  api.updateHidden(card,0);assert.equal(card.querySelector('.hide-duration-label').hidden,false);
  api.closeTooltip();assert.equal(root.querySelector('.finder-photo-details'),null);
});

test('images retain a placeholder until loaded and failed photos cannot retain old pixels',()=>{
  const {root,api}=setup();
  const row={title:'Filament',label:'Yellow',singleItem:true,inStock:true,amount:10,currency:'GBP',total:10,image:'https://example.com/same.jpg'};
  const first=api.entry(row,r=>'£'+r.amount),second=api.entry({...row,label:'Another yellow'},r=>'£'+r.amount);root.append(first,second);
  const image=first.querySelector('img'),other=second.querySelector('img'),frame=first.querySelector('.finder-image');
  assert.notEqual(image,other,'repeated URLs still have independent image elements');
  assert.equal(image.style.visibility,'hidden');assert.match(frame.style.backgroundImage,/icon-48/);
  image.naturalWidth=300;image.fire('load');assert.equal(image.style.visibility,'visible');assert.equal(frame.style.backgroundImage,'none');
  other.fire('error');assert.equal(second.querySelector('img'),null);assert.ok(second.querySelector('.finder-image'));
  assert.match(second.querySelector('.finder-image').style.backgroundImage,/icon-48/);
  const refreshed=api.entry({...row,image:'https://example.com/fails.jpg'},r=>'£'+r.amount);
  first.remove();root.prepend(refreshed);assert.equal(refreshed.querySelector('img').style.visibility,'hidden');
  refreshed.querySelector('img').fire('error');assert.equal(refreshed.querySelector('img'),null);
  assert.match(refreshed.querySelector('.finder-image').style.backgroundImage,/icon-48/);
});

test('clicking open tile space selects its variant while tile controls remain independent',()=>{
  const {root,api}=setup();let selected;
  const row={url:'https://www.ebay.co.uk/itm/123',id:'456',title:'Filament',label:'PLA blue',amount:10,total:10,currency:'GBP',inStock:true};
  const card=api.entry(row,r=>'£'+r.amount,{url:row.url,select:(item,url)=>selected={item,url}});root.append(card);
  assert.equal(card.classList.contains('selectable-variant'),true);
  const blankArea=card.querySelector('.finder-tile-secondary');
  card.fire('click',{target:blankArea,button:0});
  assert.equal(selected.item,row);assert.equal(selected.url.searchParams.get('var'),'456');
  selected=undefined;
  card.fire('click',{target:card.querySelector('.tile-info'),button:0});
  assert.equal(selected,undefined,'tile information stays an independent button');
  card.fire('keydown',{target:card,key:'Enter'});
  assert.equal(selected.item,row,'the whole tile also supports keyboard selection');
});

test('tile summary follows sorting, including unchanged averages and identity-only sorting',()=>{
  const {root,api,variants}=setup();
  const row={url:'https://www.ebay.co.uk/itm/123',id:'456',title:'Filament buy 3 get 1 free',label:'Yellow PLA',amount:10,total:10,postage:0,currency:'GBP',inStock:true};
  const format=r=>'£'+r.amount.toFixed(2),card=api.entry(row,format,{search:true});root.append(card);
  const value=card.querySelector('.finder-tile-value');assert.equal(value.textContent,'Individual purchase: £10.00');
  const average=variants.matchingAverage([row]);api.updateAverage(card,average,format,'average');assert.match(value.textContent,/Mixed bulk average:/);
  assert.equal(card.querySelector('.finder-tile-secondary').textContent,'Minimum order: 4 items · £30.00 total');
  api.updateAverage(card,average,format,'spool');assert.match(value.textContent,/Bulk: item price: £7.50/);
  api.updateSort(card,'spool');assert.equal(card.querySelector('.finder-tile-secondary').textContent,'Minimum order: 4 items · £30.00 total');
  api.updateSort(card,'spoolOrder');assert.match(value.textContent,/Bulk: minimum spend required: £30.00/);
  assert.equal(card.querySelector('.finder-tile-secondary').textContent,'Minimum order: 4 spools · £7.50 per spool');
  api.updateSort(card,'title');assert.equal(value.hidden,true);assert.equal(value.textContent,'');
  api.updateAverage(card,null,format,'average');assert.equal(value.textContent,'Mixed bulk average: Unknown');assert.equal(value.hidden,false);
});
test('tile details are click-only, preserve all original fields, and restore focus on close',()=>{
  const {root,api}=setup();
  const row={url:'https://www.ebay.co.uk/itm/123',id:'456',title:'Filament',label:'Yellow PLA',amount:10,total:10,postage:0,currency:'GBP',inStock:true,coupon:{percent:20},cached:true,fetchedAt:Date.now()};
  const card=api.entry(row,r=>'£'+r.amount.toFixed(2),{search:true});root.append(card);
  const info=card.querySelector('.tile-info');info.fire('pointerenter');assert.equal(root.querySelector('.finder-photo-details'),null);
  info.fire('click');const panel=root.querySelector('.finder-photo-details');
  for(const text of ['Listing: Filament','Variant: Yellow PLA','Individual purchase: £8.00','Bulk: item price','Bulk: minimum spend required','Coupon','Cached','Stock: In stock'])assert.ok(panel.textContent.includes(text),text);
  assert.equal(panel.querySelector('.tile-info'),null);assert.equal(panel.querySelector('.finder-tile-summary'),null);
  panel.querySelector('.photo-details-close').fire('click');assert.equal(root.querySelector('.finder-photo-details'),null);assert.equal(info.attrs['aria-expanded'],'false');
});
test('share and management buttons occupy the same footer outside the listing link',()=>{
  const {root,api}=setup();
  const row={url:'https://www.ebay.co.uk/itm/123',id:'456',title:'Filament',label:'Yellow PLA',amount:10,total:10,postage:0,currency:'GBP',inStock:true};
  const card=api.entry(row,r=>'£'+r.amount,{search:true,clearCache(){},refresh(){},hideListing(){}});root.append(card);
  const footer=card.querySelector('.finder-entry-actions'),cache=card.querySelector('.listing-cache-actions'),share=card.querySelector('.finder-share-action');
  assert.equal(cache.parent,footer);assert.equal(share.parent,footer);assert.equal(footer.parent,card);
  assert.equal(card.querySelector('.listing-content').querySelector('.finder-share-button'),null);
});
