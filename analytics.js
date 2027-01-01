'use strict';

(() => {
  // Only the public GitHub Pages site should contribute traffic.
  if (location.origin !== 'https://dain.github.io' || (location.pathname !== '/modern-trino' && !location.pathname.startsWith('/modern-trino/'))) return;
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;

  // Load PostHog only once the document is complete so array.js never misses
  // DOMContentLoaded and leaves queued events unflushed.
  function loadPostHog() {
    const sdk = document.createElement('script');
    sdk.src = 'https://us-assets.i.posthog.com/static/array.js';
    sdk.crossOrigin = 'anonymous';
    sdk.async = true;
    sdk.onload = () => {
      const posthog = window.posthog;
      if (!posthog?.init) return;
      // Public ingestion token. Never put a personal API key here.
      posthog.init('phc_D8sz7u8ftFauDiAWdHJ9ciwUk9CpJjwxXjRYxR8hPFFr', {
        api_host: 'https://us.i.posthog.com',
        defaults: '2026-08-30',
        person_profiles: 'identified_only',
        cookieless_mode: 'always',
        disable_session_recording: true,
        disable_surveys: true,
        autocapture: false,
        // Benchmark controls use replaceState without loading a new page.
        capture_pageview: true,
        capture_pageleave: true,
      });

      document.addEventListener('click', event => {
        const download = event.target.closest('a[download]');
        if (download) {
          posthog.capture('benchmark_downloaded', {file: download.pathname.split('/').pop()});
          return;
        }
        const query = event.target.closest('button[data-query][aria-expanded="true"]');
        const explorer = query?.closest('.explorer');
        if (explorer) {
          posthog.capture('benchmark_query_opened', {
            explorer: explorer.id,
            suite: explorer.querySelector('[id$="suite"] button[aria-pressed="true"]')?.value,
            query_id: query.dataset.query,
            comparison: explorer.querySelector('select[id$="against"]')?.value,
            configuration: explorer.querySelector('select[id$="shape"], #processor')?.value,
          });
        }
      });
    };
    document.head.append(sdk);
  }

  if (document.readyState === 'complete') loadPostHog();
  else window.addEventListener('load', loadPostHog, {once: true});
})();
