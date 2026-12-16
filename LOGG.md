# Projektlogg
## 2026-12-16 – ChatGPT
- Separat Vinted-flik med fastpris, sökning, filter och Cardmarket-prisjämförelse.
- Isolerad HTML-insamlare och workflow; aktiveras först när Vinted-tillstånd finns och repository-variabeln VINTED_SCRAPING_AUTHORIZED=1 sätts.
- Hämtningen stoppar vid nekad åtkomst och sparar tydlig felstatus utan att radera senaste data; inga liveannonser har hämtats i detta arbetspass.
- Tradera-motorn och dess befintliga workflow är oförändrade.
- Offline-regressionstester för Vinted och befintlig matchning passerar.
