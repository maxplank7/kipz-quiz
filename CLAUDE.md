# KIPZ Quiz App: context voor Claude Code

## Over het project
- KIPZ is een jaarlijkse muziekquiz in Zottegem/Velzeke, georganiseerd door een team van vijf: Maxim (eigenaar, beheer), Matt, Brecht, Ruslan en Sander. Nonkel Guido doet de logistiek.
- Edities: 2017 New KIPZ On The Block, 2018 KIPZ Don't Lie, 2019 KIPZ Me Quick, 2021 Pumped Up KIPZ, 2022 Total eKIPZ Of The Heart, 2023 Our KIPZ Are Sealed, 2024 KIPZ They Move, 2025 KIPZ With Bunz, 2026 Driving Home For KIPZmas (12/12/2026, OC Velzeke, 35 ploegen). Volgende: **2027 The Greatest KIPZ**. Geen editie in 2020.
- Doel van deze app: alle losse tools (Google Sheets voor matrix/ranking/financien, een kassa-artifact en een score-artifact in Claude) vervangen door een live app, zonder syncs of lokale bestanden.

## Werkwijze met Maxim
- Communiceer in het **Nederlands**. Gebruik geen lange streepjes (em dash) in teksten.
- **Plan eerst**: Maxim wil de aanpak afstemmen voor er gebouwd wordt. Stel vragen het liefst als korte keuzevragen. Bouw pas als hij "bouwen" of "go" zegt.
- Hij werkt graag stap per stap bij handelingen in consoles (Firebase, GitHub): geef één stap tegelijk.

## Stack
- Statische HTML/CSS/JS (ES modules, geen build-stap) op **GitHub Pages**: https://maxplank7.github.io/kipz-quiz/
- **Firebase** project `kipz-quiz` (Google Workspace org juntos-juntos.com, Spark-plan, gratis): Firestore in `europe-west1`, Auth met Google. SDK 10.12.2 via gstatic CDN, offline cache aan (`persistentLocalCache`).
- Regels: `firestore.rules`. Deployen: `firebase deploy --only firestore:rules` (config in `firebase.json` en `.firebaserc`). Vereist eenmalig `npm i -g firebase-tools && firebase login` met een account dat toegang heeft tot het project.
- Excel-export via SheetJS (jsdelivr CDN), dynamisch geladen.
- Huisstijl: groen `#0b4d3c`, rood `#fd492b`, geel `#ffff8c`, font League Spartan.

