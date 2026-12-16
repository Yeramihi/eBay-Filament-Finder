const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const fixture='<script>unrelated code</script><table><tr><th>Filament</th><th>Net Weight</th></tr><tr><td>High Speed Matte PETG</td><td>1.1KG</td></tr><tr><td>TPU</td><td>500G</td></tr></table>';
function setup(fetch){const context={URL,AbortSignal,console,fetch};vm.runInNewContext(fs.readFileSync(__dirname+'/../js/description.js','utf8'),context);return context.EbayDescription;}
test('description text preserves material/weight table rows and strips scripts',()=>{
  const text=setup().text(fixture);
  assert.match(text,/High Speed Matte PETG \| 1\.1KG/);
  assert.match(text,/TPU \| 500G/);
  assert(!text.includes('unrelated code'));
  assert(text.includes('\n'));
});
test('worker fetches cross-origin seller table and saves its full text on rows',async()=>{
  let requests=0;
  const api=setup(async url=>{requests++;assert.equal(new URL(url).hostname,'vi.vipr.ebaydesc.com');return {ok:true,text:async()=>fixture};});
  const rows=await api.enrich([{title:'JAYO 1.1KG TPU 500G',label:'High Speed Matte PETG - Mint green',listingDescription:'Item specifics',listingDescriptionUrl:'https://vi.vipr.ebaydesc.com/description'}]);
  assert.match(rows[0].listingDescription,/High Speed Matte PETG \| 1\.1KG/);
  assert.equal(rows[0].sellerDescriptionLoaded,true);
  await api.enrich(rows);assert.equal(requests,1);
});
test('description fetching rejects unrelated hosts',async()=>{
  const api=setup(()=>assert.fail('must not fetch an unrelated URL'));
  await assert.rejects(api.load('https://example.com/description'));
});
