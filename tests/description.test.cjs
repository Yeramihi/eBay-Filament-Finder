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
test('worker fetches seller HTML and preserves table relationships on rows',async()=>{
  let requests=0;
  const api=setup(async url=>{requests++;assert.equal(new URL(url).hostname,'vi.vipr.ebaydesc.com');return {ok:true,text:async()=>fixture};});
  const rows=await api.enrich([{title:'JAYO 1.1KG TPU 500G',label:'High Speed Matte PETG - Mint green',listingDescription:'Item specifics',listingDescriptionUrl:'https://vi.vipr.ebaydesc.com/description'}]);
  assert.match(rows[0].listingDescription,/<td>High Speed Matte PETG<\/td><td>1\.1KG<\/td>/);
  assert.equal(rows[0].sellerDescriptionLoaded,true);
  await api.enrich(rows);assert.equal(requests,1);
});
test('sanitization retains image-only references and table structure while removing executable content',()=>{
  const api=setup().sanitize;
  const safe=api('<script>ignore</script><table><tr><th rowspan="2">Type</th><td><b>PLA</b></td></tr></table><img src="https://seller.example/p.png" alt="1 kg spool" onerror="alert(1)"><a href="https://example.test">More</a>');
  assert(!safe.includes('<script>'));assert(!safe.includes('onerror='));assert.match(safe,/rowspan="2"/);assert.match(safe,/src="https:\/\/seller\.example\/p\.png"/);assert.match(safe,/alt="1 kg spool"/);assert.match(safe,/href="https:\/\/example\.test"/);
});
test('description fetching rejects unrelated hosts',async()=>{
  const api=setup(()=>assert.fail('must not fetch an unrelated URL'));
  await assert.rejects(api.load('https://example.com/description'));
});
