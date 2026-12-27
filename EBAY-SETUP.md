# eBay som marknadsplats — uppsättning (Robin, ca 10 min)

eBay-fliken och Mix är klara i appen. Det som saknas för riktiga
annonser är dina egna eBay-nycklar och en workflow-fil. Nycklarna
ska **aldrig** klistras in i chatten eller i koden — bara som
GitHub Secrets. Det är gratis (Browse API, 5 000 anrop/dygn).

## 1. Skapa eBay-nycklar

1. Gå till https://developer.ebay.com och logga in med ditt
   eBay-konto (eller skapa ett).
2. Klicka **Join** / registrera dig i eBay Developers Program om du
   inte redan är med. Det är gratis.
3. Gå till **My Account → Application Keys** (eller
   https://developer.ebay.com/my/keys).
4. Under **Production** klickar du **Create a keyset** om det inte
   finns ett. Ge appen ett namn, t.ex. `PokeScalperGang`.
5. Du får **App ID (Client ID)** och **Cert ID (Client Secret)**.
   Lämna sidan öppen — du ska kopiera dem i nästa steg, inte skicka
   dem till någon.

## 2. Lägg nycklarna som GitHub Secrets

1. Gå till https://github.com/robinwuolle-cpu/pokemon-tradera
2. **Settings → Secrets and variables → Actions**.
3. **New repository secret**: namn `EBAY_CLIENT_ID`, värde = App ID
   från eBay-sidan. **Add secret**.
4. **New repository secret** igen: namn `EBAY_CLIENT_SECRET`,
   värde = Cert ID. **Add secret**.

## 3. Skapa workflow-filen

Connectorn här får inte ändra workflow-filer, så den här filen
skapar du själv en gång:

1. I repot: **Actions → New workflow → set up a workflow yourself**.
2. Byt filnamnet till `update-ebay.yml`.
3. Radera malltexten och klistra in exakt detta:

```yaml
name: Uppdatera eBay

on:
  schedule:
    - cron: "22 * * * *"
  workflow_dispatch:
  push:
    branches: [main]
    paths:
      - "config/ebay.json"
      - "scripts/fetch_ebay.py"
      - "scripts/fetch.py"

permissions:
  contents: write

concurrency:
  group: update-data
  cancel-in-progress: false

jobs:
  update:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - name: Testa eBay-hämtningen (offline)
        run: python3 tests/test_ebay.py
      - name: Hämta eBay-annonser
        env:
          EBAY_CLIENT_ID: ${{ secrets.EBAY_CLIENT_ID }}
          EBAY_CLIENT_SECRET: ${{ secrets.EBAY_CLIENT_SECRET }}
        run: python3 scripts/fetch_ebay.py
      - name: Committa ny data om den ändrats
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add data/ebay.json
          git diff --cached --quiet || git commit -m "Data: eBay"
          git pull --rebase
          git push
```

4. **Commit changes** (direkt till main).
5. Gå till **Actions → Uppdatera eBay → Run workflow** för en första
   körning direkt. Efter någon minut ska eBay-fliken visa annonser
   (ladda om appen, ibland två gånger).

## Så fungerar det sedan

- Hämtning varje timme (minut 22) via eBays Browse API: aktiva
  annonser som levereras till Sverige, auktion och fast pris,
  marknadsplats EBAY_DE (priser i euro räknas om med dagskurs).
- Samma matchning som Tradera/Vinted: exakt matchning får värde,
  procent och maxbud för 35 % profit (värde/1,35 − frakt, eller
  EXKLUSIVE FRAKT när frakten är okänd). Osäker matchning får
  ingen procent och inget maxbud. Kläder/merch är tillbehör.
- eBay-priserna är säljarnas önskade priser/bud och räknas aldrig
  in i kortets värde.
- Saknas nycklarna visar fliken ärligt att de saknas i stället för
  en tom lista utan förklaring.
