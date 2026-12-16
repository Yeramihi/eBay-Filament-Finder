const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
function setup(){
  const ids=new Map(),cards=[];
  const shell={children:[],closest:()=>null,querySelectorAll:()=>[]};
  const list={children:cards,closest:()=>null,querySelectorAll:()=>cards.filter(card=>!card.secondary).map(card=>card.title)};
  const document={documentElement:{},getElementById:id=>ids.get(id),querySelectorAll:selector=>selector.includes('#srp-river-results ul.srp-results')?[shell,list]:[shell]};
  const context={document,URL,getComputedStyle:()=>({}),location:{href:'https://www.ebay.co.uk/sch/i.html',origin:'https://www.ebay.co.uk'},chrome:{runtime:{onMessage:{addListener(){}}}}};
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/search-bridge.js`,'utf8'),context);
  function add(id,{kind='su-item-card',text='PETG filament',sponsored=false,emptySponsor=false,secondary=false,hidden=false,auction=false,titleHidden=true}={}){
    const card={hidden,parentElement:null,secondary,
      matches:selector=>selector.split(',').some(value=>value.trim()==='.'+kind),
      getAttribute:()=>null,closest:()=>secondary?{}:null};
    const title={textContent:text,parentElement:card,matches:selector=>kind==='su-item-card'&&selector==='.su-item-card__title',
      getAttribute:attr=>attr==='aria-hidden'&&titleHidden?'true':null,closest:selector=>selector.includes('.su-item-card')?card:secondary?{}:null};
    const link={href:`https://www.ebay.co.uk/itm/${id}?tracking=1`,textContent:'Image'};
    const badge={textContent:'derosnopS',getAttribute:attr=>attr==='aria-labelledby'?`label-${id} empty`:null};
    if(sponsored)ids.set(`label-${id}`,{textContent:'Sponsored'});
    card.title=title;
    card.querySelectorAll=()=>sponsored||emptySponsor?[badge]:[];
    card.querySelector=selector=>{
      if(selector.includes('data-sponsored'))return null;
      if(selector.startsWith('a'))return link;
      if(selector.includes('__title'))return selector.includes(kind==='su-item-card'?'.su-item-card__title':'.s-item__title')?title:null;
      if(selector.includes('purchase-options'))return selector.includes('.su-card-container__attributes__primary')?{textContent:auction?'3 bids · Time left 4h':'Buy It Now'}:null;
      return null;
    };
    cards.push(card);return card;
  }
  return {api:context,add,cards};
}
test('nested current eBay cards produce organic candidates even with empty sponsor shells and aria-hidden duplicate titles',()=>{
  const h=setup();h.add('111',{sponsored:true});h.add('222',{emptySponsor:true});h.add('333',{secondary:true});h.add('444',{hidden:true});h.add('222',{emptySponsor:true});
  const rows=h.api.EbaySearchListings();assert.equal(rows.length,1);assert.equal(rows[0].url,'https://www.ebay.co.uk/itm/222');assert.equal(rows[0].title,'PETG filament');
  assert.equal(h.api.EbaySearchHasFilament(),true);assert.match(h.api.EbaySearchResultsKey(),/PETG filament/);
});
test('current-card auctions are recognised and legacy cards remain eligible',()=>{
  const h=setup();h.add('111',{auction:true});h.add('222',{kind:'s-item',titleHidden:false});
  const rows=h.api.EbaySearchListings();assert.equal(rows.length,2);assert.equal(rows[0].isAuction,true);assert.equal(rows[1].isAuction,false);
});
test('hidden current cards and non-filament titles do not trigger automatic scanning',()=>{
  const h=setup();h.add('111',{hidden:true});h.add('222',{text:'PETG printer accessory'});
  assert.equal(h.api.EbaySearchHasFilament(),false);assert.equal(h.api.EbaySearchListings().length,1);
});
