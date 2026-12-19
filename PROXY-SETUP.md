# Realtidsproxy — det här behöver Robin göra

Koden är klar: Cloud Functionen `traderaBids` (`functions/`),
frontend-pollning av synliga kort (`assets/realtime-bids.js`) och
URL:en i `assets/proxy-config.js`. Det som återstår kräver ditt
Google-konto och Traderas nycklar — **klistra aldrig in nycklarna i
chatten**, de matas bara in i terminalprompten i steg 3.

## 1. Uppgradera Firebase-projektet till Blaze
Cloud Functions kräver Blaze-planen (betala per användning, stor
gratisnivå — den här funktionen kostar i praktiken ören, och den är
cappad till max 3 instanser).

1. Öppna https://console.firebase.google.com och välj projektet
   **poketradera**.
2. Längst ner i vänstermenyn: **Upgrade** (uppgradera) → **Blaze**
   → välj/skapa faktureringskonto (kort krävs) → bekräfta.
3. Sätt en budgetvarning direkt: Google Cloud Console →
   **Billing → Budgets & alerts → Create budget** → belopp t.ex.
   50 kr/månad → e-postvarning. (Varningen stoppar inget automatiskt,
   den bara säger till — därför finns instanstaket i koden.)

## 2. Öppna Cloud Shell och hämta repot
1. Öppna https://shell.cloud.google.com (inloggad med samma
   Google-konto) och vänta tills terminalen laddat.
2. Kör:
   ```
   git clone https://github.com/robinwuolle-cpu/pokemon-tradera.git
   cd pokemon-tradera
   firebase use poketradera
   ```
   (`firebase` finns förinstallerat i Cloud Shell. Frågar den om
   inloggning: `firebase login` och följ länken.)

## 3. Mata in Traderas nycklar som secrets
Samma App Id och App Key som redan ligger som GitHub Secrets
(`TRADERA_APP_ID` / `TRADERA_APP_KEY`). GitHub Secrets går inte att
läsa tillbaka — hämta värdena från Traderas utvecklarportal
(https://api.tradera.com) om du inte har dem sparade.

```
firebase functions:secrets:set TRADERA_APP_ID
firebase functions:secrets:set TRADERA_APP_KEY
```

Varje kommando frågar efter värdet — klistra in det i terminalen
och tryck Enter. Värdena hamnar i Google Secret Manager, syns inte
i repot och skickas aldrig till frontend.

## 4. Deploya funktionen
```
firebase deploy --only functions:traderaBids
```

- Första gången kan den fråga om att aktivera API:er
  (Cloud Functions, Cloud Build, Secret Manager) och ge funktionen
  tillgång till secrets — svara **ja** på allt.
- När det är klart ska URL:en vara
  `https://europe-west1-poketradera.cloudfunctions.net/traderaBids`
  (den står redan i `assets/proxy-config.js`; blir den en annan,
  säg till Baxter så uppdateras filen).

## 5. Verifiera
1. Öppna funktions-URL:en i webbläsaren: svaret ska vara
   `{"error":"login-required"}` — det är rätt (utan inloggning
   släpps ingen igenom).
2. Ladda om PokéScalperGang-appen, logga in som vanligt och titta på
   ett Tradera-kort: inom ~15 sekunder ska budcellen få en grön
   **● live**-markering (även om budet står still) och budet,
   diffen, budknappen och **budhistorik-raden** uppdateras på
   plats när budet ändras (kort som slutar inom 10 minuter
   pollas var 6:e sekund, närmast avslut först).
3. Säg till Baxter om live-markeringen inte dyker upp, så felsöker
   han (funktionsloggarna finns i Firebase Console → Functions →
   traderaBids → Logs).

## Så skyddas nyckeln och kvoten
- Bara inloggade PokéScalperGang-användare (Firebase ID-token
  verifieras i funktionen) och bara från
  `robinwuolle-cpu.github.io` (CORS-allowlist).
- Max 12 annons-id:n per förfrågan, 30 förfrågningar/minut och
  användare, 10 sekunders cache per annons, paus vid 429 från
  Tradera. Frontend pollar bara kort som syns på skärmen.
- Svaret innehåller bara budfält (bud, antal bud, nästa bud,
  sluttid) — aldrig nycklar eller hela annonsobjektet.
- Stäng av realtidsbud: sätt `window.POKETRADERA_PROXY_URL = null`
  i `assets/proxy-config.js`, eller radera funktionen i Firebase
  Console. Sidan fungerar då som förut med serverhämtad data.
