(() => {
  'use strict';
  const input = document.getElementById('guide-search');
  if (!input) return;
  const results = document.getElementById('guide-search-results');
  const status = document.getElementById('guide-search-status');
  const sections = [...document.querySelectorAll('main > section[id]')];
  const links = [...document.querySelectorAll('nav > a[href^="#"]')];
  const entries = sections.map(section => ({
    section,
    title: section.querySelector('h2').textContent,
    text: section.textContent.replace(/\s+/g, ' ').trim()
  }));
  input.addEventListener('input', () => {
    const terms = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    results.replaceChildren();
    results.hidden = !terms.length;
    status.textContent = '';
    if (!terms.length) return;
    const matches = entries.filter(entry => terms.every(term => entry.text.toLowerCase().includes(term)));
    status.textContent = matches.length ? `${matches.length} matching section${matches.length === 1 ? '' : 's'}` : 'No matching sections. Try fewer words or a different term.';
    for (const entry of matches) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${entry.section.id}`;
      link.textContent = entry.title;
      const snippet = document.createElement('span');
      const index = entry.text.toLowerCase().indexOf(terms[0]);
      const start = Math.max(0, index - 45);
      snippet.textContent = `${start ? '…' : ''}${entry.text.slice(start, start + 150)}${entry.text.length > start + 150 ? '…' : ''}`;
      link.append(snippet);
      link.addEventListener('click', () => {
        for (const panel of entry.section.querySelectorAll('details')) {
          if (terms.some(term => panel.textContent.toLowerCase().includes(term))) panel.open = true;
        }
        entry.section.tabIndex = -1;
        entry.section.focus({preventScroll: true});
      });
      item.append(link);
      results.append(item);
    }
  });
  let scheduled = false;
  function updateCurrentSection() {
    scheduled = false;
    const offset = document.querySelector('header').getBoundingClientRect().height + 24;
    let current = null;
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= offset) current = section.id;
    }
    if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = sections.at(-1)?.id;
    for (const link of links) {
      if (link.getAttribute('href') === `#${current}`) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }
  function scheduleUpdate() {
    if (!scheduled) {
      scheduled = true;
      window.requestAnimationFrame(updateCurrentSection);
    }
  }
  window.addEventListener('scroll', scheduleUpdate, {passive: true});
  window.addEventListener('resize', scheduleUpdate);
  window.addEventListener('load', scheduleUpdate);
  document.addEventListener('toggle', scheduleUpdate, true);
  updateCurrentSection();
})();
