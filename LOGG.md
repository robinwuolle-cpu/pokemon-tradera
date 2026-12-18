# Projektlogg
## 2026-12-16 – ChatGPT
- Separat Vinted-flik med fastpris, sökning, filter och Cardmarket-prisjämförelse.
- Isolerad HTML-insamlare och workflow; aktiveras först när Vinted-tillstånd finns och repository-variabeln VINTED_SCRAPING_AUTHORIZED=1 sätts.
- Hämtningen stoppar vid nekad åtkomst och sparar tydlig felstatus utan att radera senaste data; inga liveannonser har hämtats i detta arbetspass.
- Tradera-motorn och dess befintliga workflow är oförändrade.
- Offline-regressionstester för Vinted och befintlig matchning passerar.

## 2026-12-16 – ChatGPT: aktivering
- Robin har bekräftat att Vinted-tillstånd finns för automatisk insamling och publicering.
- Aktiverat workflow via `config/vinted.json`; ändring av config på main startar en första körning. Avstängning via config eller GitHub-variabel=0.
- Befintliga robots.txt-kontroller, tak på en katalogförfrågan per körning och stopp vid nekad åtkomst kvarstår.

- Första livekörningen lyckades: 60 annonser. Katalogens generiska märkesrubrik korrigeras nu med mer specifik länk-/bildtext; om bara URL-ord finns visas dessa tydligt markerade, utan exakt Cardmarket-pris.

## 2026-12-16 – ChatGPT: större Vinted-hämtning
- Utökat till högst 10 katalogsidor och 600 unika annonser per timme (minst 10 sekunder mellan anrop, robots.txt kontrolleras för varje sida).
- Dubbletter på annons-id rensas; upprepade/tomma sidor avslutar pagineringen. HTTP 429 respekterar minst 24 timmars paus, nekad åtkomst stoppar kommande körningar tills kontroll har gjorts.
- 12 Vinted-regressionstester samt befintliga Tradera-tester passerar. Endast Vinted-filer ändrade.

## 2026-12-16 – ChatGPT: rättat variantmatchning
- Tyranitar Aquapolis 40/147 var felkopplat till holo H28 (id 275071). Rätt standard-ID är 275112; H28 är 275071. Källa: Cardmarkets variantsidor och tcgdex/cards-database#2325.
- Gemensam matchning gissar inte längre produkt från ID-ordning; overifierade dubbletter och enbart namn visar inget jämförelsepris. Non-holo/reverse skiljs åt.
- Direktlänk till PriceCharting 40/147. Vinted-prisomräkning av befintlig snapshot sker utan nya Vinted-anrop vid motorändring. UI döljer gamla overifierade priser tills data uppdaterats.

## 2026-12-16 – ChatGPT: Vinteds katalogpris inklusive köparskydd
- Katalogens två belopp verifieras mot separat säljarpris; inkl. köparskydd visas som huvudpris. Ingen schablonavgift, frakt fortsatt okänd.
- Rabatt och sortering baseras på verifierad katalogtotal; okänd avgift ger ingen rabattprocent. Maxpriset inkluderar avgift men inte frakt.
- Vinted-snapshot prisomräknas automatiskt vid kodändring utan extra kataloganrop. 14 Vinted-tester, befintliga matchningstester och JS-syntaxkontroll passerar.
 
## 2026-12-16 – ChatGPT: återställt Vinted-beroende
- Vinted-körningarna 49891702246 och 49894412678 kraschade med AttributeError: fetch.pricecharting_url saknades efter senare ändringar i fetch.py.
- Återställt PriceCharting-länk, verifierade produkt-ID:n och skydd för variant/namnmatchning. Nyare Tradera-funktioner (manuell matchning, avslutade annonser m.m.) behålls; manuellt index hoppar över oidentifierade dubbletter.
- Nätverksfria Vinted-regressionstester körs innan automatisk hämtning. Ingen ändring av schemat, tillstånd, robots- eller pausregler.
 
## 2026-12-16 – ChatGPT: Pikachu ex 30th Celebration
- Verifierat Cardmarket ID 907660 (053), 907661 (054), 907756 (149), 907757 (150) mot PokePrice Lab, TrackMyDex, Check Pokémon Card/TCGGO. Direktlänkar till respektive PriceCharting-kort.
- Standardtrycken är holo; motsägande reverse/non-holo får inget exakt pris. Ingen ID-ordningsgissning. Vinted använder ören även för jämförelsepriset.
- Offline-test täcker annonsens faktiska rubrik och pris 15,45 + avgift = 23,72 kr, rätt produkt-ID, fyra varianter och manuell matchning.
- Live-prisomräkningen avslöjade att setdb pekade på idExpansion 6604, vars Pikachu ex har ID 908031/908032/908132/908133, trots att 907661 finns i prisguiden. Sök i hela aktuella produktlistan efter alla fyra verifierade ankarkorten; använd bara expansionen där samtliga finns tillsammans. Samma kontroll används för manuellt index. Regressionstest med felaktig setdb-expansion och parallelltryck.

## 2026-12-16 – Muse: Vinted likriktad med Tradera + dölj-över-maxbud-fix
- Vinted-fliken har nu samma kort/flikar/verktyg som Tradera, anpassat för fastpris: kortbild med reservkälla, standardpris + skickpris, skickbetyg Poor–Mint, ⭐ intressant/🚫 ointressant, stjärna/favoriter (sökord delas med Tradera, notis vid nya träffar), manuell matchning via ⚠️-flaggan, Felmatchade-flik, Maxpris + Potentiell vinst för 35% profit EXKLUSIVE FRAKT och kryssruta "Dölj annonser som äter upp Maxbudet". Säljarfilter/-sortering är inkopplad men katalogdatan saknar ännu säljarfält, så den är tom tills fältet finns.
- Buggfix Tradera: kryssrutan dolde bara bud > maxbud; annonser där frakten äter hela 35%-marginalen har maxBidSek=null i datan och blev kvar, så rutan såg verkningslös ut. Nu döljs även de (och skickjusterat maxbud används). Verifierat i headless webbläsartest mot riktig data.

## 2026-12-16 – Muse: manuell matchning direkt till alternativlistan
- Första tomma prompt-rutan borttagen: klick på ⚠️-flaggan öppnar alternativlistan direkt, härledd från annonsens titel/nuvarande matchning. Det räcker att skriva bara numret (1, 2, ...); "1." och hela raden accepteras också, ogiltigt val frågas om i stället för att avbryta tyst.
- Saknas rätt kort i listan går det att skriva eget kortnummer/set (t.ex. 4/102) i samma ruta och få nya alternativ. Gäller både Tradera- och Vinted-fliken. Verifierat headless: "2" valde Magneton 082/165 direkt ur listan för 82/165.

