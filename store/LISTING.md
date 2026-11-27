# Chrome Web Store – wat je waar invult

Developer Dashboard: https://chrome.google.com/webstore/devconsole
(eenmalig ontwikkelaarsaccount aanmaken, registratiekost 5 USD).

Upload `dist/vrt-streamz-play-adblocker-<versie>.zip` (maak die met
`sh scripts/build.sh`).

---

## Tabblad "Store listing"

**Taal:** Nederlands

**Naam** (komt uit `manifest.json`): VRT MAX, Streamz & Play.tv Adblocker

**Korte beschrijving** (uit `manifest.json`, max. 132 tekens):
Blokkeert of slaat de reclames over op VRT MAX, Play en Streamz.

**Beschrijving:**

```
Kijk VRT MAX, Play en Streamz zonder te wachten op reclame.

• VRT MAX: de reclame vóór en tijdens video's wordt tegengehouden voor ze laadt. De video start meteen.
• Play (play.tv / goplay.be): reclameblokken in de video worden automatisch overgesprongen.
• Streamz: reclames vóór en tijdens een aflevering worden meteen doorgespoeld.

Klik op het icoontje voor een overzicht van hoeveel reclames er overgeslagen zijn en hoeveel tijd je bespaard hebt, per site en in totaal. Met een schuifje zet je de extensie per site aan of uit.

Privacy: de extensie verzamelt geen gegevens. Statistieken en instellingen blijven lokaal in je browser.

Werkt in Chrome, Brave en Edge.
```

**Categorie:** Privacy & Security (alternatief: Tools)

**Afbeeldingen** (verplicht):
- Icoon 128×128: `icons/icon-128.png`
- Minstens 1 screenshot, 1280×800 of 640×400 (PNG of JPEG). Bv. het
  venstertje met statistieken naast een spelende video.
- Kleine promotegel 440×280.

**Websites:** Homepage-URL https://github.com/thomas-degroote

---

## Tabblad "Privacy practices"

**Single purpose (enig doel):**
```
Reclames overslaan of blokkeren op de Belgische streamingdiensten VRT MAX, Play en Streamz, en tonen hoeveel tijd dat bespaarde.
```

**Rechtvaardiging per toestemming:**

| Toestemming | Rechtvaardiging |
|---|---|
| `declarativeNetRequest` | Blokkeert de verzoeken naar Google's advertentieservers die VRT MAX doet, zodat de reclame niet laadt. De regels gelden alleen voor verzoeken vanaf vrt.be. |
| `declarativeNetRequestFeedback` | Telt hoeveel reclameverzoeken op VRT MAX geblokkeerd werden (getMatchedRules), voor de statistieken in het venstertje. Er wordt niets doorgestuurd. |
| `storage` | Bewaart de statistieken en de aan/uit-instelling per site lokaal. |
| `scripting` | Registreert de scripts voor Play en Streamz, zodat ze per site aan of uit gezet kunnen worden. |
| `alarms` | Haalt elke minuut het aantal geblokkeerde VRT MAX-reclames op voor de statistieken. |
| Host-toestemmingen (play.tv, goplay.be, streamz.be) | Op deze sites draait een script dat de reclame in de videospeler herkent en overslaat. |

**Remote code:** Nee, de extensie gebruikt geen code van buitenaf.

**Gegevensgebruik:** vink niets aan (er worden geen gebruikersgegevens
verzameld). Vink de drie verklaringen onderaan aan (geen verkoop, geen
gebruik voor andere doeleinden, geen kredietwaardigheid).

**Privacybeleid-URL:** zet `PRIVACY.md` online (bv. in een openbare
GitHub-repository) en vul die link in.

---

## Tabblad "Distribution"

- **Zichtbaarheid:** *Public*, of eerst *Unlisted* (alleen via de link
  vindbaar) om het rustig te testen.
- **Regio's:** België (eventueel ook Nederland).
