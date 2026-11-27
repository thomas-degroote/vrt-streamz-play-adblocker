// Draait in de pagina zelf (MAIN world) op streamz.be.
// Streamz gebruikt FreeWheel (tv.freewheel.SDK). Reclames spelen in een APART
// <video>-element in .player__adcontainer; de aflevering zelf (blob:, MSE, in
// .player__root) wacht gepauzeerd.
//
// Twee manieren om ze over te slaan, zonder iets te blokkeren (dus geen
// adblock-detectie):
//   1. Spoel het reclame-element naar het einde. FreeWheel krijgt een 'ended'
//      en gaat door naar de volgende reclame of de aflevering.
//   2. We haken in op FreeWheel zelf. Zo weten we wanneer een reclameblok
//      (pre-, mid- of postroll) speelt. Speelt de reclame na 1,5 s nog
//      steeds, dan vragen we FreeWheel zelf om ze over te slaan
//      (slot.skipCurrentAd()).
(() => {
  const TAG = '[Streamz adblock]';
  const log = (...args) => console.log(TAG, ...args);

  // Statistieken: stats-bridge.js (isolated world) geeft dit door aan de extensie.
  let lastReport = 0;
  function report(seconds) {
    if (!(seconds > 0.5) || seconds > 600) return;
    lastReport = Date.now();
    document.dispatchEvent(
      new CustomEvent('vrtadb:stat', { detail: JSON.stringify({ site: 'streamz', seconds, ads: 1 }) })
    );
  }
  const counted = new WeakMap(); // video -> src die al geteld is

  const AD_HOST = /(^|\.)(medialaancdn\.be|fwmrm\.net|2mdn\.net|gvt1\.com|doubleclick\.net)$/;
  const AD_PATH = /preroll|midroll|postroll|\/ads?\//i;

  // Klassieke herkenning op adres: werkt ook als het haken op FreeWheel mislukt.
  function srcLooksLikeAd(v) {
    const src = v.currentSrc || v.src || '';
    if (!src || src.startsWith('blob:')) return false;
    try {
      const u = new URL(src);
      return AD_HOST.test(u.hostname) || AD_PATH.test(u.pathname);
    } catch {
      return false;
    }
  }

  // ---------- FreeWheel-status ----------
  const activeSlots = new Map(); // slot -> starttijd
  const VIDEO_SLOT = new Set(['PREROLL', 'MIDROLL', 'POSTROLL', 'PAUSE_MIDROLL'].map((s) => s.toLowerCase()));

  // Streamz speelt reclame in <div class="player__adcontainer"><video>, de
  // aflevering in .player__root. Let op: Streamz geeft FreeWheel het
  // reclame-element op als "content video element", dus daar kunnen we niet
  // op vertrouwen (dat deed een vorige versie, en spoelde zo de aflevering
  // naar het einde).
  const AD_CONTAINER = '.player__adcontainer, [class*="adcontainer" i], [class*="ad-container" i]';
  const inAdContainer = (v) => !!v.closest?.(AD_CONTAINER);

  // Een reclame duurt nooit zo lang; een video die langer is, is de aflevering.
  const MAX_AD_SECONDS = 300;

  function isAd(v) {
    if (!(v.currentSrc || v.src)) return false;
    return inAdContainer(v) || srcLooksLikeAd(v);
  }

  const loggedSrc = new WeakMap();
  const weMuted = new WeakSet();

  // ---------- 1. Reclame-element naar het einde spoelen ----------
  function skipElement(v, why) {
    if (!isAd(v)) return;
    const d = v.duration;
    if (Number.isFinite(d) && d > MAX_AD_SECONDS) return; // vangnet: nooit de aflevering
    if (loggedSrc.get(v) !== v.currentSrc) {
      loggedSrc.set(v, v.currentSrc);
      let host = '';
      try {
        host = new URL(v.currentSrc).hostname;
      } catch {}
      log(`reclame-element gevonden (${host || v.currentSrc.slice(0, 30)})`);
    }
    if (!v.muted) {
      v.muted = true;
      weMuted.add(v);
    }
    if (!Number.isFinite(d) || d <= 0) return; // wachten op metadata
    if (v.currentTime >= d - 0.3 || v.seeking) return;
    log(`reclame van ${Math.round(d)}s naar het einde gespoeld (${why})`);
    if (counted.get(v) !== v.currentSrc) {
      counted.set(v, v.currentSrc);
      report(d - v.currentTime);
    }
    v.currentTime = d - 0.05;
  }

  for (const ev of ['loadedmetadata', 'durationchange', 'playing', 'timeupdate']) {
    document.addEventListener(
      ev,
      (e) => {
        if (e.target instanceof HTMLVideoElement) skipElement(e.target, ev);
      },
      true
    );
  }

  // Het reclame-element wordt hergebruikt; laat het niet gedempt achter.
  document.addEventListener(
    'ended',
    (e) => {
      const v = e.target;
      if (v instanceof HTMLVideoElement && weMuted.has(v)) {
        weMuted.delete(v);
        v.muted = false;
      }
    },
    true
  );

  // ---------- 2. Via FreeWheel zelf ----------
  const askedSkip = new WeakSet(); // ad instances waarvoor we al skip vroegen
  const firstSeen = new WeakMap(); // ad instance -> tijd

  function describe(slot) {
    try {
      const ad = slot.getCurrentAdInstance?.();
      const r = ad?.getActiveCreativeRendition?.();
      const type = r?.getContentType?.() || '';
      const asset = r?.getPrimaryCreativeRenditionAsset?.();
      const url = asset?.getURL?.() || asset?.getUrl?.() || '';
      let host = '';
      try {
        host = url ? new URL(url).hostname : '';
      } catch {}
      return [type, host].filter(Boolean).join(' ');
    } catch {
      return '';
    }
  }

  function tick() {
    if (!activeSlots.size) return;
    const now = Date.now();
    for (const [slot, since] of activeSlots) {
      // Vangnet: blijft een blok om een of andere reden "actief", na 5 min loslaten.
      if (now - since > 300000) {
        activeSlots.delete(slot);
        continue;
      }
      let ad;
      try {
        ad = slot.getCurrentAdInstance?.();
      } catch {}
      if (!ad) continue;
      if (!firstSeen.has(ad)) {
        firstSeen.set(ad, now);
        log(`reclame gestart in ${slotClass(slot)}: ${describe(slot) || 'onbekend type'}`);
      }
      if (askedSkip.has(ad) || now - firstSeen.get(ad) < 1500) continue;
      askedSkip.add(ad);
      try {
        let left = 0;
        try {
          left = ad.getDuration() - ad.getPlayheadTime();
        } catch {}
        slot.skipCurrentAd();
        // Alleen tellen als het spoelen hierboven deze reclame nog niet telde.
        if (Date.now() - lastReport > 3000) report(left);
        log('spoelen lukte niet, FreeWheel gevraagd de reclame over te slaan');
      } catch (e) {
        log('skipCurrentAd mislukt:', e?.message || e);
      }
    }
    for (const v of document.querySelectorAll('video')) skipElement(v, 'blok actief');
  }
  setInterval(tick, 250);

  function slotClass(slot) {
    try {
      return String(slot.getTimePositionClass?.() || '').toLowerCase();
    } catch {
      return '';
    }
  }

  function wrap(proto, name, after) {
    const orig = proto?.[name];
    if (typeof orig !== 'function' || orig.__adbWrapped) return;
    const wrapped = function () {
      const res = orig.apply(this, arguments);
      try {
        after(this, arguments);
      } catch {}
      return res;
    };
    wrapped.__adbWrapped = true;
    proto[name] = wrapped;
  }

  function hookFreeWheel() {
    const S = window.tv?.freewheel?.SDK;
    if (!S?.Slot?.prototype) return false;

    const P = S.Slot.prototype;
    const start = (slot) => {
      const cls = slotClass(slot);
      if (!VIDEO_SLOT.has(cls) || activeSlots.has(slot)) return;
      activeSlots.set(slot, Date.now());
      log(`reclameblok gestart: ${cls} (${slot.getAdCount?.() ?? '?'} reclames)`);
      tick();
    };
    const end = (slot) => {
      if (activeSlots.delete(slot)) log(`reclameblok voorbij: ${slotClass(slot)}`);
    };
    for (const m of ['play', 'onStartPlaying', '_onStartPlaying']) wrap(P, m, start);
    for (const m of ['onCompletePlaying', '_onCompletePlaying', 'stop']) wrap(P, m, end);

    log('gekoppeld aan FreeWheel');
    return true;
  }

  // AdManager.js wordt pas later geladen, en kan bij een volgende aflevering
  // opnieuw geladen worden (nieuwe SDK, ongekoppeld). Dus blijven kijken;
  // wrap() slaat al gekoppelde functies over.
  let hookedSdk = null;
  function ensureHooked() {
    const S = window.tv?.freewheel?.SDK;
    if (!S || (S === hookedSdk && S.Slot?.prototype?.play?.__adbWrapped)) return;
    if (hookFreeWheel()) hookedSdk = S;
  }
  ensureHooked();
  setInterval(ensureHooked, 250);
})();
