importScripts('description.js','variants.js', 'listing-cache.js', 'visible-scanner.js', 'share-attributes.js');


async function listingIsFilament(html, sourceTab) {
  let info=EbayVariants.listingFilamentInfo(html);
  if(Number.isInteger(sourceTab)) {
    try {const parsed=await chrome.tabs.sendMessage(sourceTab,{type:'parse-listing-relevance',html});if(parsed && typeof parsed.relevant==='boolean')info=parsed;} catch {}
  }
  if(info.relevant) return true;
  if(!info.descriptionUrl) return false;
  const url=new URL(info.descriptionUrl,'https://www.ebay.com');
  if(url.protocol!=='https:' || !/(?:^|\.)ebaydesc\.com$/.test(url.hostname)) return false;
  const response=await fetch(url.href,{credentials:'omit',signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw new Error('Could not verify the listing description.');
  const description=(await response.text()).replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' ');
  return EbayVariants.hasFilamentText(description);
}

let hiddenChanges=Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  /* DEV_ONLY_START */
  if(message?.type==='finder-ai-inspect'&&sender.id===chrome.runtime.id&&chrome.runtime.getManifest().version_name?.endsWith('-dev')){
    const row=message.row;
    if(!row||typeof row.title!=='string'||typeof row.label!=='string'){respond({error:'Invalid variant data.'});return;}
    EbayDescription.enrich([row]).then(([complete])=>EbayShareAttributes.debugAnalyze(complete)).then(respond,error=>respond({error:error.message}));
    return true;
  }

  if(message?.type==='finder-ai-terminate'&&sender.id===chrome.runtime.id&&chrome.runtime.getManifest().version_name?.endsWith('-dev')) {
    (async()=>{
      const tabs=await chrome.tabs.query({url:['https://*.ebay.co.uk/*','https://*.ebay.com/*']});
      await Promise.allSettled(tabs.map(tab=>chrome.tabs.sendMessage(tab.id,{type:'finder-ai-terminated'})));
      const result=await EbayShareAttributes.terminateAll();
      await EbayListingCache.resetAiWork();return result;
    })().then(respond,error=>respond({error:error.message}));return true;
  }
  /* DEV_ONLY_END */
  if(message?.type==='finder-ai-status'&&sender.id===chrome.runtime.id){respond(EbayShareAttributes.getStatus());return;}
  if (['finder-share-attributes','finder-share-ai-setup'].includes(message?.type) && sender.id===chrome.runtime.id) {
    (async()=>{
      const source=new URL(sender.url);
      if(!/^https:\/\/(?:www\.)?ebay\.(?:co\.uk|com)$/.test(source.origin))throw new Error('Unsupported sharing source.');
      if(message.type==='finder-share-ai-setup') {
        await chrome.tabs.create({url:chrome.runtime.getURL('html/share-ai-setup.html')});
        return {opened:true};
      }
      if(typeof message.title!=='string'||typeof message.variant!=='string'||message.title.length>2000||message.variant.length>3000)throw new Error('Invalid product description.');
      const [row]=await EbayDescription.enrich([{title:message.title,label:message.variant,listingDescription:message.listingDescription||'',listingDescriptionUrl:message.listingDescriptionUrl}]);
      return EbayShareAttributes.extract(row.title,row.label,message.needed!==false,row.listingDescription);
    })().then(respond,()=>respond({state:'unavailable',attributes:null}));
    return true;
  }
  if (['finder-page-session-get','finder-page-session-set'].includes(message?.type) && sender.id === chrome.runtime.id) {
    (async()=>{
      const source=new URL(sender.url);
      if(!/^https:\/\/(?:www\.)?ebay\.(?:co\.uk|com)$/.test(source.origin)) throw new Error('Unsupported snapshot source.');
      const keys=message.type==='finder-page-session-get' ? [].concat(message.keys || []) : Object.keys(message.patch || {});
      if(!keys.length || keys.some(key=>{
        if(typeof key!=='string'||!key.startsWith('finder-page:')) return true;
        try {
          const page=new URL(key.slice('finder-page:'.length).replace(/:(?:rows|failures)$/,''));
          return page.origin!==source.origin || !/^\/(?:sch\/|itm\/(?:[^/]+\/)?\d+)/.test(page.pathname);
        } catch {return true;}
      })) throw new Error('Unsupported snapshot keys.');
      if(message.type==='finder-page-session-get') return {data:await chrome.storage.session.get(keys)};
      await chrome.storage.session.set(message.patch);return {saved:true};
    })().then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-listing-relevance' && sender.id === chrome.runtime.id) {
    (async()=>{
      EbayListingCache.canonical(sender.url);
      return {relevant:await listingIsFilament(String(message.html || ''),sender.tab?.id)};
    })().then(respond,error=>respond({relevant:false,error:error.message}));
    return true;
  }
  if (message?.type === 'finder-missing-clear' && sender.id === chrome.runtime.id) {
    EbayListingCache.forgetMissing().then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-listing-missing' && sender.id === chrome.runtime.id) {
    (async()=>EbayListingCache.markMissing(EbayListingCache.canonical(sender.url)))()
      .then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-cache-purge' && sender.id === chrome.runtime.id) {
    EbayListingCache.purge().then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-hidden-set' && sender.id === chrome.runtime.id) {
    const task=hiddenChanges.then(async()=>{
      const url=EbayListingCache.canonical(message.url);
      const source=new URL(sender.url);
      if(source.origin!==new URL(url).origin || !source.pathname.startsWith('/sch/')) throw new Error('Unsupported listing URL.');
      if(![0,1,7,30].includes(message.days)) throw new Error('Choose 1 day, 1 week or 1 month.');
      const key='finder:hiddenListings';
      const saved=await chrome.storage.local.get(key);
      const hidden=Object.fromEntries(Object.entries(saved[key] || {}).filter(([,entry])=>Number.isFinite(entry?.expiresAt)&&entry.expiresAt>Date.now()));
      if(message.days===0) delete hidden[url];
      else hidden[url]={expiresAt:Date.now()+message.days*86400000,title:String(message.title || 'Hidden listing').slice(0,1000)};
      await chrome.storage.local.set({[key]:hidden});
      return {hidden};
    });
    hiddenChanges=task.catch(()=>{});
    task.then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-cache-index' && sender.id === chrome.runtime.id) {
    (async()=>({items:await EbayListingCache.getIndex(new URL(sender.url).origin)}))()
      .then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-cache-read-all' && sender.id === chrome.runtime.id) {
    (async()=>({items:await EbayListingCache.getAll(new URL(sender.url).origin)}))()
      .then(respond,error=>respond({error:error.message}));
    return true;
  }
  if(message?.type==='finder-enrich-visible'&&sender.id===chrome.runtime.id) {
    const requests=Array.isArray(message.rows)?message.rows.slice(0,20000):[];
    EbayListingCache.enrichVisible(requests,sender.tab?.id).then(respond,()=>respond({queued:false}));
    return true;
  }
  if (message?.type === 'finder-cache-read' && sender.id === chrome.runtime.id) {
    EbayListingCache.getMany(message.urls || []).then(items=>respond({items}),error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-cache-delete' && sender.id === chrome.runtime.id) {
    (async()=>{
      const url=EbayListingCache.canonical(message.url);
      if(new URL(sender.url).origin!==new URL(url).origin) throw new Error('Unsupported listing URL.');
      await EbayListingCache.remove(url);
      return {removed:true};
    })().then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type === 'finder-cache-refresh' && sender.id === chrome.runtime.id) {
    (async()=>{
      const url=EbayListingCache.canonical(sender.url);
      if (!Array.isArray(message.rows) || !message.rows.length || message.rows.some(row=>!row || typeof row.label!=='string')) {
        throw new Error('No readable listing data is available yet.');
      }
      if(message.filamentVerified!==true && message.manuallyIncluded!==true) return {saved:false,irrelevant:true};
      // An explicitly opened listing is fresh even if eBay omits stock for a
      // variant. Preserve that unknown status rather than retaining old data.
      const result=await EbayListingCache.refreshFromPage(url,message.rows.map(row=>({...row,filamentVerified:message.filamentVerified===true,manuallyIncluded:message.manuallyIncluded===true})),message.baseline,Number.isFinite(message.pageOpenedAt) ? message.pageOpenedAt : Date.now(),Array.isArray(message.analysisRows)?message.analysisRows:null);
      return result.persisted ? {saved:true,fetchedAt:result.fetchedAt,priceChanges:result.priceChanges,superseded:result.superseded===true} : {saved:false,error:result.cacheError,priceChanges:result.priceChanges};
    })().then(respond,error=>respond({saved:false,error:error.message}));
    return true;
  }
  if (message?.type === 'open-finder-guide' && sender.id === chrome.runtime.id) {
    chrome.tabs.create({url:chrome.runtime.getURL('html/guide.html')})
      .then(() => respond({opened:true}), () => respond({opened:false}));
    return true;
  }
  if (message?.type === 'get-finder-settings-view' && sender.id === chrome.runtime.id) {
    Promise.all(['html/settings.html', 'css/settings.css'].map(async path => {
      const response = await fetch(chrome.runtime.getURL(path));
      if (!response.ok) throw new Error('Settings asset unavailable.');
      return response.text();
    })).then(([html, css]) => respond({html, css}), error => {
      console.error(error);
      respond(null);
    });
    return true;
  }
  if (message?.type?.startsWith('visible-scan-')) {
    EbayVisibleScanner.handle(message,sender).then(respond,error=>respond({error:error.message}));
    return true;
  }
  if (message?.type !== 'scan-listing') return;
  (async () => {
    const url = new URL(message.url);
    const senderUrl = new URL(sender.url);
    if (sender.id !== chrome.runtime.id ||
        !/^https:\/\/(?:www\.)?ebay\.(?:co\.uk|com)$/.test(url.origin) ||
        senderUrl.origin !== url.origin || !senderUrl.pathname.startsWith('/sch/') ||
        !/^\/itm\/\d+$/.test(url.pathname)) throw new Error('Unsupported listing URL.');
    const sourceTab = sender.tab?.id;
    if (!Number.isInteger(sourceTab)) throw new Error('Missing source tab.');
    const key = url.origin + url.pathname;
    if(await EbayListingCache.isMissing(key)) return {removed:true,missing:true};
    const cached = message.forceRefresh === true ? null : await EbayListingCache.get(key);
    if (cached && cached.rows?.every(row=>row.filamentVerified===true || row.manuallyIncluded===true || EbayVariants.hasFilamentText(row.title))) return cached;
    if (message.visible === true) return EbayVisibleScanner.start(key,sender,message.progress,message.returnToSource === true);
    const response = await fetch(key, { credentials: 'include', signal: AbortSignal.timeout(20000) });
    const html = await response.text();
    if(EbayVariants.isMissingListing(html)) return EbayListingCache.markMissing(key);
    if (!response.ok) throw new Error(`eBay returned HTTP ${response.status}.`);
    if (/<(?:title|h1)\b[^>]*>[^<]*(?:captcha|verify you are human|pardon our interruption|security measure)/i.test(html) &&
        !html.includes('"variationCombinations"')) {
      throw new Error('eBay verification page; scan stopped.');
    }
    if(!await listingIsFilament(html,sourceTab)) {await EbayListingCache.remove(key);return {removed:true,irrelevant:true};}
    // Parse embedded JSON only. Never execute listing scripts.
    const variants = EbayVariants.getRows([html]);
    const rows = variants.length ? variants : EbayVariants.getSingleItemRows(html, key);
    if (!rows.length) throw new Error('No readable variant or single-item data; could not verify this listing.');
    if (rows.some(row => !row.inStock && !row.outOfStock)) throw new Error('Stock status is missing; could not verify this listing.');
    let coupon;
    try {
      const parsed = await chrome.tabs.sendMessage(sourceTab,{type:'parse-listing-coupon',html});
      coupon = parsed && 'coupon' in parsed ? parsed.coupon : EbayVariants.getCoupon(html);
    } catch {
      coupon = EbayVariants.getCoupon(html);
    }
    const descriptionInfo=EbayVariants.listingFilamentInfo(html);
    const result = { rows: EbayVariants.withPostage(EbayVariants.withBannerOffers(EbayVariants.withVolumePricing(rows,[html]),[html]), EbayVariants.getPostage(html)).map(row => ({...row,listingDescription:descriptionInfo.description||'',listingDescriptionUrl:descriptionInfo.descriptionUrl,isAuction:EbayVariants.isAuctionListing(html)||message.isAuction===true,filamentVerified:true,coupon,title:typeof message.title==='string' ? message.title : row.title,image:row.image || message.image})) };
    return EbayListingCache.put(key,result.rows);
  })().then(result => respond(result), error => respond({ error: error.message }));
  return true;
});

