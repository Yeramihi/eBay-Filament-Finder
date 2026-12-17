globalThis.EbayVariants = (() => {
"use strict";
  // Extract a JSON object without executing the surrounding JavaScript.
  function extractObject(text, key) {
    const pattern = new RegExp(`"${key}"\\s*:\\s*\\{`, "g");
    let match;

    while ((match = pattern.exec(text))) {
      const start = pattern.lastIndex - 1;
      let depth = 0;
      let inString = false;
      let escaped = false;

      for (let i = start; i < text.length; i++) {
        const char = text[i];

        if (inString) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === '"') inString = false;
          continue;
        }

        if (char === '"') inString = true;
        else if (char === "{") depth++;
        else if (char === "}" && --depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }

    return null;
  }

  function originalItemPrice(model, localCurrency) {
    const candidates = new Map();
    function add(amount,currency) {
      if (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 &&
          /^[A-Z]{3}$/.test(currency || '') && currency !== localCurrency) {
        candidates.set(`${currency}:${amount}`,{amount,currency});
      }
    }
    function visit(value) {
      if (typeof value === 'string') {
        for (const match of value.matchAll(/(GBP|EUR|USD|£|€|US\s*\$)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/g)) {
          const currency = /GBP|£/.test(match[1]) ? 'GBP' : /EUR|€/.test(match[1]) ? 'EUR' : 'USD';
          add(Number(match[2].replace(/,/g,'')),currency);
        }
      } else if (value && typeof value === 'object') {
        add(value.value,value.currency);
        for (const child of Object.values(value)) visit(child);
      }
    }
    // Scope strictly to this variant's price model. Do not use the currently
    // selected listing price or derive an exchange rate from rounded postage.
    visit(model);
    return candidates.size === 1 ? [...candidates.values()][0] : null;
  }

  function integerQuantity(value) {
    if(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0) return value;
    if(typeof value==='string'&&/^\s*\d+\s*$/.test(value)) {
      const parsed=Number(value.trim());if(Number.isSafeInteger(parsed)&&parsed>=0)return parsed;
    }
    return undefined;
  }
  function variationAvailableQuantity(variation) {
    const quantity=variation?.quantity;
    if(quantity?.outOfStock===true) return {availableQuantity:0};
    for(const value of [quantity?.available,quantity?.availableQuantity,quantity?.quantityAvailable,
      variation?.availableQuantity,variation?.quantityAvailable]) {
      const availableQuantity=integerQuantity(value);
      if(availableQuantity!==undefined) return {availableQuantity};
    }
    return {};
  }
  function currentAvailability(source) {
    if(!source?.querySelector) return null;
    const availability=source.querySelector('#mainContent .x-quantity__availability, #mainContent .d-quantity__availability, #mainContent [data-testid="x-quantity-availability"], #mainContent .qtyTxt, .x-quantity__availability, .d-quantity__availability');
    const text=String(availability?.textContent||'').replace(/\s+/g,' ').trim();
    let match=/\bmore than\s+(\d+)\s+(?:items?\s+)?(?:available|left|in stock)\b/i.exec(text);
    if(match) return {availableQuantity:Number(match[1])+1,availableQuantityIsLowerBound:true};
    match=/\b(?:only\s+)?(\d+)\s+(?:items?\s+)?(?:available|left|in stock)\b/i.exec(text);
    if(match) return {availableQuantity:Number(match[1])};
    return null;
  }
  function withCurrentAvailability(rows,source) {
    const stock=currentAvailability(source);
    if(!stock||!rows?.length) return rows;
    let selected;
    if(rows.length===1&&(rows[0].singleItem||!rows[0].values?.length)) selected=rows[0];
    else {
      const controls=Array.from(source.querySelectorAll?.('.x-sku button[aria-haspopup="listbox"]')||[]);
      const values=controls.map(button=>String(button.value||button.textContent||'').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase());
      if(values.length) selected=rows.find(row=>row.values?.length===values.length&&row.values.every((value,index)=>
        String(value).replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase()===values[index]));
    }
    if(!selected||Number.isSafeInteger(selected.availableQuantity)) return rows;
    return rows.map(row=>row===selected?{...row,...stock}:row);
  }
  function selectedVariant(rows,source,url) {
    if(!rows?.length) return null;
    // eBay updates this identifier with pushState/replaceState when the buyer
    // changes a variation without reloading. Prefer it over controls that can
    // briefly retain the previous option while eBay updates the purchase panel.
    let variantId;
    try{variantId=new URL(url||globalThis.location?.href).searchParams.get('var');}catch{}
    const urlMatch=variantId&&rows.find(row=>String(row.id)===variantId);
    if(urlMatch) return urlMatch;
    const controls=Array.from(source?.querySelectorAll?.('.x-sku button[aria-haspopup="listbox"]')||[]);
    const normalise=value=>String(value||'').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase();
    if(controls.length) {
      const values=controls.map(button=>normalise(button.value||button.textContent));
      if(values.every(value=>value&&value!=='select')) {
        const match=rows.find(row=>row.values?.length===values.length&&row.values.every((value,index)=>normalise(value)===values[index]));
        if(match) return match;
      }
    }
    return null;
  }

  function getRows(scripts) {
    for (const text of scripts) {
      if (!text.includes('"variationsMap"')) continue;

      const variations = extractObject(text, "variationsMap");
      const combinations = extractObject(text, "variationCombinations");
      const options = extractObject(text, "menuItemMap");

      if (!variations || !combinations || !options) continue;

      // eBay maps option IDs such as colour to positions in the listing gallery.
      const pictureIndexes = extractObject(text, 'menuItemPictureIndexMap');
      const pictures = pictureIndexes && extractObject(text, 'PICTURE')?.mediaList;
      const rows = [];
      const seen = new Set();

      for (const [combination, variationId] of Object.entries(combinations)) {
        const id = String(variationId);
        if (seen.has(id)) continue;
        seen.add(id);

        const optionIds = combination.split("_");
        const labels = optionIds.map(optionId => {
          const option = options[optionId];
          return option?.valueName ?? option?.displayName ?? optionId;
        });

        const price = variations[id]?.binModel?.price?.value;
        const amount = price?.value;
        const originalPrice = originalItemPrice(variations[id]?.binModel?.price,price?.currency);
        let image = variations[id]?.image?.url || variations[id]?.imageUrl;
        if (!image && Array.isArray(pictures)) {
          for (const optionId of optionIds) {
            const index = pictureIndexes[optionId]?.[0];
            if (!Number.isInteger(index) || index < 0) continue;
            const picture = pictures[index]?.image;
            image = picture?.thumbnail?.URL || picture?.originalImg?.URL;
            if (image) break;
          }
        }

        const stock=variationAvailableQuantity(variations[id]);
        rows.push({
          id,
          image,
          inStock: variations[id]?.quantity?.outOfStock === false,
          outOfStock: variations[id]?.quantity?.outOfStock === true,
          ...stock,
          values: labels.map(label => String(label).replace(/[\u200B-\u200D\uFEFF]/g, "").trim()),
          label: labels
            .map(label => String(label).replace(/[\u200B-\u200D\uFEFF]/g, "").trim())
            .join(" - "),
          amount: typeof amount === "number" && Number.isFinite(amount)
            ? amount
            : null,
          currency: price?.currency || "",
          originalPrice, approximate:!!originalPrice
        });
      }

      if (rows.length) return rows;
    }

    return [];
  }

  function getSingleItemRows(html, listingUrl) {
    // Inspect markup separately: selectors/templates inside scripts aren't dropdowns.
    const markup = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    if (/"(?:variationCombinations|variationsMap)"\s*:\s*\{\s*"/.test(html) ||
        /class\s*=\s*(?:["'][^"']*\bx-sku\b|[^\s>]*\bx-sku\b)/i.test(markup) ||
        /<select\b[^>]*(?:msku|variation)/i.test(markup)) return [];
    const expectedId = new URL(listingUrl).pathname.match(/\/itm\/(\d+)/)?.[1];
    if (!expectedId) return [];
    const products = [];
    function visit(value) {
      if (Array.isArray(value)) { value.forEach(visit); return; }
      if (!value || typeof value !== 'object') return;
      const types = [].concat(value['@type'] || []);
      if (types.some(type => /(?:^|[/#])Product$/.test(type))) products.push(value);
      if (value['@graph']) visit(value['@graph']);
    }
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      if (!/\btype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json(?=\s|$))/i.test(match[1])) continue;
      try { visit(JSON.parse(match[2])); } catch { /* Invalid metadata is unverified. */ }
    }
    const identifiesListing = value => {
      try {
        const url = new URL(value, listingUrl);
        return /(?:^|\.)ebay\.(?:co\.uk|com)$/.test(url.hostname) &&
          url.pathname.match(/\/itm\/(?:[^/]+\/)?(\d+)/)?.[1] === expectedId;
      } catch { return false; }
    };
    // Only use structured Product metadata tied to this exact listing.
    for (const product of products) {
      const offers = [].concat(product.offers || []);
      const identity = [product.url, product['@id'], ...offers.map(offer => offer?.url)];
      if (!identity.some(value => value && identifiesListing(value))) continue;
      if (typeof product.name !== 'string' || !product.name.trim()) continue;
      const validOffers = offers.filter(offer => offer &&
        !offer.offers && offer.lowPrice === undefined && offer.highPrice === undefined &&
        (!offer.url || identifiesListing(offer.url)));
      // Multiple offers can represent variants; do not guess a single price.
      if (validOffers.length !== 1 || offers.length !== 1) continue;
      const offer = validOffers[0];
      const amount = typeof offer.price === 'number' || typeof offer.price === 'string'
        ? Number(offer.price) : NaN;
      const stock = String(offer.availability || '').split(/[/#]/).pop();
      if (!Number.isFinite(amount) || amount < 0 ||
          !/^[A-Z]{3}$/.test(offer.priceCurrency || '') ||
          !['InStock', 'LimitedAvailability', 'OutOfStock', 'SoldOut', 'Discontinued'].includes(stock)) continue;
      const inStock = ['InStock', 'LimitedAvailability'].includes(stock);
      const availableQuantity=offer.availability?.toLowerCase?.().includes('outofstock')?0:
        integerQuantity(offer.inventoryLevel?.value??offer.inventoryLevel);
      return [{ id: null, singleItem: true, label: product.name.trim(), image: typeof product.image === "string" ? product.image : Array.isArray(product.image) ? product.image[0]?.url || product.image[0] : product.image?.url, values: [],
        amount, currency: offer.priceCurrency, inStock, outOfStock: !inStock,...(availableQuantity!==undefined?{availableQuantity}:{}) }];
    }
    return [];
  }

  // Read only the first shipping summary, never unrelated prices or later options.
  function getPostage(html) {
    const markup = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    const start = /<([a-z][\w-]*)\b[^>]*class\s*=\s*(?:"[^"]*\bux-labels-values--shipping\b[^"]*"|'[^']*\bux-labels-values--shipping\b[^']*'|[^\s>]*\bux-labels-values--shipping\b[^\s>]*)[^>]*>/i.exec(markup);
    if (!start) return null;
    const tags = new RegExp(`<\/?${start[1]}\\b[^>]*>`, 'gi');
    tags.lastIndex = start.index + start[0].length;
    let depth = 1, end = tags.lastIndex, tag;
    while ((tag = tags.exec(markup))) {
      depth += tag[0].startsWith('</') ? -1 : 1;
      if (!depth) { end = tag.index; break; }
    }
    if (depth) return null;
    const text = markup.slice(start.index + start[0].length, end)
      .replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ')
      .replace(/&(?:pound|#163|#xA3);/gi, '£').replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ').trim();
    const first = /\bFree\b|(?:GBP|US\s*\$|USD|EUR|£|€|\$)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/i.exec(text);
    if (!first) return null;
    // A collection-only first option doesn't imply free delivery.
    if (/collection|pickup|pick up/i.test(text.slice(0,first.index))) return null;
    if (/^free$/i.test(first[0])) return {amount:0,currency:null};
    const currency = /£|GBP/i.test(first[0]) ? 'GBP' : /€|EUR/i.test(first[0]) ? 'EUR' : 'USD';
    const postage = {amount:Number(first[1].replace(/,/g,'')),currency};
    // eBay may show the delivery charge in the seller's currency followed by
    // a displayed conversion: EUR 2.02 (approx £1.69). Use only that adjacent
    // conversion, never an amount from a later delivery option.
    const following = text.slice(first.index + first[0].length);
    const conversion = /^\s*\(\s*(?:approx(?:imately)?\.?\s*)?(GBP|US\s*\$|USD|EUR|£|€|\$)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)\s*\)/i.exec(following);
    if (conversion) {
      const convertedCurrency = /£|GBP/i.test(conversion[1]) ? 'GBP' : /€|EUR/i.test(conversion[1]) ? 'EUR' : 'USD';
      postage.converted = {[convertedCurrency]:Number(conversion[2].replace(/,/g,''))};
    }
    return postage;
  }
  function withPostage(rows, postage) {
    return rows.map(row => {
      const shipping = !postage ? null : (!postage.currency || postage.currency === row.currency)
        ? postage.amount : (postage.converted?.[row.currency] ?? null);
      const postageApproximate = shipping !== null && !!postage?.currency && postage.currency !== row.currency;
      return {...row,postage:shipping,postageApproximate,
        originalPostage:postage ? {amount:postage.amount,currency:postage.currency || row.currency} : null,
        totalApproximate:!!row.approximate || postageApproximate,total:typeof row.amount === 'number' && shipping !== null
        ? Math.round((row.amount + shipping) * 100) / 100 : null};
    });
  }
  const currencyFormatters = new Map();
  function formatCurrency(amount,currency) {
    let formatter = currencyFormatters.get(currency);
    if (!formatter) {
      formatter = new Intl.NumberFormat('en-GB',{style:'currency',currency});
      currencyFormatters.set(currency,formatter);
    }
    return formatter.format(amount);
  }
  function applicableCoupon(row) {
    const coupon = row.coupon;
    if(!coupon) return null;
    if(coupon.maxSaving!==undefined&&(!Number.isFinite(coupon.maxSaving)||coupon.maxSaving<=0||coupon.capCurrency!==row.currency)) return null;
    if(Number.isFinite(coupon.percent) && coupon.percent>0 && coupon.percent<100) return coupon;
    if(Number.isFinite(coupon.amount) && coupon.amount>0 && coupon.currency===row.currency) return coupon;
    return null;
  }
  function couponLabel(coupon) {
    const label=Number.isFinite(coupon.percent) ? `${coupon.percent}%` : formatCurrency(coupon.amount,coupon.currency);
    return label+(Number.isFinite(coupon.maxSaving) ? ` (max ${formatCurrency(coupon.maxSaving,coupon.capCurrency)})` : '');
  }
  function couponSaving(coupon,subtotal) {
    if(!coupon || !Number.isFinite(subtotal) || subtotal<=0) return 0;
    // A fixed-value voucher is deducted once per order, never once per unit.
    return Math.min(subtotal,coupon.maxSaving??Infinity,Number.isFinite(coupon.percent) ? subtotal*coupon.percent/100 : coupon.amount);
  }
  function totalEstimate(row) {
    const coupon = applicableCoupon(row);
    const hasItem = typeof row.amount === 'number' && Number.isFinite(row.amount);
    const hasPostage = typeof row.postage === 'number' && Number.isFinite(row.postage);
    if (!coupon || !hasItem) return {amount:row.total,coupon:null};
    const saving = couponSaving(coupon,row.amount);
    return {amount:Math.round((row.amount - saving + (hasPostage ? row.postage : 0)) * 100) / 100,
      saving,coupon,shippingUnknown:!hasPostage};
  }
  function displayTotal(row, format) {
    const estimate = totalEstimate(row);
    if (estimate.coupon) return format({...row,amount:estimate.amount,approximate:row.totalApproximate || row.approximate}) +
      (estimate.shippingUnknown ? ' ⚠' : '');
    const hasTotal = typeof row.total === 'number' && Number.isFinite(row.total);
    const hasItem = typeof row.amount === 'number' && Number.isFinite(row.amount);
    if (hasTotal) return format({...row,amount:row.total,approximate:row.totalApproximate});
    return format(row) + (hasItem ? ' ⚠' : '');
  }
  function priceTooltip(row) {
    function money(amount,currency,approximate=false) {
      if (typeof amount !== 'number' || !Number.isFinite(amount)) return 'Unknown';
      let text;
      try { text = formatCurrency(amount,currency); }
      catch { text = `${amount.toFixed(2)} ${currency || ''}`.trim(); }
      return (approximate ? '≈ ' : '') + text;
    }
    function pair(amount,currency,approximate,original) {
      const local = money(amount,currency,approximate);
      if (!original || original.currency === currency && original.amount === amount) return local;
      return `${money(original.amount,original.currency)} (${local})`;
    }
    const item = pair(row.amount,row.currency,row.approximate,row.originalPrice);
    const postage = pair(row.postage,row.currency,row.postageApproximate,row.originalPostage);
    let originalTotal = null;
    const originalItem = row.originalPrice || (!row.approximate ? {amount:row.amount,currency:row.currency} : null);
    if (originalItem && row.originalPostage && originalItem.currency === row.originalPostage.currency &&
        typeof originalItem.amount === 'number') {
      originalTotal = {amount:Math.round((originalItem.amount+row.originalPostage.amount)*100)/100,currency:originalItem.currency};
    }
    const estimate = totalEstimate(row);
    if (estimate.coupon) {
      return `Experimental coupon estimate${estimate.coupon.source==='subtitle' ? ' — advertised in the seller’s subtitle; eligible variants and combining offers are unverified' : ''} — check the coupon details on the listing page for limits, minimum spend, expiry and eligibility. Enter the code at checkout and verify manually.\nItem before coupon: ${item}\nCoupon −${couponLabel(estimate.coupon)}${estimate.coupon.code ? ` (code ${estimate.coupon.code})` : ''}: −${money(estimate.saving,row.currency)}\nPostage (not discounted): ${postage}\nIndividual purchase after coupon: ${money(estimate.amount,row.currency,row.totalApproximate || row.approximate)}${estimate.shippingUnknown ? '\n⚠ Postage is unknown and is not included.' : ''}`;
    }
    if (typeof row.total !== 'number' && typeof row.amount === 'number') {
      return `Item: ${item}\nPostage: ${postage}\n⚠ Item price only. Postage price is not recognised; delivery is not included.`;
    }
    return `Item: ${item}\nPostage: ${postage}\nIndividual purchase: ${pair(row.total,row.currency,row.totalApproximate,originalTotal)}`;
  }
  function promotionText(text) {
    return String(text).replace(/<[^>]*>/g,' ').replace(/&pound;|&#163;|&#xA3;/gi,'£').replace(/&euro;|&#8364;|&#x20AC;/gi,'€').replace(/&dollar;|&#36;|&#x24;/gi,'$').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
  }
  function promotionCurrency(symbol) {
    return /£|GBP/i.test(symbol) ? 'GBP' : /€|EUR/i.test(symbol) ? 'EUR' : 'USD';
  }
  function markedPromotionTexts(source,kind) {
    if(typeof source!=='string') {
      const selector=kind==='coupon' ? '#mainContent [data-testid="x-coupon"].x-coupon' : '#mainContent .x-item-title__subTitle';
      return [...new Set(Array.from(source.querySelectorAll(selector),el=>promotionText(el.textContent)))];
    }
    const html=source.replace(/<(script|style|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,''),stack=[],texts=[];
    let text='';
    for(const token of html.matchAll(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g)) {
      const value=token[0];
      if(value.startsWith('<!--')) continue;
      if(!value.startsWith('<')) {if(stack.some(el=>el.marked))text+=value+' ';continue;}
      const end=/^<\/([\w-]+)/.exec(value);
      if(end) {
        let index=stack.length-1;while(index>=0&&stack[index].tag!==end[1].toLowerCase()) index--;
        if(index>=0) {if(stack.slice(index).some(el=>el.marked)) {texts.push(promotionText(text));text='';}stack.length=index;}
        continue;
      }
      const start=/^<([\w-]+)/.exec(value);if(!start) continue;
      const attrs={};
      for(const attr of value.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) attrs[attr[1].toLowerCase()]=attr[2]??attr[3]??attr[4];
      const tag=start[1].toLowerCase(),main=attrs.id==='mainContent'||stack.some(el=>el.main),classes=(attrs.class||'').split(/\s+/);
      const marked=main&&(kind==='coupon' ? attrs['data-testid']==='x-coupon'&&classes.includes('x-coupon') : classes.includes('x-item-title__subTitle'));
      if(!/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag)&&! /\/\s*>$/.test(value)) stack.push({tag,main,marked});
    }
    return [...new Set(texts)];
  }
  function parseCoupon(text,subtitle=false) {
    const percent=[...text.matchAll(/\b(\d+(?:\.\d+)?)\s*%\s+off\s+(?:with\s+)?code\s*:?\s*([A-Z0-9_-]+)?/gi)];
    const fixed=[...text.matchAll(/(GBP|US\s*\$|USD|EUR|£|€|\$)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)\s+off\s+(?:with\s+)?code\s*:?\s*([A-Z0-9_-]+)/gi)];
    if(percent.length+fixed.length!==1) return null;
    let coupon;
    if(percent.length) {
      const value=Number(percent[0][1]),code=percent[0][2];
      if(!(value>0&&value<100)||subtitle&&!code) return null;
      coupon={percent:value,...(code ? {code} : {})};
    } else {
      const value=Number(fixed[0][2].replace(/,/g,''));
      if(!(value>0&&Number.isFinite(value))) return null;
      coupon={amount:value,currency:promotionCurrency(fixed[0][1]),code:fixed[0][3]};
    }
    const cap=/\bmax(?:imum)?(?:\s+(?:saving|discount))?\.?\s*:?\s*(GBP|US\s*\$|USD|EUR|£|€|\$)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/i.exec(text);
    if(/\bmax(?:imum)?\b/i.test(text)&&!cap) return null;
    if(cap) {
      const maxSaving=Number(cap[2].replace(/,/g,''));
      if(!(maxSaving>0&&Number.isFinite(maxSaving))) return null;
      coupon={...coupon,maxSaving,capCurrency:promotionCurrency(cap[1])};
    }
    return subtitle ? {...coupon,source:'subtitle',conditional:true} : coupon;
  }
  function getCoupon(source) {
    for(const kind of ['coupon','subtitle']) {
      const coupons=markedPromotionTexts(source,kind).map(text=>parseCoupon(text,kind==='subtitle')).filter(Boolean);
      const distinct=[...new Map(coupons.map(coupon=>[JSON.stringify(coupon),coupon])).values()];
      if(distinct.length) return distinct.length===1 ? distinct[0] : null;
    }
    return null;
  }
  function getBannerOffer(scripts) {
    let model;
    for(const script of scripts) {const found=extractObject(script,'SME_BANNER');if(found?._type==='SMEBannerModule'&&typeof found.htmlMessage==='string') {model=found;break;}}
    if(!model) return null;
    const text=promotionText(model.htmlMessage),match=/\bbuy\s+(\d+)\s*[,;:\-–—]?\s*get\s+(\d+)\s+free\b/i.exec(text);
    if(!match) {
      // Percentage quantity tiers are another SME banner format, e.g.
      // 10% off 2 · 15% off 3 · 20% off 4 or more items.
      const tierPattern=/(\d+(?:\.\d+)?)\s*%\s+off\s+(\d+)(?:\s+or\s+more)?(?:\s+items?)?/gi;
      const tiers=[...text.matchAll(tierPattern)].map(tier=>({percent:Number(tier[1]),quantity:Number(tier[2])}));
      const remainder=text.replace(tierPattern,'').replace(/[\s·•,;|]+/g,'');
      if(!tiers.length || remainder || tiers.some(tier=>!Number.isSafeInteger(tier.quantity)||tier.quantity<2||!(tier.percent>0&&tier.percent<100))) return null;
      // Conflicting rates at one quantity are ambiguous rather than stackable.
      if(tiers.some(tier=>tiers.some(other=>other.quantity===tier.quantity&&other.percent!==tier.percent))) return null;
      let termsUrl;
      try {const url=new URL(model.offerUrl?.action?.URL);if(/^https:\/\/(?:www\.)?ebay\.(?:co\.uk|com)$/.test(url.origin)) termsUrl=url.href;} catch {}
      return {tiers,source:'banner',...(termsUrl?{termsUrl}:{})};
    }
    const pay=Number(match[1]),free=Number(match[2]),spools=pay+free;
    if(![pay,free,spools].every(Number.isSafeInteger)||pay<1||free<1) return null;
    const basket=/\badd\s+(\d+)\s+to\s+(?:the\s+)?basket\b/i.exec(text);
    if(basket&&Number(basket[1])!==spools) return null;
    const code=/\bwith\s+(?:code\s*:?\s*)?([A-Z0-9_-]+)\b/i.exec(text)?.[1];
    if(/\bwith\b/i.test(text)&&(!code||/^code$/i.test(code))) return null;
    const cap=/\bmax(?:imum)?\s*(GBP|US\s*\$|USD|EUR|£|€|\$)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)\s*off\b/i.exec(text);
    if(/\bmax(?:imum)?\b/i.test(text)&&!cap) return null;
    const maxSaving=cap ? Number(cap[2].replace(/,/g,'')) : undefined;
    if(cap&&!(maxSaving>0&&Number.isFinite(maxSaving))) return null;
    let termsUrl;
    try {const url=new URL(model.offerUrl?.action?.URL);if(/^https:\/\/(?:www\.)?ebay\.(?:co\.uk|com)$/.test(url.origin)) termsUrl=url.href;}catch{}
    return {pay,free,spools,factor:pay/spools,...(code?{code}:{}),...(cap?{maxSaving,currency:promotionCurrency(cap[1])}:{}),...(termsUrl?{termsUrl}:{}),source:'banner'};
  }
  function withBannerOffers(rows,scripts,source) {
    const bannerOffer=getBannerOffer(scripts);
    // SME_BANNER is eBay's seller multi-buy module. The explanatory text that
    // says the offer spans eligible seller items is sometimes rendered only in
    // the page DOM and absent from fetched search-scan HTML. Treat the module as
    // seller-wide whenever we process a real page/source, so both paths agree.
    return bannerOffer ? rows.map(row=>({...row,bannerOffer:{...bannerOffer,...(source!==undefined&&source!==null?{sellerWide:true}:{})}})) : rows;
  }
  function offerSubtotal(row,offer) {
    if(offer?.free) {
      const saving=Math.min(row.amount*offer.free,offer.maxSaving??Infinity);
      return Math.max(0,row.amount*offer.spools-saving);
    }
    return (offer?.unitPrice??row.amount*(offer?.factor??1))*(offer?.spools||1);
  }
  function withVolumePricing(rows,scripts) {
    let model = null;
    for (const script of scripts) {
      const found = extractObject(script,'VOLUME_PRICING');
      if (found?._type === 'VolumePricingViewModel') { model = found; break; }
    }
    if (!model) return rows;
    return rows.map(row => {
      // Never borrow another variant's tiers or the currently selected variant's price.
      const group = model.mskuVariationMap?.[row.id] || (row.singleItem ? model.mskuDefaultGroup || model.group : null);
      const tiers = (group?.entries || []).map(entry => {
        const data = entry.paramValue;
        return {quantity:data?.quantitySelected,amount:data?.binModel?.price?.value?.value,
          currency:data?.binModel?.price?.value?.currency};
      }).filter(tier => Number.isSafeInteger(tier.quantity) && tier.quantity > 1 &&
        typeof tier.amount === 'number' && Number.isFinite(tier.amount) && tier.amount >= 0 &&
        tier.currency === row.currency && tier.amount < row.amount);
      tiers.sort((a,b) => a.amount - b.amount || a.quantity - b.quantity);
      return tiers.length ? {...row,volumePricing:tiers[0],volumePricingTiers:tiers} : row;
    });
  }
  const spoolEstimates = new WeakMap();
  function spoolEstimate(row,{ignoreSellerWideStock=false}={}) {
    const cached = spoolEstimates.get(row);
    if (cached && cached.ignoreSellerWideStock===ignoreSellerWideStock && cached.title === row.title && cached.base === row.amount && cached.postage === row.postage && cached.total === row.total && cached.currency===row.currency && cached.approximate===row.approximate && cached.totalApproximate===row.totalApproximate && cached.postageApproximate===row.postageApproximate && cached.availableQuantity===row.availableQuantity && cached.availableQuantityIsLowerBound===row.availableQuantityIsLowerBound && cached.outOfStock===row.outOfStock && cached.coupon === row.coupon && cached.volumePricing === row.volumePricing && cached.volumePricingTiers===row.volumePricingTiers && cached.bannerOffer === row.bannerOffer) return cached.estimate;
    const title = String(row.title || '').normalize('NFKC');
    const availableQuantity=row.outOfStock===true?0:integerQuantity(row.availableQuantity);
    const stockKnown=availableQuantity!==undefined;
    const quantityAllowed=quantity=>!stockKnown||quantity<=availableQuantity;
    let stockCapped=false;
    const offers = [];
    const separator = /\bbuy\s+(\d+)\s*[,;:\-–—]?\s*(?:pay\s+(\d+)\b|get\s+(\d+)\s+free\b|save\s+(\d+(?:\.\d+)?)\s*%)/gi;
    for (const match of title.matchAll(separator)) {
      const quantity = Number(match[1]);
      if (!Number.isSafeInteger(quantity) || quantity < 1) continue;
      if (match[2] !== undefined) {
        const pay = Number(match[2]);
        if (Number.isSafeInteger(pay) && pay > 0 && pay < quantity) {
          offers.push({factor:pay / quantity,spools:quantity,description:`Buy ${quantity} Pay ${pay}`,formula:`(item price × ${pay} + postage) ÷ ${quantity}`});
        }
      } else if (match[3] !== undefined) {
        const free = Number(match[3]);
        if (Number.isSafeInteger(free) && free > 0 && Number.isSafeInteger(quantity + free)) {
          offers.push({factor:quantity / (quantity + free),spools:quantity + free,description:`Buy ${quantity} Get ${free} Free`,formula:`(item price × ${quantity} + postage) ÷ ${quantity + free}`});
        }
      } else {
        const percent = Number(match[4]);
        if (percent > 0 && percent < 100) {
          offers.push({factor:1 - percent / 100,spools:quantity,description:`Buy ${quantity} Save ${percent}%`,formula:`(item price × ${quantity} × (1 − ${percent}%) + postage) ÷ ${quantity}`});
        }
      }
    }
    let offer = offers.length === 1 ? offers[0] : null;
    if(offer&&!quantityAllowed(offer.spools)){offer=null;stockCapped=true;}
    const banner=row.bannerOffer;
    const sellerWideStockUnknown=!!banner?.sellerWide&&!stockKnown&&row.outOfStock!==true&&!ignoreSellerWideStock;
    if(banner&&Number.isSafeInteger(banner.spools)&&banner.spools>1&&banner.free>0&&(!banner.currency||banner.currency===row.currency)) {
      if(!sellerWideStockUnknown&&quantityAllowed(banner.spools)) offer={...banner,description:`Buy ${banner.pay} Get ${banner.free} Free`,
        formula:`(item price × ${banner.spools} − free-item saving${banner.maxSaving!==undefined ? ` capped at ${formatCurrency(banner.maxSaving,banner.currency)}` : ''} + postage) ÷ ${banner.spools}`};
      else if(!sellerWideStockUnknown) stockCapped=true;
    }
    if(banner?.tiers?.length) {
      const validTiers=banner.tiers.filter(tier=>Number.isSafeInteger(tier.quantity)&&tier.quantity>1&&tier.percent>0&&tier.percent<100);
      const candidates=validTiers.filter(tier=>!sellerWideStockUnknown&&quantityAllowed(tier.quantity))
        .map(tier=>({source:'banner',factor:1-tier.percent/100,spools:tier.quantity,percent:tier.percent,
          ...(banner.termsUrl?{termsUrl:banner.termsUrl}:{}),
          description:`Buy ${tier.quantity} Save ${tier.percent}%`,
          formula:`(item price × ${tier.quantity} × (1 − ${tier.percent}%) + postage) ÷ ${tier.quantity}`}));
      if(candidates.length<validTiers.length&&!sellerWideStockUnknown) stockCapped=true;
      const unitCost=candidate=>{
        const subtotal=offerSubtotal(row,candidate);
        return (subtotal-couponSaving(applicableCoupon(row),subtotal)+(Number.isFinite(row.postage)?row.postage:0))/candidate.spools;
      };
      const best=candidates.sort((a,b)=>unitCost(a)-unitCost(b)||a.spools-b.spools)[0];
      if(best && (!offer || unitCost(best)<=unitCost(offer))) offer=best;
    }
    const allVolumeTiers=Array.isArray(row.volumePricingTiers)?row.volumePricingTiers:row.volumePricing?[row.volumePricing]:[];
    const validVolumeTiers=allVolumeTiers.filter(volume=>volume.currency===row.currency&&Number.isSafeInteger(volume.quantity)&&volume.quantity>1&&Number.isFinite(volume.amount)&&volume.amount>=0&&volume.amount<row.amount);
    const eligibleVolumeTiers=validVolumeTiers.filter(volume=>quantityAllowed(volume.quantity));
    if(eligibleVolumeTiers.length<validVolumeTiers.length) stockCapped=true;
    const volume=eligibleVolumeTiers.sort((a,b)=>a.amount-b.amount||b.quantity-a.quantity)[0];
    if (volume && volume.currency === row.currency && Number.isSafeInteger(volume.quantity) && volume.quantity > 1 &&
        Number.isFinite(volume.amount) && volume.amount >= 0 && volume.amount < row.amount &&
        (!offer || volume.amount <= offerSubtotal(row,offer)/offer.spools)) {
      // Use one offer, never stack the title offer with eBay volume pricing.
      offer = {unitPrice:volume.amount,spools:volume.quantity,identical:true,description:'eBay multi-buy',
        formula:`(multi-buy unit price × ${volume.quantity} + postage) ÷ ${volume.quantity}`};
    }
    const coupon = offer?.code ? null : applicableCoupon(row);
    const recognised = !!offer || !!coupon;
    const hasPostage = typeof row.postage === 'number' && Number.isFinite(row.postage);
    const hasTotal = typeof row.total === 'number' && Number.isFinite(row.total);
    const base = recognised ? row.amount : hasTotal ? row.total : row.amount;
    const amount = typeof base === 'number' && Number.isFinite(base)
      ? Math.round((recognised ? (() => {
        const spools = offer?.spools || 1;
        const subtotal = offerSubtotal(row,offer);
        const saving = couponSaving(coupon,subtotal);
        return (subtotal - saving + (hasPostage ? row.postage : 0)) / spools;
      })() : base) * 100) / 100 : undefined;
    const orderQuantity=offer?.spools||1;
    const orderBase=recognised
      ? offerSubtotal(row,offer)-couponSaving(coupon,offerSubtotal(row,offer))+(hasPostage?row.postage:0)
      : hasTotal?row.total:row.amount;
    const orderTotal=typeof orderBase==='number'&&Number.isFinite(orderBase)?Math.round(orderBase*100)/100:undefined;
    const estimate = {amount, recognised, offer, coupon,shippingUnknown:recognised ? !hasPostage : !hasTotal,
      orderQuantity,orderTotal,orderTotalApproximate:row.totalApproximate||row.approximate||row.postageApproximate,
      stockCapped,stockUnknown:(!!offer&&!stockKnown&&row.outOfStock!==true)||sellerWideStockUnknown,
      stockOfferBlocked:sellerWideStockUnknown,
      availableQuantity,availableQuantityIsLowerBound:!!row.availableQuantityIsLowerBound};
    spoolEstimates.set(row,{ignoreSellerWideStock,title:row.title,base:row.amount,postage:row.postage,total:row.total,currency:row.currency,approximate:row.approximate,totalApproximate:row.totalApproximate,postageApproximate:row.postageApproximate,availableQuantity:row.availableQuantity,availableQuantityIsLowerBound:row.availableQuantityIsLowerBound,outOfStock:row.outOfStock,coupon:row.coupon,volumePricing:row.volumePricing,volumePricingTiers:row.volumePricingTiers,bannerOffer:row.bannerOffer,estimate});
    return estimate;
  }
  function spoolTooltip(row, estimate) {
    const calculation = estimate.offer
      ? `${estimate.offer.description}: ${estimate.offer.formula}. Requires purchase of ${estimate.offer.spools} ${estimate.offer.identical ? 'identical items (same variant; variants cannot be mixed)' : 'items from this listing'}. Assumes all items have this price.`
      : 'No eligible quantity offer recognised; showing the regular total, including recognised postage.';
    const offerNote=estimate.offer?.source==='banner' ? `\nOffer shown in eBay’s listing banner.${estimate.offer.code ? ` Enter code ${estimate.offer.code} at checkout.` : ''}${estimate.offer.maxSaving!==undefined ? ` Maximum saving: ${formatCurrency(estimate.offer.maxSaving,estimate.offer.currency)} per order.` : ''} Assumes equally priced eligible items; check the offer terms for mixing variants, quantity requirements and eligibility.${estimate.offer.termsUrl ? ` Terms: ${estimate.offer.termsUrl}` : ''}${row.coupon&&estimate.offer.code ? ' A separate coupon is not stacked with this code-required offer.' : ''}` : '';
    const couponNote = estimate.coupon ? `\nIncludes ${estimate.coupon.source==='subtitle' ? 'seller-advertised' : 'eBay'} coupon: ${couponLabel(estimate.coupon)} off the item subtotal after multi-buy discounts, before postage.${Number.isFinite(estimate.coupon.maxSaving) ? ` Maximum coupon saving: ${formatCurrency(estimate.coupon.maxSaving,estimate.coupon.capCurrency)} once per order, not per item.` : ''}${Number.isFinite(estimate.coupon.amount) ? ' The fixed voucher is deducted once from the order total, not from every item.' : ''}${estimate.coupon.code ? ` Code: ${estimate.coupon.code}.` : ''} Check the coupon details on the listing page for maximum savings, minimum spend, expiry, eligibility and whether offers combine. Enter the code at checkout and verify manually.` : '';
    const orderText=Number.isFinite(estimate.orderTotal)?formatCurrency(estimate.orderTotal,row.currency):'unknown';
    const stockNote=estimate.stockCapped?estimate.availableQuantityIsLowerBound
      ? `\nStock check: eBay indicates more than ${estimate.availableQuantity-1} available for this variant. Higher tiers than the confirmed minimum were not applied.`
      : `\nStock check: ${estimate.availableQuantity} available for this variant; offers requiring more items were not applied.`:'';
    const stockUnknownNote=estimate.stockOfferBlocked
      ? '\nStock check: this seller-wide offer was not applied because eBay did not expose an exact available quantity for this variant.'
      : estimate.stockUnknown?'\nStock check: eBay did not expose an exact available quantity for this variant, so the offer quantity could not be verified.':'';
    return `Experimental estimate — check the offer, required quantity, eligibility, spool size and delivery manually before buying.\n${estimate.coupon && !estimate.offer ? 'One item at the regular price before coupon.' : calculation}\nEstimated minimum order spend: ${orderText} for ${estimate.orderQuantity} ${estimate.offer?.identical?'identical items':'items'}.${estimate.shippingUnknown?' Postage is unknown and excluded.':''}${stockNote}${stockUnknownNote}${offerNote}${couponNote}\nRecognised postage is added once after discounts, then divided across the offer quantity. Delivery charges for a multi-item order may differ.`;
  }

  function trimPriceNote(note) {
    note.style.cssText = 'display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;color:#245c3a;font-size:10px;font-style:normal;white-space:nowrap';
    note.title = '';
    if(globalThis.EbayCards) EbayCards.tooltip(note,note.textContent);
  }
  function spoolLabel(row) {
    const estimate = spoolEstimate(row);
    const labels = [];
    if (estimate.offer) labels.push(`Requires ${estimate.offer.spools} ${estimate.offer.identical ? 'identical items' : 'items from this listing'}`);
    if(estimate.offer?.code) labels.push(`Code ${estimate.offer.code}`);
    if(estimate.offer?.maxSaving!==undefined) labels.push(`Max ${formatCurrency(estimate.offer.maxSaving,estimate.offer.currency)} off`);
    if (estimate.coupon) labels.push(`Coupon −${couponLabel(estimate.coupon)}`);
    return labels.join(' · ');
  }
  function displaySpool(row, format) {
    const estimate = spoolEstimate(row);
    if (!estimate.recognised) return displayTotal(row,format)+(estimate.stockOfferBlocked?' ⚠':'');
    return format({...row,amount:estimate.amount,approximate:row.totalApproximate || row.approximate}) +
      ((estimate.shippingUnknown||estimate.stockUnknown&&(estimate.offer?.identical||estimate.stockOfferBlocked)) && typeof estimate.amount === 'number' ? ' ⚠' : '');
  }
  const spoolSortRows = new WeakMap();
  function compareSpool(a,b,ascending) {
    function sortable(row) {
      const amount = spoolEstimate(row).amount;
      let cached = spoolSortRows.get(row);
      if (!cached || cached.spool !== amount) {
        cached = {spool:amount,currency:row.currency,title:row.title,label:row.label};
        spoolSortRows.set(row,cached);
      }
      return cached;
    }
    return comparePrice(sortable(a),sortable(b),'spool',ascending);
  }
  function compareSpoolOrder(a,b,ascending) {
    const left=spoolEstimate(a),right=spoolEstimate(b);
    return comparePrice(
      {currency:a.currency,orderTotal:left.orderTotal,title:a.title,label:a.label},
      {currency:b.currency,orderTotal:right.orderTotal,title:b.title,label:b.label},
      'orderTotal',ascending);
  }
  // The caller supplies the full filtered set, before display sorting or batching.
  function matchingAverage(rows) {
    const available = rows.filter(row => row.inStock && !row.outOfStock &&
      Number.isFinite(row.amount) && row.amount >= 0);
    if (!available.length || new Set(available.map(row => row.currency)).size !== 1) return null;
    const amount = available.reduce((sum,row) => sum + row.amount,0) / available.length;
    const estimates = available.map(row => ({row,estimate:spoolEstimate(row,{ignoreSellerWideStock:true})}));
    const first = estimates[0].estimate;
    const offer = first.offer;
    const compatible = offer && estimates.every(({estimate:e}) => e.offer &&
      e.offer.spools === offer.spools && e.offer.identical === offer.identical &&
      e.offer.description === offer.description && e.offer.code===offer.code && e.offer.maxSaving===offer.maxSaving && e.offer.free===offer.free && e.coupon?.percent === first.coupon?.percent &&
      e.coupon?.maxSaving===first.coupon?.maxSaving && e.coupon?.capCurrency===first.coupon?.capCurrency && e.coupon?.amount === first.coupon?.amount && e.coupon?.currency === first.coupon?.currency && e.coupon?.code === first.coupon?.code &&
      Number.isFinite(e.amount));
    const priced = compatible ? estimates.map(({row,estimate}) => {
      const quantity = offer.spools;
      const subtotal = offerSubtotal(row,estimate.offer);
      const total = Math.round((subtotal - couponSaving(estimate.coupon,subtotal) +
        (Number.isFinite(row.postage) ? row.postage : 0)) * 100) / 100;
      return {total,unit:total / quantity};
    }) : [];
    // Display and sorting share the same offer-first price.
    // Sum whole pennies before dividing, then round the displayed unit price
    // once. Summing fractional unit prices can push an exact half-penny below
    // the rounding boundary (e.g. 83.95 / 10 averaged across 14 variants).
    const offerAverage = compatible ? Math.round(
      priced.reduce((sum,p) => sum + Math.round(p.total * 100),0) /
      (priced.length * offer.spools)) / 100 : null;
    const discountedAverage=Math.round(estimates.reduce((sum,{estimate})=>sum+Math.round(estimate.amount*100),0)/estimates.length)/100;
    const coupons=[...new Map(estimates.filter(({estimate})=>estimate.coupon).map(({estimate})=>[JSON.stringify(estimate.coupon),estimate.coupon])).values()];
    const minimumOrders=estimates.map(({estimate})=>({quantity:estimate.orderQuantity,total:estimate.orderTotal})).filter(order=>Number.isFinite(order.total));
    const orderQuantities=new Set(minimumOrders.map(order=>order.quantity));
    const minimumOrder=minimumOrders.length?{quantity:orderQuantities.size===1?minimumOrders[0].quantity:null,
      cheapest:minimumOrders.reduce((a,b)=>a.total<=b.total?a:b),expensive:minimumOrders.reduce((a,b)=>a.total>=b.total?a:b),varies:orderQuantities.size!==1,
      shippingUnknown:estimates.some(({estimate})=>estimate.shippingUnknown)}:null;
    return {amount:offerAverage ?? discountedAverage,baseAmount:amount,coupons,shippingUnknown:estimates.some(({estimate})=>estimate.shippingUnknown),perVariant:!compatible,currency:available[0].currency,count:available.length,
      minimumOrder,
      approximate:available.some(row => row.approximate||row.totalApproximate||row.postageApproximate),
      offer:compatible ? {quantity:offer.spools,identical:offer.identical,
        average:offerAverage,
        cheapest:priced.reduce((a,b) => a.total <= b.total ? a : b),
        expensive:priced.reduce((a,b) => a.total >= b.total ? a : b),
        minimumOrder:priced.reduce((a,b)=>a.total<=b.total?a:b),
        shippingUnknown:estimates.some(({estimate}) => estimate.shippingUnknown),
        coupon:first.coupon,code:offer.code,maxSaving:offer.maxSaving,termsUrl:offer.termsUrl,conditional:offer.source==='banner'||!!first.coupon?.conditional} : null};
  }
  const priceCollator = new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
  function comparePrice(a,b,key,ascending) {
    const av = key === 'total' && applicableCoupon(a) ? totalEstimate(a).amount : a[key];
    const bv = key === 'total' && applicableCoupon(b) ? totalEstimate(b).amount : b[key];
    const known = value => typeof value === 'number' && Number.isFinite(value);
    if (known(av) !== known(bv)) return known(av) ? -1 : 1;
    const order = String(a.currency).localeCompare(String(b.currency)) || (known(av) ? av-bv : 0);
    // Equal prices keep listings grouped alphabetically in either price direction.
    return (ascending ? order : -order) ||
      priceCollator.compare(String(a.title || ''),String(b.title || '')) ||
      priceCollator.compare(String(a.label || ''),String(b.label || ''));
  }
  function isAuctionListing(source) {
    if(typeof source !== 'string') {
      if(source.querySelector('[data-testid="x-bid-action"], .x-bid-action, [data-testid="x-bid-price"], #bidBtn_btn, #bidBtn')) return true;
      return Array.from(source.querySelectorAll('.x-buybox button, [data-testid="x-buybox"] button, .x-buybox a'))
        .some(node=>/^place (?:a )?bid$/i.test(node.textContent.trim()));
    }
    // Inspect actual controls and populated price models, never seller prose,
    // recommendation text or template/translation strings in scripts.
    const markup=source.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
    if(/\b(?:data-testid|class|id)\s*=\s*["'][^"']*\b(?:x-bid-action|x-bid-price|bidBtn_btn|bidBtn)\b[^"']*["']/i.test(markup)) return true;
    const model=extractObject(source,'bidModel');
    return !!model && (model.price?.value != null || model.currentBid != null || model.bidCount != null);
  }
  function hasFilamentText(text) {
    return /(?:^|[^\p{L}\p{N}_])filament(?=$|[^\p{L}\p{N}_])/iu.test(String(text || ''));
  }
  function listingFilamentInfo(source) {
    const text=html => String(html || '').replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
      .replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|amp|quot);|&#(?:x[0-9a-f]+|[0-9]+);/gi,entity=>{
        if(entity.startsWith('&#')) {const code=entity[2].toLowerCase()==='x'?parseInt(entity.slice(3),16):parseInt(entity.slice(2),10);return code>0&&code<=0x10ffff?String.fromCodePoint(code):' ';}
        return ' ';
      });
    if(typeof source !== 'string') {
      const title=source.querySelector('h1.x-item-title__mainTitle, h1')?.textContent || source.title || '';
      const descriptions=Array.from(source.querySelectorAll('#desc_div, #ds_div, #viTabs_0_is, .x-item-description, [itemprop="description"], meta[name="description"]'))
        .map(node=>node.content || node.textContent || '');
      const frame=source.querySelector('iframe#desc_ifr, iframe[src*="ebaydesc.com"]');
      try {if(frame?.contentDocument?.body) descriptions.push(frame.contentDocument.body.textContent);} catch { /* Cross-origin descriptions are read by the worker. */ }
      return {relevant:hasFilamentText([title,...descriptions].join(' ')),descriptionUrl:frame?.src || frame?.getAttribute('data-src') || ''};
    }
    const title=[...source.matchAll(/<(?:title|h1)\b[^>]*>([\s\S]*?)<\/(?:title|h1)\s*>/gi)].map(match=>text(match[1]));
    const descriptions=[...source.matchAll(/<(?:div|section)\b[^>]*\bid\s*=\s*["'](?:desc_div|ds_div|viTabs_0_is)["'][^>]*>([\s\S]*?)<\/(?:div|section)>/gi)].map(match=>text(match[1]));
    for(const match of source.matchAll(/<meta\b[^>]*>/gi)) {
      if(/\bname\s*=\s*["']description["']/i.test(match[0])) descriptions.push(text(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i.exec(match[0])?.[2]));
    }
    const frame=[...source.matchAll(/<iframe\b[^>]*>/gi)].find(match=>/\bid\s*=\s*["']?desc_ifr\b|ebaydesc\.com/i.test(match[0]));
    const descriptionUrl=frame ? /\b(?:src|data-src)\s*=\s*(["'])(.*?)\1/i.exec(frame[0])?.[2]?.replace(/&amp;/g,'&') || '' : '';
    return {relevant:hasFilamentText([...title,...descriptions].join(' ')),descriptionUrl};
  }
  function ambiguousFilamentTypes(row) {
    if (!row.singleItem || row.hiddenPreview) return [];
    const title = String(row.title || row.label || '');
    // Count material families, not colours, finishes or repeated mentions.
    // Boundaries exclude partial words (e.g. PLA in plate, ABS in absorbs).
    const families = [
      ['PLA', 'PLA'], ['PETG', 'PETG'], ['ASA', 'ASA'], ['ABS', 'ABS'],
      ['PA / Nylon', 'PA(?:6|12|66|612)?|NYLON'], ['TPU', 'TPU']
    ];
    const found = families.filter(([,pattern]) => new RegExp(`(?:^|[^a-z0-9])(?:${pattern})(?=$|[^a-z0-9])`, 'i').test(title)).map(([name]) => name);
    return found.length > 1 ? found : [];
  }
  function formatQueryInput(value, cursor, character) {
    // Work with complete operands, including quoted phrases and brackets.
    const tokens = [];
    let quoted = false, start = -1;
    for (let i = 0; i < value.length; i++) {
      const char = value[i];
      if (char === '"') { if (start < 0) start = i; quoted = !quoted; continue; }
      if (!quoted && (/\s/.test(char) || '()!'.includes(char))) {
        if (start >= 0) { tokens.push({start,end:i,text:value.slice(start,i)}); start = -1; }
        if ('()!'.includes(char)) tokens.push({start:i,end:i+1,text:char});
      } else if (start < 0) start = i;
    }
    if (start >= 0) tokens.push({start,end:value.length,text:value.slice(start)});
    // Once a new operand starts after a leading OR chain, make its implicit
    // AND boundary visible. Only react to new typing, never bracket deletion.
    if (character && !/\s/.test(character)) {
      const current=tokens.findIndex(token => token.end === cursor && token.start < cursor);
      const nextToken=tokens[current];
      const operatorPrefix=text => ['OR','AND','NOT'].some(word => word.startsWith(text.toUpperCase()));
      const starting=nextToken && (nextToken.text.length === character.length ||
        operatorPrefix(nextToken.text.slice(0,-character.length)));
      if (starting && !operatorPrefix(nextToken.text) && current > 0 &&
          /\s/.test(value[nextToken.start-1])) {
        function afterOperand(index) {
          while (tokens[index] && /^(NOT|!)$/i.test(tokens[index].text)) index++;
          if (!tokens[index] || /^(AND|OR|\))$/i.test(tokens[index].text)) return -1;
          if (tokens[index].text !== '(') return index+1;
          let depth=0;
          for (;index<current;index++) {
            if (tokens[index].text === '(') depth++;
            if (tokens[index].text === ')' && --depth === 0) return index+1;
          }
          return -1;
        }
        let end=afterOperand(0), hasOr=false;
        while (end > 0 && end < current && /^OR$/i.test(tokens[end].text)) {
          end=afterOperand(end+1); hasOr=true;
        }
        if (hasOr && end === current) {
          const begin=tokens[0].start, close=tokens[current-1].end;
          return {value:value.slice(0,begin)+'('+value.slice(begin,close)+')'+value.slice(close),cursor:cursor+2};
        }
      }
    }
    const operatorIndex = tokens.findIndex(token => token.end <= cursor &&
      ((/^(OR|NOT)$/i.test(token.text) && /^\s+$/.test(value.slice(token.end,cursor)) && character === ' ') ||
       (token.text === '!' && token.end === cursor && character === '!')));
    if (operatorIndex < 0) return null;
    const operator = tokens[operatorIndex];
    function operandEnd(index) {
      if (!tokens[index] || tokens[index].text === ')' || /^(AND|OR)$/i.test(tokens[index].text)) return cursor;
      if (tokens[index].text === '!' || /^NOT$/i.test(tokens[index].text)) return operandEnd(index+1);
      if (tokens[index].text !== '(') return tokens[index].end;
      let depth = 0;
      for (let i=index;i<tokens.length;i++) {
        if (tokens[i].text === '(') depth++;
        if (tokens[i].text === ')' && --depth === 0) return tokens[i].end;
      }
      return cursor;
    }
    const next = tokens[operatorIndex+1];
    // Explicitly supplied brackets already provide the requested feedback.
    if (!/^OR$/i.test(operator.text) && next?.text === '(') return null;
    const end = operandEnd(operatorIndex+1);
    let begin = cursor;
    if (/^OR$/i.test(operator.text)) {
      const previous = tokens[operatorIndex-1];
      if (!previous || /^(AND|OR|NOT|!|\()$/i.test(previous.text)) return null;
      // Leave an explicitly started OR group under the user's control.
      if (tokens[operatorIndex-2]?.text === '(') return null;
      begin = previous.start;
      if (previous.text === ')') {
        let depth = 0;
        for (let i=operatorIndex-1;i>=0;i--) {
          if (tokens[i].text === ')') depth++;
          if (tokens[i].text === '(' && --depth === 0) { begin=tokens[i].start; break; }
        }
      }
      // A leading OR expression needs no wrapper. Ignore leading whitespace
      // and avoid rewrapping a continuation of an existing OR chain.
      if (!value.slice(0,begin).trim()) return null;
      const before = tokens.filter(token => token.end <= begin).at(-1);
      if (before && (before.text === '(' || /^OR$/i.test(before.text))) return null;
    }
    return {value:value.slice(0,begin)+'('+value.slice(begin,end)+')'+value.slice(end),
      cursor:cursor+1};
  }
  const maxQueryLength = 512;
  function attachQueryFormatting(input) {
    input.maxLength=maxQueryLength;
    function formatInsertedCharacter(character) {
      const cursor = input.selectionStart, value = input.value;
      // A user-started subgroup needs its own closing bracket when inserted
      // immediately before the outer group's automatically supplied bracket.
      if (character === '(' && value[cursor] === ')' && value.length < maxQueryLength) {
        input.value=value.slice(0,cursor)+')'+value.slice(cursor);
        input.setSelectionRange(cursor,cursor);
        return;
      }
      const formatted = formatQueryInput(value,cursor,character);
      if (!formatted || formatted.value.length > maxQueryLength) return;
      input.value=formatted.value;
      input.setSelectionRange(formatted.cursor,formatted.cursor);
    }
    input.addEventListener('input', event => {
      if (event.isComposing || event.inputType !== 'insertText' || input.selectionStart !== input.selectionEnd) return;
      formatInsertedCharacter(event.data);
    });
    input.addEventListener('paste',event=>{
      if (!event.clipboardData) return;
      event.preventDefault();
      // Replay only the inserted portion, preserving the untouched suffix and
      // applying the same cursor movement, pairing and length rules as typing.
      const pasted=event.clipboardData.getData('text/plain').slice(0,maxQueryLength)
        .replace(/\r\n|[\r\n]/g,' ');
      let cursor=input.selectionStart;
      input.value=input.value.slice(0,cursor)+input.value.slice(input.selectionEnd);
      input.setSelectionRange(cursor,cursor);
      for (const character of pasted) {
        cursor=input.selectionStart;
        if (character === ')' && input.value[cursor] === ')') {
          input.setSelectionRange(cursor+1,cursor+1);
          continue;
        }
        if (input.value.length+character.length > maxQueryLength) break;
        input.value=input.value.slice(0,cursor)+character+input.value.slice(cursor);
        input.setSelectionRange(cursor+character.length,cursor+character.length);
        formatInsertedCharacter(character);
      }
      // Notify clear-button visibility and validation once after the whole paste.
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    input.addEventListener('keydown',event=>{
      if (!event.isComposing && event.key === ')' && input.selectionStart === input.selectionEnd && input.value[input.selectionStart] === ')') {
        event.preventDefault();
        const cursor=input.selectionStart+1;
        input.setSelectionRange(cursor,cursor);
      }
    });
  }
  const searchSpellings = new Map([
    ['gray','grey'],
    ['color','colour'], ['colors','colours'],
    ['colored','coloured'], ['coloring','colouring'],
    ['multicolor','multicolour'], ['multicolored','multicoloured'],
    ['fiber','fibre'], ['fibers','fibres'], ['aluminum','aluminium'],
    ['meter','metre'], ['meters','metres'],
    ['millimeter','millimetre'], ['millimeters','millimetres'],
    ['centimeter','centimetre'], ['centimeters','centimetres'],
    ['liter','litre'], ['liters','litres'],
    ['milliliter','millilitre'], ['milliliters','millilitres'],
    ['mold','mould'], ['molds','moulds'],
    ['molded','moulded'], ['molding','moulding']
  ]);
  const searchSingulars = new Map([
    ['metres','metre'], ['millimetres','millimetre'], ['centimetres','centimetre'],
    ['litres','litre'], ['millilitres','millilitre'],
    ['grams','gram'], ['kilograms','kilogram'],
    ['filaments','filament'], ['spools','spool'], ['rolls','roll'],
    ['reels','reel'], ['packs','pack'], ['bundles','bundle'],
    ['colours','colour'], ['fibres','fibre'], ['moulds','mould']
  ]);
  function normalizeSearchText(value) {
    // Shared comparison form only: preserve the original input and listing text.
    // Treat hyphens, Unicode dashes and surrounding whitespace as word spaces.
    return String(value ?? '').replace(/[\p{Dash_Punctuation}\u2212\u00ad]/gu,' ')
      .replace(/\s+/gu,' ').trim().toLowerCase()
      .replace(/[\p{L}\p{N}_]+/gu, word => {
        const spelling=searchSpellings.get(word) || word;
        return searchSingulars.get(spelling) || spelling;
      });
  }
  function terms(query) {
    // Compile once per filter, then reuse for every loaded variant. OR binds
    // tighter than AND: PLA OR PETG silk means (PLA OR PETG) AND silk.
    const tokens = [];
    const invalid = (message='Check the search logic: an operator needs a search term.') => [{type:'invalid',message}];
    if (String(query || '').length > maxQueryLength) return invalid('Maximum 512 characters per search field.');
    const source = normalizeSearchText(query);
    let index = 0;
    while (index < source.length) {
      const char = source[index];
      if (/\s/.test(char)) { index++; continue; }
      if ('()!'.includes(char)) {
        tokens.push({type:char === '!' ? 'NOT' : char}); index++; continue;
      }
      let value = '', quoted = false;
      while (index < source.length && !/\s/.test(source[index]) && !'()!'.includes(source[index])) {
        if (source[index] === '"') {
          quoted = true; index++;
          // An unfinished quote treats the rest as a phrase while typing.
          while (index < source.length && source[index] !== '"') value += source[index++];
          if (source[index] === '"') index++;
        } else value += source[index++];
      }
      const operator = value.toUpperCase();
      if (!quoted && ['AND','OR','NOT'].includes(operator)) tokens.push({type:operator});
      else if (value) {
        // Each % requires at least one character, including whitespace.
        const pattern = value.split('%').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]+');
        // Plain terms and phrases match complete words. Wildcards explicitly
        // consume extra characters, while the full pattern keeps word boundaries.
        tokens.push(value.includes('%') ? {type:'term',wildcard:Array.from(value)} :
          {type:'term',pattern:new RegExp(`(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`,'iu')});
      } else return invalid('Enter some text inside the quotation marks.');
    }
    const output = [], operators = [];
    const precedence = {AND:1, OR:2, NOT:3};
    let needsOperand = true;
    function pushOperator(type) {
      while (operators.length && operators.at(-1) !== '(' && precedence[operators.at(-1)] >= precedence[type]) {
        output.push({type:operators.pop()});
      }
      operators.push(type);
    }
    for (const token of tokens) {
      if (token.type === 'term' || token.type === '(' || token.type === 'NOT') {
        if (!needsOperand) pushOperator('AND');
        if (token.type === 'term') { output.push(token); needsOperand = false; }
        else { operators.push(token.type); needsOperand = true; }
      } else if (token.type === ')') {
        if (needsOperand) return invalid('Enter a search term before the closing bracket.');
        while (operators.length && operators.at(-1) !== '(') output.push({type:operators.pop()});
        if (operators.pop() !== '(') return invalid('Unexpected closing bracket: remove it or add an opening bracket.');
        needsOperand = false;
      } else {
        if (needsOperand) return invalid();
        pushOperator(token.type); needsOperand = true;
      }
    }
    if (!tokens.length) return [];
    if (needsOperand) return invalid();
    while (operators.length) {
      const type = operators.pop();
      if (type === '(') return invalid('Missing closing bracket: add ) to complete the group.');
      output.push({type});
    }
    return output;
  }
  function attachClearInput(input, button) {
    const sync=()=>{button.hidden=!input.value;};
    input.addEventListener('input',sync);
    button.addEventListener('click',()=>{
      input.value='';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.focus();
    });
    sync();
    return sync;
  }
  function queryError(query) {
    if (String(query || '').length > maxQueryLength) return 'Maximum 512 characters per search field.';
    if ((String(query || '').match(/"/g) || []).length % 2) return 'Missing closing quotation mark: add " to complete the phrase.';
    return terms(query).find(token => token.type === 'invalid')?.message || '';
  }
  function attachQueryValidation(input, error) {
    function clear() {
      error.textContent=''; error.hidden=true;
      input.setAttribute('aria-invalid','false');
    }
    clear();
    input.addEventListener('input',clear);
    return () => {
      const message=queryError(input.value);
      error.textContent=message; error.hidden=!message;
      input.setAttribute('aria-invalid',String(Boolean(message)));
      return !message;
    };
  }
  function wildcardMatches(text, pattern) {
    // Rolling dynamic programming: O(text length * pattern length) work,
    // O(pattern length) memory, with no regex backtracking or recursion.
    const chars=Array.from(text), size=pattern.length;
    let previous=new Uint8Array(size+1), current=new Uint8Array(size+1);
    const word=char => char !== undefined && /[\p{L}\p{N}_]/u.test(char);
    for (let index=0;index<chars.length;index++) {
      previous[0]=!word(chars[index-1]);
      current[0]=0;
      for (let part=1;part<=size;part++) {
        current[part]=pattern[part-1] === '%'
          ? previous[part-1] || previous[part]
          : previous[part-1] && chars[index] === pattern[part-1];
      }
      if (current[size] && !word(chars[index+1])) return true;
      [previous,current]=[current,previous];
    }
    return false;
  }
  function matches(label, expression) {
    const text = normalizeSearchText(label);
    const stack = [];
    for (const token of expression) {
      // Retain compatibility with callers supplying simple fragment arrays.
      if (typeof token === 'string') stack.push(text.toLowerCase().includes(token.toLowerCase()));
      else if (token.type === 'term') stack.push(token.wildcard ? wildcardMatches(text,token.wildcard) : token.pattern.test(text));
      else if (token.type === 'NOT') stack.push(!stack.pop());
      else if (token.type === 'AND' || token.type === 'OR') {
        const right = stack.pop(), left = stack.pop();
        stack.push(token.type === 'AND' ? left && right : left || right);
      } else return false;
    }
    return stack.every(Boolean);
  }
  function isMissingListing(source) {
    if(typeof source!=='string') {
      const title=source.querySelector('#mainContent [data-testid^="dp-error-banner-container-title-"]');
      return !!title && /^we looked everywhere!?$/i.test(title.textContent.trim()) && /looks like this page is missing\./i.test(title.parentElement?.textContent || '');
    }
    // Match rendered error content only. Translation dictionaries and recently
    // viewed recommendations on this page must never count as listing data.
    const markup=source.replace(/<(script|style|template|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
    const title=/<h[12]\b[^>]*data-testid\s*=\s*(?:"dp-error-banner-container-title-[^"]*"|'dp-error-banner-container-title-[^']*'|dp-error-banner-container-title-[^\s>]+)[^>]*>([\s\S]*?)<\/h[12]\s*>/i.exec(markup);
    return !!title && /^we looked everywhere!?$/i.test(title[1].replace(/<[^>]*>/g,' ').trim()) && /looks like this page is missing\./i.test(markup.slice(title.index,title.index+1500).replace(/<[^>]*>/g,' '));
  }
  return { getBannerOffer,withBannerOffers,isMissingListing, couponLabel, matchingAverage, trimPriceNote, withVolumePricing, spoolLabel, totalEstimate, getCoupon, compareSpool, compareSpoolOrder, formatCurrency, spoolEstimate, spoolTooltip, displaySpool, displayTotal, priceTooltip, getPostage, withPostage, comparePrice, getRows, getSingleItemRows, withCurrentAvailability, currentAvailability, selectedVariant, isAuctionListing, hasFilamentText, listingFilamentInfo, ambiguousFilamentTypes, formatQueryInput, attachQueryFormatting, normalizeSearchText, queryError, attachQueryValidation, attachClearInput, terms, matches };
})();
