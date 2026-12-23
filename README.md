# NYE Quiz – Silvester 2026

Live-Familienquiz: ein Laptop am Fernseher/Beamer zeigt die **Präsentation**, das iPhone ist die **Moderation**.
Alles läuft lokal im Heim-WLAN – kein Internet, keine Cloud, keine Datenbank.

## Starten

Voraussetzung: Node.js 20 oder neuer.

```bash
npm install && npm start
```

> Auf diesem Mac liegt Node unter `~/.local/node` (nicht im PATH). Einmalig ergänzen:
> `echo 'export PATH="$HOME/.local/node/bin:$PATH"' >> ~/.zshrc` und ein neues Terminal öffnen.

Im Terminal erscheint dann:

```
Präsentation (dieser Computer):  http://localhost:3000/
Moderator (iPhone):              http://192.168.x.y:3000/mod?pin=1234
Moderator-PIN:                   1234
```

1. Am Laptop `http://localhost:3000/` öffnen → **Ton aktivieren** klicken → **F** für Vollbild.
2. Mit dem iPhone den **QR-Code** auf dem Startbildschirm scannen (oder die Moderator-Adresse eintippen).
   Tipp: in Safari „Zum Home-Bildschirm“ – dann läuft die Seite ohne Adressleiste.
3. Auf dem Handy Teams anlegen (Anzahl, Namen, optional Emoji/Farbe), Countdown-Länge und Ton einstellen.
4. **Quiz starten**.

macOS fragt beim ersten Start evtl., ob `node` eingehende Verbindungen annehmen darf → **Erlauben**
(sonst kann das iPhone den Laptop nicht erreichen).
Damit der Mac nicht einschläft: `caffeinate -dims npm start` statt `npm start`.

### LAN-Adresse finden

Steht beim Start im Terminal (inkl. QR-Code als Text) und als QR-Code auf dem Startbildschirm der Präsentation.
Hat der Laptop mehrere Netzwerke, listet das Terminal alle Adressen. Der QR-Code verschwindet, sobald das Handy
verbunden ist; mit **Q** lässt er sich jederzeit wieder einblenden.

### PIN

Der Moderator-Link enthält eine 4-stellige PIN (gespeichert in `data/pin.txt`). Das Handy merkt sie sich.
Ohne PIN zeigt `/mod` ein PIN-Feld. Der Laptop selbst braucht keine PIN.
Eigene PIN: `QUIZ_PIN=2026 npm start`.

## Ablauf

```
Vorbereitung → (Kategorie) → Frage → Countdown → Zeit ist um → Punkte vergeben → Lösung → Punktestand → nächste Frage … → Endstand
```

- Der große rote Knopf unten am Handy macht immer den nächsten sinnvollen Schritt.
- **‹ Zurück** geht einen Schritt zurück (Punkte bleiben erhalten).
- **Countdown**: Pause/Weiter, +30 s, „Zeit beenden“. Die Uhr läuft auf dem Server – Laptop und Handy sind synchron.
- **Punkte vergeben**: pro Team Schnellwahl −1 / 0 / 1 / 2, mit − / + beliebig mehr oder weniger (nur ganze Punkte, Minuspunkte erlaubt).
  Die Lösung und der Bewertungshinweis stehen als Spickzettel darüber. Die Präsentation zeigt dabei nur
  „Punkte werden vergeben …“. Die Lösung erscheint erst nach dem Tippen auf **Lösung zeigen**.
- **Menü**: zu jeder Frage springen, **Punkte** einer früheren Frage korrigieren (die Präsentation bleibt, wo sie ist;
  die Summen rechnen sich neu), Endstand zeigen, Teams & Einstellungen, **Quiz zurücksetzen** (mit Rückfrage;
  Teams bleiben, Punkte werden gelöscht).

### Mitternacht

Im Handy-Menü unter **Mitternacht** (oder Taste **M** am Laptop):

- **Countdown bis Mitternacht zeigen**: Die Präsentation wechselt auf einen dunklen Bildschirm mit Schneefall und
  der Restzeit bis 00:00 (Uhrzeit des Laptops). In der letzten Minute werden die Sekunden groß, in den letzten
  10 Sekunden rot und mit leisem Ticken. Um Mitternacht: Feuerwerk, „2027 – Frohes neues Jahr! – Es guets Neus!“.
- **Probelauf (15 s)**: dasselbe mit 15 Sekunden – zum Ausprobieren vorher (am Laptop: Shift+M).
- Das Quiz bleibt dabei stehen, wo es war. **Zurück zum Quiz** (großer Knopf oder M) macht genau dort weiter.
  Leertaste und Pfeiltasten tun während des Countdowns nichts.
