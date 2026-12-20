# PokéScalperGang

Pokémonkort som går ut idag — Tradera + Vinted mot Cardmarket/PriceCharting.

Sida som listar Pokémon-auktioner på Tradera som slutar idag (svensk tid),
med riktig kortbild (TCGdex-skanning för identifierade kort, Tradera-
thumbnail som fallback), rubrik, nuvarande bud, sluttid och vad kortet brukar säljas
för enligt Cardmarket (trend/30-dagars snitt, EUR→SEK). Graderade kort
(PSA/CGC/BGS/…) känns igen via Tradera-attribut och titelanalys; lot/
samlingar markeras separat utan exakt prisjämförelse. PriceCharting finns
som länk per kort, och i kortsöken visas även deras priser (se avsnittet
PriceCharting).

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
- Realtidsbud: synliga Tradera-kort pollas via serverproxyn i
  `functions/` (Firebase Cloud Function; App Key bara i Secret
  Manager, inloggning krävs). Setup klick för klick i
  `PROXY-SETUP.md`. Utan deployad funktion fungerar sidan som förut
  med serverhämtad data.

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
- Sålda-arkiv: alla sålda **med bud** sparas server-side i
  `data/sold-YYYY-MM.json` (index `data/sold.json`, laddas lat i
  Avslutade/söken) med all annonsdata vi har och faktiskt slutpris
  från Traderas pricing/sold-items, uppdaterat vid senare körningar
  tills det landat. Slutpriset verifieras: under sista kända bud,
  krympt budantal, osäker/misstänkt matchning, graderat/förseglat/
  lot eller kraftig avvikelse mot värdet flaggas och räknas aldrig
  i per-kort-snittet. Per kort (t.ex. Pikachu 6/12 i söken eller
  Avslutade-sök) visas tabell datum/slutpris/bud/säljare/mot värde
  + snittvärde/median/senaste/prisnivå, bara verifierade i snittet.
  Sålda med slutpris rensas aldrig; väntande utan slutpris rensas
  efter 14 dagar som osålda. Äldre sålda som bara har slutpris
  (finalPrices-cachen) är minimala poster märkta som sådana.
  Workflowen committar bara today/manual_index, så fetch.py
  committar själv arkivfilerna i GitHub Actions tills
  `data/sold*.json` läggs till i workflowens git add.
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
- Promo-set (Wizards/Nintendo/POP/DP/HGSS/BW/XY/SM/SWSH/SVP/MEP)
  matchas exakt per kortnummer via attackmatchning mot Cardmarket
  (`scripts/build_promo_map.py` -> `cmProducts` i setdb), så samma
  namn flera gånger (Pikachu 4/53 och 27/53) får rätt produkt/pris.
- Stjärna uppe i högra hörnet på annonsbilden: silhuett-stjärna som
  fylls vid klick och lägger kortet som favoritsökord (localStorage).
  Favoriter-fliken listar sökorden + matchande annonser; vid ny
  datahämtning/laddning ger nya annonser som matchar ett sökord en
  notis i sidan och webbläsarnotis om tillstånd getts.
- Kryssrutan "Dölj annonser som äter upp Maxbudet" döljer annonser
  där nuvarande bud redan överstiger maxbudet för 35 % profit.
- Vinted har en separat flik. Se avsnittet Vinted för tillstånd och konfiguration.
- Ingen budgivning eller sniping — sidan är bara sök/prisinsikt, enligt
  Traderas API-villkor. Sålda priser märks som Tradera-data och länkas.

## Vinted

Fliken [Vinted](vinted.html) visar fastprisannonser separat från Tradera.
`scripts/fetch_vinted.py` läser publik katalog-HTML (JSON-LD eller synliga produktkort),
deduplicerar annons-id och jämför identifierade standardkort med befintlig
TCGdex/Cardmarket-motor. Priser anges bara när SEK/EUR kan verifieras. Om katalogen bara visar ett
varumärke används mer specifik bild- eller länktext. URL-rubriker märks
separat och får inget exakt jämförelsepris.
Vinteds verifierade katalogtotal (säljarpris + köparskydd) visas som huvudpris.
Katalogens två prisbelopp måste stämma med det separat lästa annonspriset;
ingen avgift uppskattas. Vid okänd avgift visas säljarpriset utan rabattprocent.
Frakt är okänd. Maxpris för 35 % avkastning inkluderar köparskydd men är före frakt.
Graderade, förseglade, varianter och osäkert matchade kort får inget exakt
jämförelsepris. Katalogen bär bara annonsens huvudfoto, så alla säljarfoton
hämtas från annonsens detaljsida för okontrollerade annonser i visningsordning
(`detail_photo_limit` per körning, cachat med `imagesChecked` i datan så
täckningen växer körning för körning utan omhämtning).

