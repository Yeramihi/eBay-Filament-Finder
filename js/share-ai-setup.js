(() => {
  'use strict';
  const button=document.getElementById('download'),status=document.getElementById('status'),progress=document.getElementById('progress');
  function show(state) {
    button.disabled=state==='unavailable'||state==='available';
    button.textContent=state==='available'?'Local model ready':state==='downloading'?'Show download progress':'Download local model';
    status.textContent=state==='available'?'Ready. Subsequent deal posts can use local product details.':state==='unavailable'?'Local AI is not available on this Chrome version or device. You can still share deals normally.':state==='downloading'?'Chrome is already downloading the model. Sharing remains available.':'The model is optional. Click Download local model to let Chrome start the download.';
  }
  EbayShareAttributes.availability().then(show);
  button.addEventListener('click',()=>{
    button.disabled=true;progress.hidden=false;progress.removeAttribute('value');
    status.textContent='Chrome is preparing the local model. You can keep sharing deals on eBay.';
    EbayShareAttributes.download(value=>{if(Number.isFinite(value)){progress.value=value;status.textContent=`Downloading local model: ${new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:0}).format(value)}`;}})
      .then(show).catch(()=>{button.disabled=false;button.textContent='Try download again';status.textContent='Chrome could not prepare the model. You can try again or continue sharing without it.';})
      .finally(()=>{progress.hidden=true;});
  });
})();