- Ab 15 Minuten vor Mitternacht erinnert eine Karte oben auf dem Handy daran.
- Bis 30 Minuten nach Mitternacht zeigt der Knopf direkt das Feuerwerk.

Laptop-Uhr vorher prüfen (Systemeinstellungen → Allgemein → Datum & Uhrzeit → automatisch einstellen).

### Tastatur am Laptop (falls das Handy ausfällt)

| Taste | Aktion |
|---|---|
| Leertaste, Enter, →, Bild↓ | nächster Schritt (wie der rote Knopf) |
| ←, Bild↑ | einen Schritt zurück |
| F | Vollbild an/aus |
| Q | QR-Code für das Handy ein-/ausblenden |
| M | Countdown bis Mitternacht an/aus (Shift+M: Probelauf 15 s) |

Presenter-Fernbedienungen (Bild↑/Bild↓) funktionieren damit auch.

## Wenn etwas schiefgeht

- **Handy war im Standby / Verbindung weg**: Handy entsperren – die Seite verbindet sich selbst neu und zeigt genau
  den aktuellen Stand. Notfalls die Seite neu laden. Oben rechts zeigt ein grüner Punkt die Verbindung, ein roter
  Balken „Verbindung getrennt“.
- **Handy-Display geht aus**: Safari erlaubt das automatische Wachhalten (Wake Lock) nur über HTTPS – im Heim-WLAN
  läuft das Quiz über HTTP. Darum vor dem Quiz einstellen: *Einstellungen → Anzeige & Helligkeit → Automatische
  Sperre → Nie*.
- **Browser-Tab neu geladen / Server neu gestartet**: Nichts geht verloren. Der Zustand (Teams, Punkte, aktuelle Frage,
  laufender Countdown) liegt in `data/state.json` und wird nach jeder Änderung gespeichert.
- **Handy ganz tot**: Laptop-Tastatur benutzen (siehe oben). Punkte kann man später vom Handy aus nachtragen.
- **Kein Ton**: Browser erlauben Ton erst nach einem Klick. Auf dem Startbildschirm „Ton aktivieren“ klicken; nach
  einem Neuladen reicht ein Klick irgendwo auf die Präsentation (oben rechts erscheint dann „Klicken für Ton“).
- **Ganz von vorn**: Menü → Quiz zurücksetzen. Oder Server stoppen und `data/state.json` löschen.

## Inhalte bearbeiten: `content/quiz.json`

Die einzige Inhaltsquelle. Änderungen werden **im laufenden Betrieb** übernommen (Datei speichern genügt). Ist die
Datei ungültig, bleibt die alte Version aktiv und das Terminal zeigt den Fehler.

Pro Frage:

| Feld | Bedeutung |
|---|---|
| `id`, `category`, `title` | Nummer, Kategorie-ID (aus `categories`), Überschrift |
| `type` | `number`, `table`, `list` oder `image` |
| `question` | Fragetext (wird wörtlich angezeigt) |
| `questionVisual` | optional: `chips` (mit `highlight`: hervorgehobene Chips), `table`, `placeholders`, `compare` |
| `questionImage` | optional: Bild unter `public/`, z. B. `slides/q07-quiz.png` |
| `screenVisual` | optional: ersetzt nur auf der Präsentation das Bild/die Tabelle (die Druckansicht behält sie): `chips`, `explain` (Liste mit `title` + `text`) oder `none` (nur der Fragetext) |
| `answer` | Lösung: `value` + `caption` (+ `split`: `[Name, Wert, Anzeige]`), oder `kind: "table" / "list" / "image"` |
| `answer.info` | optional: zusätzlicher Hintergrundtext unter der Lösung |
| `maxPoints`, `scoringHint` | nur fürs Handy (Spickzettel, „max“-Knopf) – nicht erzwungen |
| `printSheet` | `true` → erscheint in der Druckansicht; die Präsentation zeigt dazu den Sticker „Antwort auf gesondertem Handout abgeben!“ |
| `countdownSeconds` | optional: eigene Countdown-Länge für diese Frage |
| `short`, `answer.short` | Kurzform von Frage und Lösung für den Spickzettel `/spick` |

Neue Kategorie: in `categories` ergänzen. Vor der ersten Frage einer neuen Kategorie erscheint automatisch die Titelkarte.

## Bilder (Fragen 03, 09, 12)

Die PNGs liegen bereits in `public/slides/` (aus dem Google-Slides-Deck, 1600 px breit). Die Kopfzeile der Folie
(„07. QUIZ“ + Titel + Linie) wird beim Anzeigen automatisch abgeschnitten, weil die App ihren eigenen Titel zeigt.
Fehlt ein Bild, erscheint ein Platzhalter mit dem Dateinamen – die App bricht nie ab.
Die Legende aus `quiz.json` (Parteien-Frage 12) wird nur gezeigt, wenn das Lösungsbild fehlt; die Folie enthält sie bereits.

