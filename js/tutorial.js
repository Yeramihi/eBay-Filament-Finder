globalThis.EbayTutorial = (() => {
  'use strict';
  let closeActive;
  function start(root, launcher) {
    closeActive?.();
    const listing = location.pathname.startsWith('/itm/');
    const steps = listing ? [
      ['Check the selected listing', '.finder-results', 'The finder reads this listing automatically. Check that the material, diameter, spool weight and stock match what you need.'],
      ['Filter variants', '.finder-toolbar', 'Enter a material or colour, then choose Apply filters. Your existing filters are kept until you change them.', '.apply-filters', 'click'],
      ['Compare prices', '.finder-sort select', 'Choose Individual purchase, Bulk: item price, or Bulk: minimum spend required. Use ↑ or ↓ to choose the sorting direction. Bulk minimum spend sorts by the full qualifying order total.', '.finder-sort-direction', 'click'],
      ['Verify before buying', '.finder-results', 'Inspect ⓘ for calculations and coupon conditions. Select an available variant, check the eBay options, and confirm quantity, delivery and the final basket total. The tutorial never buys anything.']
    ] : [
      ['Find your cheapest filament', '.finder-toggle-row', 'Start from an eBay filament search. This tutorial highlights the real finder controls. Use them directly, or choose Next to explore. Exit is always available.'],
      ['Collect listing variants', '.scan', 'Automatic scan is enabled by default. If scanning is already running, choose Next. Otherwise click Scan to start or resume it. Your saved mode is used; Mixed mode may switch tabs. Return here to continue. The tutorial itself does not start scans.', '.scan', 'click'],
      ['Wait for useful results', '.scan-status', 'Wait for scanning to finish, or use Stop when you have enough results. Check Could not check for gaps. Choose Next when ready. Closing the tutorial does not stop a scan; Stop or Esc does.'],
      ['Narrow your choices', '.finder-toolbar', 'For example, enter yellow PLA in Variant, then choose Apply filters. Leave Listing empty unless you want a particular brand or title. Verify diameter and weight in the actual listing.', '.apply-filters', 'click'],
      ['Put the lowest price first', '.finder-sort select', 'Choose Individual purchase for one item, Bulk: item price to compare per-item offer prices, or Bulk: minimum spend required to compare full qualifying order totals. Use ↑ for low-to-high or ↓ for high-to-low. Check the minimum order line on tiles.', '.finder-sort-direction', 'click'],
      ['Inspect the cheapest matches', '.finder-results', 'Check the first in-stock matches and open ⓘ for the calculation. Compare equivalent pack weights. Unknown postage (⚠), coupon eligibility and old saved prices can change which deal is cheapest.'],
      ['Open the listing and verify', '.finder-results', 'Click an entry or photo to open its selected variant. Confirm material, diameter, weight, stock and quantity on eBay. Apply any coupon yourself and verify delivery and the final basket total before buying. This ends the tutorial on this page.']
    ];
    const host = document.createElement('div');
    host.setAttribute('popover','manual');
    host.style.cssText = 'position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;overflow:visible!important;pointer-events:none!important;color:#18212f!important;';
    const ui = host.attachShadow({mode:'open'});
    ui.innerHTML = `<style>
      *{box-sizing:border-box}.spot{position:fixed;border:3px solid #fbbf24;border-radius:8px;box-shadow:0 0 0 200vmax #081628b8;pointer-events:none}.card{position:fixed;width:min(360px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;padding:20px;background:white;color:#18212f;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 10px 40px #0005;font:14px/1.5 system-ui;pointer-events:auto}h2{font-size:20px;line-height:1.3;margin:8px 0}p{margin:12px 0}.progress{font-size:12px;color:#52667b}.buttons{display:flex;flex-wrap:wrap;gap:8px}button{font:600 14px system-ui;padding:9px 12px;border:1px solid #9badc0;border-radius:6px;background:#f1f5f9;color:#17365d;cursor:pointer}button:last-child{background:#17365d;color:white}button:disabled{opacity:.5;cursor:default}:focus-visible{outline:3px solid #d88c00;outline-offset:3px}.missing{color:#795300;font-size:12px}[hidden]{display:none}
      </style><div class="spot"></div><section class="card" role="dialog" aria-modal="false" aria-labelledby="tutorial-title"><div class="progress"></div><h2 id="tutorial-title" tabindex="-1"></h2><p class="copy"></p><p class="missing" hidden>This control is not visible yet. You can continue or exit and try again after results load.</p><div class="buttons"><button type="button">Exit tutorial</button><button type="button">Back</button><button type="button">Next</button></div></section>`;
    document.documentElement.append(host);
    host.showPopover();
    const [exit, back, next] = ui.querySelectorAll('button');
    const card = ui.querySelector('.card'), spot = ui.querySelector('.spot');
    let index = 0, frame, unlisten = () => {}, closed = false;
    function close() {
      if (closed) return;
      closed = true;
      unlisten();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('keydown', keydown, true);
      observer.disconnect();
      host.remove();
      if (launcher.isConnected) launcher.focus();
      if (closeActive === close) closeActive = undefined;
    }
    closeActive = close;
    function position() {
      frame = undefined;
      if (!root.host.isConnected) { close(); return; }
      const target = root.querySelector(steps[index][1]);
      const rect = target?.getBoundingClientRect();
      const visible = rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
      spot.hidden = !visible;
      ui.querySelector('.missing').hidden = !!visible;
      const left = visible ? Math.max(4,rect.left - 4) : 8;
      const top = visible ? Math.max(4,rect.top - 4) : 8;
      Object.assign(spot.style,{left:`${left}px`,top:`${top}px`,width:`${visible ? Math.max(0,Math.min(innerWidth-4,rect.right+4)-left) : innerWidth-16}px`,height:`${visible ? Math.max(0,Math.min(innerHeight-4,rect.bottom+4)-top) : innerHeight-16}px`});
      // With no target, keep the page dimmed while showing the fallback message.
      spot.hidden = false;
      if (!visible) Object.assign(spot.style,{width:'0px',height:'0px',border:'0'});
      else spot.style.border = '';
      const width = card.getBoundingClientRect().width;
      let x = visible && left >= width + 24 ? left-width-12 : visible && rect.right+width+24 <= innerWidth ? rect.right+12 : 12;
      let y = visible && x === 12 && rect.bottom+card.offsetHeight+24 <= innerHeight ? rect.bottom+12 : 12;
      card.style.left = `${Math.max(12,Math.min(x,innerWidth-width-12))}px`;
      card.style.top = `${Math.max(12,Math.min(y,innerHeight-card.offsetHeight-12))}px`;
    }
    function schedule() { if (!frame && !closed) frame = requestAnimationFrame(position); }
    function show() {
      unlisten();
      const [title,selector,copy,action,event] = steps[index];
      if (selector === '.finder-toolbar' && root.querySelector('.finder-toolbar')?.hidden) root.querySelector('.finder-toggle')?.click();
      const target = root.querySelector(selector);
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
      ui.querySelector('.progress').textContent = `Tutorial · ${index+1} of ${steps.length}`;
      ui.querySelector('h2').textContent = title;
      ui.querySelector('.copy').textContent = copy;
      back.disabled = index === 0;
      next.textContent = index === steps.length-1 ? 'Finish' : 'Next';
      const control = action && root.querySelector(action);
      const advance = () => { index++; show(); };
      if (control) control.addEventListener(event, advance, {once:true});
      unlisten = () => control?.removeEventListener(event,advance);
      position();
      ui.querySelector('h2').focus({preventScroll:true});
    }
    function keydown(event) {
      if (event.key === 'Escape') {
        // Preserve the scan's Escape-to-stop handler on the same window.
        close();
      }
    }
    exit.addEventListener('click',close);
    back.addEventListener('click',()=>{if(index>0){index--;show();}});
    next.addEventListener('click',()=>{if(index===steps.length-1)close();else{index++;show();}});
    window.addEventListener('resize',schedule);
    window.addEventListener('scroll',schedule,true);
    window.addEventListener('keydown',keydown,true);
    const observer = new MutationObserver(schedule);
    observer.observe(root,{subtree:true,childList:true,attributes:true});
    EbayRuntime.onDispose(close);
    show();
  }
  return {start};
})();
