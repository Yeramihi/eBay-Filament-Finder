const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
function setup(reply) {
  const calls=[];
  const context={LanguageModel:{availability:async()=>'available',create:async()=>({prompt:async(input,options)=>{
    const payload=JSON.parse(input.slice(input.indexOf('{"listingTitle"')));
    calls.push(payload);
    return JSON.stringify(reply?reply(payload):{variants:payload.variants.map(v=>({id:v.id,brand:'SUNLU',filamentType:'PETG',colour:'Yellow',spoolWeight:'1kg',packQuantity:10}))});
  }})}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  return {api:context.EbayShareAttributes,calls};
}
test('21 variants use 10/10/1 batches, update individually and retain pack weights',async()=>{
  const h=setup(),rows=Array.from({length:21},(_,id)=>({id,title:'SUNLU PETG Yellow 1kg 10 spools',label:'PETG Yellow'})),updates=[];
  await h.api.enrich(rows,row=>updates.push(row.id),{force:true,batchSize:10,concurrency:1});
  assert.deepEqual(h.calls.map(c=>c.variants.length),[10,10,1]);
  assert.equal(updates.length,21);
  assert(rows.every(row=>row.packWeightKg===10));
  await h.api.enrich(rows);
  assert.equal(h.calls.length,3);
});
test('out of order IDs are matched correctly and duplicates are rejected',async()=>{
  const h=setup(p=>({variants:[{id:'1',brand:'SUNLU',colour:'Yellow',packQuantity:5},{id:'0',brand:'SUNLU',packQuantity:10},{id:'0',packQuantity:20}]}));
  const rows=[{title:'SUNLU PETG Yellow',label:'Yellow'},{title:'SUNLU PETG Yellow',label:'Yellow'}];
  await h.api.enrich(rows);
  assert.equal(rows[0].productAttributesVersion,undefined);
  assert.equal(rows[1].productAttributes.packQuantity,5);
});
test('superseded listing work stops before another batch is submitted',async()=>{
  const h=setup(),rows=Array.from({length:11},()=>({title:'SUNLU PETG Yellow 1kg',label:'Yellow'}));
  let current=true;
  await h.api.enrich(rows,()=>{current=false;},{current:()=>current});
  assert.equal(h.calls.length,1);
});

test('total pack mass is not accepted as a single spool; explicit packaging overrides it',()=>{
  const {api}=setup();
  const wrong={spoolWeight:'10KG',packQuantity:1};
  const title='SUNLU 10KG PLA PETG ASA Filament';
  const unknown=api.validate(wrong,title,'ASA - ASA Natural 10KG');
  assert.equal(unknown.spoolWeight,undefined);
  assert.equal(unknown.packQuantity,undefined);
  const explicit=api.validate(wrong,title,'ASA - ASA Natural 10KG','Pack contains 1KG*10');
  assert.equal(explicit.spoolWeight,'1kg');
  assert.equal(explicit.packQuantity,10);
});
test('isolated listing processing caps concurrency at 200, one record per session',async()=>{
  let created=0,destroyed=0,active=0,peak=0;
  const context={LanguageModel:{availability:async()=>'available',create:async()=>{
    created++;
    return {destroy:()=>{destroyed++;},prompt:async input=>{
      const payload=JSON.parse(input.slice(input.indexOf('{"listingTitle"')));
      assert.equal(payload.variants.length,1);
      active++;peak=Math.max(peak,active);
      await new Promise(resolve=>setImmediate(resolve));active--;
      return JSON.stringify({variants:[{id:'0',brand:'SUNLU',filamentType:'PETG',colour:'Yellow',spoolWeight:'1kg',packQuantity:10}]});
    }};
  }}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const rows=Array.from({length:205},()=>({title:'SUNLU PETG Yellow 1kg',label:'Yellow'}));
  await context.EbayShareAttributes.enrich(rows,async()=>{},{isolated:true,force:true,batchSize:1,concurrency:200});
  assert.equal(created,205);assert.equal(destroyed,205);assert.equal(peak,200);
});
test('cache catch-up caps concurrency at ten and carries each record listing data',async()=>{
  let active=0,peak=0,calls=0;
  const context={LanguageModel:{availability:async()=>'available',create:async()=>({
    destroy:()=>{},prompt:async input=>{
      const payload=JSON.parse(input.slice(input.indexOf('{"listingTitle"')));
      assert(payload.variants.length<=10);
      assert(payload.variants.every(v=>v.listingTitle&&v.description));
      active++;peak=Math.max(peak,active);calls++;
      await new Promise(resolve=>setImmediate(resolve));active--;
      return JSON.stringify({variants:payload.variants.map(v=>({id:v.id,brand:null,filamentType:null,colour:null,spoolWeight:null,packQuantity:null}))});
    }
  })}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const rows=Array.from({length:105},(_,i)=>({title:'Listing '+i,label:'Variant '+i}));
  await context.EbayShareAttributes.enrich(rows,async()=>{},{isolated:true,concurrency:10});
  assert.equal(calls,11);assert.equal(peak,10);
});
test('scan warm-up reuses the original named scan session',async()=>{
  let creates=0;
  const context={LanguageModel:{availability:async()=>'available',create:async()=>{creates++;return {prompt:async()=>'{}'};}}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const api=context.EbayShareAttributes;
  const original=await api.startScanSession();
  assert.equal(await api.startSession(),original);
  await api.extract('SUNLU','PETG');
  assert.equal(creates,1);
});
test('analysis status reports active, queued, completed and idle work',async()=>{
  let finish;
  const context={LanguageModel:{availability:async()=>'available',create:async()=>({
    destroy:()=>{},prompt:async input=>{
      const payload=JSON.parse(input.slice(input.indexOf('{"listingTitle"')));
      await new Promise(resolve=>finish=resolve);
      return JSON.stringify({variants:payload.variants.map(v=>({id:v.id,brand:null,filamentType:null,colour:null,spoolWeight:null,packQuantity:null}))});
    }
  })}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const api=context.EbayShareAttributes;
  const work=api.enrich(Array.from({length:11},()=>({title:'SUNLU',label:'PETG'})),async()=>{},{isolated:true,concurrency:1});
  await new Promise(resolve=>setImmediate(resolve));
  const status=api.getStatus();
  assert.equal(status.activeSessions,1);
  assert.equal(status.outstandingRecords,11);
  assert.equal(status.queuedRecords,1);
  assert.equal(status.modes.cache,11);
  finish();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(api.getStatus().completedRecords,10);
  finish();await work;
  assert.equal(api.getStatus().activeSessions,0);
  assert.equal(api.getStatus().outstandingRecords,0);
  assert.equal(api.getStatus().completedRecords,11);
});
test('configured listing limits are used and newly opened listings take priority',async()=>{
  const finishes=[],order=[];
  const context={chrome:{storage:{local:{get:async()=>({'finder:ai:limits':{listing:{records:1,sessions:1}}})}}},
    LanguageModel:{availability:async()=>'available',create:async()=>({destroy(){},prompt:async input=>{
      const payload=JSON.parse(input.slice(input.indexOf('{"listingTitle"')));
      order.push(payload.listingTitle);
      await new Promise(resolve=>finishes.push(resolve));
      return JSON.stringify({variants:[{id:'0',brand:null,filamentType:null,colour:null,spoolWeight:null,packQuantity:null}]});
    }})}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const api=context.EbayShareAttributes;
  const first=api.enrich([{title:'old',label:'A'},{title:'old',label:'B'}],async()=>{},{force:true,isolated:true});
  await new Promise(resolve=>setImmediate(resolve));
  const latest=api.enrich([{title:'new',label:'C'}],async()=>{},{force:true,isolated:true});
  await new Promise(resolve=>setImmediate(resolve));
  finishes.shift()();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(order,['old','new']);
  finishes.shift()();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(order,['old','new','old']);
  finishes.shift()();await Promise.all([first,latest]);
});
test('dev inspection uses its own session and never mutates the record',async()=>{
  let created=0,destroyed=0;
  const context={LanguageModel:{availability:async()=>'available',create:async()=>{created++;return {destroy(){destroyed++;},prompt:async()=>'{"variants":[{"id":"0","brand":"SUNLU","filamentType":"PETG","colour":null,"spoolWeight":"1kg","totalWeight":"10 kg","packQuantity":10}]}'};}}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const row={title:'SUNLU 1kg*10',label:'PETG',productAttributesVersion:4};
  const before=JSON.stringify(row);
  const result=await context.EbayShareAttributes.debugAnalyze(row);
  assert.equal(created,1);assert.equal(destroyed,1);
  assert.equal(result.raw.variants[0].brand,'SUNLU');assert.equal(result.raw.variants[0].packQuantity,10);
  assert.equal(JSON.stringify(row),before);
  assert.equal(JSON.parse(result.request.prompt).listingTitle,row.title);
});
test('terminate cancels old work and permits a new scan session immediately',async()=>{
  const controllers=[],started=[];
  const context={AbortController,LanguageModel:{availability:async()=>'available',create:async options=>{
    controllers.push(options.signal);
    if(controllers.length>1)return {destroy(){}};
    await new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('Aborted'))));
    started.push(true);
  }}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const api=context.EbayShareAttributes;
  const work=api.enrich([{title:'A',label:'A'},{title:'B',label:'B'}],async()=>{},{force:true,isolated:true,concurrency:1,batchSize:1});
  await new Promise(resolve=>setImmediate(resolve));
  await api.terminateAll();await work;
  assert.equal(controllers.length,1);assert.equal(controllers[0].aborted,true);
  assert.equal(started.length,0);
  assert.equal(api.getStatus().outstandingRecords,0);
  assert.equal(api.getStatus().stopped,false);
  assert.ok(await api.startScanSession());
  assert.equal(controllers.length,2);
});
test('terminate a 209-variant listing cancels 200 running requests and 9 queued without failure inflation',async()=>{
  let creates=0;
  const context={AbortController,LanguageModel:{availability:async()=>'available',create:async options=>{
    creates++;
    return {destroy(){},prompt:async()=>new Promise((resolve,reject)=>{
      options.signal.addEventListener('abort',()=>reject(Error('Aborted')),{once:true});
    })};
  }}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../js/share-attributes.js','utf8'),context);
  const api=context.EbayShareAttributes;
  const rows=Array.from({length:209},(_,id)=>({id,title:'JAYO PLA PETG TPU 500G',label:'Variant '+id}));
  const work=api.enrich(rows,async()=>{},{force:true,isolated:true});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(api.getStatus().activeSessions,200);
  assert.equal(api.getStatus().outstandingRecords,209);
  await api.terminateAll();await work;
  assert.equal(creates,200);
  assert.equal(api.getStatus().activeSessions,0);
  assert.equal(api.getStatus().outstandingRecords,0);
  assert.equal(api.getStatus().failedRecords,0);
  assert.ok(await api.startScanSession());
  assert.equal(creates,201);
});
test('description table rejects another material weight while accepting PETG and TPU row weights',()=>{
  const {api}=setup();
  const title='JAYO 3D Printer Filament PLA Classic SILK PETG ABS PLAMT 1.75mm 1.1KG TPU 500G';
  const description='Filament | Net Weight |\nPETG | 1.1KG |\nHigh Speed Matte PETG | 1.1KG |\nTPU | 500G |';
  const variant='High Speed Matte PETG - Matte PETG Mint green';
  assert.equal(api.validate({spoolWeight:'500G'},title,variant,description).spoolWeight,'1.1KG');
  assert.equal(api.validate({spoolWeight:'1.1KG'},title,variant,description).spoolWeight,'1.1KG');
  assert.equal(api.validate({spoolWeight:'0.5KG'},title,'TPU 0.5KG - TPU Black',description).spoolWeight,'500G');
});
