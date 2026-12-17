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

  function prepare(row, format, fallback) {
    const url = dealUrl(row, fallback);
    if (!url || row.hiddenPreview) return null;
    const title = clean(row.title || 'eBay filament deal');
    const lines = [title];
    if (!row.singleItem && row.label) lines.push(`Variant: ${clean(row.label)}`);
    const price = EbayVariants.displayTotal(row, format);
    lines.push(`${row.isAuction ? 'Current bid estimate' : 'Individual purchase estimate'}: ${price}`);
    const bulk = EbayVariants.spoolEstimate(row);
    if (bulk.recognised && bulk.offer) {
      lines.push(`Bulk estimate: ${EbayVariants.displaySpool(row, format)} per listed item`);
      lines.push(clean(EbayVariants.spoolLabel(row)));
    }
    const coupon = EbayVariants.totalEstimate(row).coupon;
    if (coupon) lines.push(`Coupon: ${EbayVariants.couponLabel(coupon)}${coupon.code ? ` · Code: ${clean(coupon.code)}` : ''} · Check eligibility and terms.`);
    if (!Number.isFinite(row.postage)) lines.push('Postage unknown; not included where unavailable.');
    if (row.outOfStock) lines.push('Out of stock when checked.');
    else if (!row.inStock) lines.push('Availability unknown.');
    if (Number.isFinite(row.fetchedAt) && !Number.isNaN(new Date(row.fetchedAt).getTime())) lines.push(`Data checked: ${new Date(row.fetchedAt).toISOString()}`);
    lines.push('Prices and stock may change. Check pack size, quantity, delivery and any offer conditions on eBay.');
    lines.push('Found using eBay Filament Finder - a free Chrome extension.');
    return {url, title, text: lines.filter(Boolean).join('\n')};
  }

  function destinations(deal, text) {
    const message = text.trim();
    const full = [message, deal.url].filter(Boolean).join('\n\n');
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
      {name:'Telegram', url:make('https://t.me/share/url',{url:deal.url,text:message}), note:'Choose a chat or channel, then review and send the prepared message.'},
      {name:'Instagram', copyFirst:true, url:'https://www.instagram.com/', note:'Copies your full message and link, then opens Instagram. Paste it into your own post or message; Instagram cannot prefill it from this desktop share panel. No image is uploaded.'}
    ];
  }

  const css = `
    .finder-share-popover{position:fixed;inset:auto;margin:0;box-sizing:border-box;width:390px;max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain;padding:16px;border:1px solid #aab7c7;border-radius:12px;background:#fff;color:#18212f;box-shadow:0 8px 32px #17365d44;font:13px/1.5 system-ui;white-space:normal;overflow-wrap:anywhere;text-align:left}
    .finder-share-popover *{box-sizing:border-box}.finder-share-popover h2{margin:0;font-size:18px;color:#17365d}.finder-share-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.finder-share-popover p{margin:8px 0}.finder-share-popover label{display:block;margin:12px 0 5px;font-weight:650}.finder-share-popover textarea{display:block;width:100%;min-height:150px;resize:vertical;padding:9px;border:1px solid #aab7c7;border-radius:6px;background:#fff;color:#18212f;font:13px/1.5 system-ui}.finder-share-url{display:block;padding:8px;border:1px solid #d7e1ed;border-radius:6px;background:#f4f7fb;color:#17365d;font:12px system-ui;user-select:all}.finder-share-actions,.finder-share-destinations{display:flex;flex-wrap:wrap;gap:7px;margin-top:12px}.finder-share-popover button,.finder-share-destinations a{display:inline-block;min-height:32px;padding:6px 10px;border:1px solid #aab7c7;border-radius:6px;background:#f4f7fb;color:#17365d;font:600 12px/1.5 system-ui;text-decoration:none;cursor:pointer}.finder-share-destinations a:hover,.finder-share-popover button:hover{background:#e6eff9}.finder-share-popover button:disabled{opacity:.55;cursor:wait}.finder-share-status a{color:#205ba0;text-decoration:underline}.finder-share-popover :focus-visible{outline:3px solid #2563eb;outline-offset:2px}.finder-share-note,.finder-share-status{font-size:12px;color:#52667b}.finder-share-status:empty{display:none}
  `;

  function open(button, deal) {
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
    const label = document.createElement('label');label.textContent='Your message';
    const draft = document.createElement('textarea');draft.value=deal.text;draft.maxLength=4000;draft.setAttribute('aria-label','Your message');
    label.append(draft);
    const url = document.createElement('span');url.className='finder-share-url';url.textContent=deal.url;url.setAttribute('aria-label','Listing and variant link');
    const actions = document.createElement('div');actions.className='finder-share-actions';
    const status = document.createElement('p');status.className='finder-share-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const socials = document.createElement('div');socials.className='finder-share-destinations';
    const note = document.createElement('p');note.className='finder-share-note';note.textContent='WhatsApp and Telegram include your message directly. The other buttons copy your full message and link before opening the platform, ready to paste. Reddit also receives the text for its composer.';
    let closed = false;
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
    for (const [name,value] of [['Copy message + link',()=>[draft.value.trim(),deal.url].filter(Boolean).join('\n\n')],['Copy link',()=>deal.url]]) {
      const control = document.createElement('button');control.type='button';control.textContent=name;
      control.addEventListener('click',()=>copy(value()));actions.append(control);
    }
    function update() {
      socials.replaceChildren();
      for (const destination of destinations(deal,draft.value)) {
        if (destination.copyFirst) {
          const control=document.createElement('button');control.type='button';control.textContent=`${destination.name} · copy + open`;control.title=destination.note;
          control.addEventListener('click',async()=>{
            control.disabled=true;
            const copied=await copy([draft.value.trim(),deal.url].filter(Boolean).join('\n\n'));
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
          link.addEventListener('click',()=>{note.textContent=destination.note;});
          socials.append(link);
        }
      }
    }
    draft.addEventListener('input',update);update();
    popup.append(style,heading,intro,label,url,actions,socials,note,status);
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
  }
  function close() {active?.dismiss();}
  function button(row, format, fallback) {
    // Build the draft only on click, not for every rendered variant.
    if (!dealUrl(row,fallback) || row.hiddenPreview) return null;
    const control=document.createElement('button');control.type='button';control.className='finder-share-button';control.textContent='Share deal';
    control.setAttribute('aria-label',`Share deal: ${clean(row.label || row.title || 'listing')}`);
    control.setAttribute('aria-haspopup','dialog');control.setAttribute('aria-expanded','false');
    control.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const deal=prepare(row,format,fallback);if(deal)open(control,deal);});
    return control;
  }
  globalThis.EbayRuntime?.onDispose?.(close);
  return {button,close,prepare,destinations};
})();
