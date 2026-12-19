// Realtidsproxy (Firebase Cloud Function, se PROXY-SETUP.md).
// URL:en är publik och ofarlig — Traderas App Key finns bara i
// Secret Manager hos funktionen, och funktionen kräver inloggning.
// Tills funktionen är deployad svarar den inte; frontend backar då
// av tyst och sidan fungerar som förut med serverhämtad data.
// Sätt till null för att stänga av realtidsbud helt.
window.POKETRADERA_PROXY_URL =
  "https://europe-west1-poketradera.cloudfunctions.net/traderaBids";