// Start warming as soon as navigation begins; completion also covers restored tabs.
function warmShareModel() {
  // startSession checks availability and shares any session creation already in progress.
  EbayShareAttributes.startScanSession().catch(error=>console.warn('Local share model warm-up failed:',error?.name||'Error'));
}
function isFinderPage(url) {
  return /^https:\/\/(?:[^/]+\.)?ebay\.(?:co\.uk|com)\/(?:itm|sch)\//i.test(url||'');
}
chrome.tabs.onUpdated.addListener((id,change,tab) => {
  EbayVisibleScanner.updated(id,change).catch(console.error);
  const url=change.url||tab?.url||'';
  if(/^https:\/\/(?:[^/]+\.)?ebay\.(?:co\.uk|com)\//i.test(url)) {
    if(change.status==='loading'||change.status==='complete'||change.url)warmShareModel();
    if(change.status==='complete'&&!isFinderPage(url))EbayListingCache.enrichMissing(new URL(url).origin).catch(console.error);
  }
});
chrome.runtime.onStartup.addListener(warmShareModel);
chrome.runtime.onInstalled.addListener(warmShareModel);
chrome.tabs.onRemoved.addListener(id => { EbayListingCache.releaseSearchSession(id); EbayVisibleScanner.removed(id).catch(console.error); });

