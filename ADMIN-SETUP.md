# Adminpanel – kostnadsfri aktivering

**PokéScalperGang använder det befintliga Firebase-projektet `poketradera`.**
Ingen betalplan, Cloud Function, ny databas eller tjänstenyckel behövs. Behåll Firebase på **Spark**. Befintliga konton, chatt, rättningar och auktioner ligger kvar.

## Aktivera (en gång, av projektägaren Robin)

1. Logga in i PokéScalperGang med ditt eget Google-konto. Välj ☰ → **Mitt konto** → **Kopiera UID**. UID visas efter autentisering.
2. Öppna [Firebase Console – projekt poketradera](https://console.firebase.google.com/project/poketradera/firestore). Kontrollera att det är rätt projekt och att det använder Spark. Aktivera INTE fakturering.
3. Firestore Database → **Rules**. Spara gärna undan nuvarande regler, ersätt med hela [firestore.rules](https://github.com/robinwuolle-cpu/pokemon-tradera/blob/main/firestore.rules) och klicka **Publish**. Publicera reglerna **före** rolltilldelning. Om Firebase rapporterar syntax- eller valideringsfel, stoppa och rätta dem innan du fortsätter.
4. Firestore Database → **Data** → samlingen `users` → öppna dokumentet vars dokument-ID exakt motsvarar UID från steg 1. Om posten inte finns, öppna appen igen och vänta tills din Google-profil skapats. Lägg till två fält av typen **string** (behåll name, photo, lastSeen):
   - `role` = `owner`
   - `status` = `active`
5. Ladda om appen. ☰ → **Adminpanel** visas när Firestore bekräftat ägarrollen. Kolla att en annan inloggad användare inte får adminmenyn, och prova rollbyte och återställning med ett separat testkonto. Använd aldrig produktionsägaren som avstängningstest.

Ingen blir automatiskt ägare, och användare får inte ge sig själva en roll. Endast Firebase-projektägaren kan sätta den första ägarrollen. Adminpanelen kan inte ändra någon ägare. Ägaren kan utse eller degradera admins. Admin kan ändra medlemmar/premium och stänga av dem, aldrig andra admins eller ägaren.

## Funktioner och gränser

- Samma Google-konton på Tradera, Vinted och Mix samt appens WebView. Den nya menyn är webbkod och behöver normalt ingen ny APK.
- Medlemslistan läser 50 profiler åt gången; sökning/filter/statistik för de inlästa profilerna. Äldre medlemmar behålls och räknas som aktiva medlemmar tills någon ändrar deras roll. Äldre profiler kan sakna registreringstid. "Senast aktiv" avser tidigare presence, inte ett exakt inloggningstillfälle.
- En avstängning spärrar **Firestore** (chatt, PM, rättningar, medlemslista, notiser) och låser appens vanliga UI när den bekräftats. Den stänger inte själva Google-kontot. Den publika GitHub Pages-sidan och dess annons-JSON kan fortfarande läsas direkt; en helt privat annonsdatabas eller spärrad Android-bakgrundspollning kräver separat arkitektur.
- Ändringar av medlemsroll/status loggas atomärt i `memberAudit`. Loggen är skrivskyddad mot klientändringar. Admin har ingen åtkomst till andra användares privata PM.
- Systemnotisen är ett gemensamt meddelande i befintliga 🔔-menyn. Den senaste notisen visas en gång per konto och enhet. Den går inte till en stängd app som riktig push, och borttagning raderar inte en redan mottagen lokal historik.
- Premium (utan betalning, ges av admin/ägare): upp till 50 setbevakningar i stället för medlemmens 3. Befintliga bevakningar raderas aldrig; taket gäller nya/importerade.
- Statistik i adminpanelen (inlästa profiler): online, aktiva 24 h/7 d, nya 7 d, per roll, varnade, mutade, avstängda. Filter för varnade/mutade.
- Moderering: ⚠️ Varna (texten visas under medlemmens Mitt konto, räknas) och 🔇 Mute 24 h / Ta bort mute. Mute spärrar chatt + PM i Firestore-reglerna tills tiden gått ut. Ägaren kan aldrig varnas/mutas, admin bara av ägaren. **Kräver att firestore.rules publiceras om** (moderation-samlingen + notMuted) — tills dess nekas varning/mute av servern och klienten säger det rakt. Ingen nyregistreringsspärr, betalvägg eller direkt kontroll av GitHub-workflows: driftsidan länkar till de riktiga GitHub Actions-körningarna. Inga GitHub-hemligheter skickas till klienten.
- Spark-gratisgränser delas med befintliga chatt- och rättningsfunktioner. Presence skrivs högst ungefär varannan minut per aktiv flik. Läsningar från regler och lyssnare räknas också; vid kvotgräns kan tjänsten tillfälligt sluta fungera, kontrollera Firestore Usage. Ingen ny fakturering initieras av denna implementation.

## Tester av reglerna (lokalt, utan produktionsdata)

`node tests/test_members.js` testar klientens rollmatris och integration. För riktiga säkerhetsregler, använd Firestore Emulator med projekt-ID som börjar på demo-; installera Firebase CLI, Java och testpaketen lokalt.

```sh
npm install --no-save firebase @firebase/rules-unit-testing
firebase emulators:exec --only firestore --project demo-poketradera "node tests/firestore_members.emulator.cjs"
```

Publicera inga regler till produktion om emulatortesterna misslyckas. Den lokala emulatorn och en riktig Google-session är två separata kontroller.

## Privat kontosynk (v123)

Reglerna för `accountData/{uid}` utökar v119 med en separat, privat samling.
Varje aktiv inloggad medlem får läsa/skriva endast sitt eget dokument.
Ingen listning, ingen klientradering och ingen admin-/owner-genväg till
andra UID:n. JSON-fälten är storleksbegränsade; klienten validerar innehåll
och transaktioner slår ihop ändringar per kort/set/inställning utan att
en annan enhets orelaterade ändringar skrivs över. Profilbilden komprimeras
i klienten och sparas privat i samma dokument. Spark räcker inom kvoterna;
ingen Cloud Storage eller fakturerad serverfunktion behövs.

Kör `node tests/test_account_data.js` och den utökade
`tests/firestore_members.emulator.cjs` i lokal demoemulator innan
`firestore.rules` publiceras. Publicera reglerna **före** distribution av
v123 på main/GitHub Pages för att nya kontofunktioner ska kunna ansluta.
Gamla lokala listor finns kvar och migreras först när medlemmen väljer
Importera tidigare data i Mitt konto. 
