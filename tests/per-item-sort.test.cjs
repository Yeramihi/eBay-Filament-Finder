const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context={Intl,URL};
vm.runInNewContext(fs.readFileSync(__dirname+'/../js/variants.js','utf8'),context);
const api=context.EbayVariants;
test('per item sorting finds inexpensive samples in both directions independently of weight',()=>{
  const sample={label:'50 metre sample',amount:2,total:2,currency:'GBP',packWeightKg:.05};
  const spool={label:'1kg spool',amount:10,total:10,currency:'GBP',packWeightKg:1};
  assert(api.comparePrice(sample,spool,'individualItem',true)<0);
  assert(api.comparePrice(sample,spool,'individualItem',false)>0);
  assert(api.comparePrice(sample,spool,'total',true)>0);
  assert.equal(api.comparePrice({...sample,packWeightKg:undefined},spool,'individualItem',true),-8);
});
test('unavailable per item prices remain last in either sorting direction',()=>{
  const known={amount:2,total:2,currency:'GBP'},unknown={currency:'GBP'};
  assert(api.comparePrice(unknown,known,'individualItem',true)>0);
  assert(api.comparePrice(unknown,known,'individualItem',false)>0);
});

test('unknown weights count as one kilogram only in sorting',()=>{
 const unknown={amount:8,total:8,currency:'GBP',inStock:true,postage:0};
 const known={...unknown,amount:12,total:12,packWeightKg:2};
 assert(api.comparePrice(known,unknown,'total',true)<0);
 assert(api.compareSpool(known,unknown,false)>0);
 const average=api.matchingAverage([unknown,known]);
 assert.equal(average.sortPricePerKg,20/3);
 assert.equal(average.pricePerKg,null);
 assert.equal(unknown.packWeightKg,undefined);
});
