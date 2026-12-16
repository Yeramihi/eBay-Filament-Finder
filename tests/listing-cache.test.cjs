const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const prefix='finder:cache:item:',ageKey='finder:cache:maxAge',day=86400000;
const url='https://www.ebay.co.uk/itm/123456789012',us='https://www.ebay.com/itm/123456789012';
const row={label:'Yellow PLA',amount:10,currency:'GBP',postage:0,total:10,inStock:true};
function setup(initial={},extractor){
  const data=structuredClone(initial),listeners=[],removed=[];
  let now=Date.UTC(2026,11,16);
  const clock=class extends Date{static now(){return now;}};
  const storage={
    async get(keys){return keys==null?{...data}:Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(key=>[key,data[key]]));},
    async set(patch){const changes={};for(const [key,value] of Object.entries(patch)){changes[key]={oldValue:data[key],newValue:value};data[key]=value;}for(const callback of listeners)callback(changes,'local');},
    async remove(keys){const changes={};for(const key of Array.isArray(keys)?keys:[keys]){if(!(key in data))continue;changes[key]={oldValue:data[key]};delete data[key];removed.push(key);}for(const callback of listeners)callback(changes,'local');}
  };
  const context={EbayShareAttributes:extractor,URL,Date:clock,console,chrome:{storage:{local:storage,session:{get:async()=>({}),set:async()=>{},remove:async()=>{}},onChanged:{addListener:fn=>listeners.push(fn)}}}};
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/variants.js`,'utf8'),context);
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/listing-cache.js`,'utf8'),context);
  return {api:context.EbayListingCache,data,removed,advance:days=>now+=days*day,setAge:value=>storage.set({[ageKey]:value})};
}
test('a shorter lifetime expires existing entries from their original retrieval time across both marketplaces',async()=>{
  const h=setup({[ageKey]:'month'});
  await h.api.put(url,[row]);await h.api.put(us,[row]);
  const fetchedAt=h.data[prefix+url].fetchedAt;
  h.advance(10);assert.equal((await h.api.get(url)).rows[0].fetchedAt,fetchedAt);
  await h.setAge('week');
  assert.equal(await h.api.get(url),null);assert.equal(await h.api.get(us),null);
  assert.ok(!(prefix+url in h.data));assert.ok(!(prefix+us in h.data));
});
test('extending lifetime and Never dropped keep original retrieval timestamps without renewing them',async()=>{
  const h=setup({[ageKey]:'day'});await h.api.put(url,[{...row,cached:true,fetchedAt:1}]);
  const fetchedAt=h.data[prefix+url].fetchedAt;
  assert.equal(Object.hasOwn(h.data[prefix+url],'expiresAt'),false);
  assert.equal(Object.hasOwn(h.data[prefix+url].rows[0],'fetchedAt'),false);
  assert.equal(Object.hasOwn(h.data[prefix+url].rows[0],'cached'),false);
  h.advance(.5);await h.setAge('week');h.advance(5);
  assert.equal((await h.api.get(url)).rows[0].fetchedAt,fetchedAt);
  await h.setAge('never');h.advance(3650);
  assert.equal((await h.api.get(url)).rows[0].fetchedAt,fetchedAt);
  await h.setAge('month');assert.equal(await h.api.get(url),null);
});
test('all read paths drop entries at the current deadline, ignoring any legacy stored expiry',async()=>{
  for(const method of ['get','getMany','getAll','getIndex']){
    const h=setup({[ageKey]:'week'});await h.api.put(url,[row]);
    h.data[prefix+url].expiresAt=Date.UTC(2099,0,1);
    h.advance(7);
    const result=await (method==='get'?h.api.get(url):method==='getMany'?h.api.getMany([url]):h.api[method]('https://www.ebay.co.uk'));
    if(method==='get')assert.equal(result,null);else assert.ok(!result.some(item=>item.rows?.length||method==='getIndex'&&item.url===url));
    assert.ok(!(prefix+url in h.data),method);
  }
  const h=setup({[ageKey]:'month'});await h.api.put(url,[row]);h.data[prefix+url].expiresAt=1;
  assert.ok((await h.api.get(url)).rows.length,'a stale stored expiry cannot override the current lifetime');
});
test('increasing lifetime does not resurrect data already removed under the shorter setting',async()=>{
  const h=setup({[ageKey]:'week'});await h.api.put(url,[row]);h.advance(8);assert.equal(await h.api.get(url),null);
  await h.setAge('month');assert.equal(await h.api.get(url),null);
});

