# VRT MAX, Streamz & Play.tv Adblocker

Browserextensie (Manifest V3) die de reclames op VRT MAX blokkeert en op Play
en Streamz overslaat.

## Structuur

```
manifest.json
src/
  background.js          service worker: aan/uit per site + statistieken
  content/
    stats-bridge.js      geeft statistieken van de pagina door aan de extensie
    playtv.js            Play (play.tv / goplay.be), draait in de pagina (MAIN world)
    streamz.js           Streamz, draait in de pagina (MAIN world)
  popup/                 venstertje bij het icoon
rules/
  vrt_ads.json           blokkeerregels VRT MAX
  vrt_live_dai.json      blokkeerregels VRT MAX livestreams
icons/                   icoontjes (gemaakt met scripts/make_icons.py)
scripts/
  build.sh               maakt dist/*.zip voor de Chrome Web Store
  make_icons.py          tekent de icoontjes opnieuw
store/LISTING.md         wat je invult in de Chrome Web Store
PRIVACY.md               privacybeleid (online zetten voor de Web Store)
```

## Hoe het werkt

De video zelf komt als DASH-stream (`.mpd`) van `vod.vrtcdn.be`. De reclames zijn
losse MP4-bestanden van Google's advertentienetwerk (`*.2mdn.net`, `*.gvt1.com`),
opgevraagd via Google Ad Manager / IMA (`doubleclick.net`).

`rules/vrt_ads.json` blokkeert die domeinen, maar **alleen voor verzoeken vanaf vrt.be**
(en de IMA-iframe), zodat andere sites en Google-diensten niet geraakt worden.
Krijgt de speler geen reclame, dan start hij meteen de echte video.

### Livestreams (experimenteel)

Livestreams lopen via Google Dynamic Ad Insertion (`dai.google.com`): Google
levert de hele stream af met de reclame er al in gemonteerd. `rules/vrt_live_dai.json`
blokkeert dat domein, in de hoop dat de speler terugvalt op de gewone stream
van VRT zonder reclame.

Blijft de livestream daardoor zwart, zet die regelset dan uit in
`manifest.json` (`"enabled": false` bij `vrt_live_dai`) en herlaad de extensie.

### Play (play.tv / goplay.be)

Play gebruikt THEOplayer met Google DAI: de reclame zit ín de stream. Play
detecteert bovendien adblockers (foutcode 10001): het laadt een lokscript van
`pagead2.googlesyndication.com` en weigert af te spelen als dat of een
reclameverzoek mislukt.

Daarom blokkeert de extensie op Play **niets** (regel 3 in `rules/vrt_ads.json` laat
alle verzoeken op play.tv/goplay.be door). In plaats daarvan:

1. `playtv.js` leest de reclameblokken (cue points) uit Google DAI en kijkt
   5x per seconde waar de video is. Komt die in een reclameblok (ook na
   hervatten of spoelen), dan springt hij naar het einde ervan.
2. Springen gebeurt via de THEOplayer-instantie (gevonden in een React-context
   van de pagina). Rechtstreeks `video.currentTime` zetten werkt níet: naar een
   ongebufferd stuk blijft de video dan eeuwig laden.
3. Zonder cue points (livestreams) of als springen 3x mislukt, speelt hij de
   reclame gedempt op 8x af.

In de console (DevTools) zie je regels die beginnen met `[Play adblock]`.

### Streamz (streamz.be)

Streamz gebruikt FreeWheel (`fwmrm.net`). De reclames zijn losse MP4's (bv.
`a.medialaancdn.be/vtm_od/prerolls/…`) die in een **apart** `<video>`-element
spelen, terwijl de aflevering (een `blob:`-stream) gepauzeerd wacht.

`streamz.js` spoelt elk zo'n reclame-element meteen naar het einde (gedempt).
Een reclame-element herkent het aan zijn plek (`.player__adcontainer`) of aan
het adres. Let op: Streamz geeft FreeWheel het reclame-element op als
"content video element", dus dat zegt niets over waar de aflevering zit.
FreeWheel krijgt dan een `ended` en gaat door naar de volgende reclame of de
aflevering. Er wordt niets geblokkeerd. In de console zie je regels die
beginnen met `[Streamz adblock]`.

### Statistieken

Klik op het icoon van de extensie voor een venstertje met de bespaarde tijd,
per site en in totaal, plus de versie.

- Play en Streamz meten de overgeslagen tijd zelf. `playtv.js` en
  `streamz.js` draaien in de pagina en sturen een `vrtadb:stat`-event;
  `stats-bridge.js` geeft dat door aan `background.js`, dat alles bewaart in
  `chrome.storage.local`.
- Op VRT MAX wordt de reclame geblokkeerd vóór ze laadt, dus de duur is niet
  gekend. Elk tegengehouden reclameverzoek (`/gampad/ads`, regel 4 in
  `rules/vrt_ads.json`) telt als één blok van 20 s (een schatting).
  `background.js` haalt die treffers elke minuut op met `getMatchedRules`
  (en bij het openen van het venstertje).

### Aan/uit per site

In het venstertje staat bij elke site een schuifje. `background.js` zet dan:

- **VRT MAX:** de regelsets `vrt_ads` en `vrt_live_dai` aan of uit;
- **Play / Streamz:** `playtv.js` / `streamz.js` aan of uit. Die worden
  daarom niet meer in `manifest.json` geladen, maar via
  `chrome.scripting.registerContentScripts`.

Dit geldt pas na het herladen van de pagina (het gele blokje heeft een herlaadknop
in het venstertje).

## Publiceren in de Chrome Web Store

```
sh scripts/build.sh
```

Dat controleert de bestanden en maakt `dist/vrt-streamz-play-adblocker-<versie>.zip`.
Verhoog eerst `version` in `manifest.json` (elke upload moet een hogere versie
hebben). Wat je in het Developer Dashboard invult, staat in `store/LISTING.md`.

## Installeren (ontwikkelen)

**Chrome / Edge / Brave**
1. Ga naar `chrome://extensions`
2. Zet *Ontwikkelaarsmodus* aan (rechtsboven)
3. Klik *Uitgepakte extensie laden* en kies deze map

**Firefox**
1. Ga naar `about:debugging#/runtime/this-firefox`
2. *Tijdelijke add-on laden…* → kies `manifest.json`
   (verdwijnt na herstart van Firefox)

## Testen

Open een video op VRT MAX. Verwacht: geen reclame, de video start direct.
In DevTools → Network zie je de geblokkeerde verzoeken in het rood
(`net::ERR_BLOCKED_BY_CLIENT`).

## Als het niet werkt

- **Reclame speelt nog steeds:** kijk in DevTools → Network (filter op `media`)
  van welk domein de reclame komt, en voeg dat toe aan `rules/vrt_ads.json`.
- **Video blijft zwart/laden:** de speler wacht misschien op de reclame. Dan is
  een content script nodig dat de reclame overslaat in plaats van blokkeert.

## Licentie

Copyright (C) 2026 Thomas De Groote

Dit programma is vrije software: je mag het verspreiden en/of aanpassen onder
de voorwaarden van de GNU General Public License versie 3, zoals gepubliceerd
door de Free Software Foundation. Zie [LICENSE](LICENSE).

Dit programma wordt verspreid in de hoop dat het nuttig is, maar ZONDER ENIGE
GARANTIE; zelfs zonder de impliciete garantie van VERKOOPBAARHEID of
GESCHIKTHEID VOOR EEN BEPAALD DOEL.
