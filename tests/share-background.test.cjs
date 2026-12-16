const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
function setup(){
 let listener;const calls=[],tabs=[],event={addListener(){}};
 const chrome={runtime:{id:'extension',onMessage:{addListener:fn=>listener=fn},onInstalled:event,getURL:path=>'chrome-extension://extension/'+path},tabs:{create:async details=>tabs.push(details),onUpdated:event,onRemoved:event,onActivated:event},windows:{onRemoved:event},contextMenus:{onClicked:event}};
 vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/background.js`,'utf8'),{URL,chrome,console,importScripts(){},EbayShareAttributes:{extract:async(...args)=>{calls.push(args);return {state:'available',attributes:{brand:'SUNLU'}};}}});
 return {calls,tabs,send:(message,url='https://www.ebay.co.uk/sch/i.html',id='extension')=>new Promise(resolve=>{if(listener(message,{url,id},resolve)!==true)resolve(null);})};
}
test('sharing attribute extraction is routed through the extension worker with only seller text',async()=>{
 const h=setup(),response=await h.send({type:'finder-share-attributes',title:'SUNLU PLA PETG',variant:'Silk PLA Grey'});
 assert.equal(response.state,'available');assert.deepEqual(h.calls,[['SUNLU PLA PETG','Silk PLA Grey',true]]);
 await h.send({type:'finder-share-attributes',title:'SUNLU',variant:'PLA',needed:false},'https://www.ebay.com/itm/123');assert.equal(h.calls[1][2],false);
});
test('unexpected origins, other extensions and oversized extraction payloads cannot reach the model',async()=>{
 const h=setup(),message={type:'finder-share-attributes',title:'SUNLU',variant:'PLA'};
 assert.equal((await h.send(message,'https://evil.test/')).state,'unavailable');
 assert.equal(await h.send(message,undefined,'other-extension'),null);
 assert.equal((await h.send({...message,title:'x'.repeat(2001)})).state,'unavailable');assert.equal(h.calls.length,0);
});
test('local model setup opens only the bundled extension page and does not start extraction',async()=>{
 const h=setup();assert.equal((await h.send({type:'finder-share-ai-setup'})).opened,true);
 assert.equal(h.tabs[0].url,'chrome-extension://extension/html/share-ai-setup.html');assert.equal(h.calls.length,0);
});
