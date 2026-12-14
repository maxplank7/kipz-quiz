# KIPZ Quiz App

Eén app voor de KIPZ-muziekquiz: archief, ploegen, (straks) kassa, jury en beamer. De matrix staat voorlopig uit.

- Live: https://maxplank7.github.io/kipz-quiz/
- Data: Firebase Firestore (project `kipz-quiz`, europe-west1), login met Google
- Hosting: GitHub Pages (statische HTML/JS, geen build-stap)

## Rollen
- **beheer**: vast in `firestore.rules` en `js/firebase.js` (ADMINS)
- **lid**: document in collectie `members/{e-mail}`, toe te voegen via Beheer

## Bestanden
- `index.html`, `css/app.css`, `js/app.js` (router + schermen), `js/firebase.js`
- `firestore.rules`: plakken in Firebase > Firestore > Rules
- `data/archief.json`: archief 2017–2026 (publieke forumdata), in te laden via Beheer > Archief importeren
