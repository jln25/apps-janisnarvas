/* ==========================================================================
   theme.js — shared light/dark theme handling for every app on this site
   Loaded by each app's index.html before its own script.

   Behaviour: follow the OS setting by default; a manual choice overrides it
   and is remembered. Stored under one key so switching apps keeps the theme.
   ========================================================================== */

(() => {
  const STORAGE_KEY = 'appsJanisNarvas.theme'; // 'light' | 'dark' | absent = follow system
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  function stored() {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch {
      return null; // private browsing with storage disabled
    }
  }

  function activeTheme() {
    return stored() || (media.matches ? 'dark' : 'light');
  }

  const SUN_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  const MOON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  function apply(theme) {
    root.dataset.theme = theme;
    // Lets the browser style form controls and scrollbars to match.
    root.style.colorScheme = theme;
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      const dark = theme === 'dark';
      btn.innerHTML = dark ? SUN_SVG : MOON_SVG;
      btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('aria-pressed', String(dark));
    });
  }

  // Applied immediately (script is loaded in <head>) so there is no light flash.
  apply(activeTheme());

  // Track the OS while the user has not made an explicit choice.
  media.addEventListener('change', () => {
    if (!stored()) apply(activeTheme());
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-toggle]');
    if (!btn) return;
    const next = activeTheme() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage unavailable; theme still applies for this page */ }
    apply(next);
  });

  // Toggle buttons may be created after this script runs (e.g. by nav.js).
  document.addEventListener('DOMContentLoaded', () => apply(activeTheme()));
  document.addEventListener('site:nav-rendered', () => apply(activeTheme()));
})();
