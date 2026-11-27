const SITES = ['vrt', 'play', 'streamz'];

function fmt(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min ${String(sec % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} u ${String(m % 60).padStart(2, '0')} min`;
}

const plural = (n) => `${n} ${n === 1 ? 'reclame' : 'reclames'}`;

function render(stats) {
  const sites = stats?.sites || {};
  let total = 0;
  let ads = 0;
  for (const site of SITES) {
    const s = sites[site] || { ads: 0, seconds: 0 };
    total += s.seconds;
    ads += s.ads;
    const row = document.querySelector(`.site[data-site="${site}"]`);
    row.querySelector('.ads').textContent = plural(s.ads);
    row.querySelector('.time').textContent = (site === 'vrt' && s.ads ? '≈ ' : '') + fmt(s.seconds);
  }
  document.getElementById('total').textContent = fmt(total);
  const since = stats?.since
    ? new Date(stats.since).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' })
    : null;
  document.getElementById('sub').textContent = ads
    ? `${plural(ads)} overgeslagen${since ? ` sinds ${since}` : ''}`
    : 'Nog geen reclames overgeslagen';
}

async function load() {
  const { stats } = await chrome.storage.local.get('stats');
  render(stats);
}

const manifest = chrome.runtime.getManifest();
document.querySelector('h1').textContent = manifest.name;
document.getElementById('version').textContent = `v${manifest.version}`;

// Twee keer klikken om te resetten (confirm() werkt niet betrouwbaar in een popup).
const reset = document.getElementById('reset');
let armed = null;
reset.addEventListener('click', async () => {
  if (!armed) {
    reset.textContent = 'Zeker?';
    armed = setTimeout(() => {
      armed = null;
      reset.textContent = 'Reset';
    }, 3000);
    return;
  }
  clearTimeout(armed);
  armed = null;
  reset.textContent = 'Reset';
  await chrome.storage.local.set({ stats: { since: Date.now(), sites: {} } });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.stats) render(changes.stats.newValue);
});

// ---------- Aan/uit per site ----------
// background.js leest 'enabled' en zet de regels / scripts aan of uit.
const DEFAULT_ENABLED = { vrt: true, play: true, streamz: true };
let enabled = { ...DEFAULT_ENABLED };
let initial = { ...DEFAULT_ENABLED };

function renderEnabled() {
  for (const site of SITES) {
    const row = document.querySelector(`.site[data-site="${site}"]`);
    row.querySelector('.switch').checked = enabled[site];
    row.classList.toggle('off', !enabled[site]);
  }
}

for (const site of SITES) {
  const row = document.querySelector(`.site[data-site="${site}"]`);
  row.querySelector('.switch').addEventListener('change', async (e) => {
    enabled = { ...enabled, [site]: e.target.checked };
    renderEnabled();
    await chrome.storage.local.set({ enabled });
    // Alleen tonen als er echt iets anders is dan bij het openen van het venstertje.
    document.getElementById('refresh').hidden = SITES.every((s) => enabled[s] === initial[s]);
  });
}

document.getElementById('reload').addEventListener('click', async () => {
  await chrome.tabs.reload();
  window.close();
});

async function loadEnabled() {
  const stored = (await chrome.storage.local.get('enabled')).enabled;
  enabled = { ...DEFAULT_ENABLED, ...stored };
  initial = { ...enabled };
  renderEnabled();
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('ready')));
}

load();
loadEnabled();
// Recente VRT MAX-treffers laten ophalen; storage.onChanged werkt de cijfers bij.
chrome.runtime.sendMessage({ type: 'pollVrt' }).catch(() => {});
