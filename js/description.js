// Retrieve only the seller supplied description. Keep a safe, structural HTML
// representation for the model; derive plain text only for local evidence.
globalThis.EbayDescription=(()=>{
  const entityMap={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",times:'×',ndash:'–',mdash:'—'};
  function decode(value){return String(value||'').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(all,key)=>{if(key[0]==='#'){const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));try{return n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';}catch{return ' ';}}return entityMap[key.toLowerCase()]??all;});}
  function sanitize(html){return String(html||'').replace(/<!--[\s\S]*?-->/g,' ')
    .replace(/<(script|style|template|noscript|object|embed|form|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
    .replace(/<(?:script|style|template|noscript|object|embed|form|iframe)\b[^>]*\/?>/gi,' ')
    .replace(/\s(on[a-z]+|srcdoc|style)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,'')
    .replace(/\s(href|src|xlink:href)\s*=\s*(["'])\s*javascript:[\s\S]*?\2/gi,'')
    .replace(/\s(href|src|xlink:href)\s*=\s*javascript:[^\s>]*/gi,'');}
  function text(html){return decode(String(html||'').replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
    .replace(/<\/(?:td|th)\s*>/gi,' | ').replace(/<\/(?:tr|table)\s*>/gi,'\n')
    .replace(/<\/(?:p|div|section|h[1-6]|li|ul|ol)\s*>/gi,'\n').replace(/<br\b[^>]*>/gi,'\n').replace(/<[^>]*>/g,' '))
    .split(/\n/).map(line=>line.replace(/[ \t\r]+/g,' ').trim()).filter(Boolean).join('\n');}
  const pending=new Map();
  async function load(value){const url=new URL(value);if(url.protocol!=='https:'||!/(?:^|\.)ebaydesc\.com$/i.test(url.hostname))throw Error('Unsupported seller description URL.');
    if(!pending.has(url.href))pending.set(url.href,(async()=>{const response=await fetch(url.href,{credentials:'omit',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Seller description returned HTTP '+response.status);return sanitize(await response.text());})().finally(()=>pending.delete(url.href)));
    return pending.get(url.href);}
  async function enrich(rows){const sources=[...new Set(rows.filter(row=>!row.sellerDescriptionLoaded).map(row=>row.listingDescriptionUrl).filter(Boolean))],descriptions=new Map(),errors=new Map();
    await Promise.all(sources.map(async url=>{try{descriptions.set(url,await load(url));}catch(error){errors.set(url,String(error?.message||'Description retrieval failed'));}}));
    return rows.map(row=>descriptions.has(row.listingDescriptionUrl)?{...row,listingDescription:descriptions.get(row.listingDescriptionUrl),sellerDescriptionLoaded:true,descriptionRetrieval:{status:'loaded',url:row.listingDescriptionUrl}}:errors.has(row.listingDescriptionUrl)?{...row,descriptionRetrieval:{status:'failed',url:row.listingDescriptionUrl,error:errors.get(row.listingDescriptionUrl)}}:{...row,descriptionRetrieval:{status:row.listingDescription?'page-content':'missing',url:row.listingDescriptionUrl||''}});}
  return {sanitize,text,load,enrich};
})();