test('cache reads and writes return while model enrichment is pending',async()=>{
  let complete;
  const model={enrich:(rows,onRow)=>new Promise(resolve=>{complete=async()=>{rows[0].productAttributesVersion=4;rows[0].spoolWeightKg=.5;await onRow(rows[0]);resolve(rows);};})};
  const h=setup({},model);
  const written=await h.api.put(url,[row]);
  const read=await h.api.get(url);
  assert.equal(read.rows[0].amount,10);
  assert.equal(read.rows[0].spoolWeightKg,undefined);
  const original=written.fetchedAt;
  await complete();
  await new Promise(resolve=>setImmediate(resolve));
  const updated=await h.api.get(url);
  assert.equal(updated.rows[0].spoolWeightKg,.5);
  assert.equal(updated.rows[0].fetchedAt,original);
});

test('fresh listing prices preserve saved attributes for unchanged products',async()=>{
  const h=setup();
  const enriched={...row,id:'123',title:'SUNLU PETG 10x1kg',productAttributesVersion:5,productAttributes:{spoolWeight:'1kg',packQuantity:10},spoolWeightKg:1,packWeightKg:10};
  await h.api.put(url,[enriched]);
  await h.api.put(url,[{...row,id:'123',title:enriched.title,amount:90}]);
  const saved=(await h.api.get(url)).rows[0];
  assert.equal(saved.amount,90);
  assert.equal(saved.packWeightKg,10);
  assert.equal(saved.productAttributes.packQuantity,10);
  await h.api.put(url,[{...row,id:'123',title:'Different product'}]);
  assert.equal((await h.api.get(url)).rows[0].packWeightKg,undefined);
});

