// PokéScalperGang Firebase-config.
//
// AVSTÄNGD tills Robin skapat eget Firebase-projekt och klistrat in
// configen här (se FIREBASE-SETUP.md, klick för klick).
// Så länge värdet är null fungerar sidan precis som förut, utan
// inloggningsgrind; chattknappen förklarar att setup återstår.
//
// När projektet finns: ersätt null med objektet från Firebase-konsolen,
// t.ex.
//   window.POKETRADERA_FIREBASE_CONFIG = {
//     apiKey: "...", authDomain: "poketradera-xxxx.firebaseapp.com",
//     projectId: "poketradera-xxxx", storageBucket: "...",
//     messagingSenderId: "...", appId: "..."
//   };
// Web-configen är projektets publika identifierare (inte en hemlig
// nyckel); åtkomsten styrs av firestore.rules. Klistra ändå aldrig
// in den i chatten — redigera den här filen direkt.
window.POKETRADERA_FIREBASE_CONFIG = null;
