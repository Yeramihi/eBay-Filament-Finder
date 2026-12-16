const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

test('opening scroll waits for saved sorting, then highlight survives sorting and price updates',async()=>{
  const source=fs.readFileSync(__dirname+'/../js/content.js','utf8');
  const rows=[{id:'1',label:'A'},{id:'2',label:'B'}];
  let cards=[],sort,restore;
  const list={clientHeight:200,scrollTop:0,getBoundingClientRect:()=>({top:100}),
    querySelector:()=>cards.find(card=>card.current)};
  const node={addEventListener(){},classList:{remove(){}}};
  const root={querySelector:key=>key==='.finder-results'?list:node};
  const context={currentVariantId:'2',listingUrl:'',PANEL_ID:'panel',rows,performance,
    document:{createElement:()=>({style:{},attachShadow:()=>root})},
    chrome:{storage:{onChanged:{addListener(){}}}},EbayRuntime:{onDispose(){}},
    ResizeObserver:class{observe(){}},setTimeout:fn=>fn(),
    EbayVariants:{terms:()=>[],matches:()=>true,matchingAverage:()=>null,comparePrice:()=>0},
    EbayDock:{mount(){},ready:Promise.resolve({}),getSort:()=>new Promise(resolve=>restore=resolve),onSortChange(){},saveSort(){}},
    EbayCards:{controls(root,keys,callback){sort=callback;return ()=>{};},
      entry:row=>({id:row.id,setAttribute(){this.current=true;},removeAttribute(){this.current=false;},closest:()=>null,
        getBoundingClientRect:()=>({top:500,height:100})}),
      updateAverage(){},showEntries(root,entries){cards=entries;}}};
  vm.runInNewContext(source.slice(source.indexOf('  function mount(rows)'),source.indexOf('  const savedAttributes'))+'\nthis.update=mount(rows);',context);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  await settle();
  assert.equal(list.scrollTop,0);
  restore({key:'label',ascending:true});
  await settle();
  assert.equal(list.scrollTop,350);
  assert.equal(cards[1].current,true);
  sort('label',false);
  await settle();
  assert.equal(list.scrollTop,0);
  assert.equal(cards[0].current,true);
  list.scrollTop=75;
  context.update(rows.map(row=>({...row,amount:12})));
  await settle();
  assert.equal(cards[0].current,true);
  assert.equal(list.scrollTop,75);
});
