globalThis.EbayShare = (() => {
  'use strict';
  let active;
  const clean = value => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

  function dealUrl(row, fallback) {
    try {
      const source = new URL(row.url || fallback);
      if (source.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)*ebay\.(?:co\.uk|com)$/i.test(source.hostname)) return null;
      const item = source.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
      if (!item) return null;
      const url = new URL(`/itm/${item}`, source.origin);
      const variant = row.singleItem ? null : row.id || source.searchParams.get('var');
      if (variant && /^\d+$/.test(String(variant))) url.searchParams.set('var', variant);
      return url.href;
    } catch { return null; }
  }

  const attribution='🔍 Found with eBay Filament Finder – a free Chrome extension.';
  const disclaimer='Prices, availability and offer eligibility may change.';
  const finite=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
  const fields=['brand','filamentType','colour','spoolWeight','packSize'];
  function attributes(row, extracted={}) {
    const dedicated=row.productAttributes||row.attributes||{};
    const text=value=>typeof value==='string'&&value.trim()&&value.length<=100 ? clean(value) : null;
    const result={
      brand:text(row.brand?.name||row.brand||dedicated.brand?.name||dedicated.brand),
      filamentType:text(row.filamentType||row.material||dedicated.filamentType||dedicated.material),
      colour:text(row.colour||row.color||dedicated.colour||dedicated.color),
      spoolWeight:text(row.spoolWeight||dedicated.spoolWeight),
      packSize:row.packSize??dedicated.packSize
    };
    for(const key of fields)if(result[key]==null)result[key]=extracted?.[key];
    for(const key of fields)if(key!=='packSize')result[key]=text(result[key]);
    if(!Number.isSafeInteger(result.packSize)||result.packSize<1||result.packSize>1000)result.packSize=null;
    if(result.spoolWeight&&(!/^\d+(?:[.,]\d+)?\s*(?:kg|g|grams?|kilograms?|oz|lbs?)$/i.test(result.spoolWeight)||!(parseFloat(result.spoolWeight.replace(',','.'))>0)))result.spoolWeight=null;
    return result;
  }
  function completeText(text,url) {
    const body=text.split('\n').filter(line=>line.trim()!==attribution).join('\n').trim();
    return [body,...(body.includes(url)?[]:[`🔗 ${url}`]),attribution].filter(Boolean).join('\n\n');
  }
  function prepare(row, format, fallback, extracted={}, preferences={}) {
    const url=dealUrl(row,fallback);
    if(!url||row.hiddenPreview)return null;
    const locale=preferences.locale||globalThis.navigator?.languages||globalThis.navigator?.language||undefined;
    const currency=new URL(url).hostname.endsWith('ebay.com')?'USD':'GBP';
    const money=value=>new Intl.NumberFormat(locale,{style:'currency',currency}).format(value);
    const number=value=>new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(value);
    const info=attributes(row,extracted),identified=!!(info.brand&&info.filamentType);
    const heading=identified?[info.brand,info.filamentType].join(' '):clean(row.title||row.label||'Filament');
    let title=`🔥 Filament Deal – ${heading}`;
    const sections=[title],product=[];
    if(!identified&&!row.singleItem&&row.label)product.push(`🧵 Selected variant: ${clean(row.label)}`);
    if(info.colour)product.push(`🎨 Colour: ${info.colour}`);
    if(info.spoolWeight)product.push(`📦 Spool size: ${info.spoolWeight}`);
    if(info.packSize>1)product.push(`📦 Pack size: ${number(info.packSize)} spools`);
    if(product.length)sections.push(product.join('\n'));
    const single=EbayVariants.totalEstimate(row),bulk=EbayVariants.spoolEstimate(row);
    const supportedCurrency=row.currency===currency;
    const singleAmount=finite(single.amount)?single.amount:row.amount;
    const hasSingle=supportedCurrency&&finite(singleAmount);
    const hasBulk=supportedCurrency&&!row.isAuction&&bulk.offer?.spools>1&&finite(bulk.amount)&&finite(bulk.orderTotal);
    const noun=info.packSize>1?'pack':info.packSize===1?'spool':'item';
    const sortKey=preferences.sortKey||'total';
    const average=preferences.average;
    const prices=[];
    if(hasSingle)prices.push(`${currency==='GBP'?'💷':'💵'} Estimated ${money(singleAmount)} ${row.isAuction?'current bid':`for one ${noun}`}`);
    if(hasBulk)prices.push(`🔥 Estimated ${money(bulk.amount)} per ${noun} when buying ${number(bulk.offer.spools)} (${money(bulk.orderTotal)} total)`);
    const mixed=average?.currency===currency&&finite(average.amount)
      ? `Mixed bulk average: estimated ${money(average.amount)} per item across ${number(average.count)} matching variants${average.offer?` (buy ${number(average.offer.quantity)} items${average.offer.identical?' of the same variant':''})`:' (average of matching variant prices)'}.`
      : '';
    if(preferences.sortKey) {
      if(hasSingle)prices[0]=`Estimated ${money(singleAmount)}${row.isAuction?' current bid':' · individual purchase'}`;
      if(hasBulk)prices[prices.length-1]=`Bulk price: estimated ${money(bulk.amount)} per ${noun} (buy ${number(bulk.offer.spools)}, ${money(bulk.orderTotal)} total)`;
      if(mixed)prices.push(mixed);
      const selected=sortKey==='average'?mixed:sortKey==='spool'?(hasBulk&&prices[hasSingle?1:0]):(hasSingle&&prices[0]);
      if(selected)prices.splice(0,prices.length,selected,...prices.filter(price=>price!==selected));
    }
    const selectedCode=sortKey==='average'&&mixed
      ? (average.offer ? average.offer.code||average.offer.coupon?.code : average.coupons?.some(coupon=>coupon.code))
      : sortKey==='spool'&&hasBulk ? bulk.offer.code||bulk.coupon?.code : hasSingle&&single.coupon?.code;
    if(selectedCode) {
      const headlineAmount=sortKey==='average'&&mixed?average.amount:sortKey==='spool'&&hasBulk?bulk.amount:singleAmount;
      title+=` · ${money(headlineAmount)} with code!`;
      sections[0]=title;
    }
    if(prices.length)sections.push(prices.join('\n'));
    const promotions=[],codes=new Map(),limits=new Set();
    const couponText=coupon=>finite(coupon.percent)?`${number(coupon.percent)}% off`: `${money(coupon.amount)} off`;
    function couponDetails(coupon,scope) {
      if(coupon.code)codes.set(clean(coupon.code),scope);
      if(finite(coupon.maxSaving)&&coupon.capCurrency===currency)limits.add(`Coupon limit: up to ${money(coupon.maxSaving)} off per order.`);
    }
    if(hasBulk) {
      const offer=bulk.offer;
      let description=clean(offer.description);
      const paid=offer.factor*offer.spools;
      if(!offer.unitPrice&&Number.isInteger(paid)&&paid>0&&paid<offer.spools)description=`Buy ${number(offer.spools)}, pay for ${number(paid)}`;
      if(finite(offer.unitPrice))description=`Multi-buy price for ${number(offer.spools)} identical items`;
      if(offer.code)codes.set(clean(offer.code),'Bulk offer');
      if(finite(offer.maxSaving)&&offer.currency===currency)limits.add(`Bulk offer limit: up to ${money(offer.maxSaving)} off per order.`);
      if(bulk.coupon) {description+=` + ${couponText(bulk.coupon)} coupon`;couponDetails(bulk.coupon,'Discount');}
      promotions.push(`Offer: ${description}.`);
      if(offer.identical)promotions.push('The same variant is required for every item.');
    }
    if(hasSingle&&single.coupon) {
      const alreadyIncluded=hasBulk&&JSON.stringify(single.coupon)===JSON.stringify(bulk.coupon);
      couponDetails(single.coupon,hasBulk&&!alreadyIncluded?'Single-item coupon':'Discount');
      if(!alreadyIncluded)promotions.push(`${hasBulk?'Single-item coupon':'Coupon'}: ${couponText(single.coupon)}.`);
    }
    const promotionSection=[];
    for(const [code,scope] of codes)promotionSection.push(`🏷️ ${scope==='Discount'?'Use discount code':scope+' code'}: ${code}`);
    promotionSection.push(...promotions,...limits);
    if(promotions.length)promotionSection.push('Estimates assume offer eligibility; check the terms on eBay.');
    if(mixed) {
      if(average.offer?.code&&!codes.has(clean(average.offer.code)))promotionSection.push(`🏷️ Mixed bulk offer code: ${clean(average.offer.code)}`);
      for(const coupon of [...(average.coupons||[]),average.offer?.coupon]) {
        if(coupon?.code&&!codes.has(clean(coupon.code))&&!promotionSection.some(line=>line.endsWith(`: ${clean(coupon.code)}`))) {
          promotionSection.push(`🏷️ Mixed average discount code: ${clean(coupon.code)}`);
        }
      }
    }
    const usesCode=promotionSection.some(line=>line.startsWith('🏷️'));
    const reminder='Remember to use the code at checkout!';
    if(usesCode)promotionSection.push(`❗ ${reminder}`);
    if(promotionSection.length)sections.push(promotionSection.join('\n'));
    const notices=[];
    if((hasSingle&&(single.shippingUnknown||!finite(row.total)&&!finite(row.postage)))||(hasBulk&&bulk.shippingUnknown))notices.push('🚚 Delivery cost is unknown; estimates exclude unknown charges.');
    if(row.outOfStock)notices.push('Currently marked out of stock.');
    else if(!row.inStock)notices.push('Check availability on eBay.');
    if(notices.length)sections.push(notices.join('\n'));
    sections.push(`🔗 ${url}`);
    const footer=[];
    if(Number.isFinite(row.fetchedAt)&&!Number.isNaN(new Date(row.fetchedAt).getTime())) {
      const checked=new Intl.DateTimeFormat(locale,{year:'numeric',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short',...(preferences.timeZone?{timeZone:preferences.timeZone}:{})}).format(new Date(row.fetchedAt));
      footer.push(`Prices checked: ${checked}.`);
    }
    footer.push(disclaimer);sections.push(footer.join('\n'));
    return {url,title,text:completeText(sections.join('\n\n'),url),attributes:info,prices,reminder:usesCode?reminder:null};
  }

  function destinations(deal, text) {
    const message = text.trim();
    const full = completeText(message,deal.url);
    const make = (base, params) => {
      const url = new URL(base);
      for (const [key,value] of Object.entries(params)) url.searchParams.set(key,value);
      return url.href;
    };
    return [
      {name:'Facebook', copyFirst:true, url:make('https://www.facebook.com/sharer/sharer.php',{u:deal.url}), note:'Copies your full message and link, then opens Facebook. Paste the message into the post before publishing.'},
      {name:'Reddit', copyFirst:true, url:make('https://www.reddit.com/submit',{title:(message.split('\n').find(line=>line.trim()) || deal.title).slice(0,300),text:full,selftext:'true',type:'TEXT'}), note:'Copies your full message and link, then opens a text post with the message supplied. If Reddit leaves the body blank, paste it. Choose a community and review before posting.'},
      {name:'Snapchat', copyFirst:true, url:make('https://www.snapchat.com/share',{link:deal.url}), note:'Copies your full message and link, then opens Snapchat’s link-sharing flow. Paste the message before sending.'},
      {name:'WhatsApp', url:make('https://wa.me/',{text:full}), note:'Choose a chat, then review and send the prepared message.'},
      {name:'Telegram', url:make('https://t.me/share/url',{url:deal.url,text:full.split('\n').filter(line=>line.trim()!==`🔗 ${deal.url}`&&line.trim()!==deal.url).join('\n').replace(/\n{3,}/g,'\n\n').trim()}), note:'Choose a chat or channel, then review and send the prepared message.'},
      {name:'Instagram', copyFirst:true, url:'https://www.instagram.com/', note:'Copies your full message and link, then opens Instagram. Paste it into your own post or message; Instagram cannot prefill it from this desktop share panel. No image is uploaded.'}
    ];
  }

  const css = `
    @media (prefers-reduced-motion: no-preference) {
      .finder-share-retrieving { animation: finder-share-pulse 1.6s ease-in-out infinite; }
      @keyframes finder-share-pulse { 50% { opacity: .7; } }
    }

    .finder-share-pricing > *{display:block;white-space:pre-line}
    .finder-share-pricing > strong:first-child{font-size:16px}
    .finder-share-pricing > strong:last-child{color:#a12614}
    .finder-share-popover{position:fixed;inset:auto;margin:0;box-sizing:border-box;width:390px;max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain;padding:16px;border:1px solid #aab7c7;border-radius:12px;background:#fff;color:#18212f;box-shadow:0 8px 32px #17365d44;font:13px/1.5 system-ui;white-space:normal;overflow-wrap:anywhere;text-align:left}
    .finder-share-popover *{box-sizing:border-box}.finder-share-popover [hidden]{display:none!important}.finder-share-popover h2{margin:0;font-size:18px;color:#17365d}.finder-share-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.finder-share-popover p{margin:8px 0}.finder-share-popover label{display:block;margin:12px 0 5px;font-weight:650}.finder-share-popover textarea{display:block;width:100%;min-height:150px;resize:vertical;padding:9px;border:1px solid #aab7c7;border-radius:6px;background:#fff;color:#18212f;font:13px/1.5 system-ui}.finder-share-url{display:block;padding:8px;border:1px solid #d7e1ed;border-radius:6px;background:#f4f7fb;color:#17365d;font:12px system-ui;user-select:all}.finder-share-actions,.finder-share-destinations{display:flex;flex-wrap:wrap;gap:7px;margin-top:12px}.finder-share-popover button,.finder-share-destinations a{display:inline-block;min-height:32px;padding:6px 10px;border:1px solid #aab7c7;border-radius:6px;background:#f4f7fb;color:#17365d;font:600 12px/1.5 system-ui;text-decoration:none;cursor:pointer}.finder-share-destinations a:hover,.finder-share-popover button:hover{background:#e6eff9}.finder-share-popover button:disabled{opacity:.55;cursor:wait}.finder-share-status a{color:#205ba0;text-decoration:underline}.finder-share-popover :focus-visible{outline:3px solid #2563eb;outline-offset:2px}.finder-share-note,.finder-share-status{font-size:12px;color:#52667b}.finder-share-status:empty{display:none}
  `;

  function open(button, deal, row, format, fallback, pricing) {
    if (active?.button === button) { close(); return; }
    close();
    const root = button.getRootNode();
    const popup = document.createElement('div');
    popup.className = 'finder-share-popover';
    popup.setAttribute('popover','manual');
    popup.setAttribute('role','dialog');
    popup.setAttribute('aria-label','Share this deal');
    popup.setAttribute('aria-modal','false');
    const style = document.createElement('style');style.textContent = css;
    const heading = document.createElement('div');heading.className='finder-share-heading';
    const title = document.createElement('h2');title.textContent='Share this deal';
    const exit = document.createElement('button');exit.type='button';exit.textContent='Close';
    heading.append(title,exit);
    const intro = document.createElement('p');intro.className='finder-share-note';intro.textContent='Edit your message, then choose where to share. You review and post or send on that platform.';
    const pricePreview=document.createElement('div');
    const primary=document.createElement('strong');
    const secondary=document.createElement('small');
    const checkout=document.createElement('strong');
    pricePreview.className='finder-share-pricing';
    pricePreview.append(primary,secondary,checkout);
    function updatePricing() {
      primary.textContent=deal.prices[0]||'';
      secondary.textContent=deal.prices.slice(1).join('\n');
      checkout.textContent=deal.reminder||'';
    }
    updatePricing();
    const label = document.createElement('label');label.textContent='Your message';
    const draft = document.createElement('textarea');draft.value=deal.text;draft.maxLength=4000;draft.setAttribute('aria-label','Your message');
    label.append(draft);
    const url = document.createElement('span');url.className='finder-share-url';url.textContent=deal.url;url.setAttribute('aria-label','Listing and variant link');
    const actions = document.createElement('div');actions.className='finder-share-actions';
    const status = document.createElement('p');status.className='finder-share-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const socials = document.createElement('div');socials.className='finder-share-destinations';
    const note = document.createElement('p');note.className='finder-share-note';note.textContent='WhatsApp and Telegram include your message directly. The other buttons copy your full message and link before opening the platform, ready to paste. Reddit also receives the text for its composer.';
    let closed = false,edited=false,shared=false;
    const aiNote=document.createElement('p');aiNote.className='finder-share-note';aiNote.setAttribute('role','status');aiNote.setAttribute('aria-live','polite');
    const enableAI=document.createElement('button');enableAI.type='button';enableAI.textContent='Set up local product details';enableAI.hidden=true;
    const applyAI=document.createElement('button');applyAI.type='button';applyAI.textContent='Replace with extracted details';applyAI.hidden=true;
    enableAI.addEventListener('click',()=>{
      enableAI.disabled=true;
      EbayRuntime.sendMessage({type:'finder-share-ai-setup'}).then(response=>{
        if(closed)return;
        aiNote.textContent=response?.opened?'Local model setup opened in a new tab. You can keep sharing this post.':'Could not open local model setup. This post is still ready to share.';
      }).catch(()=>{if(!closed)aiNote.textContent='Local model setup is unavailable. This post is still ready to share.';}).finally(()=>{enableAI.disabled=false;});
    });
    async function copy(value) {
      try {
        await navigator.clipboard.writeText(value);
        if (!closed) status.textContent='Copied. Paste it into your chosen app.';
        return true;
      } catch {
        if (closed) return false;
        draft.focus();draft.select();
        status.textContent='Could not access the clipboard. Select and copy the message or link manually.';
        return false;
      }
    }
    for (const [name,value] of [['Copy message + link',()=>completeText(draft.value,deal.url)],['Copy link',()=>deal.url]]) {
      const control = document.createElement('button');control.type='button';control.textContent=name;
      control.addEventListener('click',()=>{shared=true;copy(value());});actions.append(control);
    }
    function update() {
      socials.replaceChildren();
      for (const destination of destinations(deal,draft.value)) {
        if (destination.copyFirst) {
          const control=document.createElement('button');control.type='button';control.textContent=`${destination.name} · copy + open`;control.title=destination.note;
          control.addEventListener('click',async()=>{
            shared=true;control.disabled=true;
            const copied=await copy(completeText(draft.value,deal.url));
            control.disabled=false;
            if(closed) return;
            note.textContent=destination.note;
            // Clipboard permission may take longer than Chrome's popup gesture
            // window. Keep a normal link available instead of losing the draft.
            if(copied && navigator.userActivation?.isActive !== false) window.open(destination.url,'_blank','noopener,noreferrer');
            status.textContent=copied ? `Message and link copied. Paste them on ${destination.name}. If no tab opened, ` : 'Clipboard unavailable. Copy the message and link manually, then ';
            const retry=document.createElement('a');retry.textContent=`Open ${destination.name}`;retry.href=destination.url;retry.target='_blank';retry.rel='noopener noreferrer';
            status.append(retry);
          });
          socials.append(control);
        } else {
          const link = document.createElement('a');link.textContent=destination.name;link.href=destination.url;
          link.target='_blank';link.rel='noopener noreferrer';link.title=destination.note;
          link.addEventListener('click',()=>{shared=true;note.textContent=destination.note;});
          socials.append(link);
        }
      }
    }
    draft.addEventListener('input',()=>{edited=true;update();});update();
    popup.append(style,heading,intro,pricePreview,label,url,actions,socials,note,status,aiNote,enableAI,applyAI);
    root.append(popup);popup.showPopover();button.setAttribute('aria-expanded','true');
    function position() {
      const rect=button.getBoundingClientRect(),bounds=popup.getBoundingClientRect();
      popup.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-bounds.width-8))}px`;
      popup.style.top=`${Math.max(8,Math.min(rect.bottom+6,innerHeight-bounds.height-8))}px`;
    }
    function dismiss(restoreFocus=false) {
      if (closed) return;
      closed=true;popup.remove();button.setAttribute('aria-expanded','false');observer.disconnect();
      window.removeEventListener('pointerdown',outside,true);root.removeEventListener('keydown',escape,true);
      window.removeEventListener('resize',position);window.removeEventListener('scroll',scroll,true);
      if (active?.popup===popup) active=undefined;
      if (restoreFocus && button.isConnected) button.focus();
    }
    function outside(event) {const path=event.composedPath();if(!path.includes(popup)&&!path.includes(button))dismiss();}
    function escape(event) {if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();dismiss(true);}}
    function scroll(event) {if(!event.composedPath().includes(popup))dismiss();}
    const observer = new MutationObserver(()=>{if(!button.isConnected)dismiss();});observer.observe(root,{childList:true,subtree:true});
    exit.addEventListener('click',()=>dismiss(true));window.addEventListener('pointerdown',outside,true);root.addEventListener('keydown',escape,true);
    window.addEventListener('resize',position);window.addEventListener('scroll',scroll,true);
    active={button,popup,dismiss};position();exit.focus();
    if(typeof globalThis.EbayRuntime?.sendMessage==='function') {
      aiNote.textContent='Retrieving additional information…';
      aiNote.className='finder-share-note finder-share-retrieving';
      const needed=fields.some(key=>deal.attributes[key]==null);
      EbayRuntime.sendMessage({type:'finder-share-attributes',title:clean(row.title).slice(0,2000),variant:clean(row.label).slice(0,3000),needed}).then(response=>{
        if(closed)return;
        aiNote.className='finder-share-note';
        if(response?.state==='downloadable') {
          aiNote.textContent='Optional local product extraction needs a Chrome model download. Your post is ready using the listing and selected variant.';
          enableAI.hidden=false;
        } else if(response?.state==='downloading') {
          aiNote.textContent='Chrome is downloading the local model. This post is ready; future posts can use extracted details once it is available.';
        } else if(response?.state==='available'&&response.attributes&&Object.keys(response.attributes).length) {
          const improved=prepare(row,format,fallback,response.attributes,pricing);
          aiNote.textContent='Product details extracted on this device. Review them before sharing.';
          const apply=()=>{deal=improved;draft.value=improved.text;updatePricing();update();applyAI.hidden=true;position();};
          if(!edited&&!shared)apply();
          else {applyAI.hidden=false;applyAI.addEventListener('click',apply);}
        } else {
          const reasons={
            busy:'Another local extraction is running. This post is ready using the listing and selected variant.',
            unavailable:'Chrome’s local model is unavailable in this browser. This post is ready using the listing and selected variant.',
            failed:`Local extraction failed (${response?.errorName||'model error'}). This post is ready using the listing and selected variant.`,
            available:'The local model could not reliably identify additional attributes. This post is ready using the listing and selected variant.'
          };
          aiNote.textContent=needed?(reasons[response?.state]||'Local extraction could not be reached. This post is ready using the listing and selected variant.'):'Using product details supplied with the listing.';
        }
        position();
      }).catch(()=>{if(!closed){aiNote.className='finder-share-note';aiNote.textContent='Using the listing and selected variant. Sharing works without local AI.';position();}});
    }
  }
  function close() {active?.dismiss();}
  function button(row, format, fallback, getPricing) {
    // Build the draft only on click, not for every rendered variant.
    if (!dealUrl(row,fallback) || row.hiddenPreview) return null;
    const control=document.createElement('button');control.type='button';control.className='finder-share-button';control.textContent='Share deal';
    control.setAttribute('aria-label',`Share deal: ${clean(row.label || row.title || 'listing')}`);
    control.setAttribute('aria-haspopup','dialog');control.setAttribute('aria-expanded','false');
    control.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const pricing=getPricing?.()||{};const deal=prepare(row,format,fallback,{},pricing);if(deal)open(control,deal,row,format,fallback,pricing);});
    return control;
  }
  globalThis.EbayRuntime?.onDispose?.(close);
  return {button,close,prepare,destinations,attributes,completeText};
})();
