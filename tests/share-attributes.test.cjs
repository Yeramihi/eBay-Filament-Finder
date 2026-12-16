const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
function setup({state='available',output,fail,model=true,fastTimeout=false}={}){
 const calls={available:0,create:0,prompt:[],destroy:0};
 const context={AbortController,setTimeout:(fn,ms)=>setTimeout(fn,fastTimeout&&ms===60000?0:ms),clearTimeout,LanguageModel:model?{
  availability:async options=>{calls.available++;assert.equal(options.expectedInputs[0].type,'text');return state;},
  create:async options=>{calls.create++;if(fail==='create')throw Error('No model');if(options.monitor)options.monitor({addEventListener:(event,fn)=>{assert.equal(event,'downloadprogress');fn({loaded:.5});}});return {
   prompt:async(input,options)=>{calls.prompt.push({input,options});if(typeof output==='function')return output(input,options);if(fail==='prompt')throw Error('Inference failed');return typeof output==='string'?output:JSON.stringify(output);},
   destroy(){calls.destroy++;}
  };}
 }:undefined};
 vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/share-attributes.js`,'utf8'),context);
 return {api:context.EbayShareAttributes,calls};
}
const title='SUNLU PLA PETG ABS TPU 1KG filament Buy 4 Pay 3',variant='Silk PLA+ - Silk Grey - 1kg';
const output={brand:'SUNLU',filamentType:'Silk PLA+',colour:'Silk Grey',spoolWeight:'1kg',packSize:null,evidence:{brand:'SUNLU',filamentType:'Silk PLA+',colour:'Silk Grey',spoolWeight:'1kg',packSize:null}};
test('extraction checks availability without starting model creation or download when not ready',async()=>{
 for(const state of ['downloadable','downloading','unavailable']){
  const h=setup({state});const result=await h.api.extract(title,variant);assert.equal(result.state,state);assert.equal(result.attributes,null);assert.equal(h.calls.create,0);
 }
 assert.equal((await setup({model:false}).api.extract(title,variant)).state,'unavailable');
 const complete=setup();assert.equal((await complete.api.extract(title,variant,false)).state,'available');assert.equal(complete.calls.create,0);
});
test('local extraction asks only for structured, evidenced attributes and destroys the session',async()=>{
 const h=setup({output});const result=await h.api.extract(title,variant);
 assert.deepEqual(JSON.parse(JSON.stringify(result.attributes)),{brand:'SUNLU',filamentType:'Silk PLA+',colour:'Silk Grey',spoolWeight:'1kg'});
 assert.deepEqual(JSON.parse(h.calls.prompt[0].input),{listingTitle:title,selectedVariant:variant});
 assert.equal(h.calls.prompt[0].options.responseConstraint.additionalProperties,false);assert.equal(h.calls.destroy,1);
 await h.api.extract(title,variant);assert.equal(h.calls.available,2);assert.equal(h.calls.create,1,'reuse extraction only after checking availability again');
});
test('missing evidence, contradictory materials, invalid pack counts and extra price fields are ignored',()=>{
 const h=setup(),raw={...output,filamentType:'PETG',colour:'Invented Red',spoolWeight:'1000kg',packSize:4,price:1,evidence:{brand:'SUNLU',filamentType:'PETG',colour:'Silk Grey',spoolWeight:'1kg',packSize:'Buy 4 Pay 3'}};
 assert.deepEqual(JSON.parse(JSON.stringify(h.api.validate(raw,title,variant))),{brand:'SUNLU'});
 assert.equal(h.api.validate({packSize:2,evidence:{packSize:'2x 1kg'}},title,'2x 1kg').packSize,2);
});
test('failed creation, invalid JSON and inference errors return fallback state',async()=>{
 for(const options of [{fail:'create'},{fail:'prompt'},{output:'not JSON'}]){
  const h=setup(options),result=await h.api.extract(title,variant);assert.equal(result.state,'failed');assert.equal(result.attributes,null);assert.equal(h.calls.destroy,options.fail==='create'?0:1);
 }
});
test('only the explicit download method creates a downloadable session and reports Chrome progress',async()=>{
 const h=setup({state:'downloadable'}),progress=[];
 await h.api.extract(title,variant);assert.equal(h.calls.create,0);
 await h.api.download(value=>progress.push(value));assert.equal(h.calls.create,1);assert.deepEqual(progress,[.5]);assert.equal(h.calls.destroy,1);
});
test('concurrent extraction falls back rather than opening multiple model sessions',async()=>{
 let finish;
 const h=setup({output:()=>new Promise(resolve=>finish=resolve)});
 const first=h.api.extract(title,variant);await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal((await h.api.extract('Other title','PETG')).state,'busy');assert.equal(h.calls.create,1);
 finish(JSON.stringify(output));assert.equal((await first).attributes.colour,'Silk Grey');assert.equal(h.calls.destroy,1);
});
test('timed out inference aborts and destroys the session',async()=>{
 const h=setup({fastTimeout:true,output:(input,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('Cancelled'))))});
 const result=await h.api.extract(title,variant);assert.equal(result.state,'failed');assert.equal(result.reason,'timeout');assert.equal(h.calls.destroy,1);
});