test('each visit retries missing or obsolete analysis once',async()=>{
  const calls=[];
  const model={enrich:async(rows,onRow,options)=>{calls.push({rows,options});}};
  const h=setup({},model);
  const rows=[{...row,id:'1',productAttributesVersion:4},{...row,id:'2',label:'Black PETG'}];
  const opened=Date.UTC(2026,11,16);
  await h.api.refreshFromPage(url,rows,null,opened);
  assert.equal(calls.length,1);
  assert.equal(calls[0].rows.length,2);
  assert.equal(calls[0].options.force,true);
  await h.api.refreshFromPage(url,rows,null,opened);
  assert.equal(calls.length,1);
  await h.api.refreshFromPage(url,rows,null,opened+1000);
  assert.equal(calls.length,2);
  assert.equal(calls[0].options.current(),false);
  assert.equal(calls[1].options.current(),true);
});
test('a new listing visit replaces obsolete extracted attributes before fresh processing completes',async()=>{
  const h=setup();
  const original={...row,title:'SUNLU PETG',id:'1',productAttributesVersion:4,productAttributes:{spoolWeight:'1kg',packQuantity:10},spoolWeightKg:1,packWeightKg:10};
  await h.api.put(url,[original]);
  await h.api.refreshFromPage(url,[{...original,amount:99}],null,Date.UTC(2026,11,16)+1000);
  const fresh=(await h.api.get(url)).rows[0];
  assert.equal(fresh.amount,99);
  assert.equal(fresh.productAttributesVersion,undefined);
  assert.equal(fresh.packWeightKg,undefined);
});
test('filtered processing preserves cross-listing display order and reuses its dedicated session',async()=>{
  const batches=[];let created=0;
  const session={destroy:()=>{}};
  const model={getLimits:async()=>({search:{records:10,sessions:1}}),newSession:async()=>{created++;return session;},enrich:async(rows,onRow,options={})=>{
    if(!options.session)return;
    batches.push(rows.map(row=>row.id));
    assert.equal(options.session,session);
    for(const row of rows){row.productAttributesVersion=4;row.productAttributes={packQuantity:10};row.spoolWeightKg=1;row.packWeightKg=10;await onRow(row);}
  }};
  const h=setup({},model);
  await h.api.put(url,[{...row,id:'1',title:'A'}]);
  await h.api.put(us,[{...row,id:'2',title:'B'},{...row,id:'3',title:'C'}]);
  await h.api.enrichVisible([{url:us,id:'2',label:row.label},{url,id:'1',label:row.label}],77);
  await h.api.enrichVisible([{url:us,id:'3',label:row.label}],77);
  assert.deepEqual(batches,[['2','1'],['3']]);
  assert.equal(created,1);
  assert.equal((await h.api.get(url)).rows[0].packWeightKg,10);
});
test('termination does not restart a cancelled listing during hydration, but a new visit can start',async()=>{
  const calls=[];
  const h=setup({}, {enrich:async(rows,onRow,options)=>{calls.push({rows,options});}});
  const opened=Date.UTC(2026,11,16);
  const rows=[{...row,id:'1',title:'SUNLU'}];
  await h.api.refreshFromPage(url,rows,null,opened);
  assert.equal(calls.length,1);
  await h.api.resetAiWork();
  assert.equal(calls.length,1);
  await h.api.refreshFromPage(url,rows,null,opened);
  assert.equal(calls.length,1,'hydration must not restart a cancelled visit');
  await h.api.refreshFromPage(url,rows,null,opened+1000);
  assert.equal(calls.length,2,'a new visit is allowed to start');
});
test('listing reload caches every variant but only queues variants matching the restored filter',async()=>{
  const calls=[];
  const h=setup({}, {enrich:async(rows,onRow,options)=>calls.push({rows,options})});
  const rows=[{...row,id:'1',label:'TPU Black'},{...row,id:'2',label:'TPU White'},{...row,id:'3',label:'PLA Red'}];
  await h.api.refreshFromPage(url,rows,null,Date.UTC(2026,11,16),rows.slice(0,2).map(({id,label})=>({id,label})));
  assert.equal((await h.api.get(url)).rows.length,3);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].rows.map(row=>row.id),['1','2']);
});

test('price refresh retains completed variants and queues only available pending rows in request order',async()=>{
  const calls=[];
  const h=setup({}, {enrich:async rows=>calls.push(Array.from(rows,r=>r.id))});
  const known={...row,id:'1',title:'PLA',productAttributesVersion:5,productAttributes:{spoolWeight:'1kg'},spoolWeightKg:1};
  await h.api.put(url,[known]);
  const visit=Date.UTC(2026,11,17);
  const fresh={...row,id:'1',title:'PLA',amount:12};
  await h.api.refreshFromPage(url,[fresh],null,visit);
  assert.equal(calls.length,0);
  const saved=(await h.api.get(url)).rows[0];
  assert.equal(saved.amount,12);
  assert.equal(saved.spoolWeightKg,1);
  const rows=[fresh,{...fresh,id:'2'},{...fresh,id:'3',outOfStock:true},{...fresh,id:'4'}];
  await h.api.refreshFromPage(url,rows,null,visit+1,[rows[3],...rows.slice(0,3)]);
  assert.deepEqual(calls,[['4','2']]);
  assert.equal((await h.api.get(url)).rows.length,4);
  await h.api.refreshFromPage(url,[{...fresh,label:'Blue PLA'}],null,visit+2);
  assert.deepEqual(calls[1],['1']);
});

test('unavailable variants skip scan, visible search and background analysis',async()=>{
  let calls=0;
  const h=setup({}, {enrich:async()=>calls++,newSession:async()=>calls++,getLimits:async()=>({search:{records:10,sessions:1}})});
  const unavailable={...row,id:'1',inStock:false,outOfStock:true};
  await h.api.put(url,[unavailable]);
  await h.api.enrichVisible([{...unavailable,url}]);
  await h.api.enrichMissing();
  assert.equal(calls,0);
});