## 2026-12-16 – Muse: alla alternativ numrerade vid manuell matchning
- Manuell matchning listar nu alla kandidater numrerade (upp till 20 visade, med totalantal om fler), inte bara de namnmatchade: samma nummer/setstorlek ger max 15 alternativ i setdb (t.ex. 1/30), setnamn + kortnamn listar alla med namnet i setet, och saknas nummer listas alla kort med exakt samma namn (Pikachu 150 st, 20 visas + "skriv kortnummer/set för att smalna av"). Mest relevanta först. Gäller Tradera- och Vinted-fliken; bara siffran räcker som val.

## 2026-12-16 – Muse: synk, notiser, budhistorik, samfrakt, statistik, prislarm + snabb-läsning
- Snabb-läsning på varje kort (Tradera + Vinted): nuvarande bud/pris, värde, maxbud/maxpris 35% och potentiell vinst som fyra stora siffror direkt under titeln, grönt/rött mot maxbudet; osäker/graderat/förseglat/lot visar "–" med orsak, aldrig gissat pris.
- 1 Synk mellan enheter utan konto: 🔄 Synka enheter ger kod/länk (#sync=...) med märkningar, skick, favoriter och manuella matchningar; import slår ihop. Koden innehåller användarens data — delas bara med sig själv.
- 2+6 Notiser/prislarm: PWA (manifest + service worker + ikon), 🔔 Notiser-knapp, data uppdateras var 5:e minut medan sidan/appen är öppen; notis vid ny favoritträff, favorit under maxbud och intressanta med ≤5 min kvar (en gång per annons). Riktig push med stängd app kräver push-server som GitHub Pages saknar — ärligt kvar.
- 3 Budhistorik: fetch.py sparar bud/pris per körning i today.json (bidHistory, max 48 punkter); intressanta visar sparkline + rörelse/stillastående.
- 4 Säljarsamfrakt: panel för vald säljare och för intressanta hos samma säljare — totalt bud/värde/maxbud/vinst med EN frakt = högsta enskilda (antagande visas, säljarvillkor måste kontrolleras).
- 5 Statistik i Avslutade: antal med slutpris+maxbud, andel slutpris under maxbud, snitt slutpris vs värde/maxbud.
- Testat headless med syntetiska kort: snabb-block, prislarm + slutar-snart-notiser staplade, samfrakt + budhistorik i Intresserade, synk-roundtrip, Avslutade-statistik; matchningstesterna gröna inkl. nya budhistoriktester.

## 2026-12-17 – Muse: pokeboll-ikon
- Ny pokeboll som favicon (`assets/favicon.svg`), PWA-ikon (`assets/icon.svg`, purpose any) och maskable hemskärmsikon (`assets/icon-maskable.svg`, fullbleed med bollen i säker zon) i manifestet; `apple-touch-icon` + iOS-webapp-meta i index/vinted, service worker-cache bumpad till v2 med ikonerna i skalet.
- Pushas ihop med väntande synk/notiser/budhistorik/samfrakt/statistik/prislarm + snabb-läsning (godkännandekorten löpte ut två gånger 2026-12-16).
- Ärligt kvar: connectorn pushar bara UTF-8, så PNG-ikoner (192/512, apple-touch 180) kan inte pushas den vägen — SVG används; iOS kan i värsta fall falla tillbaka på skärmbild vid "Lägg till på hemskärmen".

## 2026-12-17 – Muse: PNG-ikoner för hemskärmen
- iOS ignorerar SVG som apple-touch-icon (Robin fick skärmbild på hemskärmen). `scripts/make_icons.py` (ren Python, inga beroenden) genererar pokeboll-PNG: `apple-touch-icon.png` + `assets/apple-touch-icon.png` (180), `assets/icon-192.png`, `assets/icon-512.png`, `assets/icon-maskable-512.png`. Index/vinted pekar apple-touch-icon på PNG, manifestet listar PNG-ikonerna först, service worker-cache v3.
- Connectorn pushar bara UTF-8, så PNG:erna committas av GitHub Actions: workflowen kör `python3 scripts/make_icons.py` och `git add` på PNG-filerna i commit-steget.

## 2026-12-17 – Muse: pokeboll-ikon cache-bust
- Live-PNG verifierad som pokeboll (180x180) i både rot och assets, men Robin fick ändå iOS P-platshallare — gammal index/ikon-cache eller genväg skapad före PNG-deployen. Alla ikon-URL:er (apple-touch, precomposed, PNG-favicon, manifestikoner) cache-bustade med ?v=20261217pokeball2, PNG lagd före SVG-favicon, service worker-cache bumpad till v4 och skalet hämtas med cache reload.

## 2026-12-17 – Muse: mobilnotis vid 5 minuter kvar, testnotis
- 5-minutersnotisen för ⭐ intressanta fanns redan (medan appen är öppen), men gick inte att verifiera på mobilen: 🔔 Notiser skickar nu en testnotis direkt vid godkänt tillstånd, och saknas Notification-API (iPhone i Safari-flik) förklaras att sidan måste öppnas via hemskärmsikonen.
- Buggfix: notisnyckeln brändes även utan notistillstånd, så mobilnotisen kunde aldrig skickas om tillstånd gavs senare inom fönstret. Nu sparas sidvisning och mobilnotis separat; PNG-ikon + tag/renotify på notisen, tryck på notisen öppnar Tradera-annonsen, och kontroll körs direkt när appen återkommer i förgrunden (iOS pausar timers i bakgrunden).
- Ärligt kvar: push med helt stängd app kräver push-server (GitHub Pages har ingen) — notisen gäller medan appen är öppen/i bakgrunden.

## 2026-12-17 – Muse: testnotis-knappen borttagen
- Robin bekräftade att testnotisen fungerar, så 🔔 Notiser-knappen och testnotisen är borttagna. Notislogiken för intressanta med 5 min kvar, favoritträff och prislarm under maxbud är kvar; notistillstånd begärs diskret när en annons markeras ⭐ intressant eller läggs som favorit. Service worker-cache bumpad till v6.

## 2026-12-17 – Muse: scroll-pilar
- Robin önskade pil i mitten av nedre kanten när man scrollar neråt (scrollar ända ner) och pil i mitten av övre kanten vid scroll uppåt (scrollar ända upp). Ny delad modul `assets/scroll-arrows.js` + CSS i `assets/style.css`, inlagd på både Tradera- (index.html) och Vinted-sidan (vinted.html). Pilen visas bara åt det håll man scrollar och döljs vid kanten den pekar mot; klick scrollar mjukt (direkt vid prefers-reduced-motion), eget scrollande avbryter hoppet. Service worker-cache bumpad till v7.

## 2026-12-17 – Muse: lång sidfotstext borttagen
- Robin bad ta bort den långa förklaringstexten i sidfoten. Hela footer-blocket borttaget på både Tradera- (index.html) och Vinted-sidan (vinted.html), ingen ersättningstext. Service worker-cache bumpad till v8.

## 2026-12-17 – Muse: Vinted säljarbild som bildfallback
- Robin: om ingen bild visas på Vinted ska Vinteds annonsbild användas. `fetch_vinted.py` hämtar nu säljarbilden ur katalogen (JSON-LD `image` eller grid-img srcset/src, bara https på *.vinted.net) som `sellerImage`, bevaras vid prisomräkning. Vinted-sidan visar säljarbilden när kortbild saknas och faller tillbaka på den när kortbild/reserv fallerar, märkt "Säljarens foto på Vinted". Service worker-cache v9. Säljarbilder syns i datan från nästa Vinted-körning.

## 2026-12-17 – Muse: sticky Tradera/Vinted-meny + metatext borttagen
- Robin önskade att Tradera/Vinted-knapparna blir en meny som alltid visas överst oavsett scroll: menyn är nu sticky toppmeny (med safe-area och blur) på både index.html och vinted.html; scroll-upp-pilen flyttad ned under menyn så de inte överlappar.
- Metatexten ("… auktioner slutar … · uppdaterad … · källa: Tradera API v4 · 1 € = … kr (ECB …)") borttagen på Tradera-sidan, och motsvarande metarad på Vinted-sidan; fel-/statusmeddelanden visas fortfarande. Service worker-cache bumpad till v10.

## 2026-12-17 – Muse: Tradera-sessionen i PWA:n
- Robin loggas ut från Tradera inne i PokéTradera-appen och vill förbli inloggad där (inte extern öppning). Orsaker utanför vår kontroll: manifestets scope är vår egen sida, så Tradera-länkar är utanför scope och iOS öppnar dem i in-app Safari-vyn (Safari View Controller) med Safaris cookies — inloggningen i Tradera-appen delas aldrig med webben, och PWA:n har egen lagring skild från Safari. Service workern kan inte röra tradera.com-cookies (den styr bara vår origin).
- Fixat från vår sida: Tradera-API:ts http://-annonslänkar normaliseras till https (fetch.py + klienten för befintlig data/kopior), Tradera-/Vinted-annonslänkar öppnas i samma fönster i stället för target=_blank (ny vy tappade sessionen), service workern bypassar uttryckligen all cross-origin-trafik. Cache v11.
- Kvar hos Robin/iOS/Tradera: logga in på tradera.com i Safari eller in-app-vyn med "håll mig inloggad" ikryssad — den sessionen delas med in-app-vyn. Löper Tradera-cookien ut eller iOS rensar webbdata loggas man ut igen; det styr inte vår kod.

## 2026-12-17 – Muse: Google-inloggning + chatt/viska (avstängd tills Firebase-config)
- Robin valde eget Firebase-projekt för PokéTradera (inte Mörkervalvs). All kod förberedd och pushad avstängd: `assets/auth-chat.js` (Firebase Auth Google, inloggningsgrind på Tradera+Vinted, 💬 Chatt i menyraden med allmän chatt + viska till vald användare, presence i `users`), `assets/firebase-config.js` (null = avstängd, sidan fungerar som förut), `firestore.rules` (inloggning krävs för allt, ingen skriver i annans namn, viskningar bara mellan deltagarna), `FIREBASE-SETUP.md` (klick för klick: skapa projekt, webbapp, Google Auth, authorized domain robinwuolle-cpu.github.io, Firestore + regler, config i filen — aldrig nycklar i chatten). Service worker-cache v12.
- Testat headless mobilvy båda sidorna i avstängt läge: chattknapp i menyn, panel med setup-besked, ingen grind, inga JS-fel; matchningstester gröna. Live-verifiering av inloggning/chatt kräver Robins Firebase-projekt + config.

## 2026-12-17 – Muse: login-sida först
- Robin: först ska en login-sida dyka upp, sen kommer man in till PokéTradera. Grinden är nu en ren login-sida statiskt först i index.html och vinted.html med kritisk inline-CSS (`html.auth-pending` döljer allt innehåll redan vid första målningen, innan style.css/auth-chat.js laddats); innehållet visas först när Google-inloggning bekräftats via onAuthStateChanged. Utloggning visar login-sidan igen. Utan Firebase-config tas grinden bort direkt som förut. Inloggningsknappen är inaktiverad ("Laddar inloggning…") tills Firebase laddats. Service worker-cache v13.

## 2026-12-17 – Muse: inloggningen skickade inte vidare (redirect trasig)
- Robin (iPhone-PWA): Google-inloggningen skickade honom inte vidare, tillbaka till login-sidan. Rotorsak: `signInWithRedirect` med appen på robinwuolle-cpu.github.io och authDomain på *.firebaseapp.com — redirect-flödet läser sitt state via cross-origin-iframe mot authDomain och Safari/Chrome blockerar den lagringen (storage partitioning); i standalone-PWA lämnar redirect dessutom appen. Felet svaldes dessutom tyst av `getRedirectResult(...).catch(() => null)`.
- Fix enligt Firebase "redirect best practices" alternativ 5+2: Google Identity Services direkt på sidan + `signInWithCredential` när `googleClientId` finns i firebase-config.js (state i appens egen origin, varken popup eller redirect), annars `signInWithPopup`. Redirect-fel visas nu på login-sidan i stället för att sväljas. Service worker-cache v14.
- Återstår för full GIS-väg: OAuth-webbklientens client ID i `assets/firebase-config.js` (`googleClientId`) + https://robinwuolle-cpu.github.io som auktoriserad JavaScript-origin på klienten i Google Cloud Console. Tills dess används popup-flödet.

## 2026-12-17 – Muse: chatt "Missing or insufficient permissions"
- Robin inloggad men allmän chatt nekades vid skicka. Fältaudit: kodens skrivfält (chatMessages {uid,name,text,ts}, whispers {fromUid,fromName,toUid,toName,participants,text,ts}, users {name,photo,lastSeen}, serverTimestamp) matchade reglernas hasOnly exakt — de publicerade reglerna i Firebase Console avviker alltså från repots (troligen production-mode standardregler kvar eller fel inklistring), eller den strikta `ts == request.time`-jämförelsen föll.
- Reglerna gjorda robustare med samma säkerhet: `ts is timestamp` i stället för exakt request.time-jämförelse, typkontroll även på fromName/toName. Läsfel i chatten visas nu i panelen i stället för att sväljas som "Inga meddelanden ännu". Cache-bust auth-chat.js?v=20261217chatfix, service worker-cache v15.
- Återstår: publicera repots firestore.rules i Firebase Console (projekt poketradera → Firestore Database → Rules → ersätt allt → Publish) och verifiera att aktiv version är den nya; därefter testa skicka i allmän chatt + viska.

## 2026-12-17 – Muse: login-skärmen blinkade vid sidbyte
- Robin: login-sidan ("Laddar inloggning…") dök upp som laddningsskärm när han bläddrade mellan Vinted och Tradera, trots inloggad. Orsak: `html.auth-pending` sattes statiskt på varje sida och togs bort först när Firebase laddats från CDN och `onAuthStateChanged` bekräftat sessionen.
- Fix: lokal inloggningshint (`localStorage` `poketradera-auth-known`, sätts vid bekräftad inloggning, rensas vid utloggning; Firebase egen `firebase:authUser:`-nyckel räknas också). Ett inline-script i index.html/vinted.html tar bort `auth-pending` före första målningen när hint finns, så innehållet visas direkt vid sidbyte; auth-chat.js hoppar över laddningsgrinden och låter Firebase bekräfta sessionen i bakgrunden. Visar sig sessionen vara borta kommer login-sidan tillbaka och hinten rensas. Hinten är bara visning — chatt/Firestore kräver fortfarande riktig session. Dubblerad "Laddar inloggning…"-text under knappen borttagen; Vinted-sidan registrerar nu också service workern. Cache-bust `?v=20261217noblink`, service worker-cache v17.
- Testat headless mobilvy 390×780 med mockad Firebase: hint → gate dold direkt på båda sidorna och vid sidbyte, stale hint → gate tillbaka + hint rensad, ingen hint/utloggad → login-sida med aktiv knapp, inloggning sätter hinten, inga JS-fel; matchningstesterna gröna.

## 2026-12-18 – Muse: viskningsfix (sammansatt index saknades)
- Svep efter chattfixen: viskningsfrågan kombinerade `array-contains` på participants med `orderBy("ts")` — det kräver ett sammansatt Firestore-index som inte finns i poketradera-projektet, så första viskningen skulle nekas (failed-precondition). Fix: sorteringen borttagen ur frågan, viskningar sorteras i klienten (senaste 200 i paret). Cache-bust `?v=20261218viska`, service worker-cache v18.

## 2026-12-18 – Muse: scroll-bevarande vid skick/märkning
- Robin: vid ändrat skickbetyg scrollade annonsen iväg och han hamnade på annat kort. Orsaker: hela listan ritas om (och sorteringen kan flytta kortet när skickpriset ändras), och märkning nollställde pagineringen (`shown = PAGE`) så listan krympte under scrollpositionen.
- Fix på Tradera + Vinted: korten har `data-key`, render fångar det ändrade kortets läge före omritning och återställer scroll så samma kort ligger kvar på samma plats (försvinner kortet, t.ex. 🚫 i huvudlistan, ankras nästa kort). Pagineringen nollställs inte längre vid märkning. Cache-bust `?v=20261218scroll`, service worker-cache v19.

## 2026-12-18 – Muse: kryssruta "Högst potentiell vinst först"
- Robin önskade en kryssruta för potentiell högst vinst. Ny kryssruta på Tradera- och Vinted-sidan: ikryssad sorteras listan på samma potentiella vinst som kortet visar (35 % profit; Tradera inkl. känd frakt, annars före frakt märkt EXKLUSIVE FRAKT; Vinted före frakt), högst först. Kort utan vinst (osäker matchning, graderat/förseglat/lot, frakten äter marginalen) hamnar sist; lika vinst i sluttidsordning (Tradera) respektive underprisordning (Vinted). Kryssrutan vinner över sorteringsvalet och gäller alla vyer. Vinstberäkningen delad mellan kort och sortering (`potentialProfitSek`). Cache-bust `?v=20261218vinst`, service worker-cache v20.
- Testat headless mobilvy med syntetisk data på båda sidorna: ordning 701/351/176 kr vinst, omatchat kort sist, avkryssning återställer utan fel, inga JS-fel; matchningstesterna gröna.

## 2026-12-18 – Muse: PriceCharting-sökning namn + nummer
- Robin: rubriken "Beautifly 219/217 Holo Ascended Heroes Pokemon Prices" ska leta efter "Beautifly 219/217" på PriceCharting, inte hela rubriken. Ny `pricecharting_query` i scripts/fetch.py: identifierat kortnamn + nummer (numret ur rubriken vinner över label vid set+name-matchning), annars namnorden före nummerfraktionen i rubriken.
- Holo/reverse: PriceCharting har reverse holo och non-holo som egna produkter ([Reverse Holo]/[Non-Holo]), så de orden tas med i sökningen. Vanlig "holo" tas inte med — holo är standardprodukten för holo-kort (secret/illustration rares är alltid holo) och ordet drar in reverse-träffar. Shadowless, 1st edition och graderingsbolag+betyg (egna produkter/priser) tas med. Verifierade direktlänkar (/game/...) orörda.
- Klienten räknar om länken via nya delade assets/pricecharting.js (Tradera + Vinted) så befintlig data rättas direkt vid omladdning; fetch.py ger samma länk i ny data. Cache-bust ?v=20261218pc, service worker-cache v21. Regressionstester för Beautifly/reverse/holo/non-holo/shadowless+PSA gröna, node --check grön.

## 2026-12-18 – Muse: Cardmarket-länk bredvid PriceCharting
- Robin önskade Cardmarket-länk också bredvid PriceCharting-länken på korten. Nu visas "Cardmarket ↗" bredvid "PriceCharting ↗" på både Tradera- och Vinted-korten (tidigare bara på Vinted när verifierad cardmarketUrl fanns).
- Länken: matchad produkt direkt — verifierad cardmarketUrl om den finns, annars Cardmarkets idProduct-redirect (/en/Pokemon/Products?idProduct=N) ur matchningens idProduct (även manuell matchning). Saknas produkt-id blir det sökning på namn+nummer (/en/Pokemon/Products/Search?searchString=...), t.ex. "Beautifly 219/217". Klienten räknar länken via delade assets/pricecharting.js (cardmarketUrl) så befintlig data får den direkt; fetch.py sätter samma cardmarketUrl i ny data vid produktmatchning.
- Cache-bust ?v=20261218cm, service worker-cache v22. Tester: matchningstester gröna inkl. nya cm url-checkar, node --check grön, JS-logiken körd mot idProduct/verifierad URL/sökning med och utan matchning.

## 2026-12-18 – Muse: PriceCharting Gold Star/delta-symboler
- Robin: "Mew Gold Star 101/101 Dragon Frontiers" blev sökningen "Mew ☆ Δ 101/101" på PriceCharting, eftersom Cardmarket-namnet är "Mew ☆ Δ" (setdb "Mew ☆ δ") och skickades rått; produkten heter "Mew [Gold Star] #101". Ny översättning `pc_name` i scripts/fetch.py + `pcName` i assets/pricecharting.js: ☆/★ -> "Gold Star", så sökningen blir "Mew Gold Star 101/101" (klienten räknar om befintlig data direkt, fetch.py ger samma i ny data; säger rubriken Gold Star fast namnet saknar det tas det med som variantord, utan dubblett).
- Delta (δ/Δ) utelämnas: PriceChartings produktnamn har det inte ("Nidoran M #57" Dragon Frontiers), set/nummer identifierar kortet ändå. Syskon svepta ur setdb: ◇/♢ -> "Prism Star" ("Arceus Prism Star 96/131"), ♂/♀ -> M/F, α/β/γ/Ω skrivs ut, é -> e (Flabébé/Poké Ball), ’ -> ', — -> mellanslag, []()/kolon bort (Unown [A] -> "Unown A", Type: Null -> "Type Null"); & ' . - ! ? # + behålls, övrig icke-ASCII (katakana) tas bort. Cardmarket-länken orörd (dess egen namngivning).
- Cache-bust ?v=20261218goldstar, service worker-cache v23. Tester: matchningstester gröna inkl. nya pc-checkar (Mew ord+symboler, Prism, kön/delta, övriga symboler), node --check grön, JS-logiken körd mot samma exempel utan råa symboler i URL:en.

## 2026-12-18 – Muse: PriceCharting utesluter varianter som rubriken inte säger
- Robin: om rubriken inte säger 1st edition eller reverse holo ska PriceCharting-sökningen utesluta de alternativen (Shining Charizard 107/105 visade även [1st Edition]). PriceCharting har ett riktigt sökfilter för det: `exclude-variants=true` på search-products döljer alla variantprodukter ([1st Edition], [Reverse Holo] m.fl.). Minus-syntax i sökfrågan är inte dokumenterad och används inte.
- Filtret sätts bara när varken rubriken eller sökfrågan (identifierat namn) påstår en variant — det döljer ALLA varianter, så reverse/non-holo, 1st edition, shadowless, stamped/staff, prerelease, Gold Star/☆, Prism Star/◇, poke/master ball, cosmos/galaxy/cracked ice m.fl. stänger av det (annars hade t.ex. Mew Gold Star dolt sig själv; även när bara det identifierade namnet har ☆). Vanlig "holo" och "unlimited" blockerar inte. Verifierade direktlänkar (/game/...) orörda.
- `pc_exclude_variants` i scripts/fetch.py + spegling i assets/pricecharting.js (klienten räknar om befintlig data direkt). Cache-bust ?v=20261218exclude, service worker-cache v24. Tester: nya pc exclude-checkar (Shining/Beautifly/unlimited får filtret; reverse/1st/shadowless/non-holo/Gold/Prism får det inte) gröna, node --check grön, JS-logiken körd mot samma exempel. Ärligt: själva PriceCharting-sidan kunde inte hämtas härifrån (403) för att se träfflistan live — parametern är PriceChartings eget dokumenterade sökfilter, Robin ser resultatet vid tryck.
- Robins exempel Celebi 145/144 Skyridge (rubriken säger inte reverse, PriceCharting visade även Celebi [Reverse Holo] #145) täcks av samma filter: sökningen blir "Celebi 145/144" med exclude-variants=true; säger rubriken reverse holo sätts filtret inte. Regressionstest tillagt.

## 2026-12-18 – Muse: avvikelsekontroll trend/30-dagars + manuell PriceCharting-länk
- price_basis_eur (fetch.py, speglad i app.js/vinted.js): nära-noll (<0,10 €) mot rimligt andra värde ignoreras som trasigt (Robins Rayquaza EX 60/108 trend 0,02/30d 103,68 behåller värde/maxbud 821); två rimliga värden >10× isär = osäkert pris, diff/maxbud döljs med ⚠️-rad. Gäller Tradera+Vinted, manuell matchning och befintlig data vid omladdning.
- Manuellt matchade kort: PriceCharting-länken söker manuellt namn+nummer, inte rubrikens nummer eller lagrad direktlänk.
- Cache-bust 20261218avvikelse, SW v25. Matchningstester gröna inkl. Rayquaza-exemplet, node --check grön.

## 2026-12-18 – Muse: buggfixpaket (Robins "fixa alla")
- Vinted: testet för säljarbild-fallbacken uppdaterat (`sellerImage: None` i förväntan) — workflowen föll på teststeget sedan igår kväll och datan frös ~10 timmar; hämtningen körs igen efter push.
- Tradera-cron flyttad till udda minuter `7,37 * * * *` (GitHub tappade/försenade :00/:30-scheman timmar) + åldersvarning på Tradera-sidan när datan är >2 timmar gammal.
- Manuellt matchade kort: priset uppdateras från färskt `manual_index.json` vid varje datahämtning (Tradera + Vinted) i stället för fryst localStorage-pris.
- Vinted-sidan hämtar ny data var 5:e minut medan den är öppen (som Tradera); favoritnotiser triggas utan omladdning.
- Chatt/viska: viskningsfrågan har tak 1000 dokument; firestore.rules kräver nu `ts == request.time` (serverTimestamp, ingen framtida tid) och att namn = Google-kontots token-namn (ingen skriver under annans namn). Reglerna måste publiceras om i Firebase-konsolen för att gälla live.
- Utländska tryck: FOREIGN_RE täcker nu även tyska/franska/spanska/italienska/portugisiska/nederländska (engelskt namn+nummer får inte längre exakt engelskt Cardmarket-pris).
- Misslyckad 5-minutersuppdatering behåller listan/scrollen och varnar i statusraden i stället för att ersätta allt med felmeddelande (Tradera + Vinted).
- Scroll-pilen neråt laddar nästa 60 kort ("Visa fler") och scrollar till nya botten; upprepade tryck vandrar genom hela listan.
- Cache-bust `?v=20261218buggfix`, service worker-cache v26.

## 2026-12-18 – Muse: Vinted samma PriceCharting-logik som Tradera
- Robin: Vinted ska ha samma sak när det kommer till PriceCharting-länken. Kontroll: båda sidorna laddade redan samma delade assets/pricecharting.js och fetch_vinted.py använde samma pricecharting_url som Tradera (namn+nummer, reverse/non-holo, symboler, exclude-variants, manuellt matchade via klienten).
- Avvikelsen: Vinted-rubriker bär katalogsuffix (", varumärke: Pokémon, skick: ..., 28.31 kr") som Tradera-rubriker saknar. För kort utan nummerfraktion/matchning läckte suffixet in i sökningen — 279 av 600 live-annonser sökte t.ex. "Massa , varumarke Pokemon, skick Ny utan prislapp, 30.00 kr". Suffixet klipps nu i både assets/pricecharting.js och scripts/fetch.py (pc_title) innan all PriceCharting-logik, så befintlig data rättas vid omladdning och ny data direkt. Parentesnummer "(292/182)" hittas också nu, och rubrik som bara är "Pokémon kort" söker generiskt "Pokemon" i stället för tomt/suffix.
- Verifierat mot live Vinted-data (600 annonser): 0 länkar med varumärke/skick/pris i sökningen efter fix (före: 279). Exempel: Beautifly/Celebi med suffix söker namn+nummer med exclude-variants, reverse/non-holo tas med utan filter, Mew ☆ Δ söker "Mew Gold Star 101/101", manuellt matchad söker manuellt namn+nummer. Cache-bust ?v=20261218vintedpc, service worker-cache v27. Matchningstester gröna inkl. nya Vinted-suffixcheckar, Vinted-tester 16/16, node --check grön.

## 2026-12-18 – Muse: auto-matchning namn+nummer-dubbelkontroll (Tradera + Vinted)
- Robin: osäker matchning gav oftast två manuella alternativ där bara ett matchade namn+nummer — kan den dubbelkolla automatiskt och matcha auto? Gäller både Tradera och Vinted (samma fetch.match_by_number).
- Fyra entydiga dubbelkontroller, annars fortfarande osäkert utan pris: (1) namn+nummer: exakt ett kort i hela setdb med rubrikens nummer (fraktion/#nummer) vars namn står ordagrant i rubriken, utan Mega/EX/VMAX/possessiv-affix (Oricorio ex 018/080, Eevee #173 Promo; Mega Absol EX/Cynthia's Gabite/Birthday Pikachu #24 avvisas); Gold Star i ord = ☆/Star i setdb-namnet (Pikachu Gold Star 104/110). (2) Produktnivå: sekvensjustering setordning↔Cardmarket-expansion accepteras vid >=80 % total + långt block >=10 runt kortet (Aquapolis/Skyridge H-kort/Crystal-dubbletter sänkte totalen under gamla 90 %-gränsen; validerat mot verifierade/promo-mappade/unika produkter, promo-set med låg ratio uteslutna). (3) Nytrycksord som bekräftar identifierade setet ("Lycanroc 138/128, 30th" = 30th Celebration) är ingen osäkerhet; pekar ordet på annat set (Gengar 94/102 "30th Classic Collection" -> Triumphant) förblir det osäkert. (4) Set+namn (enda kortet med namnet i setet) + finish angiven (reverse/holo) och ingen motstridig fraktion = auto; utan finish förblir prisfältet okänt.
- Utländskt skärpt: icke-latinsk skrift (kinesiska/japanska/koreanska tecken) och setkoder JP/KR/KO/CN räknas som utländskt tryck (kinesiska 30th Pikachu, koreanska Kyogre får inte exakt engelskt pris).
- Live-mätning mot dagens data före push: Tradera 96 nya exakta (89 nummer/produktjustering+30th, 5 namn+nummer, 2 set+namn), Vinted 21 nya exakta (13 nummer, 5 set+namn, 3 namn+nummer). Inga tidigare exakta bytte produkt; 2 tidigare exakta blev korrekt osäkra (italienska Eevee, kinesiska Victini). Variant (pokeball/stamped/1st edition), Classic Collection-nytryck mot originalset, utländskt och flera alternativ förblir osäkra utan jämförelsepris/maxbud.
- Cache-bust ?v=20261218automatch, service worker-cache v28, metodetikett "namn+nummer" på båda sidorna. Matchningstester gröna inkl. nya auto-checkar, Vinted-tester 16/16, node --check grön. Ny data med auto-matchningarna kommer vid nästa Tradera-körning (cron 7,37) resp. Vinted-timkörning/prisomräkning.

## 2026-12-18 – Muse: mixad vy Tradera + Vinted
- Robin ville ha en mixad vy också: tredje menyknappen "Mix" (mix.html) bredvid Tradera/Vinted i den sticky menyn på alla tre sidorna, med chattknappen kvar och mobilanpassad menybredd.
- Mix-vyn hämtar data/today.json + data/vinted.json och blandar korten i samma lista; varje kort märks med källa (Tradera guld, Vinted turkos). Samma flikar (Alla/Intresserade/Ointressanta/Avslutade/Felmatchade/Favoriter), sök, typ/skick/säljare-filter, sorteringar (underpris, samma säljare, slutar snart med Tradera först och Vinted sist, pris) och kryssrutor (bara prisjämförelse, dölj över maxbud, högst potentiell vinst först) som Tradera-sidan. Vinted-priset som jämförs är total inkl. köparskydd, maxpris EXKLUSIVE FRAKT och "Fast pris" i stället för nedräkning; Avslutade innehåller bara Tradera.
- Märkningar/skick/manuella matchningar i mixen läses och skrivs till samma localStorage-nycklar som respektive sida (prefixade nycklar internt, så samma annons-id på båda sidorna inte krockar); favoritsökord delas som förut, seen-listor för favoritnotiser hålls isär per källa, synkkoden exporterar/importerar Tradera-delen i samma format som förut. Faller en källa vid hämtning visas den andra (och tidigare hämtade kort från den fallna källan) med varning i statusraden; åldersvarning per källa.
- Cache-bust ?v=20261218mix, service worker-cache v29 med mix.html i skalet. Testat headless mobilvy 390x780 med syntetiska kort från båda källorna (samma annons-id 123 på båda): blandad underprisordning, källmärken med beräknade färger, meny ryms, vinst/onlyMatched/typ/sluttidssortering, säljare isär per källa, märkning+skick på Vinted-kort hamnar i Vinted-nycklarna utan att röra Tradera-märkningen, Intresserade/Avslutade rätt, Tradera- och Vinted-sidorna renderar som förut med Mix-knappen. Matchningstester + Vinted-tester 16/16 gröna, node --check grön.

## 2026-12-18 – Muse: märkningar/skick försvann — rotorsak + fix
- Robin upplevde att stjärnmarkeringar/skick försvinner. Två orsaker reproducerade headless: (1) datauppdateringen var 5:e minut RENSade skick/märkningar för annonser som lämnat datan — Vinted-katalogen roterar (topp 600) och Tradera-datan är bara dagens avslut, så skick utan märkning raderades tyst och kom inte tillbaka när annonsen dök upp igen. (2) Varje vy/flik läste localStorage en gång vid start och skrev hela sin minneskopia tillbaka vid varje datauppdatering — en gammal vy (Tradera öppen medan Mix/Vinted används, eller Safari-flik + PWA) skrev över nya märkningar med sin gamla kopia.
- Fix Tradera+Vinted+Mix: rensa aldrig märkning/skick för att annonsen lämnat datan; slå alltid ihop med det som faktiskt ligger i localStorage före skrivning (borttagningar i den egna vyn respekteras via tombstones, så avmarkering fungerar fortfarande); storage-event och fokus läser in andra vyers ändringar direkt; varje nyckel skrivs separat och kvotfel bantar kortkopiorna (budhistorik bort) + varnar i statusraden i stället för att sväljas tyst; navigator.storage.persist() begärs så iOS inte rensar PWA-lagringen.
- Cache-bust ?v=20261218marksfix, service worker-cache v30.

## 2026-12-18 – Muse: PriceCharting-direktlänkar
- Robin: Gengar 11/110 Legendary Collection länkade till en sökning med 3 träffar i stället för direkt till produkten. Nu byggs direktlänk /game/pokemon-<set>/<namn>[-variant]-<nummer> när kortet är säkert identifierat (matchad Cardmarket-produkt eller manuell matchning) och setet känt: gengar-11, gengar-reverse-holo-11, charizard-1st-edition-4, charizard-shadowless-4, mew-gold-star-101, blaine's-charizard-2, reshiram-&-charizard-gx-20, flareon-tg01 (Trainer Gallery under huvudsetet), charizard-gx-sv49 (Shiny Vault under Hidden Fates), 151 -> scarlet-&-violet-151, Expedition Base Set -> expedition. Gäller Tradera+Vinted+Mix och manuellt matchade; klienten (assets/pricecharting.js) räknar om så befintlig data rättas vid omladdning, fetch.py speglar för ny data (gamla specialfallen Aquapolis 40/30th Pikachu ex täcks av generella regeln).
- Sökfallback behålls vid osäkerhet: promo-set (SVP/SWSH m.fl. — produktnamnen följer inte mönstret), Classic Collection, McDonald's, trainer kits, stamped/staff/Poké Ball/cosmos m.fl. overifierade varianter, utländska tryck (egna konsoler), vintage non-holo (basprodukten), misstänkt felmatchning, förseglat/lot, nummer i rubriken som inte är matchningens. Non-holo direktlänkas bara i moderna set ([Non-Holo] egen produkt, t.ex. umbreon-non-holo-64 Plasma Freeze).
- Tester: nya direkt-/fallback-fall i tests/test_matching.py (Gengar, reverse, 1st/shadowless/Gold Star, TG/SV-undantag, promo/stamped/japansk/vintage non-holo/Classic Collection = sökning), matchnings- + Vinted-tester gröna, node --check. Cache-bust ?v=20261218pcdirect, service worker-cache v31.

## 2026-12-18 – Muse: Salamence LV.X saknade pris i manual_index
- Robin: manuell matchning av Salamence LV.X 98/99 Arceus gav "hittades, men saknar Cardmarket-pris i indexet". Orsak: live manual_index.json var genererad 06:44, före auto-matchningen (77892f50) som gjorde sekvensjusteringen stark nog för dubbletter som Salamence/Salamence LV.X — och Tradera-schemat har inte kört sedan dess (senaste körning 06:42 CET trots cron 7,37), så indexet regenererades aldrig. Indexet regenererat och pushat direkt: 19 476 -> 20 017 kort, pl4|98 med trend 33,53/30d 44,68 €.
- Syskonfix: Cardmarkets identitetsparenteser [G]/[GL]/[FB]/[C]/[4]=E4/Unown-bokstav/Nidoran [M]/[F] klipptes som attackparenteser, så Zapdos G 12/99, Porygon-Z G, Beedrill G och alla SP/GL/FB/C-kort (pl1–pl4) saknades i indexet och auto-matchningen. Ny cm_base_name i fetch.py behåller identiteten, compact() mappar ♂/♀ till m/f.
- Tester: nya cm_base_name/manual_index-checkar (Salamence LV.X 98, Zapdos G 12, Beedrill G 53), matchnings- + Vinted-tester gröna.

## 2026-12-18 – Muse: notis om nya kort med lågt bud/högt värde
- Robin: notis om nyligen upplagda kort med väldigt lågt startbud och högt värde. Gäller Tradera+Vinted+Mix medan appen är öppen/i bakgrunden (riktig push med stängd app kräver fortfarande push-server).
- "Ny" = annons-id som inte fanns vid förra datahämtningen (samma seen-listor per källa som favoritnotisen; första laddningen seedar bara, ingen notis för det som redan låg ute). Trösklar: exakt matchning (osäker/graderat/förseglat/lot/misstänkt/osäkert pris ger aldrig notis), värde ≥500 kr, bud/pris ≤10 % av värdet och maxbud/maxpris ska finnas (frakten får inte äta marginalen). Vinted räknar totalpris inkl. köparskydd (saknas totalen blir det ingen notis) och maxpris EXKLUSIVE FRAKT.
- Spärr mot spam: dygnsbyte på Tradera (hela dagens avslut är "nya") och Vinted-katalogens rotation kan göra hundratals annonser nya på en gång — en batch där >25 % (och >50 st) är nya seedas tyst. Max 5 notiser per batch, högst värde först, resten sammanfattas i sidan. En notis per annons (delade notisnycklar, Mix/Vinted dubbelnotiserar inte).
- Kryssruta "🔔 Notis: nya kort, lågt bud/högt värde" i kontrollerna på alla tre sidorna (på som standard, sparas per enhet); ikryssning begär notistillstånd. Utan tillstånd visas fyndet i sidan men mobilnotisnyckeln bränns inte.
- Cache-bust ?v=20261218newdeal, service worker-cache v32. Testat headless mobilvy med syntetisk data: seed utan notis, fynd 1 kr/1 000 kr notiseras (mobilnotisnyckel satt), osäker/lågt värde/högt bud notiseras inte, samma data igen ger ingen ny notis, rotation 100 nya seedas tyst, avstängd kryssruta ger ingen notis; Vinted-fynd på totalpris och Mix med båda källorna verifierade. Matchnings-/Vinted-tester gröna, node --check grön.

## 2026-12-18 – Muse: kontrollerna i separat meny-sida
- Robin: alla kontroller (flikar, sök, filter, sortering, kryssrutor, synka) i en separat sida som dyker upp via menyknapp höger om Chatt-knappen. Ny delad assets/menu-panel.js på Tradera+Vinted+Mix: ☰ Meny läggs till höger om 💬 Chatt i den sticky menyn (MutationObserver flyttar den när auth-chat.js lagt till chattknappen), .controls flyttas in i en helskärmspanel med stängknapp; flikval stänger panelen så resultatet syns, ESC stänger, synk/Vinted-länk stänger först. Huvudsidan visar nu bara rubrik + kort.
- Cache-bust ?v=20261218menu, service worker-cache v33 med menu-panel.js i skalet. Testat headless mobilvy 390x780 alla tre sidorna: menyordning Tradera/Vinted/Mix/Chatt/Meny ryms (högerkant 380), kontrollerna i dold panel, öppning visar flikar/sök/4 kryssrutor/selects/synk, flikklick och ESC stänger, inga JS-fel; skärmbild kontrollerad. (Första versionen hade en MutationObserver-loop som flyttade knappen i oändlighet — fångad av headless-testet, fixad med lägeskontroll före flytt.)

## 2026-12-18 – Muse: uppdateringserbjudande vid gammal data
- Robin: när åldersvarningen "Datan är 2 timmar gammal" dyker upp ska ett erbjudande om att uppdatera sidan komma upp, och senaste budet hämtas i realtid; det som är rimligt att ha i realtid kan man ha i realtid.
- Ny delad assets/stale-refresh.js på Tradera+Vinted+Mix: vid åldersvarning visas en banner med "🔄 Uppdatera nu". Knappen hämtar datafilen cache-bustad och jämför generatedAt med den som visas — finns nyare data laddas sidan om direkt med senaste buden; annars förklaras att servern (GitHub Actions, Tradera ~var 30:e minut, Vinted varje timme) inte hämtat ännu, och sidan kollar automatiskt var 60:e sekund (samt direkt när appen återkommer i förgrunden) och laddar om så fort ny data landar.
- Realtidsbud per kort går inte från frontend: Traderas API kräver X-App-Id + X-App-Key på alla anrop (verifierat mot api.tradera.com-dokumentationen), och AppKey får aldrig ligga i klienten. Det kräver en serverproxy som håller nyckeln (t.ex. Firebase Cloud Function med Secret Manager + inloggningskontroll) — kräver Robins beslut (Blaze-plan/secret-inmatning), inte byggt. Nedräkningen är redan realtid (1 s) och data hämtas var 5:e minut medan sidan är öppen.
- Cache-bust ?v=20261218stale, service worker-cache v34. Testat headless mobilvy med syntetisk gammal data: banner + knapp visas, klick med samma data ger ärligt "ingen nyare data ännu"-besked med klockslag, nyare generatedAt laddar om sidan, färsk status ger ingen banner, inga JS-fel.

## 2026-12-18 – Muse: bara ikoner på Chatt/Meny-knapparna
- Robin: ta bort texten Chatt och Meny, bara ikonerna kvar. Chattknappen visar nu bara 💬 och menyknappen bara ☰ på Tradera+Vinted+Mix (aria-label/title "Chatt"/"Meny" kvar för skärmläsare och tooltip, minst 44 px breda tryckytor).
- Cache-bust ?v=20261218icononly, service worker-cache v35. Testat headless mobilvy 390x780 alla tre sidorna: knapparna innehåller bara ikonerna, menyordningen Tradera/Vinted/Mix/💬/☰ ryms (högerkant 380), meny- och chattpanelen öppnas fortfarande, inga JS-fel; skärmbild kontrollerad.

## 2026-12-18 – Muse: större menyikon
- Robin: gör ikon för menyn större. ☰ i menyknappen förstorad till 26 px (28 px på mobil, line-height 1 och smalare padding så knappen behåller höjd/bredd och menyn ryms på mobilbredd) på Tradera+Vinted+Mix. Cache-bust ?v=20261218menuicon, service worker-cache v36. Testat headless mobilvy 390x780 alla tre sidorna: beräknad font-size 28 px, knapp 44x34, högerkant 380 (ingen horisontell scroll), menypanelen öppnas, inga JS-fel; skärmbild kontrollerad.

## 2026-12-18 – Muse: uppdateringsbannern tyst en halvtimme efter tryck
- Robin: om man tryckt "Uppdatera nu" ska bannern inte visas igen på en halvtimme. Trycket sparar en tidpunkt i localStorage (delad Tradera+Vinted+Mix, överlever omladdning); beskedet om ingen nyare data visas några sekunder och sedan göms bannern. Bakgrundskollen var 60:e sekund fortsätter under tiden, så sidan laddas fortfarande om själv när ny data landar; är datan fortfarande gammal efter halvtimmen får bannern komma tillbaka. Cache-bust stale-refresh.js ?v=20261218stalehide, service worker-cache v37. Testat headless mobilvy med syntetisk gammal data: banner visas, tryck ger besked och gömmer bannern efter några sekunder, hide-until exakt +30 min i localStorage, bannern förblir borta efter omladdning och kommer tillbaka när halvtimmen gått, inga JS-fel.

## 2026-12-18 – Muse: även åldersvarningen tyst en halvtimme efter tryck
- Robin: efter tryck på "Uppdatera nu" är även åldersvarningen ("Datan är 2 timmar gammal…") irrelevant text att se, även om den är sann. Nu döljs båda texterna direkt vid trycket och i 30 minuter därefter (samma hide-until i localStorage, delad Tradera+Vinted+Mix, överlever omladdning); inget "ingen nyare data ännu"-besked visas längre efter trycket.
- Åldersvarningen lindas in i en egen span i statusraden (assets/stale-refresh.js) så bara den döljs — andra varningar i samma statusrad (t.ex. misslyckad hämtning av en källa) syns kvar. Mix döljer båda källornas åldersvarningar. Bakgrundskollen var 60:e sekund fortsätter under nedtystningen och laddar om sidan själv när ny data landar; är datan fortfarande gammal efter halvtimmen kommer banner + åldersvarning tillbaka.
- Cache-bust stale-refresh.js ?v=20261218stalehide2, service worker-cache v38. Testat headless mobilvy 390x780 alla tre sidorna med syntetisk gammal data: banner + åldersvarning syns, tryck döljer båda direkt (hide-until +30 min), förblir dolda efter omladdning, annan varning i statusraden behålls, båda kommer tillbaka efter utgången halvtimme, inga JS-fel; node --check grön.

## 2026-12-18 – Muse: PM i stället för Viska, online-lista, oläst-badge + vinstgranskning
- Robin: Viska ska heta PM, man ska se vem som är online, trycka på ett namn för att PMa personen, och chattikonen ska få rött utropstecken vid oläst PM. Fliken/placeholder/feltexter heter nu PM (Firestore-samlingen whispers behålls så gamla PM och publicerade regler gäller; reglerna är bara kommentarsändrade, ingen ompublicering behövs).
- Online: users/{uid}.lastSeen uppdateras vid inloggning, var 60:e sekund medan sidan är synlig och när appen kommer i förgrunden (förut skrevs den bara vid inloggning, så alla såg "nyligen sedda" ut för alltid). Online = lastSeen inom 2,5 minuter, grön prick. "Online nu"-rad överst i panelen på båda flikarna; tryck på ett namn (online-raden, PM-listan eller namnet i allmänna chatten) öppnar PM till personen. PM-listan visar alla användare, online först, med oläst-räknare per person.
- Olästa PM: prenumerationerna (användare/allmän/PM) lever nu så länge man är inloggad, även med stängd panel — förut prenumererades PM bara när Viska-fliken var öppen med vald mottagare, så olästa kunde aldrig synas på ikonen. 💬 får rött ! (9+ vid många), PM-fliken likaså. Lässtatus per enhet i localStorage (reglerna tillåter ingen update på PM); öppnad konversation markeras läst direkt.
- Vinstgranskning Tradera+Vinted+Mix: formlerna stämmer (maxbud = värde/1,35 − känd frakt, potentiell vinst = värde − maxbud − frakt; Vinted maxpris = värde/1,35 EXKLUSIVE FRAKT mot total inkl. avgift, vinst före frakt; skickjustering på båda). Live-data kontrollerad: 0 avvikelser i maxbud/diff på 1 043 exakta Tradera + 107 exakta Vinted, inga maxbud på osäkra/graderade/förseglade/lot/misstänkta. En bugg hittad och fixad: Vinted-kort utan känd total inkl. avgift jämfördes ändå mot maxpris/värde med annonspriset ensamt (Mix + Vinted-sidan visade "priset under maxpriset ✓", diff och fynd-/prislarm kunde trigga) — nu neutralt "avgift okänd — maxpriset gäller totalen", ingen diff/notis förrän totalen är känd.
- Cache-bust ?v=20261218pm, service worker-cache v39. Testat headless mobilvy 390x780 med mockad Firebase: badge med 3 olästa syns med stängd panel, online-lista rätt (offline-person exkluderad), klick på namn i allmänna chatten öppnar PM, läsmarkering per person + överlever omladdning, PM skickas rätt, badge borta när allt läst, presence skriven; syntetiska kort Tradera/Mix/Vinted: maxbud 821/vinst 305, maxpris 870/vinst 305, okänd total neutral. Matchnings-/Vinted-tester gröna, node --check grön.