**Automatisk hämtning kräver Vinteds tillstånd.** Vinteds användarvillkor
förbjuder scraping utan tillstånd. Skriptet använder inte privata API:er,
inloggning, sessionscookies, proxyrotation, CAPTCHA-lösning eller andra
kringgåenden. Det kontrollerar robots.txt för varje katalogadress, hämtar sidvis högst
10 sidor huvudflöde (Vinteds katalog gav tom sida 11 vid kontroll 2026-12-19)
plus riktade sökningar (Charizard/PSA/sealed/Pikachu/vintage/151/Umbreon/Gengar,
2 sidor var, hämtas först så fynden inte trängs ut) per körning — upp till
1 200 identifierbara, unika annonser totalt — väntar
minst 10 sekunder mellan anrop och respekterar i förekommande fall längre
väntetider från robots.txt. Hämtningen avbryts om en sida inte ger nya
annons-id:n, vid nekad åtkomst eller ändrad layout. Vid nekad åtkomst
behålls tidigare data med tydlig pausstatus.

Ägaren har bekräftat att Vinted har gett erforderligt tillstånd till insamling och publicering (2026-12-16).
1. Aktivering: `config/vinted.json` med `"authorized": true`. En ändring i konfigurationsfilen på main triggar en första körning.
2. Kör också Actions → Uppdatera Vinted → Run workflow vid behov.
   Den planerade körningen sker en gång i timmen, minut 15 (UTC).
3. Kontrollera fliken Vinted och workflow-loggen. Vinted-HTML:en kan ändras;
   exakt antal annonser beror på Vinteds svar.

Styr sidgräns via `max_pages` (1–20), riktade sökord via `searches`
(högst 8) + `search_pages` (1–3), detaljfoto-tak via `detail_photo_limit`
(0–200, samma paus/robots/stopp-regler som katalogen) och paus via `delay_seconds`
(minst 10) i `config/vinted.json`. Vid HTTP 429 väntar även framtida
körningar minst 24 timmar eller längre enligt Retry-After. Vid HTTP
401/403/451, nekad robots.txt eller verifieringshinder förblir hämtningen
pausad tills tillståndet kontrollerats och `resume_token` höjts. Höj
inte token som ett sätt att kringgå en spärr.

För att stänga av, sätt `"authorized": false` i konfigurationsfilen eller GitHub Actions repository variable `VINTED_SCRAPING_AUTHORIZED` till `0` (överordnad avstängning).
Tradera-workflowen påverkas inte. Observera att avstängning inte tar bort
tidigare hämtad data; äldre data märks som inaktuella efter två timmar.
Vid tillbakadraget publiceringstillstånd ska även tidigare Vinted-data tas bort.

Lokalt kan du analysera en sparad HTML-fil som du har rätt att använda:
`python3 scripts/fetch_vinted.py --html /sökväg/katalog.html --output /tmp/vinted.json`.
Den koden gör inga anrop till Vinted men hämtar normalt Cardmarket och växelkurs.
Offline-regressionstester: `python3 tests/test_vinted.py`.

### Säkrare jämförelse av tryck

Produkt-ID:n i Cardmarket får inte härledas från ordningen i TCGdex (kända
fel för Aquapolis/Skyridge). Tyranitar 40/147 och H28 är explicit kopplade
till 275112 respektive 275071 och kontrolleras mot produktlistans namn/set.
Pikachu ex i 30th Celebration (053, 054, 149, 150) har också individuellt verifierade ID-kopplingar. Samtliga fyra ID:n måste dessutom finnas i samma expansion i produktlistan; den verifierade expansionen ersätter setdb:s möjliga felkoppling till ett parallelltryck. Vinted jämför med Cardmarket-priset avrundat till ören.
Övriga dubbletter som saknar verifierad ID-koppling visas utan pris eller
maxbud; namnmatchning ensam får aldrig ett exakt jämförelsepris. Explicit
reverse holo använder enbart reverse-prisfälten, non-holo använder
standardpriset. PriceCharting kan visa andra värden eftersom prisguiden
använder andra marknader, skick och försäljningsdata.
Vid ändring av matchningsmotorn eller Vinted-skriptet (utan ändrad konfig) prisomräknar Vinted sparade
annonser utan nya kataloganrop och bevarar ursprunglig hämtningstid.

Vinted-workflowen kör de nätverksfria regressionstesterna före hämtningen.
Den manuella matchningslistan inkluderar enbart verifierade eller entydiga produkter.

## PriceCharting

