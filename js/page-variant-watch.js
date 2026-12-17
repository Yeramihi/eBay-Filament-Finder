// Runs in eBay's page world so it can observe SPA variant changes made through
// history.pushState/replaceState. It never reads or fetches seller content.
(() => {
  'use strict';
  const eventName = 'ebay-finder-variant-url-change';
  const urlAttribute = 'data-ebay-finder-variant-url';
  let lastHref = '';
  const notify = () => {
    const href = location.href;
    if (href === lastHref) return;
    lastHref = href;
    // A DOM attribute bridges Chrome's MAIN and isolated extension worlds.
    document.documentElement?.setAttribute(urlAttribute, href);
    window.dispatchEvent(new Event(eventName));
  };
  if (document.documentElement) notify();
  else document.addEventListener('DOMContentLoaded', notify, {once:true});

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    if (typeof original !== 'function') continue;
    history[method] = function (...args) {
      const result = Reflect.apply(original, this, args);
      notify();
      return result;
    };
  }
  window.addEventListener('popstate', notify);
  // eBay sometimes replaces its history methods after document_start. Polling
  // in MAIN world keeps the bridge reliable even if those wrappers are lost.
  const timer = window.setInterval(notify, 100);
  window.addEventListener('pagehide', () => window.clearInterval(timer), {once:true});
})();