// Release notes are bundled with the extension and can be revisited from its icon.
const SETTINGS_MENU = 'finder-settings';
let settingsWindow;
let openingSettings;
async function openSettings(tab) {
  if (Number.isInteger(tab?.id)) {
    try {
      const response = await chrome.tabs.sendMessage(tab.id, {type:'show-finder-settings'});
      if (response?.opened) return;
    } catch { /* Other tabs use the standalone settings window. */ }
  }
  return openSettingsWindow(tab);
}
function openSettingsWindow(tab) {
  if (!openingSettings) {
    openingSettings = (async () => {
      if (settingsWindow !== undefined) {
        try {
          await chrome.windows.update(settingsWindow, {focused:true});
          return;
        } catch { settingsWindow = undefined; }
      }
      const url = new URL(chrome.runtime.getURL('html/settings.html'));
      if (tab?.width > 0) url.searchParams.set('viewport', tab.width);
      const bounds = Number.isInteger(tab?.windowId) ? await chrome.windows.get(tab.windowId).catch(() => null) : null;
      const position = bounds ? {
        left: bounds.left + Math.max(0, bounds.width - 480),
        top: bounds.top + 36
      } : {};
      const popup = await chrome.windows.create({url:url.href,type:'popup',width:460,height:560,...position});
      settingsWindow = popup.id;
    })().finally(() => { openingSettings = undefined; });
  }
  return openingSettings;
}
chrome.windows.onRemoved.addListener(id => {
  if (id === settingsWindow) settingsWindow = undefined;
});

