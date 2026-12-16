// Persistent, marketplace-specific listing data. Expiry always uses retrieval time,
// never the time a cached listing was last displayed. The lifetime is read from
// current settings on every read/prune; entries do not store a fixed deadline.
globalThis.EbayListingCache = (() => {
  const prefix = 'finder:cache:item:';
  const ageKey = 'finder:cache:maxAge';
  const missingPrefix='finder:cache:missing:';
  const days = {day:1,week:7,month:30,never:Infinity};
  function canonical(value) {
    const url = new URL(value);
    const id = url.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d+)/)?.[1];
    if (!id || !/^https:\/\/(?:www\.)?ebay\.(?:co\.uk|com)$/.test(url.origin)) throw new Error('Unsupported listing URL.');
    return url.origin+'/itm/'+id;
  }
  function valid(entry, setting) {
    return entry?.version === 1 && Array.isArray(entry.rows) && entry.rows.length &&
      Number.isFinite(entry.fetchedAt) && Date.now()-entry.fetchedAt < (days[setting] || 30)*86400000;
  }
  function result(entry, cached) {
    return {rows:entry.rows.map(row=>({...row,...(row.listingDescription?{}:entry.sharedDescription?{listingDescription:entry.sharedDescription}:{}),fetchedAt:entry.fetchedAt,cached}))};
  }
  async function readMany(values) {
    const urls=[...new Set(values.map(canonical))];
    const saved=await chrome.storage.local.get([ageKey,...urls.map(url=>prefix+url),...urls.map(url=>missingPrefix+url)]);
    const expired=[];
    const items=urls.map(url=>{
      if(saved[missingPrefix+url]) return {url,removed:true,missing:true};
      const entry=saved[prefix+url];
      if(valid(entry,saved[ageKey])) return {url,...result(entry,true)};
      if(entry) expired.push(prefix+url);
      return {url};
    });
    if(expired.length) await chrome.storage.local.remove(expired);
    return items;
  }
  async function read(value) {
    const [item]=await readMany([value]);
    return item.missing ? {removed:true,missing:true} : item.rows ? {rows:item.rows} : null;
  }
  async function readAll(origin,indexOnly=false) {
    canonical(origin+'/itm/0');
    const saved=await chrome.storage.local.get(null), metadata=new Map(), expired=[];
    // Older cache entries relied on search snapshots for their title/image.
    for(const [key,page] of Object.entries(saved)) if(key.startsWith('finder:saved-page:'+origin+'/')) {
      for(const listing of page?.listings || []) if(listing.title) metadata.set(listing.url,listing);
    }
    const items=[];
    for(const [key,entry] of Object.entries(saved)) {
      if(key.startsWith(missingPrefix+origin+'/itm/')) {items.push({url:key.slice(missingPrefix.length),removed:true,missing:true});continue;}
      if(!key.startsWith(prefix+origin+'/itm/') || saved[missingPrefix+key.slice(prefix.length)]) continue;
      if(!valid(entry,saved[ageKey])) {expired.push(key);continue;}
      const url=key.slice(prefix.length), listing=metadata.get(url) || {};
      if(indexOnly) {items.push({url,...listing,title:entry.rows[0]?.title||listing.title,image:entry.rows[0]?.image||listing.image});continue;}
      items.push({url,...listing,rows:result(entry,true).rows.map(row=>({...listing,...row,...(row.listingDescription?{}:entry.sharedDescription?{listingDescription:entry.sharedDescription}:{}),url,title:row.title||listing.title,image:row.image||listing.image}))});
    }
    if(expired.length) await chrome.storage.local.remove(expired);
    return items;
  }
  async function write(value, rows, pageOpenedAt=Date.now(),fromPage=false) {
    const url=canonical(value);
    const missing=(await chrome.storage.local.get(missingPrefix+url))[missingPrefix+url];
    if(missing?.at>pageOpenedAt) return {persisted:false,removed:true,rows:[],cacheError:'This listing no longer exists on eBay.'};
    const previous=(await chrome.storage.local.get(prefix+url))[prefix+url];
    const enrichedRows=rows.map(row=>{
      if(fromPage){const {productAttributes,attributes,productAttributesVersion,spoolWeightKg,packWeightKg,totalWeightKg,...fresh}=row;row=fresh;}
      const old=previous?.rows?.find(saved=>String(saved.id??'')===String(row.id??'')&&saved.label===row.label&&saved.title===row.title);
      if(row.productAttributesVersion===5||old?.productAttributesVersion!==5)return row;
      return {...row,productAttributes:old.productAttributes,productAttributesVersion:5,spoolWeightKg:old.spoolWeightKg,packWeightKg:old.packWeightKg,totalWeightKg:old.totalWeightKg};
    });
    const sharedDescriptions=new Set(enrichedRows.map(row=>row.listingDescription).filter(Boolean));
    const sharedDescription=sharedDescriptions.size===1?[...sharedDescriptions][0]:null;
    const entry={version:1,fetchedAt:Date.now(),pageOpenedAt,sharedDescription,rows:enrichedRows.map(({cached,fetchedAt,listingDescription,...row})=>({...row,...(sharedDescription||!listingDescription?{}:{listingDescription})}))};
    // Storage failures must not discard successfully retrieved live results.
    try {
      await chrome.storage.local.set({[prefix+url]:entry});
      if(missing) await chrome.storage.local.remove(missingPrefix+url);
      return {...result(entry,false),persisted:true,fetchedAt:entry.fetchedAt};
    } catch(error) {
      console.error('Could not persist listing cache.',error);
      return {...result(entry,false),persisted:false,cacheError:error.message || 'Extension storage is unavailable.'};
    }
  }
  const priceKey=row=>row.singleItem ? 'single' : row.id!=null ? 'variant:'+String(row.id) : null;
  function priceSnapshot(row) {
    return {item:row.amount,currency:row.currency,postage:row.postage,
      individual:EbayVariants.totalEstimate(row).amount,bulk:EbayVariants.spoolEstimate(row).amount};
  }
  const differentPrice=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.round(a*100)!==Math.round(b*100);
  async function refresh(value,rows,baseline,pageOpenedAt) {
    const url=canonical(value), key=prefix+url;
    const previous=(await chrome.storage.local.get(key))[key];
    if(Number.isFinite(previous?.pageOpenedAt)&&previous.pageOpenedAt>pageOpenedAt) {
      return {...result(previous,true),persisted:true,fetchedAt:previous.fetchedAt,superseded:true,priceChanges:[]};
    }
    const comparison=baseline&&Array.isArray(baseline.rows) ? baseline : previous;
    const oldRows=new Map((comparison?.rows || []).map(row=>[priceKey(row),row]));
    const priceChanges=[];
    for(const row of rows) {
      const id=priceKey(row), old=id && oldRows.get(id);
      if(!old) continue; // Added/removed variants are not price changes.
      const before=priceSnapshot(old), after=priceSnapshot(row);
      if((before.currency&&after.currency&&before.currency!==after.currency) ||
          ['item','postage','individual','bulk'].some(field=>differentPrice(before[field],after[field]))) {
        priceChanges.push({id,label:row.label,before,after,previousFetchedAt:comparison.fetchedAt});
      }
    }
    // Comparison and replacement share the cache queue so a concurrent scan
    // cannot change the baseline between these two operations.
    return {...await write(url,rows,pageOpenedAt,true),priceChanges};
  }
  async function removeExpired() {
    const saved=await chrome.storage.local.get(null);
    const expired=Object.keys(saved).filter(key=>key.startsWith(prefix)&&!valid(saved[key],saved[ageKey]));
    if(expired.length) await chrome.storage.local.remove(expired);
  }
  let pending=Promise.resolve();
  function serial(action) {
    const result=pending.then(action);
    pending=result.catch(()=>{});
    return result;
  }
  const isMissing=value=>serial(async()=>!!(await chrome.storage.local.get(missingPrefix+canonical(value)))[missingPrefix+canonical(value)]);
  const forgetMissing=()=>serial(async()=>{
    const saved=await chrome.storage.local.get(null);
    const keys=Object.keys(saved).filter(key=>key.startsWith(missingPrefix));
    if(keys.length) await chrome.storage.local.remove(keys);
    return {cleared:true,count:keys.length};
  });
  const available=row=>!row.outOfStock && row.inStock!==false;
  const enriching=new Set();
  const pageExtractions=new Map();
  function enrichLater(value,result,options={}) {
    if(!result?.rows?.some(row=>options.force||row.productAttributesVersion!==5)||!globalThis.EbayShareAttributes?.enrich)return result;
    const url=canonical(value);
    const jobKey=options.force?url+':page:'+options.pageOpenedAt+':'+(options.queueId||0):url;
    if(enriching.has(jobKey))return result;
    enriching.add(jobKey);
    const rows=result.rows.filter(row=>available(row)&&row.productAttributesVersion!==5).map(row=>({...row}));
    if(!rows.length){enriching.delete(jobKey);return result;}
    const fetchedAt=rows[0].fetchedAt;
    EbayShareAttributes.enrich(rows,async enriched=>serial(async()=>{
      const key=prefix+url,saved=(await chrome.storage.local.get(key))[key];
      if(rows.every(row=>row.productAttributesVersion===5))enriching.delete(jobKey);
      if(!saved||(options.force?saved.pageOpenedAt!==options.pageOpenedAt:saved.fetchedAt!==fetchedAt))return;
      let changed=false;
      saved.rows=saved.rows.map(row=>{
        if(String(row.id??'')!==String(enriched.id??'')||row.label!==enriched.label||(!options.force&&row.productAttributesVersion===5)||row.title!==enriched.title)return row;
        changed=true;
        return {...row,productAttributes:enriched.productAttributes,productAttributesVersion:5,spoolWeightKg:enriched.spoolWeightKg,packWeightKg:enriched.packWeightKg,totalWeightKg:enriched.totalWeightKg};
      });
      if(changed)await chrome.storage.local.set({[key]:saved});
    }),options).catch(console.error).finally(()=>enriching.delete(jobKey));
    return result;
  }
  const get=value=>serial(()=>read(value));
  const getMany=async values=>{const items=await serial(()=>readMany(values));return items;};
  const getAll=async origin=>{const items=await serial(()=>readAll(origin));return items;};
  const getIndex=origin=>serial(()=>readAll(origin,true));
  const put=async(value,rows)=>{if(globalThis.EbayDescription)rows=await EbayDescription.enrich(rows);return enrichLater(value,await serial(()=>write(value,rows)));};
  const refreshFromPage=async(value,rows,baseline,pageOpenedAt,analysisRequests=null)=>{
    const generation=globalThis.EbayShareAttributes?.getStatus?.().generation;
    if(globalThis.EbayDescription)rows=await EbayDescription.enrich(rows);
    const result=await serial(()=>refresh(value,rows,baseline,pageOpenedAt));
    if(generation!==globalThis.EbayShareAttributes?.getStatus?.().generation)return result;
    if(result.persisted&&!result.superseded) {
      const url=canonical(value);
      if(pageExtractions.get(url)!==pageOpenedAt) {
        pageExtractions.set(url,pageOpenedAt);
        const identity=row=>JSON.stringify([String(row.id??''),row.label]);
        const order=new Map(analysisRequests?.map((row,index)=>[identity(row),index]));
        const selected=analysisRequests===null?result.rows:result.rows.filter(row=>order.has(identity(row)))
          .sort((a,b)=>order.get(identity(a))-order.get(identity(b)));
        enrichLater(url,{...result,rows:selected},{force:true,isolated:true,mode:'listing',pageOpenedAt,current:()=>pageExtractions.get(url)===pageOpenedAt});
      }
    }
    return result;
  };
  async function processRecords(records,options={}) {
    const selected=records.filter(row=>available(row)&&row.productAttributesVersion!==5);
    if(!selected.length)return {completed:0};
    let completed=0;
    await EbayShareAttributes.enrich(selected,async enriched=>{
        await serial(async()=>{
          const key=prefix+canonical(enriched.url),saved=(await chrome.storage.local.get(key))[key];
          if(!saved||saved.fetchedAt!==enriched.fetchedAt)return;
          let changed=false;
          saved.rows=saved.rows.map(row=>{
            if(String(row.id??'')!==String(enriched.id??'')||row.label!==enriched.label||row.title!==enriched.title)return row;
            changed=true;
            return {...row,productAttributes:enriched.productAttributes,productAttributesVersion:5,spoolWeightKg:enriched.spoolWeightKg,packWeightKg:enriched.packWeightKg,totalWeightKg:enriched.totalWeightKg};
          });
          if(changed){await chrome.storage.local.set({[key]:saved});completed++;}
        });
      },{isolated:true,...options});
    return {completed};
  }
  const searchSessions=new Map();
  async function releaseSearchSession(id){const pending=searchSessions.get(id);searchSessions.delete(id);try{const active=await pending;if(EbayShareAttributes.releaseSession)await EbayShareAttributes.releaseSession(active);else await active?.destroy?.();}catch{}}
  async function enrichVisible(requests,scope='default') {
    const generation=EbayShareAttributes.getStatus?.().generation;
    const current=()=>generation===EbayShareAttributes.getStatus?.().generation;
    if(EbayShareAttributes.getStatus?.().stopped)return {stopped:true};
    const config=(await EbayShareAttributes.getLimits()).search;
    requests=requests.slice(0,config.records*config.sessions);
    const items=await serial(()=>readMany(requests.map(row=>row.url)));
    const records=requests.flatMap(wanted=>{
      const item=items.find(item=>item.url===canonical(wanted.url));
      const row=item?.rows?.find(row=>String(row.id??'')===String(wanted.id??'')&&row.label===wanted.label);
      return row?[{...row,url:item.url}]:[];
    });
    if(!current())return {cancelled:true};
    if(!records.some(row=>available(row)&&row.productAttributesVersion!==5))return {completed:0};
    if(config.sessions>1)return processRecords(records,{mode:'search',current});
    if(!searchSessions.has(scope))searchSessions.set(scope,EbayShareAttributes.newSession());
    const active=await searchSessions.get(scope);
    if(!active){searchSessions.delete(scope);return {completed:0};}
    const result=await processRecords(records,{session:active,mode:'search',current});
    if(!result.completed)await releaseSearchSession(scope);
    return result;
  }
  let catchUp;
  function enrichMissing(origin) {
    if(catchUp)return catchUp;
    catchUp=(async()=>{
      const items=await serial(async()=>{const groups=await Promise.all(['https://www.ebay.co.uk','https://www.ebay.com'].map(value=>readAll(value)));return groups.flat();});
      const rows=items.flatMap(item=>(item.rows||[]).map(row=>({...row,url:item.url})));
      return processRecords(rows,{mode:'cache'});
    })().finally(()=>{catchUp=null;});
    return catchUp;
  }
  async function resetAiWork() {
    // Preserve visit markers: hydration must not restart the cancelled visit.
    enriching.clear();
    for(const key of [...searchSessions.keys()])await releaseSearchSession(key);
  }
  const remove=value=>serial(()=>chrome.storage.local.remove(prefix+canonical(value)));
  const markMissing=value=>serial(async()=>{
    const url=canonical(value);
    await chrome.storage.local.set({[missingPrefix+url]:{at:Date.now()}});
    await chrome.storage.local.remove(prefix+url);
    const saved=await chrome.storage.local.get(null),patch={};
    for(const [key,page] of Object.entries(saved)) if(key.startsWith('finder:saved-page:')&&page?.listings?.some(listing=>listing.url===url)) {
      patch[key]={...page,listings:page.listings.filter(listing=>listing.url!==url),state:{...page.state,pageListingUrls:(page.state?.pageListingUrls || []).filter(item=>item!==url)}};
    }
    if(Object.keys(patch).length) await chrome.storage.local.set(patch);
    const session=await chrome.storage.session.get(null),sessionPatch={};
    for(const [key,value] of Object.entries(session)) if(key.startsWith('finder-page:')&&Array.isArray(value)&&value.some(row=>row.url===url)) sessionPatch[key]=value.filter(row=>row.url!==url);
    if(Object.keys(sessionPatch).length) await chrome.storage.session.set(sessionPatch);
    return {removed:true,missing:true};
  });
  const purge=()=>serial(async()=>{
    const local=await chrome.storage.local.get(null);
    const localKeys=Object.keys(local).filter(key=>key.startsWith(prefix)||key.startsWith('finder:saved-page:'));
    if(localKeys.length) await chrome.storage.local.remove(localKeys);
    const session=await chrome.storage.session.get(null);
    const sessionKeys=Object.keys(session).filter(key=>key.startsWith('finder-page:'));
    if(sessionKeys.length) await chrome.storage.session.remove(sessionKeys);
    return {purged:true};
  });
  const prune=()=>serial(removeExpired);
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes[ageKey]) prune().catch(console.error);
  });
  prune().catch(console.error);
  return {resetAiWork,releaseSearchSession,enrichMissing,enrichVisible,get,getMany,getAll,getIndex,isMissing,forgetMissing,put,refreshFromPage,remove,markMissing,purge,canonical};
})();
