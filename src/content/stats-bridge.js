// Draait in de isolated world op play.tv, goplay.be en streamz.be.
// playtv.js en streamz.js draaien in de pagina zelf en kunnen niet met de
// extensie praten. Ze sturen een 'vrtadb:stat'-event; dit script geeft het
// door aan background.js, dat de statistieken bijhoudt.
document.addEventListener('vrtadb:stat', (e) => {
  let stat;
  try {
    stat = JSON.parse(e.detail);
  } catch {
    return;
  }
  try {
    chrome.runtime.sendMessage({ type: 'stat', site: stat.site, seconds: stat.seconds, ads: stat.ads });
  } catch {
    // Extensie herladen terwijl de pagina openstond: niets aan te doen.
  }
});
