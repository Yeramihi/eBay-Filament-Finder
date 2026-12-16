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
  await h.api.enrich(rows,row=>updates.push(row.id),{force:true});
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
