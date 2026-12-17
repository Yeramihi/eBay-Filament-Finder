(async () => {
  "use strict";

  // The universal scan reader owns extension-created scan tabs. Do not mount
  // the normal listing dock or alter eBay's page width in those tabs.
  try { if ((await EbayRuntime.sendMessage({type:'visible-scan-context'}))?.scan) return; }
  catch { /* Normal browsing remains available if the worker is unavailable. */ }
  const listingUrl = location.href;
  let latestVariantUrl=location.href;
  const readVariantUrl=()=>{
    const bridged=document.documentElement?.getAttribute('data-ebay-finder-variant-url');
    if(bridged) {
      try {
        const candidate=new URL(bridged,location.href);
        if(candidate.origin===location.origin&&candidate.pathname===location.pathname)latestVariantUrl=candidate.href;
      } catch {}
    }
    return latestVariantUrl;
  };
  const variantUrlKey=(url=readVariantUrl())=>{
    try { const current=new URL(url);return `${current.pathname}?var=${current.searchParams.get('var')||''}`; }
    catch { return location.href; }
  };
  let lastVariantUrlKey=variantUrlKey(latestVariantUrl);
  const pageOpenedAt=Number.isFinite(performance.timeOrigin) ? performance.timeOrigin : Date.now();
  let listingMissing=false;
  async function removeMissingListing() {
    if(!EbayVariants.isMissingListing(document)) return false;
    listingMissing=true;
    const response=await EbayRuntime.sendMessage({type:'finder-listing-missing'});
    if(!response?.removed) throw new Error(response?.error || 'Could not remove the missing listing from cache.');
    return true;
  }
  try {if(await removeMissingListing()) return;} catch(error) {listingMissing=false;EbayRuntime.report(error);}
  let filamentRelevant=EbayVariants.listingFilamentInfo(document).relevant;
  if(!filamentRelevant) {
    try {filamentRelevant=(await EbayRuntime.sendMessage({type:'finder-listing-relevance',html:document.documentElement.outerHTML}))?.relevant===true;} catch {}
  }
  let manuallyOpened=false, cacheSuppressed=false;
  // Shared by the listing renderer and page-level eBay selection observers.
  let initialHighlightPending=true;
  let variantRefreshTimer;
  EbayDock.setAutoCollapsed(!filamentRelevant);
  let comparisonBaseline;
  try {
    const id=location.pathname.match(/\/itm\/(?:[^/]+\/)?(\d+)/)?.[1];
    const response=id&&await EbayRuntime.sendMessage({type:'finder-cache-read',urls:[location.origin+'/itm/'+id]});
    if(response?.error) throw new Error(response.error);
    const cached=response?.items?.[0];
    comparisonBaseline={rows:cached?.rows || [],fetchedAt:cached?.rows?.[0]?.fetchedAt};
  } catch { /* The worker can still compare against the current cache. */ }
  const PANEL_ID = "ebay-variant-prices";
  if (document.getElementById(PANEL_ID)) return;

  const normalise = value => String(value).replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ").trim();
  const settle = () => new Promise(resolve => setTimeout(resolve, 20));

  // Use eBay's own option click handlers so its price and basket state update too.
  async function selectVariant(row) {
    if (row.outOfStock) return false;
    const controls = () => Array.from(document.querySelectorAll(
      '.x-sku button[aria-haspopup="listbox"]'
    ));
    if (controls().length !== row.values.length) return false;

    async function waitFor(check) {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        if (check()) return true;
        await settle();
      }
      return false;
    }

    function isSelected(index, value) {
      const button = controls()[index];
      if (!button) return false;
      const list = document.getElementById(button.getAttribute("aria-controls"));
      const selected = list?.querySelector('[role="option"][aria-selected="true"]');
      if (value === null) {
        return normalise(button.value) === "Select" &&
          !selected?.hasAttribute("data-sku-value-name");
      }
      return normalise(button.value) === value;
    }

    async function choose(index, value) {
      // A cleared dependent box may already have been reset by eBay.
      if (isSelected(index, value)) return await waitFor(() => isSelected(index, value));
      let button = controls()[index];
      if (!button || button.disabled) return false;
      if (button.getAttribute("aria-expanded") !== "true") button.click();
      const findOption = () => {
        button = controls()[index];
        const list = document.getElementById(button?.getAttribute("aria-controls"));
        return Array.from(list?.querySelectorAll('[role="option"]') || [])
          .find(option => value === null
            ? !option.hasAttribute("data-sku-value-name") &&
              normalise(option.querySelector(".listbox__value")?.textContent
                .replace(/selected\s*$/, "")) === "Select"
            : normalise(option.getAttribute("data-sku-value-name")) === value);
      };
      if (!await waitFor(() => {
        const option = findOption();
        return option && option.getAttribute("aria-disabled") !== "true";
      })) {
        if (button?.getAttribute("aria-expanded") === "true") button.click();
        return false;
      }
      findOption().click();
      // Yield once for eBay's dependent dropdown updates, without a fixed delay.
      await new Promise(resolve => setTimeout(resolve, 0));
      return await waitFor(() => isSelected(index, value));
    }

    // Clear dependent choices from last to first before selecting a new combination.
    for (let i = row.values.length - 1; i >= 0; i--) {
      if (!await choose(i, null)) return false;
    }
    for (let i = 0; i < row.values.length; i++) {
      if (!await choose(i, normalise(row.values[i]))) return false;
    }
    return controls().every((button, index) =>
      normalise(button.value) === normalise(row.values[index]));
  }

  function mount(rows) {
    const host = document.createElement("div");
    host.id = PANEL_ID;
    host.style.cssText = 'display:block;width:100%';
    const root = host.attachShadow({ mode: "open" });

    root.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .panel {
          color: #18212f;
          background: white;
          border: 0;
          font: 12px/1.4 system-ui, sans-serif;
        }
        button { font: inherit; cursor: pointer; }
        .filter {
          display: grid;
          grid-template-columns: minmax(0,1fr);
          padding: 8px 9px 4px;
          gap: 12px;
        }
        input {
          width: 100%;
          padding: 5px 7px;
          border: 1px solid #aab7c7;
          border-radius: 6px;
          font: inherit;
        }
        input:focus { outline: 2px solid #86b7fe; }
        input[aria-invalid="true"] { border-color: #c62828; }
        .status {
          padding: 3px 9px 6px;
          font-size: 12px;
          color: #64748b;
        }
        .apply-filters { margin: 0 9px 6px; }
        .query-input{position:relative;min-width:0}.query-input input{width:100%;padding-right:72px}.query-help{position:absolute;right:36px;top:50%;transform:translateY(-50%);width:32px;height:32px;border:0;background:transparent;color:#355779;font:600 18px system-ui;cursor:pointer}.query-help:focus-visible{outline:2px solid #2563eb;border-radius:5px}.clear-query{position:absolute;right:2px;top:50%;transform:translateY(-50%);width:32px;height:32px;padding:0;border:0;background:transparent;color:#64748b;font:22px/1 system-ui;cursor:pointer}.clear-query:focus-visible{outline:2px solid #2563eb;border-radius:5px}.clear-query span{display:inline-flex;align-items:center;justify-content:center;border:1px solid currentColor;border-radius:50%;width:20px;height:20px}input[aria-invalid="true"]{border-color:#b91c1c}
        .query-error { color:#b91c1c;font-size:11px;margin:4px 0 0; }
        .status.error { color: #b91c1c; }
        [hidden] { display: none !important; }
      </style>
      <section class="panel finder-layout" aria-label="eBay variant prices">
        <div class="finder-toolbar" id="finder-toolbar">
          <div class="filter">
            <div class="query-heading"><span>Variant</span><button type="button" class="query-view finder-button">View</button></div>
            <div class="query-input"><input
              type="text"

              aria-label="Filter variant names"
              aria-describedby="variant-query-error"
              autocomplete="off" maxlength="512"
              spellcheck="false"
            ><button type="button" class="query-help" aria-label="Search input rules">?</button><button type="button" class="clear-query" aria-label="Clear variant search" hidden><span aria-hidden="true">×</span></button></div>
            <p class="query-error" id="variant-query-error" role="alert" hidden></p>
          </div>
          <button class="apply-filters finder-button" type="button">Apply filters</button>
          <div class="status" role="status" aria-live="polite"></div>
        </div>
        <div class="finder-results"><div class="price-change-status status error" role="alert" hidden></div><div class="cache-status status" role="status" aria-live="polite"><span></span> <button type="button" class="cache-retry" hidden>Retry cache save</button><button type="button" class="cache-remove finder-button">Remove from cache</button></div><div class="finder-entries"></div></div>
      </section>
    `;

    const priceStatus=root.querySelector('.price-change-status');
    updatePriceNotice=(message,tone='mixed')=>{priceStatus.textContent=message;priceStatus.hidden=!message;priceStatus.style.color=priceTones[tone].text;};
    const cacheStatus=root.querySelector('.cache-status');
    const cacheRetry=root.querySelector('.cache-retry');
    const cacheRemove=root.querySelector('.cache-remove');
    cacheRemove.addEventListener('click',async()=>{
      cacheSuppressed=true;clearTimeout(cacheSaveTimer);cacheCandidate=undefined;cacheRemove.disabled=true;
      try {
        // Delete after any already-started write, so it cannot restore this entry.
        while(cacheSaving) await new Promise(resolve=>setTimeout(resolve,25));
        const response=await EbayRuntime.sendMessage({type:'finder-cache-delete',url:listingUrl});
        if(!response?.removed) throw new Error(response?.error || 'Could not remove the saved listing.');
        savedSignature=undefined;updateCacheNotice('Removed from cache. This page will not save it again automatically.');
      } catch(error) {updateCacheNotice(error.message,true);}
      finally {cacheRemove.disabled=false;}
    });
    updateCacheNotice=(message,error=false)=>{
      cacheStatus.querySelector('span').textContent=message;
      cacheStatus.classList.toggle('error',error);
      cacheRetry.hidden=!error;
    };
    cacheRetry.addEventListener('click',()=>{
      savedSignature=undefined;
      cacheCandidate=undefined;
      queueCacheSave(readListing());
    });
    const input = root.querySelector("input");
    const status = root.querySelector(".status");
    const syncSort = EbayCards.controls(root,[['label','Variant'],['total','Individual purchase'],['spool','Bulk: item price'],['spoolOrder','Bulk: minimum spend required']],(key,direction)=>{sortTouched=true;sortKey=key;ascending=direction;EbayDock.saveSort(key,direction);render();});
    const collator = new Intl.Collator(undefined, {
      sensitivity: "base",
      numeric: true
    });

    let sortKey = "total";
    let ascending = true;
    let sortTouched = false;
    let filters = [];
    let selecting = false;

    function formatPrice(row) {
      if (typeof row.amount !== "number") return "Unknown";

      const prefix = row.approximate ? '≈ ' : '';
      try {
        return prefix + EbayVariants.formatCurrency(row.amount,row.currency);
      } catch {
        return prefix + `${row.amount.toFixed(2)} ${row.currency}`.trim();
      }
    }

    const rowElements = new WeakMap();
    let renderGeneration = 0;
    async function render() {
      const generation = ++renderGeneration;
      await new Promise(resolve => setTimeout(resolve,0));
      if (generation !== renderGeneration) return;
      const visible = rows.filter(row => EbayVariants.matches(row.label, filters));
      // eBay can change the selected variation in place and update the URL
      // without reloading this document, so never use the captured initial URL.
      const selectedRow=EbayVariants.selectedVariant?.(rows,document,readVariantUrl())||null;

      const average = EbayVariants.matchingAverage(visible);
      visible.sort((a, b) => {
        if (sortKey === 'spool') return EbayVariants.compareSpool(a,b,ascending);
        if (sortKey === 'spoolOrder') return EbayVariants.compareSpoolOrder(a,b,ascending);
        if (['amount','postage','total'].includes(sortKey)) return EbayVariants.comparePrice(a,b,sortKey,ascending);

        const result = collator.compare(a.label, b.label);
        return (ascending ? result : -result) || collator.compare(a.title || '',b.title || '');
      });

      const entries = [];
      const outOfStock = [];
      const averageUpdates = [];
      let batchStarted=performance.now();
      for(const row of visible){
        if(performance.now()-batchStarted>8){await new Promise(resolve=>setTimeout(resolve,0));if(generation!==renderGeneration)return;batchStarted=performance.now();}
        let entry=rowElements.get(row);
        if(!entry){entry=EbayCards.entry(row,formatPrice,{url:listingUrl,select:async(row,url)=>{
          if(selecting)return;selecting=true;initialHighlightPending=false;status.textContent=`Selecting ${row.label}…`;
          try{const selected=await selectVariant(row);status.textContent=selected?`Selected: ${row.label}`:'Could not select this combination. ';
            if(selected)updateRows?.(readListing(),true);
            if(!selected){const fallback=document.createElement('a');fallback.href=url.href;fallback.textContent='Open variant with page reload';status.append(fallback);}
          }catch{status.textContent='Selection failed. Please select the dropdowns manually.';}finally{selecting=false;}
        }});rowElements.set(row,entry);}
        entry.classList.toggle('selected-variant',row===selectedRow);
        if(row===selectedRow)entry.setAttribute('aria-current','true');else entry.removeAttribute('aria-current');
        averageUpdates.push([entry,row.outOfStock ? null : average]);
        (row.outOfStock ? outOfStock : entries).push(entry);
      }
      if(!entries.length) entries.push(EbayCards.emptyState({outOfStock:outOfStock.length>0}));
      if(generation!==renderGeneration)return;
      for (const [entry,average] of averageUpdates) EbayCards.updateAverage(entry,average,formatPrice,sortKey);
      EbayCards.showEntries(root, entries, outOfStock);
      if(initialHighlightPending&&document.readyState==='complete') {
        const selectedEntry=selectedRow&&rowElements.get(selectedRow);
        const stockSection=selectedEntry?.closest('details.finder-out-of-stock');
        if(stockSection)stockSection.open=true;
        if(selectedEntry?.isConnected) {
          initialHighlightPending=false;
          const scroller=root.querySelector('.finder-results');
          const entryRect=selectedEntry.getBoundingClientRect(),scrollerRect=scroller?.getBoundingClientRect();
          if(scroller&&scrollerRect) {
            const centeredTop=scroller.scrollTop+entryRect.top-scrollerRect.top-(scroller.clientHeight-entryRect.height)/2;
            scroller.scrollTo({top:Math.max(0,centeredTop),behavior:'auto'});
          }
        }
      }
      status.classList.remove('error');
      status.textContent=rows.length===1&&rows[0].singleItem?'Listing information':`${visible.length} of ${rows.length} variants`;
      syncSort(sortKey,ascending);
    }

    function updateFilter() {
      filters = EbayVariants.terms(input.value);
      render();
    }
    EbayCards.searchHelp?.(root.querySelector('.query-help'));
    const syncClear=EbayVariants.attachClearInput?.(input,root.querySelector('.clear-query')) || (()=>{});
    const validateQuery=EbayVariants.attachQueryValidation?.(input,root.querySelector('#variant-query-error')) || (()=>true);
    function applyFilters() {
      if (!validateQuery()) return;
      updateFilter();
      EbayDock.save({query:input.value,appliedQuery:input.value});
    }
    EbayVariants.attachQueryFormatting?.(input);
    root.querySelector('.apply-filters').addEventListener('click',applyFilters);
    input.addEventListener('keydown',event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); applyFilters(); }
    });

    EbayDock.mount(host);
    render();
    EbayDock.ready.then(saved => {
      input.value = saved.query || "";
      syncClear();
      filters = EbayVariants.terms(saved.appliedQuery ?? input.value);
      render();
    });
    function applySavedSort(saved) {
      if (!saved || !['label','amount','postage','total','spool','spoolOrder'].includes(saved.key) || typeof saved.ascending !== 'boolean') return;
      sortKey = ['amount','postage'].includes(saved.key) ? 'total' : saved.key; ascending = saved.ascending; render();
    }
    EbayDock.onSortChange(saved => {
      sortTouched = true;
      applySavedSort(saved);
    });
    EbayDock.getSort().then(saved => {
      if (!sortTouched) applySavedSort(saved);
    });
    return (nextRows,forceRender=false) => {
      const changed=JSON.stringify(rows)!==JSON.stringify(nextRows);
      if(!changed&&!forceRender)return;
      if(changed)rows = nextRows;
      render();
    };
  }

  const readListing = () => EbayListingData();
  let updateRows, scheduled, savedSignature, cacheCandidate, cacheSaveTimer, cacheSaving=false;
  let updateCacheNotice=()=>{}, updatePriceNotice=()=>{};
  let openedVariantId=new URL(listingUrl).searchParams.get('var');
  const reportedPriceChanges=new Map();
  let priceWarning, closedPriceWarning='';
  const priceTones={down:{text:'#166534',border:'#15803d',background:'#f0fdf4'},up:{text:'#b91c1c',border:'#b4232c',background:'#fff1f0'},mixed:{text:'#111111',border:'#333333',background:'#f5f5f5'}};
  function priceDirection(changes) {
    let up=false,down=false,unknown=false;
    for(const change of changes) {
      if(change.before.currency!==change.after.currency) {unknown=true;continue;}
      for(const field of ['item','postage','individual','bulk']) {
        const before=change.before[field],after=change.after[field];
        if(!Number.isFinite(before)||!Number.isFinite(after)) continue;
        const difference=Math.round(after*100)-Math.round(before*100);
        if(difference>0) up=true;
        if(difference<0) down=true;
      }
    }
    return unknown||up&&down ? 'mixed' : up ? 'up' : down ? 'down' : 'mixed';
  }
  function money(value,currency) {
    if(!Number.isFinite(value)) return 'unknown';
    try{return EbayVariants.formatCurrency(value,currency);}catch{return `${value.toFixed(2)} ${currency || ''}`;}
  }
  function priceChangeText(change) {
    const parts=[];
    for(const [field,label] of [['item','Item price'],['postage','Postage'],['individual','Individual purchase'],['bulk','Bulk purchase']]) {
      const before=change.before[field], after=change.after[field];
      if(Number.isFinite(before)&&Number.isFinite(after)&&(Math.round(before*100)!==Math.round(after*100)||change.before.currency!==change.after.currency)) {
        parts.push(`${label}: ${money(before,change.before.currency)} → ${money(after,change.after.currency)}`);
      }
    }
    return parts.join('; ');
  }
  function updatePriceWarnings(rows) {
    if(!reportedPriceChanges.size) {updatePriceNotice('');priceWarning?.host.remove();priceWarning=undefined;return;}
    if(!openedVariantId && !rows.some(row=>row.singleItem)) {
      const controls=[...document.querySelectorAll('.x-sku button[aria-haspopup="listbox"]')];
      const selected=controls.length&&rows.find(row=>row.values?.length===controls.length && row.values.every((value,index)=>normalise(value)===normalise(controls[index].value)));
      if(selected?.id!=null) openedVariantId=String(selected.id);
    }
    const openedKey=rows.some(row=>row.singleItem) ? 'single' : openedVariantId ? 'variant:'+openedVariantId : null;
    const change=openedKey&&reportedPriceChanges.get(openedKey);
    const others=[...reportedPriceChanges.values()].filter(item=>item.id!==openedKey);
    updatePriceNotice(others.length ? `${others.length} ${openedKey ? 'other ' : ''}variant${others.length===1?'':'s'} with changed prices.` : '',priceDirection([...reportedPriceChanges.values()]));
    if(!change) return;
    const direction=priceDirection([change]),tone=priceTones[direction];
    const signature=JSON.stringify(change);
    if(signature===closedPriceWarning || priceWarning?.signature===signature) return;
    priceWarning?.host.remove();
    const host=document.createElement('div');host.id='ebay-finder-price-warning';
    host.style.cssText='all:initial!important;position:fixed!important;top:12px!important;left:56px!important;right:56px!important;z-index:2147483647!important;';
    const shadow=host.attachShadow({mode:'closed'});
    const style=document.createElement('style');style.textContent=`section{display:flex;align-items:start;gap:12px;max-width:920px;margin:auto;padding:14px 16px;border:2px solid ${tone.border};border-radius:10px;background:${tone.background};color:${tone.text};box-shadow:0 4px 18px #0003;font:14px/1.5 system-ui}strong{display:block}button{flex:none;margin-left:auto;padding:5px 10px;border:1px solid ${tone.border};border-radius:5px;background:white;color:${tone.text};font:13px system-ui;cursor:pointer}`;
    const section=document.createElement('section');section.setAttribute('role','alert');
    const text=document.createElement('div'), heading=document.createElement('strong'), detail=document.createElement('span');
    heading.textContent=direction==='down' ? 'Price decreased since the saved scan' : direction==='up' ? 'Price increased since the saved scan' : 'Prices changed since the saved scan';
    detail.textContent=`${change.label}: ${priceChangeText(change)}. Review the current listing before purchasing.`;
    text.append(heading,detail);
    const close=document.createElement('button');close.type='button';close.textContent='Close';close.setAttribute('aria-label','Dismiss price change warning');
    close.addEventListener('click',()=>{closedPriceWarning=signature;host.remove();priceWarning=undefined;});
    section.append(text,close);shadow.append(style,section);document.documentElement.append(host);
    priceWarning={host,signature};
  }
  function queueCacheSave(rows) {
    if(listingMissing || cacheSuppressed || (!filamentRelevant && !manuallyOpened) || !rows.length) return;
    const signature=JSON.stringify(rows);
    if(signature===savedSignature) return;
    if(cacheCandidate?.signature!==signature) {
      cacheCandidate={signature,rows,attempts:0};
      clearTimeout(cacheSaveTimer);
      updateCacheNotice('Updating saved listing data…');
      // Let eBay finish populating its embedded variant data before replacing
      // the full saved listing. Later data changes get their own save.
      cacheSaveTimer=setTimeout(saveCacheCandidate,1500);
    }
  }
  async function saveCacheCandidate() {
    if(listingMissing || cacheSuppressed || cacheSaving || !cacheCandidate || cacheCandidate.signature===savedSignature) return;
    if(document.readyState!=='complete') {cacheSaveTimer=setTimeout(saveCacheCandidate,500);return;}
    cacheSaving=true;
    const candidate=cacheCandidate;
    candidate.attempts++;
    let saved=false;
    try {
      const response=await EbayRuntime.sendMessage({type:'finder-cache-refresh',filamentVerified:filamentRelevant,manuallyIncluded:manuallyOpened,rows:candidate.rows,baseline:comparisonBaseline,pageOpenedAt});
      // Always compare with the cache captured when this document opened, not
      // with an intermediate write caused by eBay's own page hydration.
      reportedPriceChanges.clear();
      for(const change of response?.priceChanges || []) if(priceChangeText(change)) reportedPriceChanges.set(change.id,change);
      updatePriceWarnings(candidate.rows);
      if(response?.saved!==true || !Number.isFinite(response.fetchedAt)) throw new Error(response?.error || 'The extension did not confirm the cache update. Reload this listing if the extension was updated.');
      savedSignature=candidate.signature;
      saved=true;
      updateCacheNotice(response.superseded ? `Cache already updated by a newer listing tab: ${new Date(response.fetchedAt).toLocaleString()}` : `Saved to cache: ${new Date(response.fetchedAt).toLocaleString()}`);
    } catch(error) {
      updateCacheNotice(`Could not update saved listing data: ${error.message}`,true);
    } finally {
      cacheSaving=false;
      if(!cacheSuppressed && (cacheCandidate!==candidate || (!saved && candidate.attempts<3))) {
        clearTimeout(cacheSaveTimer);
        cacheSaveTimer=setTimeout(saveCacheCandidate,1000);
      }
    }
  }
  function refresh(forceHighlight=false){
    if(listingMissing) return;
    if(EbayVariants.isMissingListing(document)) {
      clearTimeout(cacheSaveTimer);cacheCandidate=undefined;
      removeMissingListing().catch(error=>{listingMissing=false;updateCacheNotice(error.message,true);});
      return;
    }
    if(!filamentRelevant && EbayVariants.listingFilamentInfo(document).relevant) {filamentRelevant=true;EbayDock.setAutoCollapsed(false);}
    const rows=readListing();
    if(updateRows) updateRows(rows,forceHighlight);
    else if(rows.length) updateRows=mount(rows);
    updatePriceWarnings(rows);
    queueCacheSave(rows);
  }
  function onVariantInteraction(event) {
    const path=event.composedPath?.()||[event.target];
    const selectedOption=path.some(node=>node?.matches?.('[role="option"][data-sku-value-name]'));
    if(!event.target?.closest?.('.x-sku')&&!selectedOption)return;
    initialHighlightPending=true;
    clearTimeout(variantRefreshTimer);variantRefreshTimer=setTimeout(()=>refresh(true),60);
  }
  document.addEventListener('click',onVariantInteraction,true);
  document.addEventListener('change',onVariantInteraction,true);
  window.addEventListener('popstate',()=>{initialHighlightPending=true;refresh(true);});
  window.addEventListener('load',()=>{if(initialHighlightPending)refresh(true);},{once:true});
  EbayDock.onToggle?.(collapsed=>{
    if(collapsed || cacheSuppressed) return;
    manuallyOpened=true;
    queueCacheSave(readListing());
  });
  refresh();
  const observer=new MutationObserver(records=>{
    if(records.every(record=>record.target.closest?.('#ebay-finder-dock')))return;
    // eBay updates the selected variation in place; the generic page observer
    // used to refresh row data without forcing the highlight to be recomputed.
    const isVariantNode=node=>node?.closest?.('.x-sku')||
      node?.matches?.('.x-sku, [role="option"][data-sku-value-name]')||
      node?.querySelector?.('[role="option"][data-sku-value-name]');
    const selectionChanged=records.some(record=>
      isVariantNode(record.target)||[...Array.from(record.addedNodes||[]),...Array.from(record.removedNodes||[])].some(isVariantNode));
    if(selectionChanged) {
      initialHighlightPending=true;
      clearTimeout(variantRefreshTimer);
      variantRefreshTimer=setTimeout(()=>refresh(true),0);
      return;
    }
    clearTimeout(scheduled);scheduled=setTimeout(refresh,500);
  });
  observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['value','aria-selected','data-ebay-finder-variant-url']});
  // Hydration may change script text without an observable child-list update.
  // Re-read briefly after load; unchanged data is never written repeatedly.
  let hydrationReads=0;
  const hydrationTimer=setInterval(()=>{
    refresh();
    if(++hydrationReads>=15) clearInterval(hydrationTimer);
  },1000);
  // pushState/replaceState do not emit popstate, so watch the selected
  // variation ID in the address bar while the listing remains open.
  const onVariantUrlChange=()=>{
    const next=variantUrlKey(readVariantUrl());
    if(next===lastVariantUrlKey) return;
    lastVariantUrlKey=next;
    initialHighlightPending=true;
    refresh(true);
  };
  window.addEventListener('ebay-finder-variant-url-change',onVariantUrlChange);
  const variantUrlTimer=setInterval(onVariantUrlChange,200);
  window.addEventListener('pagehide',()=>clearInterval(hydrationTimer),{once:true});
  window.addEventListener('pagehide',()=>clearInterval(variantUrlTimer),{once:true});
  EbayRuntime.onDispose(()=>{listingMissing=true;clearInterval(hydrationTimer);clearInterval(variantUrlTimer);clearTimeout(scheduled);clearTimeout(cacheSaveTimer);clearTimeout(variantRefreshTimer);document.removeEventListener('click',onVariantInteraction,true);document.removeEventListener('change',onVariantInteraction,true);window.removeEventListener('ebay-finder-variant-url-change',onVariantUrlChange);observer.disconnect();});
})();
