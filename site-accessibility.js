/* PGM accessibility enhancements: semantic tabs, roving keyboard focus and screen-reader state. */
(() => {
  'use strict';

  const nav = document.getElementById('mainTabs');
  if (!nav) return;

  const tabs = () => [...nav.querySelectorAll('.tab[data-view]')];
  const panelFor = (tab) => document.getElementById(tab?.dataset.view || '');

  function syncTabs() {
    const list = tabs();
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-label', '監視画面の切り替え');
    nav.setAttribute('aria-orientation', 'horizontal');

    list.forEach((tab) => {
      const panel = panelFor(tab);
      if (!panel) return;
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      const selected = tab.classList.contains('active');
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;

      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id || (tab.id = 'pgm-tab-' + tab.dataset.view));
      panel.setAttribute('aria-hidden', String(!selected));
      panel.tabIndex = 0;
    });
  }

  nav.addEventListener('click', (event) => {
    if (!event.target.closest('.tab[data-view]')) return;
    syncTabs();
  });

  // Capture at document level so keyboard navigation remains reliable even
  // when responsive/layout scripts wrap or move the tab buttons.
  document.addEventListener('keydown', (event) => {
    const origin = event.target instanceof Element ? event.target : null;
    const current = origin?.closest('.tab[data-view]');
    if (!current || !nav.contains(current)) return;

    const list = tabs().filter((tab) => {
      const wrapper = tab.closest('.tab-item');
      return !tab.hidden && !wrapper?.hidden && getComputedStyle(tab).display !== 'none';
    });
    const index = list.indexOf(current);
    if (index < 0 || list.length < 2) return;

    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % list.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + list.length) % list.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = list.length - 1;
    else return;

    event.preventDefault();
    event.stopPropagation();
    const target = list[next];
    target.focus();
    target.click();
    syncTabs();
  }, true);

  syncTabs();
})();
