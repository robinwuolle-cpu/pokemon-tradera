// PokéScalperGang Firebase-config.
//
// Webb-configen är projektets publika identifierare (ingen hemlig
// nyckel); åtkomsten styrs av firestore.rules.
// OBS: sätt ALDRIG värdet till null igen — namnbytet 2026-12-19
// (b66ec28c) skrev över den riktiga configen med null-versionen,
// vilket stängde av inloggning/chatt/rättningsdelning. Testet
// tests/test_firebase_config.js vaktar detta.
window.POKETRADERA_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBxL-NIVoZ-hBdqT4v85REJLxvDIyK-cZk",
  authDomain: "poketradera.firebaseapp.com",
  projectId: "poketradera",
  storageBucket: "poketradera.firebasestorage.app",
  messagingSenderId: "243650513063",
  appId: "1:243650513063:web:419a1cf4effcd915027382",
  googleClientId: "243650513063-rqvit6mk609p70dh120jlfhmhsqb7dci.apps.googleusercontent.com"
};