Kortsöken (t.ex. "Pikachu 6/12") visar PriceChartings priser —
ograderad, Grade 9 och PSA 10 i USD med ungefärligt SEK-värde —
bredvid Cardmarket-värdet. Priserna hämtas server-side i
GitHub Actions-workflowen (`scripts/fetch.py` anropar
`scripts/fetch_pricecharting.py`), aldrig i klienten/webbläsaren.

**Ägaren har bekräftat att PriceCharting har gett tillstånd till
automatisk insamling och publicering av priser på den här sidan
(2026-12-18).** Hämtningen läser en konsolsida per set
(`/console/pokemon-<set>`, setets kort med Ungraded/Grade 9/PSA 10)
i roterande urval: äldst hämtade set först, högst
`maxSetsPerRun` (8) set per körning, minst `delaySeconds`
(3) sekunder mellan anrop, robots.txt kontrolleras före
hämtningen och HTTP 401/403/429/451 eller omdirigering stoppar
körningen med gamla priser kvar. Inga privata API:er, inloggning,
cookies, proxyrotation eller CAPTCHA-lösning används. Bara
basprodukten tas med — variantprodukter ([Reverse Holo],
[1st Edition] m.fl.) skulle ge fel pris för standardkortet.
Promo-set utan verifierad konsolform hoppas över; söken visar då
bara länken till PriceCharting, aldrig ett gissat pris. Konsolsidan
listar setets dyraste kort (upp till 150 rader), så billiga kort i
stora set kan sakna hämtat pris; hämtdatum visas i söken.

Priserna lagras i `data/manual_index.json` under `pricecharting`
(workflowen committar den filen redan), med USD/SEK-kurs från ECB.
För att stänga av: `"authorized": false` i
`config/pricecharting.json` eller miljövariabeln
`PRICECHARTING_SCRAPING_AUTHORIZED=0`. Vid tillbakadraget
tillstånd ska även tidigare hämtade PriceCharting-priser tas bort.
Offline-regressionstester: `python3 tests/test_pricecharting.py`.

## Medlemmar och adminpanel (Spark)

Samma Google-inloggning som chatten. ☰ → Mitt konto visar eget UID och roll och har en Logga ut-knapp som avslutar Firebase-sessionen.
Ägaren kan utse admins, ändra medlemsroller och hantera avstängningar.
Adminpanelen har medlemslista, systemnotis och revisionslogg.
Inga betalda molnfunktioner behövs. Följ [ADMIN-SETUP.md](ADMIN-SETUP.md)
för att testa/publicera Firestore-reglerna och utse första ägaren i Firebase Console.
Den statiska annonsdatan är fortfarande publik på GitHub Pages.

### Mitt konto och privat synkning (Spark)

Öppna ☰ → Mitt konto. Där visas roll, medlemsdatum, ett privat visningsnamn
och en uppladdad profilbild (komprimerad till JPEG; Google-/chattnamnet ändras inte).
Favoritsökord, setbevakningar, samlingen "Äger" och fyra notiskategorier
sparas i ett privat Firestore-dokument per konto och uppdateras mellan enheter.
Befintliga lokala favoriter/samling/setbevakningar kan föras över med
**Importera tidigare data från den här enheten** efter inloggning. Inget
gammalt lokalt underlag tas bort eller flyttas automatiskt till ett konto.
Annonsmärkningar (Följer/ointressant), skick och manuella matchningar är fortsatt
lokala och använder den tidigare synkkoden. Notishistoriken är lokal men
separerad per inloggat kontos UID.

Synkstatus visas under Mitt konto. Ändringar köas i aktuell flik tills
Firestore bekräftar dem; behåll fliken öppen och försök igen vid nätfel.
Kontot fungerar utan nya fakturerade tjänster på Spark inom gratisgränserna.
Webbnotiser kräver fortsatt att appen är öppen. På äldre Android-APK
är favorit- och prislarm i bakgrundsjobbet gemensamma: båda måste vara på
för att bakgrundsjobbet ska få favoriter. När appen är öppen fungerar
reglagen separat. Se ADMIN-SETUP.md för regeltest och publicering.

## POKÉX – marknadsläget (Statistik)

Under Statistik, i POKÉX-panelen. POKÉX använder den gemensamma
sålda-historiken, oberoende av personliga filter, märkningar och skickbetyg.
Ingen ny tjänst eller API-nyckel krävs; befintlig GitHub Pages/Actions-drift
och Firebase Spark behålls.

- **Marknadsindex:** 100 × summan verifierade slutpriser / summan positiva
  sparade Cardmarket-referensvärden, exklusive frakt. Marknadsrabatt = 100
  minus index (negativ rabatt = premie). Detta är relativvärde, inte en
  skattning av hela Sveriges Pokémonmarknad eller garanterad nettovinst.
