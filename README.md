# Pokémonkort som går ut idag

Sida som listar Pokémon-auktioner på Tradera som slutar idag (svensk tid),
med riktig kortbild (TCGdex-skanning för identifierade kort, Tradera-
thumbnail som fallback), rubrik, nuvarande bud, sluttid och vad kortet brukar säljas
för enligt Cardmarket (trend/30-dagars snitt, EUR→SEK). Graderade kort
(PSA/CGC/BGS/…) känns igen via Tradera-attribut och titelanalys; lot/
samlingar markeras separat utan exakt prisjämförelse. PriceCharting finns
som länk per kort (deras API kräver betalt abonnemang).

## Så fungerar det

- `scripts/fetch.py` hämtar via Traderas officiella API v4
  (`POST /v4/search/advanced`, sorterat på sluttid) och Cardmarkets dagliga
  prisguide, och skriver `data/today.json`.
- Kort identifieras exakt via nummer/setstorlek i titeln (t.ex. 4/102 =
  Charizard i Base Set) mot `data/setdb.json`, som byggs av
  `scripts/build_setdb.py` från TCGdex (set/kort) + Cardmarkets
  produktlista (expansion per set). Kör byggskriptet när nya set släppts.
- GitHub Actions (`.github/workflows/update.yml`) kör hämtningen var
  30:e minut och committar ny data.
- `index.html` + `assets/` är en statisk sida för GitHub Pages som läser
  `data/today.json`. Sortering på störst underpris som standard.

## Kom igång

1. Registrera ett gratis utvecklarkonto på https://api.tradera.com/register
   och skapa en app (AppId + AppKey).
2. Lägg nycklarna som **GitHub Secrets** i repot
   (Settings → Secrets and variables → Actions):
   - `TRADERA_APP_ID`
   - `TRADERA_APP_KEY`
   Klistra aldrig in App Key i kod, chatt eller issues. Har den läckt:
   generera en ny i Traderas Developer Center.
3. Aktivera GitHub Pages: Settings → Pages → Deploy from a branch →
   `main` / root.
4. Kör workflowen manuellt en gång: Actions → "Uppdatera dagens
   auktioner" → Run workflow.

## Testa lokalt utan nyckel

```bash
MOCK=1 python3 scripts/fetch.py   # mockdata + riktig Cardmarket-prisguide
python3 -m http.server 8000       # öppna http://localhost:8000
```

## Begränsningar

- Titlar utan kortnummer (eller med variant som stamped/1st edition)
  kan inte identifieras exakt. Då visas "osäker matchning" utan
  jämförelsepris i stället för att låtsas att priset är exakt.
- Promokoder (SVP 85, 85 SVP, SWSH039, SM110, XY157, MEP 101 …)
  identifieras exakt mot promo-seten. Förseglat/sealed markeras separat
  och jämförs inte mot löst kortpris.
- Frakt visas per auktion (billigaste alternativet från
  `GET /v4/items/{id}`; sökningen saknar fraktfält). Hämtningen har
  cache i `data/today.json` (även kontrollerade-utan-frakt
  markeras, så täckningen ackumuleras) + tak per körning
  (`SHIPPING_MAX_PER_RUN`, std 180 = max 8 640/dygn av API-gränsen
  10 000). Prioritet är sidans standardordning: exakt matchade med
  störst underpris först, så toppkorten får frakt/maxbud först.
  Okänd frakt
  markeras "okänd", aldrig gissad. Maxbud för exakt 35 % profit
  (marknadspris/1,35 minus frakt, före ev. försäljningsavgifter;
  `SELL_FEE_PCT` kan sättas) visas bara vid exakt matchning av
  ograderat, ej flaggat kort — aldrig vid osäker/förseglat/
  graderat. Är frakten okänd visas maxbudet ändå, tydligt märkt
  EXKLUSIVE FRAKT (utan fraktavdrag).
- Vintage-bilder: WotC-set med 1st edition (Base/Jungle/Fossil/
  Team Rocket/Gym/Neo) visar unlimited-standardtrycket från
  CardCorpus (`data/vintage_images.json`, byggs av
  `scripts/build_vintage_images.py`) — pokemontcg.io/TCGdex-
  skanningarna är 1st edition/shadowless. Säger annonsen
  shadowless/1st edition markeras varianten i text och priset
  jämförs inte exakt.
- Säljare (`sellerAlias`/`sellerId` ur sökresultatet, reserv
  `seller` ur `GET /v4/items/{id}`) visas per kort med antal
  auktioner idag. Filtrera på säljare (listan visar dem med minst 2
  auktioner; klicka säljarnamnet på ett kort för enstaka) eller
  sortera "Samma säljare" för att gruppera kort som kan samfraktas.
- Märk kort ⭐ intressant / 🚫 ointressant (sparas i localStorage per
  annons-id i besökarens webbläsare). Fliken "Intresserade" listar
  märkta kort i sluttidsordning; ointressanta döljs ur huvudlistan
  och kan visas/ångras under sin flik. Märkningar för annonser som
  lämnat dagens data rensas automatiskt.
- Sanity-lager: bud >3x matchat pris (eller <1/3 med många bud nära
  slut) flaggas "misstänkt felmatchning", % döljs, ommatchning provas
  och upp till 8 flaggade korskontrolleras mot Traderas
  pricing/suggestion (sålda priser). Matchningsorsak visas på kortet.
- Cardmarket-priset gäller ograderade kort (blandade skick/språk).
  För graderade kort är PriceCharting-länken rätt jämförelse.
- Skickbetyg per annons (Poor, Played, Light Played, Good, Excellent,
  Near Mint, Mint; sparas i localStorage, badge + filter). Cardmarkets
  prisguide har ingen skickuppdelning (bara trend/avg/low), så satt
  betyg ger ett skickpris bredvid standardpriset på kortet:
  standardpriset (Cardmarket) visas alltid, skickpriset är
  standardpriset x skickfaktor — tumregler, inte Cardmarket-data:
  Poor 25 %, Played 40 %, Light Played 55 %, Good 70 %,
  Excellent 85 %, Near Mint 95 %, Mint 100 %. Diff, sortering samt
  maxbud/potentiell vinst räknas på skickpriset.
- Avslutade-fliken: märkta avslutade sparas som kopia i webbläsaren
  och ligger kvar efter att de lämnat datan, tills de avmarkeras.
  Slutpris hämtas via Traderas `pricing/sold-items` (itemId +
  soldPrice, cache 14 dagar i `data/today.json`); saknas det visas
  ärligt "sista hämtade bud före avslut". På avslutade kort visas
  slutpris, marknadspris (standardpris/skickpris) och vad maxbudet
  för 35 % profit hade varit.
- Felmatchade-fliken samlar misstänkta felmatchningar och manuellt
  korrigerade kort (även efter korrigering, med antal i fliken).
  Tryck på felmatchningsflaggan och skriv kortnummer/set själv
  (t.ex. `4/102`, `Base Set 4` eller `SVP 85`; flera träffar ger en
  vallista) så matchas kortet om mot setdb + Cardmarket via
  `data/manual_index.json` (byggs av fetch.py vid varje hämtning,
  eftersom webbläsaren inte kan hämta Cardmarkets prisguide direkt).
  Manuell matchning sparas i localStorage per annons-id; pris, diff
  och maxbud räknas om. Avslutade annonser visas aldrig i Alla-fliken.
- Vinted ingår inte: ingen publik sök-API och villkoren förbjuder scraping.
- Ingen budgivning eller sniping — sidan är bara sök/prisinsikt, enligt
  Traderas API-villkor. Sålda priser märks som Tradera-data och länkas.
