# Firebase-setup för PokéScalperGang (Google-inloggning + chatt)

Koden är redan byggd och pushad, men **avstängd** tills configen
finns i `assets/firebase-config.js`. Det här är det enda som kräver
dig, Robin — eget Firebase-projekt för PokéScalperGang (inte Mörkervalvs).
Räkna med ~10 minuter. Klistra aldrig in några nycklar i chatten;
configen redigeras direkt i filen på GitHub (steg 6).

## 1. Skapa projektet
1. Öppna https://console.firebase.google.com och logga in med ditt Google-konto.
2. Klicka **Add project** / **Skapa projekt**.
3. Projektnamn: `poketradera` → **Continue**.
4. Google Analytics: stäng av (behövs inte) → **Create project**.
5. Vänta tills det är klart → **Continue**.

## 2. Lägg till webbappen och hämta configen
1. På projektets startsida, klicka webb-ikonen **`</>`** (Add app → Web).
2. App-nickname: `poketradera-webb`. Kryssa **inte** i Firebase Hosting.
3. Klicka **Register app**.
4. Du får en `firebaseConfig`-snutt. **Lämna fliken öppen** — värdena
   (`apiKey`, `authDomain`, `projectId`, `storageBucket`,
   `messagingSenderId`, `appId`) ska in i steg 6.
5. Klicka **Continue to console**.

## 3. Aktivera Google-inloggning
1. Vänstermenyn: **Build → Authentication** → **Get started**.
2. Fliken **Sign-in method** → **Google** → slå på **Enable**.
3. Project support email: välj din e-post → **Save**.

## 4. Tillåt GitHub Pages-domänen
1. Fortfarande i Authentication: fliken **Settings** →
   **Authorized domains** → **Add domain**.
2. Skriv exakt: `robinwuolle-cpu.github.io` → **Add**.
   (`localhost` finns redan för lokala tester.)

## 5. Skapa Firestore + säkerhetsregler
1. Vänstermenyn: **Build → Firestore Database** → **Create database**.
2. Location: `eur3 (europe-west)` (eller närmaste EU) → **Next**.
3. Välj **Start in production mode** → **Create**.
4. Fliken **Rules**: markera allt, radera, och klistra in hela
   innehållet i repots `firestore.rules`:
   https://github.com/robinwuolle-cpu/pokemon-tradera/blob/main/firestore.rules
5. Klicka **Publish**.

## 6. Lägg in configen i repot
1. Öppna https://github.com/robinwuolle-cpu/pokemon-tradera/edit/main/assets/firebase-config.js
2. Ersätt raden `window.POKETRADERA_FIREBASE_CONFIG = null;` med
   objektet från steg 2, t.ex.:
   ```js
   window.POKETRADERA_FIREBASE_CONFIG = {
     apiKey: "...",
     authDomain: "poketradera-xxxx.firebaseapp.com",
     projectId: "poketradera-xxxx",
     storageBucket: "poketradera-xxxx.appspot.com",
     messagingSenderId: "...",
     appId: "..."
   };
   ```
   (Web-configen är projektets publika identifierare, inte en hemlig
   nyckel — åtkomsten styrs av reglerna i steg 5. Klistra den ändå
   bara i filen, inte i chatten.)
3. **Commit changes** direkt till `main`.
4. Säg till Baxter så verifierar han live: inloggningsgrind,
   Google-inloggning, allmän chatt och PM mellan två konton.

## Så fungerar det efteråt
- Utan inloggning visas bara inloggningsskärmen på Tradera- och
  Vinted-sidan. Inloggning med Google (redirect på iPhone/PWA,
  popup på dator).
- **💬 Chatt** i menyraden öppnar chatten: fliken **Allmän** för
  alla inloggade, fliken **PM** för privata meddelanden — välj
  användare i listan (de som loggat in) och skriv.
- Data: `users`, `chatMessages`, `whispers` i Firestore. Reglerna
  (`firestore.rules`) kräver inloggning för allt, ingen kan skriva
  i annans namn, och viskningar läses bara av de två deltagarna.
- Gratisnivån (Spark) räcker långt för chatt i den här skalan;
  inget betalkort behövs.

## Felsökning
- `auth/unauthorized-domain`: domänen i steg 4 saknas/felstavad.
- Inloggning loopar på iPhone: öppna sidan i Safari en gång och
  logga in där, eller ta bort hemskärmsgenvägen och lägg till igen
  efter att configen lagts in (gammal cache).
- Chatt tom/fel `permission-denied`: reglerna i steg 5 är inte
  publicerade, eller gamla testregler ligger kvar.
