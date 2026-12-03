/**
 * gauge.js (水尺): anonymous visit counts for the studio's small sites, sent to the studio's own Umami
 * (流域, HOST below). Copy this file into a site and load it before the site's own script:
 *
 *   <script src="/gauge.js" data-site="<website id>" data-domains="example.vercel.app"></script>
 *
 * - data-site is the site's id in Umami; every other data-* attribute is handed to Umami's tracker as it is
 *   (data-domains keeps previews and localhost out of the numbers; data-exclude-hash, data-tag, ...)
 * - no cookies, nothing that identifies a person
 * - opening any page once with ?notrack leaves this device out from then on; ?notrack=0 brings it back
 * - a browser driven by a program (navigator.webdriver: the link-preview and safety crawlers that open a link right
 *   after it is posted, automated tests) is not counted
 * - gauge.track('play_start', { track: 'hymn' })   an event; calls made before the tracker has loaded are kept and sent
 * - gauge.view('/p/05')                            a page view for a screen that has no address of its own
 * - gauge.tag(url, 'share')                        the same link with utm_source=share, for share buttons
 * - a click on a link to another site is counted as `outbound` with the host it goes to (links that carry their
 *   own data-umami-event are counted under that name instead)
 * Counting never throws and never holds the page up.
 */
(() => {
  const HOST = 'https://xiaokuang-watershed.vercel.app';
  const me = document.currentScript;
  const config = me ? { ...me.dataset } : {};
  const site = config.site;
  delete config.site;

  try {
    const m = /[?&]notrack(?:=([^&#]*))?(?=&|#|$)/.exec(location.search);
    if (m && m[1] === '0') localStorage.removeItem('umami.disabled');
    else if (m) localStorage.setItem('umami.disabled', '1');
  } catch (e) { /* storage is off: nothing to remember */ }

  // programs, not visitors: social sites open a freshly posted link in a driven browser to preview and check it
  let robot = false;
  try { robot = navigator.webdriver === true; } catch (e) { /* unknown: count it */ }

  const waiting = [];
  const send = (args) => {
    try {
      if (window.umami) window.umami.track(...args);
      else if (site && !robot && waiting.length < 30) waiting.push(args);
    } catch (e) { /* never break the page */ }
  };

  window.gauge = {
    track: (name, data) => send(data ? [name, data] : [name]),
    view: (path) => send([(p) => ({ ...p, url: location.origin + path, title: path })]),
    tag: (url, source, medium, campaign) => {
      try {
        const u = new URL(url, location.href);
        Object.entries({ source, medium, campaign }).forEach(([k, v]) => { if (v) u.searchParams.set(`utm_${k}`, v); });
        return u.href;
      } catch (e) {
        return url;
      }
    },
  };
  if (!site || robot) return;

  const s = document.createElement('script');
  s.async = true;
  s.src = `${HOST}/script.js`;
  s.dataset.websiteId = site;
  Object.entries(config).forEach(([k, v]) => { s.dataset[k] = v; });
  s.onload = () => waiting.splice(0).forEach(send);
  document.head.append(s);

  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || !/^https?:$/.test(a.protocol) || a.host === location.host || a.hasAttribute('data-umami-event')) return;
    window.gauge.track('outbound', { to: a.host, path: a.pathname });
  }, true);
})();
