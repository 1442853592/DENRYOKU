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

  function handleTabKeydown(event) {
    const origin = event.target instanceof Element ? event.target : null;
    const current = origin?.closest('#mainTabs .tab[data-view]');
    if (!current) return;

    const list = tabs().filter((tab) => {
      const wrapper = tab.closest('.tab-item');
      return !tab.hidden && !wrapper?.hidden && tab.getClientRects().length > 0;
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

    // The main view controller owns data loading and panel visibility.
    // Normalize selection synchronously as well, so keyboard and pointer
    // activation expose the same ARIA state to assistive technology.
    list.forEach((tab) => {
      const selected = tab === target;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panel = panelFor(tab);
      if (panel) {
        panel.classList.toggle('active', selected);
        panel.setAttribute('aria-hidden', String(!selected));
      }
    });
    syncTabs();

    requestAnimationFrame(() => {
      if (target.isConnected) {
        target.focus();
        syncTabs();
      }
    });
  }

  // Capture before app-level handlers, responsive wrappers, or tab plugins
  // can stop propagation. This covers keyboard input even if focus is nested.
  document.addEventListener('keydown', handleTabKeydown, true);
  nav.addEventListener('click', (event) => {
    if (!event.target.closest('.tab[data-view]')) return;
    syncTabs();
  });

  syncTabs();
})();
