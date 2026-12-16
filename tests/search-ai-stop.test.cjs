const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
test('terminated search batches do not restart on completion renders; explicit actions can restart',async()=>{
  const source=fs.readFileSync(__dirname+'/../js/search.js','utf8');
  const init=source.slice(source.indexOf('  let llmBatchRunning='),source.indexOf('  let llmLimits='));
  const start=source.indexOf('    if(!llmAutoSuppressed');
  const schedule=source.slice(start,source.indexOf('    const context={averages,sortKey};',start));
  let terminate,calls=0,finish;
  const ctx=vm.createContext({
    root:{addEventListener:(name,fn)=>terminate=fn},
    chrome:{runtime:{onMessage:{addListener(){}}}},
    llmAttempted:new Set(),llmLimits:{records:10,sessions:1},llmKey:row=>row.id,
    visible:[{id:'1',url:'https://www.ebay.co.uk/itm/1',label:'PETG'}],
    EbayDock:{isCollapsed:()=>false},
    EbayRuntime:{report:assert.fail,sendMessage:()=>{calls++;return new Promise(resolve=>finish=resolve);}}
  });
  ctx.render=()=>vm.runInContext(schedule,ctx);
  vm.runInContext(init,ctx);
  ctx.render();assert.equal(calls,1);
  terminate();finish({});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,1,'completion render must not requeue after termination');
  ctx.render();assert.equal(calls,1,'ordinary renders must remain suppressed');
  vm.runInContext('requestAi()',ctx);ctx.render();
  assert.equal(calls,2,'explicit action can queue new analysis without reload');
  finish({});await new Promise(resolve=>setImmediate(resolve));
});
