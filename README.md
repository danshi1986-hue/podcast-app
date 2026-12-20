# Chantis Podcast

Eine Podcast-App als Web-App (PWA) – **ohne Anmeldung**, alle Daten (Abos, Fortschritt,
Warteschlange, Verlauf) bleiben lokal im Browser des Geräts.

**Live:** https://danshi1986-hue.github.io/podcast-app/

## Installieren (Android)

1. Die Live-Adresse im Chrome-Browser öffnen.
2. Menü (drei Punkte) → **„Zum Startbildschirm hinzufügen“** (bzw. „App installieren“).
3. Fertig – die App startet danach wie eine normale App, ganz ohne Konto.

## Funktionen

- **Entdecken:** Suche (Titel, Thema, Person), 16 Kategorien, deutsche Top-Charts und
  eine kuratierte Auswahl bekannter deutscher Podcasts.
- **Podcast-Seite:** Beschreibung, Folgenliste (neueste zuerst) mit Dauer und Datum.
- **Player:** Play/Pause, 15 s zurück / 30 s vor, Fortschrittsbalken, Tempo 0,5×–2×,
  Sleep-Timer (Minuten oder Folgenende), Mini-Player, Sperrbildschirm-Steuerung.
- **Meine Podcasts:** Abonnieren, neue Folgen werden beim Öffnen geprüft.
- **Weiterhören:** Jede Folge merkt sich ihre Position – auch nach App-Neustart.
- **Mehr:** Warteschlange (spielt automatisch weiter), „Später hören“, Verlauf,
  OPML-Export der Abos, Design hell/dunkel/wie Gerät.

## Quellen (Kurzfassung)

Suche/Charts: Apple-Podcast-Verzeichnis (ohne Schlüssel, CORS-frei).
Folgen: RSS-Feeds direkt vom Anbieter; Fallback-Kette: öffentlicher Proxy,
danach Apple-Folgenabruf als Notlösung (in der App gekennzeichnet).
Ausführlich: `~/workspace/research_notes/podcast-app-recherche-20261220/report.md`.

## Technik

Reines HTML/CSS/JavaScript, keine Abhängigkeiten zur Laufzeit.
Service Worker speichert nur das App-Gerüst; Feeds und Audio kommen frisch aus dem Netz.

## Tests

```bash
cd tests  # bzw. Projektordner
node tests/test-feeds.js    # Feed-Verarbeitung an echten Feeds (Fixtures)
node tests/test-logik.js    # Abos, Fortschritt, Listen, OPML, Abo-Aktualisierung
node tests/test-player.js   # Player-Logik mit Audio-Mock
node tests/test-dom.js      # Klick-Test durch die echte Oberfläche
node tests/test-live.js     # LIVE: 5 echte Feeds + Audio-URL-Kette (Internet nötig)
```
