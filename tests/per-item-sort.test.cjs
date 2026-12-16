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
