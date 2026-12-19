# PokéScalperGang — Android-app (APK)

Samma sida som webben (https://robinwuolle-cpu.github.io/pokemon-tradera/)
i en WebView, plus det webben inte kan:

- **Notiser med stängd app.** Ett bakgrundsjobb (JobScheduler, var
  15:e minut — Androids minimum) hämtar `data/today.json` +
  `data/vinted.json` och visar lokala notiser: ⭐ Följer som slutar
  inom 20 min, nya favoritannonser, prislarm under maxbud och nya
  fynd. Ingen FCM och ingen Firebase Blaze-plan behövs; priset är att
  notisen kan dröja upp till ~15 min (mer vid batterisparläge) i
  stället för att vara sekundsnabb push.
- **Sidans egna notiser** fungerar i appen via bryggan
  `assets/android-bridge.js` (WebView saknar Notification-API).
- Kameraskanning (getUserMedia + bildval) stöds.

⭐ Följer och favoriter synkas från sidan till appen
(`PokeScalperGangAndroid.syncState`) — öppna appen och logga in en
gång så vet bakgrundsjobbet vad den ska bevaka.

## Inloggning

Sidans Google Identity Services-flöde. Google kan blockera OAuth i
inbäddade WebViews, så appen tar bort `; wv` ur user-agenten, stöder
popup-fönster och tredjepartscookies. Slutbeviset är inloggning på
riktig telefon — fungerar den inte där är nästa steg Chrome Custom
Tabs/TWA för inloggningen.

## Bygg

Kräver JDK 17+ och Android SDK (`platforms;android-34`,
`build-tools;34.0.0`). Inget Gradle:

```sh
JAVA_HOME=/path/to/jdk ANDROID_HOME=/path/to/sdk \
  android/build-apk.sh PokeScalperGang.apk
```

Signeras med lokal debug-nyckel (`android/debug.keystore`, skapas vid
första bygget, checkas aldrig in) — räcker för egen telefon via
"installera okända appar". Play Store kräver release-nyckel + AAB.

## Tester

`android/tests/PollLogicTest.java` kör notislogiken på datorn med
org.json-jar:

```sh
curl -O https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar
javac -encoding UTF-8 -cp json-20240303.jar -d /tmp/psg-test \
  android/app/src/main/java/se/pokescalpergang/app/PollLogic.java \
  android/tests/PollLogicTest.java
java -cp /tmp/psg-test:json-20240303.jar PollLogicTest
```
