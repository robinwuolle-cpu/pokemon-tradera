# Pokémonkort som går ut idag

Sida som listar Pokémon-auktioner på Tradera som slutar idag (svensk tid),
med thumbnail, rubrik, nuvarande bud, sluttid och vad kortet brukar säljas
för enligt Cardmarket (trend/30-dagars snitt, EUR→SEK). Graderade kort
(PSA/CGC/BGS/…) känns igen via Tradera-attribut och titelanalys; lot/
samlingar markeras separat utan exakt prisjämförelse. PriceCharting finns
som länk per kort (deras API kräver betalt abonnemang).

## Så fungerar det

- `scripts/fetch.py` hämtar via Traderas officiella API v4
  (`POST /v4/search/advanced`, sorterat på sluttid) och Cardmarkets dagliga
  prisguide, och skriver `data/today.json`.
- GitHub Actions (`.github/workflows/update.yml`) kör hämtningen var
  30:e minut och committar ny data.
- `index.html` + `assets/` är en statisk sida för GitHub Pages som läser
  `data/today.json`. Sortering på störst underpris som standard.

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

- Cardmarkets produktlista saknar kortnummer/set, så samma kortnamn kan
  matcha flera varianter. Då visas medianpris + "osäker matchning".
- Cardmarket-priset gäller ograderade kort (blandade skick/språk).
  För graderade kort är PriceCharting-länken rätt jämförelse.
- Vinted ingår inte: ingen publik sök-API och villkoren förbjuder scraping.
- Ingen budgivning eller sniping — sidan är bara sök/prisinsikt, enligt
  Traderas API-villkor. Sålda priser märks som Tradera-data och länkas.
