// Service worker van de extensie. Twee taken:
//   1. Aan/uit per site (regelsets en content scripts).
//   2. Statistieken bijhouden in chrome.storage.local, sleutel 'stats':
//      { since: <ms>, sites: { vrt|play|streamz: { ads, seconds } } }
const SITES = ['vrt', 'play', 'streamz'];

// ---------- 1. Aan/uit per site ----------
// Instellingen in chrome.storage.local, sleutel 'enabled': { vrt, play, streamz }.
// VRT MAX = de blokkeerregels (rulesets). Play en Streamz = content scripts die
// we zelf (de)registreren, zodat ze op een uitgezette site niet eens geladen
// worden. Geldt pas na het herladen van de pagina.
const DEFAULT_ENABLED = { vrt: true, play: true, streamz: true };
const VRT_RULESETS = ['vrt_ads', 'vrt_live_dai'];
const SCRIPTS = {
  play: {
    id: 'play',
    matches: ['*://*.play.tv/*', '*://*.goplay.be/*'],
    js: ['src/content/playtv.js'],
    runAt: 'document_start',
    world: 'MAIN',
  },
  streamz: {
    id: 'streamz',
    matches: ['*://*.streamz.be/*'],
    js: ['src/content/streamz.js'],
    runAt: 'document_start',
    world: 'MAIN',
  },
};

async function getEnabled() {
  const { enabled } = await chrome.storage.local.get('enabled');
  return { ...DEFAULT_ENABLED, ...enabled };
}

let syncing = Promise.resolve();

function syncSites() {
  syncing = syncing
    .then(async () => {
      const en = await getEnabled();
      await chrome.declarativeNetRequest.updateEnabledRulesets(
        en.vrt ? { enableRulesetIds: VRT_RULESETS } : { disableRulesetIds: VRT_RULESETS }
      );
      const registered = new Set((await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id));
      const ids = Object.keys(SCRIPTS);
      const remove = ids.filter((id) => registered.has(id) && !en[id]);
      const add = ids.filter((id) => !registered.has(id) && en[id]).map((id) => SCRIPTS[id]);
      // Al geregistreerd: bijwerken, zodat een gewijzigd pad (na een update) klopt.
      const update = ids.filter((id) => registered.has(id) && en[id]).map((id) => SCRIPTS[id]);
      if (remove.length) await chrome.scripting.unregisterContentScripts({ ids: remove });
      if (update.length) await chrome.scripting.updateContentScripts(update);
      if (add.length) await chrome.scripting.registerContentScripts(add);
    })
    .catch((e) => console.warn('aan/uit instellen mislukt', e));
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.enabled) syncSites();
});
// Bij installeren, updaten en opstarten van de browser alles gelijkzetten.
syncSites();

// ---------- 2. Statistieken ----------
let queue = Promise.resolve();

function addStat(site, seconds, ads) {
  queue = queue
    .then(async () => {
      const { stats } = await chrome.storage.local.get('stats');
      const s = stats && stats.sites ? stats : { since: Date.now(), sites: {} };
      const x = (s.sites[site] ||= { ads: 0, seconds: 0 });
      x.ads += ads;
      x.seconds += seconds;
      await chrome.storage.local.set({ stats: s });
    })
    .catch((e) => console.warn('statistiek opslaan mislukt', e));
}

// Play en Streamz meten de overgeslagen tijd zelf (via stats-bridge.js).
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'pollVrt') {
    pollVrt();
    return;
  }
  if (msg?.type !== 'stat') return;
  const seconds = Number(msg.seconds);
  if (!SITES.includes(msg.site) || !(seconds > 0) || seconds > 600) return;
  addStat(msg.site, seconds, 1);
});

// VRT MAX: de reclame wordt geblokkeerd voor ze geladen is, dus de duur is
// niet gekend. Elk tegengehouden reclameverzoek (regel 4 in vrt_ads.json)
// telt als één reclameblok van VRT_SECONDS_PER_BREAK seconden (een schatting).
//
// getMatchedRules werkt ook in een gepubliceerde extensie (onRuleMatchedDebug
// alleen uitgepakt), maar mag max. 20 keer per 10 minuten en onthoudt treffers
// maar 5 minuten. Daarom: elke minuut (alarm) en bij het openen van het
// venstertje, met minstens 30 s ertussen.
const VRT_SECONDS_PER_BREAK = 20;
const VRT_COUNT_RULE = 4;
const VRT_SAME_VIDEO_MS = 10000; // verzoeken kort na elkaar = hetzelfde reclameblok
const POLL_GAP_MS = 30000;

let polling = Promise.resolve();

function pollVrt() {
  polling = polling
    .then(async () => {
      const { vrtPoll = { at: 0, lastTs: Date.now(), perTab: {} } } = await chrome.storage.local.get('vrtPoll');
      const now = Date.now();
      if (now - vrtPoll.at < POLL_GAP_MS) return;
      vrtPoll.at = now;
      const { rulesMatchedInfo = [] } = await chrome.declarativeNetRequest.getMatchedRules({
        minTimeStamp: vrtPoll.lastTs + 1,
      });
      const hits = rulesMatchedInfo
        .filter((m) => m.rule.rulesetId === 'vrt_ads' && m.rule.ruleId === VRT_COUNT_RULE)
        .sort((a, b) => a.timeStamp - b.timeStamp);
      let breaks = 0;
      for (const m of hits) {
        const tab = String(m.tabId);
        if (m.timeStamp - (vrtPoll.perTab[tab] || 0) >= VRT_SAME_VIDEO_MS) breaks++;
        vrtPoll.perTab[tab] = m.timeStamp;
        vrtPoll.lastTs = Math.max(vrtPoll.lastTs, m.timeStamp);
      }
      for (const [tab, ts] of Object.entries(vrtPoll.perTab)) {
        if (now - ts > 60000) delete vrtPoll.perTab[tab];
      }
      await chrome.storage.local.set({ vrtPoll });
      for (let i = 0; i < breaks; i++) addStat('vrt', VRT_SECONDS_PER_BREAK, 1);
    })
    .catch((e) => console.warn('VRT-treffers ophalen mislukt', e?.message || e));
}

chrome.alarms.get('pollVrt').then((a) => a || chrome.alarms.create('pollVrt', { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'pollVrt') pollVrt();
});