## Bestanden
- `index.html`: shell en navigatie
- `js/firebase.js`: config, auth, Firestore-exports, lijst `ADMINS`
- `js/app.js`: router (hash-routes) en schermen Home, Archief, Editie, Ploeg, Nummers, Ploegen (alle ploegen ooit + koppelen), Inschrijvingen (verborgen), Beheer
- `js/matrix.js`: antwoordenmatrix (overzicht, ronde-editor, herhalingscheck, Excel-export, import 2026)
- `css/app.css`
- `data/archief.json`: archief 2017 tot 2026 (edities, eindstanden 2017 tot 2026 met scores per ronde vanaf 2022, 1695 nummers met aantal ploegen dat artiest/titel juist had, link naar de forumbespreking per editie). Publieke forumdata (muziekquizzen.be).
- `data/matrix2026.json`: de 11 rondes van de matrix 2026
- `tools/build_data.py`, `tools/build_matrix.py`: scripts waarmee die json gemaakt zijn (verwijzen naar lokale bronbestanden uit de Drive-map, niet in de repo). Bron 2026: Google Sheet [KIPZmas 2026 analyse](https://docs.google.com/spreadsheets/d/1E9q1c9sakUWfmWiqdhi34B628oSbRApjEFkzGFFSreo/edit).
- `tools/add_forum_history.py`: vult `archief.json` aan vanuit de forumtopics (eindstanden 2017 tot 2021, 4 ontbrekende rondes 2017, max 2019 = 358, één key per ploeg over alle jaren via een aliaslijst). Gecontroleerd op 14/12/2026: alle eindstanden en tellingen 2017 tot 2025 komen overeen met het forum. Voor 2026 is er nog geen forumtopic.
- `data/spotify.json`: Spotify-track per nummer, sleutel `<jaar>|<ronde>|<artiest>|<titel>` (zoals in `archief.json`). Gemaakt met `tools/spotify_ids.py` (`python3 -I tools/spotify_ids.py`, optioneel `--limit N` of `--year JAAR`): zoekt via de Spotify Web API (client credentials, sleutels in `~/.config/kipz/spotify.env`, nooit in de repo), slaat tafelrondes over, houdt bestaande ID's (handmatige correcties) en zoekt enkel wat nog ontbreekt. Twijfelgevallen (artiest of titel komt niet goed overeen) staan met de kandidaat in `data/spotify_twijfel.csv`: nakijken en een goede trackId met de hand in `data/spotify.json` zetten. Nieuwe editie: archief bijwerken en het script opnieuw draaien. Pauze 1 s per verzoek: op 14/12/2026 gaf 0,15 s een blokkade van 22 uur (429); bij een wachttijd boven 2 minuten bewaart het script en stopt het. Stand 14/12/2026: 647 van de 1532 nummers hebben een ID, de rest nog te draaien.
- `test/stub.js` + `test/smoke.py`: smoke test met Playwright en een in-memory nabootsing van Firestore (`python3 test/smoke.py`). Vervangt `js/firebase.js` door de stub.

## Rollen en toegang
- **beheer**: `maxim.verplanken@gmail.com` en `maxim@juntos-juntos.com` (hard in `firestore.rules` en `js/firebase.js`). Alexander (helpt op de avond zelf met financien) gebruikt Maxims account.
- **lid**: document `members/{email-lowercase}` met `name`. Leden: Brecht, Matt (matthiasvr1@gmail.com), Ruslan, Sander. De naam bepaalt de scorekolom in de matrix (`key(name)` eerste woord: matt, brecht, ruslan, sander; beheer = maxim).
- Leden kunnen daarnaast ploegen koppelen (en straks matrix, inschrijvingen). Geen financien, geen contactgegevens van deelnemers (die horen in `private/...`, enkel beheer).
- **Publiek** (sinds 14/12/2026): zonder login kan iedereen archief, edities, nummers, ploegen en koppelingen lezen (regels: `editions/{jaar}`, `archive`, `teamLinks` read: true). Blijft afgeschermd: `members` (e-mails), `editions/{jaar}/teams` (inschrijvingen, betaalstatus), `matrix` (nummers van komende edities!), `private`. Login staat niet in het menu: teamleden gaan naar `#/login`. Nooit e-mails of bedragen in publieke documenten (daarom bewaart `teamLinks.by` de naam, geen e-mail).

## Datamodel (Firestore)
- `members/{email}`: `{ name, role: 'lid' }`
- `editions/{jaar}`: `{ year, title, date, venue, teams, maxPoints, winner, winnerKey, winScore, status: 'archief'|'voorbereiding', rounds: [{id,name,max}], ranking: [{nr,name,key,total,rank,scores[],schift?}], songCount, matrixConfig }`
- `editions/{jaar}/teams/{nr}`: ploegen van een actieve editie `{ nr, name, key, status: 'Betaald'|'Nog te betalen'|'Wachtlijst' }`
- `editions/{jaar}/matrix/{rondeId}`: `{ nr, title, explain, type: '1x15'|'3x5', owner, knipper, tipblad, status: idee|bezig|te bevestigen|klaar, subthemes: [..], songs: { <songId>: { o, sub, artist, title, year, youtube, comment, confirmed, scores: { matt: 1..5, ... } } } }`. Songs zijn een map zodat updates per veld kunnen (`updateDoc` met `songs.<id>.scores.<lid>`) zonder elkaar te overschrijven.
- `archive/songs_{jaar}`: `{ year, songs: [{ round, sub, artist, title, okA, okT, label }] }`
- Ploegen worden over de jaren gekoppeld via `key` = genormaliseerde naam.
- `teamLinks/{key}`: `{ to: <key hoofdploeg>, by, at }`. Koppelt een ploeg aan een andere (doorstart, andere naam). Leden mogen koppelen. Bij het laden zet de app `ranking[].key` om naar de hoofdploeg (`canon()`, volgt ketens); de originele key staat in `ownKey`. Pagina `#/ploegen`: alle ploegen ooit, aanvinken en koppelen; ontkoppelen op het ploegprofiel.
- matrixConfig standaard: weggever bij gemiddelde <= 1.5, kraker >= 3.8, doel per ronde 5 weggevers / 7 matig / 3 krakers van 15, decennia-doel 1950s 3%, 60s 6%, 70s 15%, 80s 15%, 90s 15%, 00s 18%, 10s 18%, 20s 10%. Score per lid per nummer: 1 = weggever, 3 = ken titel of uitvoerder, 5 = nooit van gehoord.

## Status
- Matrix staat voorlopig uit (`MATRIX_ON = false` in `js/app.js`): geen menu, geen routes, geen kaart in Beheer. Code en data blijven.
- Volgende editie staat voorlopig uit (`NEXT_ON = false` in `js/app.js`): geen Inschrijvingen-pagina (`#/inschrijvingen`, ploegen 2027), geen kaart 'volgende editie' op Home, geen Editie-kaart in Beheer.
- Huisstijl in light mode, opgebouwd volgens Material 3 (https://m3.material.io/) met eigen CSS (geen bibliotheek): kleurrollen in `:root` van `css/app.css` (groen = primary, rood = accent, geel = markering), M3-typeschaal, raakvlakken minstens 48px.
- Nummers (fase 1 publieke extra's): tabs Zoeken en Top 20 (`#/nummers/top`: moeilijkste, makkelijkste, meest gevraagde artiesten); zoekbalk met een filterknop (teller van actieve filters) die een filterblad opent: niveaubalk met aantallen (tikbaar, telt mee met de andere filters), niveau-, jaar- en rondechips, knop "Toon N vragen"; actieve filters staan als chips met × boven de resultaten, sorteren naast de teller; artiestpagina `#/artiest/<key>` (`artistKey`: zonder leidend "the", met een lijst "Ook in" voor samenwerkingen); detailblad per nummer (`openSong`, M3 bottom sheet). Heeft een nummer een Spotify-ID, dan toont het detailblad de knop "Speel via Spotify": pas na die tik laadt de officiele Spotify-speler (iframe `open.spotify.com/embed/track/<id>`, dus geen cookies van Spotify zonder eigen keuze), zonder login meestal een fragment van 30 s, met Premium het volledige nummer. Zonder ID blijven de zoeklinks naar YouTube en Spotify; in de tabel op desktop gaat het hoofdtelefoon-icoon dan rechtstreeks naar het nummer. Nooit zelf audio op de site zetten. Tafelrondevragen krijgen geen speler.
- Editie (fase 2): podium bovenaan (`podium`), in de Nummers-tab de niveauverdeling, zaalsolo's (5 laagste %) en "iedereen wist het" (100%) via `songHighlights`; in de Rondes-tab de beste ploeg per ronde.
- Home en Archief (fase 3): kerncijfers als links (record-%, meest gevraagde artiest), "Mijn ploeg" (`MY`, enkel in `localStorage` `kipz.mijnploeg`, ook te volgen via het ploegprofiel, gemarkeerd in elk klassement), weetje van de dag (`weetjes`, elke dag een ander, knop "Nog een"). Hall of Fame met chips Overwinningen, Podiums, Deelnames, Beste % en Records (`records`).
- Grafieken (fase 4): eigen SVG, geen bibliotheek (`mountLine`, `mountBars`): tijdlijn van alle edities op Archief (winnaar en gemiddelde in %, plus aantal ploegen), verloop van de stand per ronde op de editie (punten achter de leider, top 5) en % per jaar op het ploegprofiel. Kleuren gevalideerd met de dataviz-validator; reeksen in vaste volgorde (`SERIES`), haarlijn met één tip voor alle reeksen.
- Tafelrondes: geen fragment maar een vraag op papier. `loadSongs` zet `tafel`, `qn` (vraagnummer = volgorde in de ronde) en haalt vraag (`q`) en beeld (`img`) uit `data/tafel.json`. Tafelrondevragen tonen vraag en antwoord, geen luisterknoppen, en tellen niet mee in de top 20 nummers en de weetjes (wel in de Quiz, als eigen vraagtype). Bron: de Tafelronde-presentaties en -PDF's in de KIPZ-drive. Beelden staan in `img/tafel/<jaar>-t<ronde>-<vraag>.jpg` (uitgesneden uit de PDF). Ingevuld voor 2018, 2019, 2021 tot 2026: elke vraag (163) heeft een korte vraagtekst en een uitsnede van haar blok op het blad: foto's, hoezen, tracklists, setlists, maar ook lineups, bandleden, landen, echte namen, openingszinnen en Google Translate-teksten. Gecontroleerd per vraagtype op 14/12/2026. In 2018 Tafelronde 2 ontbreekt de festivalvraag (vraag 6) in het archief; het optionele veld `nr` in `data/tafel.json` geeft daar het vraagnummer van het blad (7 tot 11), zodat de app de juiste nummers toont. Het optionele veld `a` verbetert een antwoord uit het archief zonder nieuwe import (2019 T1 vraag 2: 2 Fabiola). Uitsnijden met `tools/render_pdf.swift` en `tools/crop_image.swift`.
- Quiz (`#/quiz`, menu-item tussen Nummers en Ploegen, `viewQuiz`; vroeger Test jezelf op Home): chips Mix, Hoeveel %, Fragment, Tafelronde en een jaarfilter; score per bezoek (`QUIZ`). Hoeveel %: raad de schijf. Fragment: enkel nummers met `s.spotify` (komt van de spotify-speler-sessie, chip verborgen zolang geen enkel nummer een ID heeft); Spotify-embed van 80px pas na tik, titel en artiest afgedekt door `.qmask` tot er geantwoord is; 4 opties uit dezelfde ronde, dan hetzelfde jaar. Tafelronde: vraag en uitsnede, 4 opties van hetzelfde soort (`tafelKind` op de vraagtekst: festival, land, prijs, nummer, album, artiest; `tafelOpt` haalt verklappers tussen haakjes weg). Gecontroleerd: 150 vragen per type, altijd 4 verschillende opties.
- `loadSongs` corrigeert de data bij het laden: tafelrondes 2026 met de artiest in de titel worden gesplitst, en rondes waar elk nummer 0/0 heeft (nog niet geteld in de analysesheet van 2026) tellen als geen data in plaats van krakers.
- Responsief: onder 600px navigatiebalk onderaan en lijsten (`.list`/`.li`) in plaats van tabellen; vanaf 600px navigatierail links en tabellen. In `js/app.js` geeft `both(tabel, lijst)` beide weer en kiest de CSS (`.wide-only`/`.compact-only`). Verder: `searchBar`/`wireSearch` (M3-zoekbalk), filter-chips, `backLink`, tabs die bovenaan blijven, snackbar (`toast`). Getest op 360, 375, 768 en 1280px.
- Dag 1 klaar: login met rollen, archief (9 edities), Hall of Fame, ploegprofielen, nummers zoeken, ploegen 2027, beheer (leden, editie, import, back-up json).
- Dag 2 klaar: matrix. Regels gepubliceerd op 14/12/2026 via de Firebase CLI. Matrix 2026 nog niet geimporteerd (matrix staat nu toch uit).

## Volgende stappen
**Dag 3: kassa, jury, beamer** (vervangt de twee Claude-artifacts van 2026). Plan eerst met Maxim.
- Kassa (tablet, 1 operator): bonnen komen op papier binnen en worden per bon ingetikt. Per bon: ploegnummer + aantallen van 16 producten in deze volgorde: Plat water, Bruiswater, Cola, Cola zero, Limonade, Koffie, Pils, Pils 0,0%, Ramon, Ename Blond, Toria, Witte wijn, Aperol KIPZ, KIPZ Tonic, Croque, 4 croques. Prijzen zaten in de financienfile 2026 (vraag Maxim de prijslijst; producten en prijzen moeten per editie instelbaar zijn). Lessen 2026: laatste bonnen aanklikbaar maken, controle op dubbele bon per ploeg, 2 bonnen ontbraken op het einde. Afrekenen per ploeg in de app (wijze Cash/Payconiq, bedrag = drank + 20 euro inschrijving als nog niet betaald), correcties mogelijk (negatieve bon). Kassacontrole: verwacht cash/Payconiq tegenover geteld.
- Jury: antwoordbladen komen op papier, jury tikt per ronde een totaal per ploeg in (keypad, halve punten, auto-volgende, undo). Schiftingsvraag met tie-break op kleinste afwijking. Rondes en maxima per editie instelbaar (2026: R1 tot R11 max 30, R9 max 32, T1 en T2 max 10, totaal 352).
- Beamer (ingelogde laptop): live ranking ("stand na ronde X"), rollende lijst, eindstand-reveal met podium. Leden van het publiek kunnen afgeleid worden door tussenstanden: Maxim wil dit op de debrief bespreken, dus maak het aan/uit te zetten.
- Na de quiz: Sander telt per fragment hoeveel ploegen artiest/titel juist hadden; app moet dat kunnen invoeren en een forumpost genereren.
**Dag 4**: voorraad, kosten, resultaat, export naar xlsx, bestelling volgend jaar (marge 30%).
**Later**: Sander koppelt de doorstarts zelf via Ploegen in de app (opgeslagen in `teamLinks`).
**Later ook**: draaiboek/taken, vrijwilligers, inschrijvingspagina met wachtlijst, feedbackformulier, publiek archief.
- De oude kassa- en score-app blijven in 2027 als reserve.
