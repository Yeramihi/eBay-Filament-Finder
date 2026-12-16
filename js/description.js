// Read only the seller description; retain table cell and row boundaries.
globalThis.EbayDescription=(()=>{
  function text(html) {
    const entities={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",times:'×',ndash:'–',mdash:'—'};
    return String(html||'').replace(/<!--[\s\S]*?-->/g,' ')
      .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
      .replace(/<\/(?:td|th)\s*>/gi,' | ')
      .replace(/<\/?(?:tr|table|p|div|section|h[1-6]|li)\b[^>]*>|<br\b[^>]*>/gi,'\n')
      .replace(/<[^>]*>/g,' ')
      .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(entity,key)=>{
        if(key[0]==='#'){const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';}
        return entities[key.toLowerCase()]??entity;
      }).split('\n').map(line=>line.replace(/[ \t\r]+/g,' ').trim()).filter(Boolean).join('\n');
  }
  const pending=new Map();
  async function load(value) {
    const url=new URL(value);
    if(url.protocol!=='https:'||!/(?:^|\.)ebaydesc\.com$/i.test(url.hostname))throw Error('Unsupported seller description URL.');
    if(!pending.has(url.href))pending.set(url.href,(async()=>{
      const response=await fetch(url.href,{credentials:'omit',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('Seller description returned HTTP '+response.status);
      return text(await response.text());
    })().finally(()=>pending.delete(url.href)));
    return pending.get(url.href);
  }
  async function enrich(rows) {
    const sources=[...new Set(rows.filter(row=>!row.sellerDescriptionLoaded).map(row=>row.listingDescriptionUrl).filter(Boolean))];
    const descriptions=new Map();
    await Promise.all(sources.map(async url=>{try{descriptions.set(url,await load(url));}catch(error){console.warn('Seller description unavailable:',error.message);}}));
    return rows.map(row=>descriptions.has(row.listingDescriptionUrl)?{...row,listingDescription:descriptions.get(row.listingDescriptionUrl),sellerDescriptionLoaded:true}:row);
  }
  return {text,load,enrich};
})();
