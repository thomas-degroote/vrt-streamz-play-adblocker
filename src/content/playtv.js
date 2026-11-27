// Draait in de pagina zelf (MAIN world) op play.tv / goplay.be.
// Play gebruikt THEOplayer met Google DAI: de reclame zit in de stream zelf.
// Blokkeren kan niet (Play detecteert dat en weigert af te spelen), dus:
//   1. We lezen de reclameblokken (cue points) uit Google DAI en houden de
//      positie van de video in de gaten. Komt die in een reclameblok (ook na
//      hervatten of spoelen), dan springen we meteen naar het einde ervan.
//   2. Zonder cue points (live) of als springen blijft mislukken, spelen we
//      de reclame gedempt op 8x af.
(() => {
  const TAG = '[Play adblock]';
  const log = (...args) => console.log(TAG, ...args);

  // Statistieken: stats-bridge.js (isolated world) geeft dit door aan de extensie.
  function report(seconds) {
    if (!(seconds > 0.5)) return;
    document.dispatchEvent(
      new CustomEvent('vrtadb:stat', { detail: JSON.stringify({ site: 'play', seconds, ads: 1 }) })
    );
  }
  const counted = new Set(); // reclameblokken (start) die al geteld zijn
  const speedTried = new Set(); // reclameblokken waarvoor we al versneld hebben

  const RATE = 8;
  const LEAD = 0.25; // zoveel seconden vóór het blok al springen
  const MAX_SKIPS = 3; // per blok binnen SKIP_WINDOW_MS, daarna versnellen
  const SKIP_WINDOW_MS = 15000;

  let cuepoints = [];
  let cuePath = ''; // pagina waarvoor de cuepoints gelden
  let speeding = false;
  let speedBreak = null; // blok waarvoor we versnellen (null = live/event)
  let speedTimer = null;
  const skips = new Map();

  const videos = () => [...document.querySelectorAll('video')];

  // De video die THEOplayer echt afspeelt.
  function mainVideo() {
    return videos()
      .filter((v) => v.readyState > 0)
      .sort((a, b) => (b.duration || 0) - (a.duration || 0))[0];
  }

  const breakAt = (t) => cuepoints.find((c) => t >= c.start - LEAD && t < c.end - 0.1);

  // ---------- THEOplayer-instantie zoeken ----------
  // Springen moet via THEOplayer zelf: zet je currentTime rechtstreeks op het
  // <video>-element naar een stuk dat nog niet gebufferd is, dan haalt
  // THEOplayer de nieuwe segmenten nooit op en blijft de video eeuwig laden.
  // Play bewaart de speler in een React-context boven de <video>.
  let player = null;
  let lastSearch = 0;

  function isPlayer(o) {
    try {
      return (
        o && typeof o === 'object' && !(o instanceof Node) &&
        'currentTime' in o && 'ads' in o && 'source' in o &&
        typeof o.addEventListener === 'function'
      );
    } catch {
      return false;
    }
  }

  function scan(o, depth, seen) {
    if (!o || typeof o !== 'object' || o instanceof Node || depth > 3 || seen.has(o)) return null;
    seen.add(o);
    if (isPlayer(o)) return o;
    let keys;
    try {
      keys = Object.keys(o).slice(0, 60);
    } catch {
      return null;
    }
    for (const k of keys) {
      let val;
      try {
        val = o[k];
      } catch {
        continue;
      }
      const hit = scan(val, depth + 1, seen);
      if (hit) return hit;
    }
    return null;
  }

  function findPlayer(video) {
    const seen = new WeakSet();
    for (let el = video, i = 0; el && i < 15; el = el.parentElement, i++) {
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
      if (!key) continue;
      for (let f = el[key], j = 0; f && j < 30; f = f.return, j++) {
        const hit = scan(f.memoizedProps, 0, seen);
        if (hit) return hit;
      }
    }
    return null;
  }

  function getPlayer(video) {
    if (player && player.element?.isConnected !== false) return player;
    const now = Date.now();
    if (now - lastSearch < 1000) return null;
    lastSearch = now;
    player = findPlayer(video);
    if (player) log('THEOplayer gevonden');
    return player;
  }

  function seekTo(video, t) {
    const p = getPlayer(video);
    if (p) p.currentTime = t;
    else video.currentTime = t; // noodoplossing, werkt alleen als het gebufferd is
  }

  // ---------- Versnellen (fallback) ----------
  // Alleen als springen niet lukt. Strikt begrensd, zodat de aflevering zelf
  // nooit versneld of gedempt blijft:
  //   - alleen zolang THEOplayer zegt dat er reclame speelt (player.ads.playing);
  //   - zonder gevonden speler wordt er niet versneld (we kunnen het niet nagaan);
  //   - hooguit MAX_SPEED_MS lang;
  //   - stoppen bij een andere video, een andere pagina of het verlaten van de pagina.
  // Dempen: het geluid gaat uit tijdens het versnellen en daarna terug naar hoe
  // het was. Zet je het zelf aan tijdens het versnellen, dan blijft het aan.
  const MAX_SPEED_MS = 90000;
  const GRACE_MS = 1500;
  let speedVideo = null;
  let speedPlayer = null;
  let speedStart = 0;
  let speedStartPos = 0;
  let speedPath = '';
  let savedMuted = false;
  let weMuted = false; // hebben wij het geluid uitgezet?

  function speedShouldStop() {
    const v = mainVideo();
    if (!speedVideo || !speedVideo.isConnected || v !== speedVideo) return 'andere video';
    if (location.pathname !== speedPath) return 'andere pagina';
    if (Date.now() - speedStart > MAX_SPEED_MS) return 'te lang';
    if (speedBreak) {
      const t = speedVideo.currentTime;
      if (t < speedBreak.start - 1 || t >= speedBreak.end) return 'einde blok';
    }
    if (Date.now() - speedStart > GRACE_MS && !speedPlayer?.ads?.playing) return 'geen reclame meer';
    return null;
  }

  function applySpeed() {
    const why = speedShouldStop();
    if (why) return stopSpeed(why);
    if (speedVideo.playbackRate !== RATE) speedVideo.playbackRate = RATE;
  }

  function startSpeed(why, brk = null) {
    if (speeding) return;
    const v = mainVideo();
    if (!v) return;
    const p = getPlayer(v);
    if (!p?.ads) return log(`niet versneld (${why}): speler niet gevonden`);
    speeding = true;
    speedBreak = brk;
    speedVideo = v;
    speedPlayer = p;
    speedStart = Date.now();
    speedStartPos = v.currentTime;
    speedPath = location.pathname;
    savedMuted = v.muted;
    if (!v.muted) {
      weMuted = true;
      v.muted = true;
    }
    log(`versnellen naar ${RATE}x (${why})`);
    applySpeed();
    // THEOplayer kan de snelheid terugzetten, dus blijven we ze opleggen.
    speedTimer = setInterval(applySpeed, 250);
  }

  function stopSpeed(why) {
    if (!speeding) return;
    speeding = false;
    const brk = speedBreak;
    speedBreak = null;
    clearInterval(speedTimer);
    if (speedVideo && !(brk && counted.has(brk.start))) {
      // Bespaard = afgespeelde reclametijd min de tijd die het echt duurde.
      const played = speedVideo.currentTime - speedStartPos;
      if (played > 0 && played < 600) report(played - (Date.now() - speedStart) / 1000);
    }
    if (speedVideo) {
      speedVideo.playbackRate = 1;
      if (weMuted && speedVideo.muted) speedVideo.muted = savedMuted;
    }
    weMuted = false;
    speedVideo = null;
    speedPlayer = null;
    log(`normale snelheid (${why})`);
  }

  // Zet je zelf het geluid aan tijdens het versnellen, dan laten we het aan.
  document.addEventListener(
    'volumechange',
    (e) => {
      if (speeding && e.target === speedVideo && !speedVideo.muted) weMuted = false;
    },
    true
  );
  // Pagina verlaten tijdens het versnellen: eerst alles terugzetten, anders
  // onthoudt Play "gedempt" voor de volgende video.
  window.addEventListener('pagehide', () => stopSpeed('pagina verlaten'));

  // Vangnet: blijft er ergens een hoge snelheid hangen, zet die dan terug naar 1x.
  function fixStuckRate(e) {
    if (speeding) return;
    const list = e?.target instanceof HTMLVideoElement ? [e.target] : videos();
    for (const v of list) {
      if (v.playbackRate >= 4) {
        v.playbackRate = 1;
        log('achtergebleven snelheid teruggezet naar 1x');
      }
    }
  }
  for (const ev of ['loadstart', 'playing', 'ratechange']) {
    document.addEventListener(ev, fixStuckRate, true);
  }

  // ---------- Overspringen op basis van positie ----------
  function checkPosition() {
    if (!cuepoints.length) return;
    // Andere video geopend binnen Play: de oude reclameblokken gelden niet meer.
    if (location.pathname !== cuePath) {
      log('andere pagina, oude reclameblokken vergeten');
      cuepoints = [];
      skips.clear();
      counted.clear();
      speedTried.clear();
      return;
    }
    const v = mainVideo();
    if (!v || !Number.isFinite(v.duration) || v.seeking) return;
    const t = v.currentTime;
    const brk = breakAt(t);

    if (speeding) return; // applySpeed beslist wanneer het stopt
    if (!brk) return;

    const now = Date.now();
    let s = skips.get(brk.start);
    if (!s || now - s.first > SKIP_WINDOW_MS) s = { n: 0, first: now };
    s.n++;
    skips.set(brk.start, s);

    if (s.n > MAX_SKIPS) {
      // Maar één poging per blok, anders kan het blijven wisselen tussen
      // versneld/gedempt en normaal.
      if (!speedTried.has(brk.start)) {
        speedTried.add(brk.start);
        startSpeed('springen lukt niet', brk);
      }
      return;
    }

    const target = Math.min(brk.end + 0.2, v.duration - 0.5);
    if (!counted.has(brk.start)) {
      counted.add(brk.start);
      report(brk.end - Math.max(t, brk.start));
    }
    log(`reclame ${brk.start.toFixed(1)}-${brk.end.toFixed(1)}s: spring van ${t.toFixed(1)}s naar ${target.toFixed(1)}s`);
    seekTo(v, target);
  }

  setInterval(checkPosition, 200);
  document.addEventListener('timeupdate', checkPosition, true);

  // ---------- Google DAI koppelen ----------
  function onAdStart(sm, why) {
    try {
      if (sm.getAdSkippableState?.()) sm.skipAd();
    } catch {}
    const v = mainVideo();
    if (cuepoints.length && v && Number.isFinite(v.duration)) checkPosition();
    else startSpeed(`${why}, geen cue points`);
  }

  function onAdEnd(why) {
    if (speeding && !speedBreak) stopSpeed(why);
  }

  const hooked = new WeakSet();

  function attach(sm, api) {
    if (hooked.has(sm)) return;
    hooked.add(sm);
    // Nieuwe stream: alles van de vorige video vergeten.
    stopSpeed('nieuwe stream');
    cuepoints = [];
    skips.clear();
    counted.clear();
    speedTried.clear();
    const T = api.StreamEvent.Type;
    const add = api.StreamManager.prototype.__adbOrigAdd;
    add.call(sm, [T.AD_BREAK_STARTED, T.AD_PERIOD_STARTED, T.STARTED].filter(Boolean), (e) => onAdStart(sm, e.type));
    add.call(sm, [T.AD_BREAK_ENDED, T.AD_PERIOD_ENDED].filter(Boolean), (e) => onAdEnd(e.type));
    if (T.CUEPOINTS_CHANGED) {
      add.call(sm, T.CUEPOINTS_CHANGED, (e) => {
        cuepoints = e.getStreamData?.()?.cuepoints || [];
        cuePath = location.pathname;
        log(`${cuepoints.length} reclameblokken:`, cuepoints.map((c) => `${Math.round(c.start)}-${Math.round(c.end)}s`).join(', '));
        // Versnelden we al omdat de reclame startte vóór de cue points er
        // waren? Dan stoppen en gewoon overspringen.
        if (cuepoints.length && speeding && !speedBreak) stopSpeed('cue points ontvangen');
        checkPosition();
      });
    }
    log('gekoppeld aan Google DAI StreamManager');
  }

  function hookIma() {
    const api = window.google?.ima?.dai?.api;
    const proto = api?.StreamManager?.prototype;
    if (!proto?.addEventListener) return false;
    if (proto.__adbOrigAdd) return true;

    proto.__adbOrigAdd = proto.addEventListener;
    proto.addEventListener = function () {
      attach(this, api);
      return proto.__adbOrigAdd.apply(this, arguments);
    };
    const origRequest = proto.requestStream;
    if (origRequest) {
      proto.requestStream = function () {
        attach(this, api);
        return origRequest.apply(this, arguments);
      };
    }
    log('Google DAI SDK gevonden');
    return true;
  }

  // ima3_dai.js wordt pas later geladen, dus even blijven kijken.
  if (!hookIma()) {
    const poll = setInterval(() => {
      if (hookIma()) clearInterval(poll);
    }, 200);
  }
})();