- **Potentiella fynd:** andel slutpriser på eller under arkivets sparade
  positiva maxbud, av de jämförbara försäljningar som har ett sådant maxbud.
  Träffar med okänd frakt anges separat; inget maxbud gissas.
- **Underlag:** upp till 30 föregående kalenderdagar + aktuell arkivdag
  (Stockholmstid), exakt matchade ograderade enskilda kort med verkligt
  positivt slutpris och värde; osäkra/flaggade poster, dubbletter och
  Vinteds osålda fastpriser utesluts. Sparade referenspriser kan ha
  berikats senare och kan avvika från dagens blandvärde.
- **Historik:** värdeindex per avslutad kalenderdag med minst fem giltiga
  försäljningar. Faktisk arkivhistorik, inga påhittade punkter.
- **Trend:** medianen av procentförändringar i slutprismedianen per samma
  produkt-ID och finish, två hela sjudagarsperioder. Minst 30 försäljningar
  och fem observerade dagar i varje period, minst tio produkter med
  minst två försäljningar per period. Över +5 % = Bull market, under −5 %
  = Bear market, annars Neutral. Återhämtning om föregående motsvarande
  veckojämförelse var under −5 % och senaste över +5 %. Trösklar är
  heuristik, inte investeringssignaler; skick/språk kan skilja sig.
  Otillräckligt underlag visas som Ej fastställd.
- **Säljtrycksindex:** 0–100, där 50 är neutralt, högre värde betyder prispress
  och lägre betyder prislyft. Utgår från samma produkt-ID/finish som trenden,
  och räknar försäljningar för just dessa gemensamma korttyper. Två hela
  sjudagarsperioder efter arkivets första observerade dag, alla sju dagar
  observerade, minst 30 gemensamma försäljningar per vecka och tio korttyper.
  Prisförändringens neutralzon ±5 %, därefter linjär skala till 50 poäng vid
  ±20 %. Volymfaktor = 1 + volymförändring (andel), begränsad till 0,5–1,5;
  index begränsas till 0–100. Volymändring över ±15 % märks som ökande/avtagande.
  Volym ensam ger aldrig sälj- eller köpsignal. Ofullständigt arkiv eller
  otillräckligt underlag ger ingen signal. Arkivets täckning kan variera;
  indikatorn mäter observerade avslut, inte osålda annonser eller orsakssamband.
- Statistik laddar hela arkivet vid öppning/omladdning; Arkivets senaste tid och period visas. En äldre månad
  som ännu inte finns lokalt markeras som ofullständig.

Offline: `node tests/test_pokex.js` (mått, filter, historik, trend och arkivuppdatering).

## Annonsprofil: bild och delning

Annonsrubriken visas ovanför fotot i Tradera/Vinted/Mix, inte ovanpå bilden.
Vinteds strukturerade katalogsuffix (varumärke/skick/storlek) döljs i
profilrubriken; originalannonsen finns kvar. Bilderna skalas proportionellt
utan beskärning, med pilar och bildräknare under fotot. Bildtryck öppnar samma zoomgalleri.
**Dela** bredvid Till annonsen öppnar enhetens delningsmeny för en länk till
annonsprofilen i PokéTradera, annars kopieras länken, med markerbart URL-fält
som reserv. Länken går till originalannonsen om den inte längre finns i flödet.
Ingen privat kontodata delas.
Browserregression: `node tests/test_listing_profile_browser.cjs` (Playwright/Chromium)
eller GitHub Actions → Testa annonsprofil (mobil och dator), på gratis publik runner.

## Flaggade annonser (admin/ägare)

Adminpanel → Flaggade annonser visar aktiva rapporter sorterade med högst
antal först: 1 normal, 2–4 förhöjd, 5+ hög prioritet. Admin kan se berörda
konton, godkänna felmatchning, avvisa (nollställer aktiva rapporter),
korrigera direkt via verifierat Cardmarket-index eller återställa senaste
granskningsbeslutet innan en ny flaggningsomgång. Adminrättning prioriteras
framför medlemsförslag utan att radera dem. Vid återställning hämtas
föregående matchning. En granskad annons kan rapporteras på nytt.

Beslut och historik skrivs atomiskt i Firestore. Historiken visar senaste
100 beslut. Berörda aktiva rapportörer får en länkad notis i appens
notismeny när den är öppen eller öppnas igen (ingen push med stängd app);
mottagare kan läsa bara sina egna berörda granskningshändelser.
Befintlig gratisplan kvar. Reglerna för matchFlags och matchFlagReviews
måste publiceras i Firebase Console innan funktionen fungerar i produktion.
