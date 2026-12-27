// `/get`, the page a link sends a phone through to its store: ads, and the bio links
// on X, Instagram and Facebook. A file rather than an inline script because the site's
// CSP allows none.
//
// Each store takes the campaign its own way. Play reads the UTM tags from its install
// referrer. The App Store reads only `ct`, and only beside the provider token `pt`.
// A visit with no tags goes on untagged, so the stores count it as organic, never as
// an ad. (Until 2026-11 an untagged visit was credited to paid Facebook, for July's
// bridge-versus-direct test, which has ended.)
(() => {
  const PLAY = 'https://play.google.com/store/apps/details?id=news.zuhd.app';
  const IOS = 'https://apps.apple.com/app/id6760964753';
  // App Store Connect's provider token, public in every campaign link (App Analytics,
  // Campaigns, Generate a Campaign Link). One value for every app on the account.
  const APPLE_PROVIDER_TOKEN = '2189605';
  // Apple takes campaign tokens of up to 30 characters.
  const APPLE_CAMPAIGN_LIMIT = 30;
  const badgesOnly = document.currentScript?.hasAttribute('data-store-links');
  const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];
  if (!badgesOnly) UTM_KEYS.push('utm_content', 'utm_term');
  const SAFE = /^[\w.~-]{1,100}$/;

  // The first value of each tag only: Instagram appends its own tags to a bio link,
  // and nothing else in the query (fbclid and the like) goes to a store.
  const params = new URLSearchParams(location.search);
  const tags = new URLSearchParams();
  for (const key of UTM_KEYS) {
    const value = params.get(key);
    if (value && SAFE.test(value)) tags.set(key, value);
  }
  // The short label on internal routes never carries a click or reader ID.
  const via = params.get('via')
  const valid = /^gs-zuhd-news-[a-z]{2}-[0-9]{2}$/
  if (badgesOnly && via && valid.test(via) && ![...params.keys()].some(key => key.startsWith('utm_'))) {
    tags.set('utm_source', 'google')
    tags.set('utm_medium', 'cpc')
    tags.set('utm_campaign', via)
  }
  const referrer = tags.toString();
  const playUrl = referrer ? `${PLAY}&referrer=${encodeURIComponent(referrer)}` : PLAY;
  const campaign = tags.get('utm_campaign');
  const iosUrl =
    APPLE_PROVIDER_TOKEN && campaign
      ? `${IOS}?pt=${APPLE_PROVIDER_TOKEN}&ct=${encodeURIComponent(campaign.slice(0, APPLE_CAMPAIGN_LIMIT))}&mt=8`
      : IOS;

  const search = campaign && valid.test(campaign) && tags.get('utm_source') === 'google' && tags.get('utm_medium') === 'cpc'
  function count(store) {
    if (!search) return
    // Store navigation must work even when reporting is unavailable.
    try {
      void fetch('/api/engagement', { method: 'POST', credentials: 'omit', referrerPolicy: 'origin',
        keepalive: true, body: `${store}/${campaign}` }).catch(() => {})
    } catch {}
  }

  if (search) {
    const clicked = (event) => {
      if (event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1)) return
      const link = event.target.closest?.('a[href]')
      if (link?.href === playUrl) count('android')
      if (link?.href === iosUrl || link?.href === iosUrl.replace('/app/id', '/us/app/zuhd-news/id')) count('ios')
    }
    for (const type of ['click', 'auxclick']) document.addEventListener(type, clicked)
  }

  // The homepage offers the same stores but must never auto-redirect. Only
  // decorate our own links. Prompts mounted by the map can appear later.
  if (badgesOnly) {
    if (!campaign) return;
    const decorate = (link) => {
      if (!link) return;
      if (link.href === PLAY) link.href = playUrl;
      else if (link.href === 'https://apps.apple.com/us/app/zuhd-news/id6760964753' && campaign) {
        link.search = new URL(iosUrl).search;
      } else if (link.getAttribute('href') === '/get') {
        link.href = `/get?${referrer}`;
      } else if (search && link.origin === location.origin && link.getAttribute('href')?.startsWith('/')
        && /^\/(?:$|(?:a|day|explore|country|topic|category|entity|archive|world-news-map-[a-z]{2})(?:\/|$))/.test(link.pathname)) {
        const url = new URL(link.href)
        if (![...url.searchParams.keys()].some(key => key === 'via' || key.startsWith('utm_'))) {
          url.searchParams.set('via', campaign)
          link.href = url.href
        }
      }
    };
    document.querySelectorAll('a[href]').forEach(decorate);
    const beforeOpen = (event) => decorate(event.target.closest?.('a[href]'));
    for (const type of ['click', 'auxclick', 'contextmenu']) {
      document.addEventListener(type, beforeOpen, true);
    }
    return;
  }

  // Loaded from <head> and not deferred, so a phone goes to its store before the
  // body paints. Desktop and unknown clients fall through to both buttons.
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document); // iPadOS desktop-mode
  if (/Android/i.test(ua)) { count('android'); location.replace(playUrl); }
  else if (isIOS) { count('ios'); location.replace(iosUrl); }

  // A manual click-through is attributed store-side too.
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('play').href = playUrl;
    document.getElementById('ios').href = iosUrl;
  });
})();