Die Dateinamen (`q07-…`, `q09-…`, `q11-…`) stammen noch aus der alten Nummerierung und bleiben so; maßgeblich ist der Eintrag in `quiz.json`.

Neu exportieren:

- **Von Hand**: in Google Slides die Folie auswählen → *Datei → Herunterladen → PNG-Bild* → unter dem Dateinamen aus
  `quiz.json` in `public/slides/` speichern (z. B. `q07-quiz.png`, `q07-loesung.png`).
- **Per Skript** (optional): braucht ein OAuth-Token mit Leserecht auf Präsentationen, z. B. über die gcloud CLI:
  ```bash
  GOOGLE_ACCESS_TOKEN=$(gcloud auth print-access-token --scopes=https://www.googleapis.com/auth/presentations.readonly) npm run fetch-slides
  ```
  Welche Folie zu welcher Datei gehört, steht oben in `scripts/fetch-slides.js`.

## Antwortblätter drucken

`http://localhost:3000/print` – eine A4-Seite (quer) pro Frage mit `"printSheet": true` (Tabelle, Grafik, Karte),
mit Zeile für den Teamnamen. Mit „Eine Seite pro Team“ werden die Teamnamen gleich eingetragen.

## Spickzettel für den Moderator

`http://localhost:3000/spick` – eine A4-Seite (hoch) mit allen Fragen in Kurzform und den Lösungen, nach Kategorien,
mit Handout-Markierung und Maximalpunkten. „Wertungshinweise anzeigen“ blendet zusätzlich die Bewertungsvorschläge ein
(dann ggf. zwei Seiten). Die Texte kommen aus `quiz.json`: `short` (Kurzform der Frage) und `answer.short` (Lösung in
einer Zeile). Die Seite enthält die Lösungen und ist deshalb nur am Laptop oder mit `?pin=…` abrufbar.

## Testmodus

```bash
npm run dev
```

Startet mit eigenem Zustand (`data/state.dev.json`, das echte Quiz bleibt unberührt) und startet bei Code-Änderungen neu.

- `http://localhost:3000/mod?demo=1` oder `http://localhost:3000/?demo=1` füllt 5 Beispiel-Teams und Punkte für alle Fragen ein.
- Im Handy-Menü erscheint ein Demo-Bereich: jeden Zustand der aktuellen Frage direkt anspringen.
- `QUIZ_TRUST_LOCAL=0 npm run dev` behandelt auch den Laptop wie ein fremdes Gerät (zum Testen des PIN-Felds).

## Aufbau

```
server.js            Express + socket.io, Routen, LAN-Adresse, QR-Code, PIN
lib/state.js         Zustandsmaschine, Aktionen, Speichern in data/state.json
content/quiz.json    Fragen & Lösungen
public/present.html  Präsentation (1920×1080-Bühne, skaliert auf jeden Bildschirm)
public/mod.html      Moderator (iPhone)
public/print.html    Antwortblätter
public/js/           common.js (Verbindung, Uhr), render.js (Fragetypen), present.js, mod.js,
                     print.js, sound.js (synthetische Töne), effects.js (Konfetti, Feuerwerk, Schnee)
public/fonts/        Inter (lokal)
public/slides/       Folien-PNGs
scripts/fetch-slides.js
```

Der Server ist die einzige Quelle der Wahrheit; beide Oberflächen zeigen nur dessen Zustand an und schicken Aktionen.
Jede Aktion vom Handy enthält den Zustand, den das Handy gerade sah – ein doppeltes Tippen oder eine verspätete
Aktion nach einem Reconnect wird deshalb ignoriert, statt einen Schritt zu überspringen.

### Effekte

`public/js/effects.js` zeichnet auf zwei Canvas-Ebenen in `#fx` über der Präsentation:

- `celebrate({ colors })` – Konfetti beim Endstand (aus beiden unteren Ecken, danach Konfettiregen; darunter
  kleine Schweizerfähnchen), in den Farben des Siegerteams. Startet, sobald Platz 1 sichtbar ist.
- `fireworks()` – Feuerwerk um Mitternacht; ab und zu explodiert eine Rakete als Schweizerkreuz.
- `snow()` – leiser Schneefall vor Mitternacht.
- `motif(el)` – dezentes Schweizerkreuz als Wasserzeichen (Kategorie-Bildschirme, Mitternacht).

Ausschalten: am Handy unter Teams & Einstellungen → **Effekte**. Ist am Laptop „Bewegung reduzieren“ aktiv
(`prefers-reduced-motion`), bleiben Konfetti, Feuerwerk und Schnee automatisch aus.