const GUIDE_MENU = 'finder-guide';
const WHATS_NEW_MENU = 'finder-whats-new';
function openReleaseNotes() {
  return chrome.tabs.create({url:chrome.runtime.getURL('html/whats-new.html')});
}
async function handleInstallation(details) {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({id:SETTINGS_MENU,title:'Settings',contexts:['action']}, () => {
    if (chrome.runtime.lastError) console.error(chrome.runtime.lastError.message);
  });
  chrome.contextMenus.create({id:WHATS_NEW_MENU,title:'What’s new',contexts:['action']}, () => {
    if (chrome.runtime.lastError) console.error(chrome.runtime.lastError.message);
  });
  chrome.contextMenus.create({id:GUIDE_MENU,title:'User guide',contexts:['action']}, () => {
    if (chrome.runtime.lastError) console.error(chrome.runtime.lastError.message);
  });
  const version = chrome.runtime.getManifest().version;
  // Unpacked reloads and browser upgrades should not open another release tab.
  if (details.reason !== 'update' || details.previousVersion === version) return;
  const saved = await chrome.storage.local.get('lastReleaseNotesVersion');
  if (saved.lastReleaseNotesVersion === version) return;
  await openReleaseNotes();
  await chrome.storage.local.set({lastReleaseNotesVersion:version});
}
chrome.runtime.onInstalled.addListener(details => {
  handleInstallation(details).catch(console.error);
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === GUIDE_MENU) chrome.tabs.create({url:chrome.runtime.getURL('html/guide.html')}).catch(console.error);
  if (info.menuItemId === SETTINGS_MENU) openSettings(tab).catch(console.error);
  if (info.menuItemId === WHATS_NEW_MENU) openReleaseNotes().catch(console.error);
});

// Notify content scripts when their tab becomes active. Ordinary tabs without
// the search sidebar simply have no listener; no additional permissions needed.
chrome.tabs.onActivated.addListener(({tabId})=>{
  chrome.tabs.sendMessage(tabId,{type:'finder-search-activated'}).catch(()=>{});
});
