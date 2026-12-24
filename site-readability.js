/* PGM readability controls: persisted, keyboard accessible, no network dependency. */
(() => {
  'use strict';
  const STORAGE_KEY = 'pgm_readability_preferences_v1';
  const SCALE_VALUES = ['standard', 'large', 'xlarge', 'xxlarge'];
  const DEFAULTS = { fontScale: 'standard', highContrast: false };

  function readPreferences() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULTS };
      const saved = JSON.parse(raw);
      return {
        fontScale: SCALE_VALUES.includes(saved?.fontScale) ? saved.fontScale : DEFAULTS.fontScale,
        highContrast: saved?.highContrast === true
      };
    } catch (_) {
      return { ...DEFAULTS };
    }
  }

  function savePreferences(preferences) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)); }
    catch (_) { /* Settings still apply for the current page session. */ }
  }

  function init() {
    const root = document.body;
    const sizeButtons = [...document.querySelectorAll('[data-readability-size]')];
    const contrastButton = document.getElementById('readabilityContrast');
    const feedback = document.getElementById('readabilityFeedback');
    if (!root || !sizeButtons.length || !contrastButton) return;

    const preferences = readPreferences();

    function apply(message = '') {
      root.dataset.pgmFontScale = preferences.fontScale;
      root.dataset.pgmContrast = preferences.highContrast ? 'high' : 'normal';
      sizeButtons.forEach((button) => {
        const selected = button.dataset.readabilitySize === preferences.fontScale;
        button.setAttribute('aria-pressed', String(selected));
      });
      contrastButton.setAttribute('aria-pressed', String(preferences.highContrast));
      contrastButton.textContent = preferences.highContrast ? '✓ 高コントラスト：ON' : '高コントラスト';
      if (feedback) feedback.textContent = message;
    }

    sizeButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const next = button.dataset.readabilitySize;
        if (!SCALE_VALUES.includes(next)) return;
        preferences.fontScale = next;
        savePreferences(preferences);
        const labels = { standard: '標準サイズ', large: '大きめ', xlarge: '特大', xxlarge: '最大サイズ' };
        apply(labels[next] + 'に設定しました');
      });
    });

    contrastButton.addEventListener('click', () => {
      preferences.highContrast = !preferences.highContrast;
      savePreferences(preferences);
      apply(preferences.highContrast ? '高コントラストを有効にしました' : '標準コントラストに戻しました');
    });

    apply();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();