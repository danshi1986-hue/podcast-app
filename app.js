'use strict';
/* ================================================================
   Chantis Podcast – App-Logik
   Quellen: Apple-Podcast-Verzeichnis (Suche/Charts, ohne Schlüssel),
   RSS-Feeds direkt vom Anbieter, Fallback-Kette (Proxy, dann
   Apple-Folgenabruf). Alle Daten lokal (localStorage), kein Login.
   ================================================================ */

const LS_SCHLUESSEL = 'chantis-podcast-v1';
const ITUNES_BASIS = 'https://itunes.apple.com';
/* Öffentliche Proxys – NUR letzte Stufe der Fallback-Kette (im Bericht
   und in der App als Umweg gekennzeichnet; Gratis-Proxys sind unzuverlässig). */
const PROXY_BAUER = [
  url => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
  url => 'https://api.codetabs.com/v1/proxy?quest=' + url
];
const TEMPI = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/* Kategorien: genreId = geprüfte Apple-Charts, suche = über die Suche gelöst */
const KATEGORIEN = [
  { name: 'Nachrichten', genreId: 1311 },
  { name: 'Comedy', genreId: 1303 },
  { name: 'True Crime', genreId: 1488 },
  { name: 'Wissen', genreId: 1304 },
  { name: 'Geschichte', suche: 'Geschichte Podcast' },
  { name: 'Sport', genreId: 1545 },
  { name: 'Wirtschaft', genreId: 1321 },
  { name: 'Gesundheit', suche: 'Gesundheit Podcast' },
  { name: 'Technologie', genreId: 1318 },
  { name: 'Gesellschaft', genreId: 1324 },
  { name: 'Musik', genreId: 1310 },
  { name: 'Film & TV', genreId: 1309 },
  { name: 'Politik', genreId: 1511 },
  { name: 'Hörspiele', genreId: 1483 },
  { name: 'Kinder & Familie', genreId: 1305 },
  { name: 'Essen & Genuss', genreId: 1306 }
];

/* Kuratierte Startauswahl: echte, am 20.12.2026 geprüfte deutsche Podcasts.
   Die Feed-Adresse wird zur Laufzeit per Apple-Lookup aufgelöst und geprüft. */
const KURATIERT = [
  { itunesId: 1765742605, name: 'Fest & Flauschig' },
  { itunesId: 1292709842, name: 'Gemischtes Hack' },
  { itunesId: 1488376434, name: 'Baywatch Berlin' },
  { itunesId: 1413425371, name: 'Mordlust' },
  { itunesId: 1486608425, name: 'MORD AUF EX' },
  { itunesId: 1092957894, name: 'Lage der Nation' },
  { itunesId: 1582828457, name: 'Lanz + Precht' },
  { itunesId: 1374777021, name: 'Alles gesagt?' },
  { itunesId: 1374777077, name: 'Verbrechen' },
  { itunesId: 1505993848, name: 'Apokalypse & Filterkaffee' },
  { itunesId: 1168045239, name: 'Hotel Matze' },
  { itunesId: 1766913806, name: 'Wissen Weekly' },
  { itunesId: 1700432142, name: 'RONZHEIMER.' },
  { itunesId: 1669788598, name: '11KM: der tagesschau-Podcast' },
  { itunesId: 1501505787, name: 'Quarks Daily' }
];

/* ---------------- Zustand ---------------- */

function leererZustand() {
  return {
    abos: [],            // {feedUrl, itunesId, titel, autor, bild, beschreibung, hinzugefuegtAm, zuletztGeprueft}
    fortschritt: {},     // epKey -> {position, dauer, fertig, zuletzt, ref}
    verlauf: [],         // {zeitpunkt, ref}
    warteschlange: [],   // [ref]
    spaeter: [],         // [ref]
    thema: 'system',     // system | hell | dunkel
    tempo: 1,
    spieler: null        // {ref, position} – zum Wiederaufnehmen nach Neustart
  };
}

let zustand = leererZustand();

function ladeZustand() {
  try {
    const roh = localStorage.getItem(LS_SCHLUESSEL);
    if (roh) {
      const geparst = JSON.parse(roh);
      zustand = Object.assign(leererZustand(), geparst);
    }
  } catch (e) { /* defekte Daten ignorieren, leer starten */ }
  return zustand;
}

function speichereZustand() {
  try { localStorage.setItem(LS_SCHLUESSEL, JSON.stringify(zustand)); } catch (e) { /* Speicher voll o. ä. */ }
}

/* ---------------- Helfer ---------------- */

let fetchImpl = function () { return fetch.apply(null, arguments); };
function setzeFetch(fn) { fetchImpl = fn; }

function $(id) { return document.getElementById(id); }

function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function textSaeubern(html) {
  if (!html) return '';
  const div = document.createElement('div');
  div.innerHTML = String(html);
  return (div.textContent || '').replace(/\s+/g, ' ').trim();
}

function kuerzen(s, n) {
  s = String(s || '');
  return s.length > n ? s.slice(0, n - 1).trim() + '…' : s;
}

function formatDauer(sek) {
  if (!sek || !isFinite(sek) || sek < 0) return '';
  sek = Math.round(sek);
  const h = Math.floor(sek / 3600), m = Math.floor((sek % 3600) / 60), s = sek % 60;
  if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  return m + ':' + String(s).padStart(2, '0');
}

function formatDatum(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function dauerParsen(wert) {
  if (wert == null) return 0;
  const s = String(wert).trim();
  if (!s) return 0;
  if (s.indexOf(':') >= 0) {
    const teile = s.split(':').map(x => parseFloat(x) || 0);
    let sek = 0;
    for (const t of teile) sek = sek * 60 + t;
    return Math.round(sek);
  }
  const zahl = parseFloat(s);
  return isNaN(zahl) ? 0 : Math.round(zahl);
}

function epSchluessel(ref) {
  return ref.feedUrl + '|' + (ref.guid || ref.audioUrl);
}

let toastTimer = null;
function toast(text) {
  const t = $('toast');
  if (!t) return;
  t.textContent = text;
  t.classList.remove('versteckt');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('versteckt'), 3400);
}

/* ---------------- Feed laden + parsen ---------------- */

async function fetchText(url) {
  const antwort = await fetchImpl(url);
  if (!antwort || !antwort.ok) throw new Error('HTTP ' + (antwort ? antwort.status : '?'));
  return antwort.text();
}

/* Lädt einen Feed über die Fallback-Kette.
   Rückgabe: {xml, weg: 'direkt'|'proxy'|'apple'} oder wirft. */
async function ladeFeedRoh(feedUrl) {
  try {
    const xml = await fetchText(feedUrl);
    if (xml && xml.indexOf('<rss') + xml.indexOf('<feed') > -2) return { xml: xml, weg: 'direkt' };
    throw new Error('Kein Feed-Format');
  } catch (e) { /* weiter zur nächsten Stufe */ }
  for (const baue of PROXY_BAUER) {
    try {
      const xml = await fetchText(baue(feedUrl));
      if (xml && (xml.indexOf('<rss') >= 0 || xml.indexOf('<feed') >= 0)) return { xml: xml, weg: 'proxy' };
    } catch (e) { /* nächste Stufe */ }
  }
  throw new Error('Feed konnte nicht geladen werden');
}

function tagText(el, namen) {
  for (const n of namen) {
    const treffer = el.getElementsByTagName(n);
    if (treffer && treffer.length && treffer[0].textContent && treffer[0].textContent.trim()) {
      return treffer[0].textContent.trim();
    }
  }
  return '';
}

function tagAttr(el, namen, attr) {
  for (const n of namen) {
    const treffer = el.getElementsByTagName(n);
    if (treffer && treffer.length) {
      const v = treffer[0].getAttribute(attr);
      if (v) return v;
    }
  }
  return '';
}

function parseFeed(xmlText, feedUrl) {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Feed-XML fehlerhaft');
  const kanal = doc.getElementsByTagName('channel')[0] || doc.getElementsByTagName('feed')[0];
  if (!kanal) throw new Error('Kein Kanal im Feed');

  const podcast = {
    feedUrl: feedUrl,
    titel: tagText(kanal, ['title']) || 'Unbekannter Podcast',
    autor: tagText(kanal, ['itunes:author', 'author', 'managingEditor']),
    beschreibung: textSaeubern(tagText(kanal, ['itunes:summary', 'description', 'subtitle'])),
    bild: tagAttr(kanal, ['itunes:image'], 'href') || ''
  };
  if (!podcast.bild) {
    const bildEl = kanal.getElementsByTagName('image')[0];
    if (bildEl) podcast.bild = tagText(bildEl, ['url']);
  }

  const folgen = [];
  const items = doc.getElementsByTagName('item');
  const entries = items.length ? items : doc.getElementsByTagName('entry');
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i];
    let audioUrl = '';
    const enc = item.getElementsByTagName('enclosure')[0];
    if (enc) audioUrl = enc.getAttribute('url') || '';
    if (!audioUrl) { /* Atom-Fallback */
      const links = item.getElementsByTagName('link');
      for (let j = 0; j < links.length; j++) {
        if (links[j].getAttribute('rel') === 'enclosure') { audioUrl = links[j].getAttribute('href') || ''; break; }
      }
    }
    if (!audioUrl) continue;
    const datumRoh = tagText(item, ['pubDate', 'published', 'updated']);
    const datum = datumRoh ? new Date(datumRoh).toISOString() : '';
    folgen.push({
      feedUrl: feedUrl,
      podcastTitel: podcast.titel,
      podcastBild: podcast.bild,
      guid: tagText(item, ['guid', 'id']) || audioUrl,
      nr: (function () { const n = parseInt(tagText(item, ['itunes:episode']), 10); return isNaN(n) ? null : n; })(),
      titel: tagText(item, ['title']) || 'Folge ohne Titel',
      beschreibung: textSaeubern(tagText(item, ['itunes:summary', 'description', 'summary', 'content:encoded'])),
      audioUrl: audioUrl,
      datum: datum,
      dauerSek: dauerParsen(tagText(item, ['itunes:duration', 'duration'])),
      bild: tagAttr(item, ['itunes:image'], 'href') || podcast.bild
    });
  }
  folgen.sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
  podcast.folgen = folgen;
  return podcast;
}

/* Lädt einen Podcast komplett; bei Feed-Fehler Apple-Folgenabruf als Notlösung. */
async function ladePodcast(podcastMeta) {
  try {
    const roh = await ladeFeedRoh(podcastMeta.feedUrl);
    const podcast = parseFeed(roh.xml, podcastMeta.feedUrl);
    podcast.itunesId = podcastMeta.itunesId || null;
    podcast.weg = roh.weg;
    podcast.folgenVollstaendig = false; /* Feed-Umfang unbekannt; Nachweis nur über Folgennummern */
    if (podcastMeta.bild && !podcast.bild) podcast.bild = podcastMeta.bild;
    return podcast;
  } catch (e) {
    if (podcastMeta.itunesId) {
      const folgen = await appleFolgen(podcastMeta.itunesId, podcastMeta);
      return {
        feedUrl: podcastMeta.feedUrl,
        itunesId: podcastMeta.itunesId,
        titel: podcastMeta.titel || 'Podcast',
        autor: podcastMeta.autor || '',
        beschreibung: podcastMeta.beschreibung || '',
        bild: podcastMeta.bild || '',
        folgen: folgen,
        folgenVollstaendig: !!folgen.vollstaendig,
        weg: 'apple'
      };
    }
    throw e;
  }
}

/* ---------------- Apple-Verzeichnis ---------------- */

async function appleJson(url) {
  const antwort = await fetchImpl(url);
  if (!antwort || !antwort.ok) throw new Error('Apple-Verzeichnis: HTTP ' + (antwort ? antwort.status : '?'));
  return antwort.json();
}

function applePodcastAusErgebnis(r) {
  return {
    itunesId: r.collectionId || r.trackId,
    titel: r.collectionName || r.trackName || 'Podcast',
    autor: r.artistName || '',
    bild: r.artworkUrl600 || r.artworkUrl100 || '',
    feedUrl: r.feedUrl || '',
    genre: r.primaryGenreName || ''
  };
}

async function suchePodcasts(begriff) {
  const url = ITUNES_BASIS + '/search?media=podcast&entity=podcast&limit=50&country=DE&term=' + encodeURIComponent(begriff);
  const daten = await appleJson(url);
  return (daten.results || []).filter(r => r.feedUrl).map(applePodcastAusErgebnis);
}

async function chartsPodcasts(genreId, limit) {
  const url = ITUNES_BASIS + '/de/rss/toppodcasts/limit=' + (limit || 25) + (genreId ? '/genre=' + genreId : '') + '/json';
  const daten = await appleJson(url);
  const eintraege = (daten.feed && daten.feed.entry) || [];
  return eintraege.map(e => {
    const bilder = (e['im:image'] || []).map(b => b.label);
    const idAttr = (e.id && e.id.attributes) || {};
    return {
      itunesId: idAttr['im:id'] ? parseInt(idAttr['im:id'], 10) : null,
      titel: (e['im:name'] && e['im:name'].label) || 'Podcast',
      autor: (e['im:artist'] && e['im:artist'].label) || '',
      bild: bilder.length ? bilder[bilder.length - 1] : '',
      feedUrl: '',
      genre: (e.category && e.category.attributes && e.category.attributes.label) || ''
    };
  });
}

async function appleLookupPodcast(itunesId) {
  const daten = await appleJson(ITUNES_BASIS + '/lookup?id=' + itunesId + '&entity=podcast&country=DE');
  const r = (daten.results || [])[0];
  if (!r) throw new Error('Podcast nicht gefunden');
  return applePodcastAusErgebnis(r);
}

async function appleFolgen(itunesId, podcastMeta, limit) {
  limit = limit || 200;
  const daten = await appleJson(ITUNES_BASIS + '/lookup?id=' + itunesId + '&entity=podcastEpisode&limit=' + limit + '&country=DE');
  const folgen = [];
  for (const r of (daten.results || [])) {
    if (r.wrapperType !== 'podcastEpisode' || !r.previewUrl) continue;
    folgen.push({
      feedUrl: podcastMeta.feedUrl,
      podcastTitel: podcastMeta.titel || r.collectionName || 'Podcast',
      podcastBild: podcastMeta.bild || r.artworkUrl600 || '',
      guid: String(r.trackId),
      titel: r.trackName || 'Folge ohne Titel',
      beschreibung: textSaeubern(r.description || ''),
      audioUrl: r.previewUrl,
      datum: r.releaseDate || '',
      dauerSek: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : 0,
      bild: podcastMeta.bild || r.artworkUrl600 || ''
    });
  }
  folgen.sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
  /* Weniger Folgen als das Limit zurückkam → der Apple-Katalog ist komplett,
     die Liste beginnt nachweislich bei der ersten Folge. */
  folgen.vollstaendig = folgen.length < limit;
  return folgen;
}

/* ---------------- Abos ---------------- */

function istAbonniert(feedUrl) {
  return zustand.abos.some(a => a.feedUrl === feedUrl);
}

function abonnieren(podcast) {
  if (istAbonniert(podcast.feedUrl)) return false;
  zustand.abos.push({
    feedUrl: podcast.feedUrl,
    itunesId: podcast.itunesId || null,
    titel: podcast.titel,
    autor: podcast.autor || '',
    bild: podcast.bild || '',
    beschreibung: podcast.beschreibung || '',
    hinzugefuegtAm: new Date().toISOString(),
    zuletztGeprueft: new Date().toISOString()
  });
  speichereZustand();
  return true;
}

function aboEntfernen(feedUrl) {
  zustand.abos = zustand.abos.filter(a => a.feedUrl !== feedUrl);
  speichereZustand();
}

/* Prüft alle Abos auf neue Folgen. Rückgabe: Liste neuer Folgen (neueste zuerst). */
async function abosAktualisieren() {
  const neue = [];
  const jetzt = new Date().toISOString();
  for (const abo of zustand.abos) {
    try {
      const podcast = await ladePodcast(abo);
      if (podcast.titel) abo.titel = podcast.titel;
      if (podcast.bild) abo.bild = podcast.bild;
      for (const f of podcast.folgen) {
        if (f.datum && f.datum > (abo.zuletztGeprueft || abo.hinzugefuegtAm)) neue.push(f);
      }
      abo.zuletztGeprueft = jetzt;
    } catch (e) { /* einzelnes Abo überspringen, Rest weiter prüfen */ }
  }
  neue.sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
  speichereZustand();
  return neue;
}

/* ---------------- Fortschritt / Verlauf / Listen ---------------- */

function fortschrittSpeichern(ref, position, dauer) {
  const key = epSchluessel(ref);
  const bisher = zustand.fortschritt[key] || {};
  zustand.fortschritt[key] = {
    position: Math.max(0, Math.floor(position || 0)),
    dauer: Math.round(dauer || ref.dauerSek || bisher.dauer || 0),
    fertig: !!(dauer && position / dauer >= 0.95),
    zuletzt: new Date().toISOString(),
    ref: ref
  };
  speichereZustand();
}

function fortschrittLoeschen(ref) {
  delete zustand.fortschritt[epSchluessel(ref)];
  speichereZustand();
}

function verlaufEintragen(ref) {
  zustand.verlauf = zustand.verlauf.filter(v => epSchluessel(v.ref) !== epSchluessel(ref));
  zustand.verlauf.unshift({ zeitpunkt: new Date().toISOString(), ref: ref });
  zustand.verlauf = zustand.verlauf.slice(0, 50);
  speichereZustand();
}

function inListe(liste, ref) {
  return zustand[liste].some(r => epSchluessel(r) === epSchluessel(ref));
}

function listeHinzufuegen(liste, ref) {
  if (inListe(liste, ref)) return false;
  zustand[liste].push(ref);
  speichereZustand();
  return true;
}

function listeEntfernen(liste, ref) {
  zustand[liste] = zustand[liste].filter(r => epSchluessel(r) !== epSchluessel(ref));
  speichereZustand();
}

function weiterhoerenListe() {
  return Object.values(zustand.fortschritt)
    .filter(f => !f.fertig && f.position > 5 && f.ref)
    .sort((a, b) => (b.zuletzt || '').localeCompare(a.zuletzt || ''));
}

/* ---------------- Von vorn beginnen (Folge 1) ---------------- */

/* Folgen in chronologischer Reihenfolge (älteste zuerst).
   Bei gleichem oder fehlendem Datum gilt die umgekehrte Feed-Reihenfolge
   (Feeds listen neueste Folgen zuerst). */
function folgenChronologisch(folgen) {
  return (folgen || []).map((f, i) => ({ f: f, i: i }))
    .sort((a, b) => {
      const d = (a.f.datum || '').localeCompare(b.f.datum || '');
      return d !== 0 ? d : (b.i - a.i);
    })
    .map(x => x.f);
}

/* true nur, wenn die Folgenliste NACHWEISLICH mit der echten ersten Folge
   beginnt: Die kleinste vergebene Folgennummer (ab 1; 0 = Trailer) ist 1 –
   oder die Liste ist nachweislich vollständig (kompletter Apple-Katalog).
   Sonst ehrlich: nur die älteste verfügbare Folge. */
function beginntMitErsterFolge(podcast) {
  if (!podcast || !podcast.folgen || !podcast.folgen.length) return false;
  const nummern = podcast.folgen.map(f => f.nr).filter(n => typeof n === 'number' && n >= 1);
  if (nummern.length) return Math.min.apply(null, nummern) === 1;
  return !!podcast.folgenVollstaendig;
}

/* Startfolge + chronologische Warteschlange für den „Von vorn“-Knopf. */
function vonVornPlan(podcast) {
  if (!podcast || !podcast.folgen || !podcast.folgen.length) return null;
  const chrono = folgenChronologisch(podcast.folgen);
  return {
    startFolge: chrono[0],
    warteschlange: chrono.slice(1),
    echteErsteFolge: beginntMitErsterFolge(podcast)
  };
}

/* Für den „Von vorn“-Knopf so viele Folgen laden, wie die Quelle hergibt.
   RSS-Feeds werden beim Öffnen bereits komplett eingelesen (die Anzeige
   blättert nur); allein der Apple-Notweg liefert eine begrenzte Zahl –
   dort mit dem höchsten Limit erneut abfragen. */
async function folgenFuerVonVornLaden(podcast) {
  if (podcast && podcast.weg === 'apple' && podcast.itunesId) {
    try {
      const folgen = await appleFolgen(podcast.itunesId, podcast, 200);
      if (folgen.length >= podcast.folgen.length) {
        podcast.folgen = folgen;
        podcast.folgenVollstaendig = !!folgen.vollstaendig;
      }
    } catch (e) { /* mit der vorhandenen Liste weiterarbeiten */ }
  }
  return podcast;
}

async function starteVonVorn() {
  if (!aktuellerPodcast) return;
  await folgenFuerVonVornLaden(aktuellerPodcast);
  const plan = vonVornPlan(aktuellerPodcast);
  if (!plan) { toast('Dieser Podcast hat keine Folgen.'); return; }
  /* Alte Warteschlange verwerfen, chronologisch neu füllen */
  zustand.warteschlange = plan.warteschlange.slice();
  speichereZustand();
  zeichneDetail(aktuellerPodcast);
  spieleFolge(plan.startFolge, 0);
  toast(plan.echteErsteFolge
    ? 'Los geht’s mit Folge 1! ' + plan.warteschlange.length + ' weitere Folge(n) sind in der Warteschlange.'
    : 'Los geht’s mit der ältesten verfügbaren Folge! ' + plan.warteschlange.length + ' weitere Folge(n) sind in der Warteschlange.');
}

/* ---------------- OPML-Export ---------------- */

function opmlErzeugen() {
  const zeilen = zustand.abos.map(a =>
    '    <outline text="' + escHtml(a.titel) + '" title="' + escHtml(a.titel) +
    '" type="rss" xmlUrl="' + escHtml(a.feedUrl) + '"/>').join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<opml version="1.0">\n  <head><title>Chantis Podcast – Abos</title></head>\n  <body>\n' + zeilen + '\n  </body>\n</opml>';
}

/* ---------------- Anzeige (Rendering) ---------------- */

const refAblage = new Map();   // epKey -> Folgen-Referenz (für Klicks)
const podAblage = new Map();   // feedUrl/itunesId -> Podcast-Metadaten
let aktuelleAnsicht = 'entdecken';
let vorherigeAnsicht = 'entdecken';
let aktuellerPodcast = null;   // Detailansicht
let detailFolgenAnzahl = 50;
let neueFolgen = [];

function merkeRef(ref) { refAblage.set(epSchluessel(ref), ref); return epSchluessel(ref); }
function merkePodcast(p) { const k = p.feedUrl || ('itunes:' + p.itunesId); podAblage.set(k, p); return k; }

function podcastKarteHtml(p, zusatz) {
  const key = merkePodcast(p);
  return '<button type="button" class="podcast-karte" data-aktion="podcast-oeffnen" data-key="' + escHtml(key) + '">' +
    (p.bild ? '<img src="' + escHtml(p.bild) + '" alt="" loading="lazy">' : '<img alt="">') +
    '<span class="pk-text"><span class="pk-titel">' + escHtml(p.titel) + '</span>' +
    '<span class="pk-autor">' + escHtml(p.autor || '') + '</span>' +
    (zusatz ? '<span class="pk-neu">' + escHtml(zusatz) + '</span>' : '') +
    '</span></button>';
}

function folgeHtml(ref, optionen) {
  optionen = optionen || {};
  const key = merkeRef(ref);
  const f = zustand.fortschritt[key];
  const laeuft = spieler.ref && epSchluessel(spieler.ref) === key;
  let status = '';
  if (f && f.dauer) {
    const prozent = Math.min(100, Math.round((f.position / f.dauer) * 100));
    if (f.fertig) status = '<div class="folge-status"><span class="fertig">✓ Gehört</span></div>';
    else if (f.position > 5) status = '<div class="folge-balken"><div style="width:' + prozent + '%"></div></div>' +
      '<div class="folge-status">Noch ' + escHtml(formatDauer(Math.max(0, f.dauer - f.position))) + ' übrig</div>';
  }
  const meta = [formatDatum(ref.datum), formatDauer(ref.dauerSek)].filter(Boolean).join(' · ');
  return '<article class="folge">' +
    '<div class="folge-oben">' +
      (ref.bild || ref.podcastBild ? '<img src="' + escHtml(ref.bild || ref.podcastBild) + '" alt="" loading="lazy">' : '') +
      '<div class="folge-text"><div class="folge-titel">' + escHtml(ref.titel) + '</div>' +
      (optionen.mitPodcast ? '<div class="folge-meta">' + escHtml(ref.podcastTitel || '') + '</div>' : '') +
      (meta ? '<div class="folge-meta">' + escHtml(meta) + '</div>' : '') +
      (ref.beschreibung ? '<div class="folge-beschreibung">' + escHtml(kuerzen(ref.beschreibung, 220)) + '</div>' : '') +
      '</div></div>' +
    status +
    '<div class="folge-knoepfe">' +
      '<button type="button" class="knopf spiele" data-aktion="spiele" data-key="' + escHtml(key) + '">' + (laeuft && !audio.paused ? '⏸ Pause' : '▶ Abspielen') + '</button>' +
      (optionen.warteschlange === false ? '' : '<button type="button" class="knopf" data-aktion="warteschlange" data-key="' + escHtml(key) + '">＋ Warteschlange</button>') +
      (optionen.spaeter === false ? '' : '<button type="button" class="knopf" data-aktion="spaeter" data-key="' + escHtml(key) + '">🕐 Später</button>') +
      '<button type="button" class="knopf" data-aktion="herunterladen" data-key="' + escHtml(key) + '">⬇ Download</button>' +
      (optionen.entfernen ? '<button type="button" class="knopf" data-aktion="' + escHtml(optionen.entfernen) + '" data-key="' + escHtml(key) + '">✕ Entfernen</button>' : '') +
    '</div></article>';
}

function zeigeAnsicht(name) {
  if (name !== 'detail' && name !== 'kategorie') vorherigeAnsicht = aktuelleAnsicht === 'detail' || aktuelleAnsicht === 'kategorie' ? vorherigeAnsicht : aktuelleAnsicht;
  aktuelleAnsicht = name;
  for (const id of ['entdecken', 'kategorie', 'abos', 'weiter', 'mehr', 'detail']) {
    $('ansicht-' + id).classList.toggle('versteckt', id !== name);
  }
  document.querySelectorAll('.navi-knopf').forEach(k => {
    k.classList.toggle('aktiv', k.getAttribute('data-ansicht') === name);
  });
  window.scrollTo(0, 0);
  if (name === 'abos') zeichneAbos();
  if (name === 'weiter') zeichneWeiter();
  if (name === 'mehr') zeichneMehr();
}

function zeichneEntdeckenListen(charts, kuratiert) {
  $('chartsListe').innerHTML = charts.length
    ? charts.map(p => podcastKarteHtml(p)).join('')
    : '<p class="leer">Die Charts konnten gerade nicht geladen werden. Prüfe deine Internetverbindung und lade die Seite neu.</p>';
  $('kuratiertListe').innerHTML = kuratiert.length
    ? kuratiert.map(p => podcastKarteHtml(p)).join('')
    : '<p class="leer">Die Auswahl konnte gerade nicht geladen werden.</p>';
}

function zeichneKategorien() {
  $('kategorien').innerHTML = KATEGORIEN.map((k, i) =>
    '<button type="button" class="chip" data-aktion="kategorie" data-index="' + i + '">' + escHtml(k.name) + '</button>').join('');
}

async function oeffneKategorie(index) {
  const kat = KATEGORIEN[index];
  if (!kat) return;
  zeigeAnsicht('kategorie');
  $('kategorieTitel').textContent = kat.name;
  $('kategorieListe').innerHTML = '<p class="ladehinweis">Wird geladen …</p>';
  try {
    const liste = kat.genreId ? await chartsPodcasts(kat.genreId, 30) : await suchePodcasts(kat.suche);
    $('kategorieListe').innerHTML = liste.length
      ? liste.map(p => podcastKarteHtml(p)).join('')
      : '<p class="leer">Hier wurde gerade nichts gefunden.</p>';
  } catch (e) {
    $('kategorieListe').innerHTML = '<p class="leer">Die Kategorie konnte nicht geladen werden. Bist du online?</p>';
  }
}

async function oeffnePodcast(podKey) {
  let meta = podAblage.get(podKey);
  if (!meta) { toast('Podcast nicht gefunden.'); return; }
  zeigeAnsicht('detail');
  aktuellerPodcast = null;
  detailFolgenAnzahl = 50;
  $('detailInhalt').innerHTML = '<p class="ladehinweis">Podcast wird geladen …</p>';
  try {
    if (!meta.feedUrl && meta.itunesId) meta = await appleLookupPodcast(meta.itunesId);
    if (!meta.feedUrl) throw new Error('Keine Feed-Adresse');
    podAblage.set(meta.feedUrl, meta);
    const podcast = await ladePodcast(meta);
    aktuellerPodcast = podcast;
    zeichneDetail(podcast);
  } catch (e) {
    $('detailInhalt').innerHTML = '<p class="leer">Dieser Podcast konnte leider nicht geladen werden.<br>' +
      'Der Anbieter blockiert den direkten Zugriff und der Umweg hat nicht geklappt.<br>Bitte versuche es später noch einmal.</p>';
  }
}

function zeichneDetail(podcast) {
  const abonniert = istAbonniert(podcast.feedUrl);
  const wegText = {
    direkt: 'Folgen direkt vom Anbieter geladen.',
    proxy: 'Hinweis: Der Anbieter blockiert den direkten Zugriff – die Folgen wurden über einen öffentlichen Umweg (Proxy) geladen.',
    apple: 'Hinweis: Der Feed war nicht erreichbar – die Folgen kommen als Notlösung aus dem Apple-Verzeichnis (nur die neuesten Folgen, ohne lange Beschreibung).'
  }[podcast.weg] || '';
  const folgen = podcast.folgen.slice(0, detailFolgenAnzahl);
  $('detailInhalt').innerHTML =
    '<div class="detail-kopf">' +
      (podcast.bild ? '<img src="' + escHtml(podcast.bild) + '" alt="">' : '') +
      '<div><div class="detail-titel">' + escHtml(podcast.titel) + '</div>' +
      '<div class="detail-autor">' + escHtml(podcast.autor || '') + '</div></div>' +
    '</div>' +
    (podcast.beschreibung ? '<p class="detail-beschreibung">' + escHtml(kuerzen(podcast.beschreibung, 700)) + '</p>' : '') +
    '<button type="button" class="knopf ' + (abonniert ? '' : 'primaer') + '" data-aktion="abo-umschalten">' +
      (abonniert ? '✓ Abonniert – tippen zum Entfernen' : '＋ Abonnieren') + '</button>' +
    (podcast.folgen.length
      ? '<button type="button" class="knopf primaer von-vorn-knopf" data-aktion="von-vorn">▶ ' +
        (beginntMitErsterFolge(podcast) ? 'Mit Folge 1 beginnen' : 'Mit ältester Folge beginnen') + '</button>'
      : '') +
    (wegText ? '<p class="quelle-hinweis">' + escHtml(wegText) + '</p>' : '') +
    '<h3 class="abstand-oben">Folgen (' + podcast.folgen.length + ')</h3>' +
    '<div class="folgen-liste">' + folgen.map(f => folgeHtml(f)).join('') + '</div>' +
    (podcast.folgen.length > detailFolgenAnzahl
      ? '<button type="button" class="knopf abstand-oben" data-aktion="mehr-folgen">Weitere Folgen anzeigen</button>' : '');
}

function zeichneAbos() {
  const block = $('neueFolgenBlock');
  if (neueFolgen.length) {
    block.classList.remove('versteckt');
    $('neueFolgenListe').innerHTML = neueFolgen.slice(0, 20).map(f => folgeHtml(f, { mitPodcast: true })).join('');
  } else {
    block.classList.add('versteckt');
  }
  $('aboLeer').classList.toggle('versteckt', zustand.abos.length > 0);
  $('aboListe').innerHTML = zustand.abos.map(a => podcastKarteHtml(a)).join('');
}

function zeichneWeiter() {
  const liste = weiterhoerenListe();
  $('weiterLeer').classList.toggle('versteckt', liste.length > 0);
  $('weiterListe').innerHTML = liste.map(f => folgeHtml(f.ref, { mitPodcast: true })).join('');
}

function zeichneMehr() {
  $('warteschlangeLeer').classList.toggle('versteckt', zustand.warteschlange.length > 0);
  $('warteschlangeListe').innerHTML = zustand.warteschlange.map(r => folgeHtml(r, { mitPodcast: true, entfernen: 'aus-warteschlange' })).join('');
  $('spaeterLeer').classList.toggle('versteckt', zustand.spaeter.length > 0);
  $('spaeterListe').innerHTML = zustand.spaeter.map(r => folgeHtml(r, { mitPodcast: true, entfernen: 'aus-spaeter' })).join('');
  $('verlaufLeer').classList.toggle('versteckt', zustand.verlauf.length > 0);
  $('verlaufListe').innerHTML = zustand.verlauf.map(v => folgeHtml(v.ref, { mitPodcast: true })).join('');
  document.querySelectorAll('#themaWahl .chip').forEach(c => {
    c.classList.toggle('aktiv', c.getAttribute('data-thema-wert') === zustand.thema);
  });
}

/* ---------------- Player ---------------- */

const audio = typeof document !== 'undefined' ? document.getElementById('audio') : null;
const spieler = {
  ref: null,
  sleepTimerId: null,
  sleepEnde: null,        // Zeitpunkt (ms) oder 'folge'
  sleepIntervallId: null
};

function spieleFolge(ref, positionSek) {
  if (!ref || !ref.audioUrl) { toast('Diese Folge hat keine abspielbare Datei.'); return; }
  const gleicherTitel = spieler.ref && epSchluessel(spieler.ref) === epSchluessel(ref);
  spieler.ref = ref;
  if (!gleicherTitel) {
    audio.src = ref.audioUrl;
    audio.playbackRate = zustand.tempo || 1;
  }
  const ziel = (typeof positionSek === 'number') ? positionSek
    : (zustand.fortschritt[epSchluessel(ref)] && !zustand.fortschritt[epSchluessel(ref)].fertig
        ? zustand.fortschritt[epSchluessel(ref)].position : 0);
  const starten = () => {
    if (ziel > 0) { try { audio.currentTime = ziel; } catch (e) {} }
    const p = audio.play();
    if (p && p.catch) p.catch(() => toast('Die Folge konnte nicht abgespielt werden.'));
  };
  if (!gleicherTitel && audio.readyState < 1) audio.addEventListener('loadedmetadata', starten, { once: true });
  else starten();
  verlaufEintragen(ref);
  zustand.spieler = { ref: ref, position: ziel || 0 };
  speichereZustand();
  aktualisierePlayerAnzeige();
}

function umschaltenAbspielen() {
  if (!spieler.ref) return;
  if (audio.paused) {
    const p = audio.play();
    if (p && p.catch) p.catch(() => {});
  } else {
    audio.pause();
  }
  aktualisierePlayerAnzeige();
}

function springe(sekunden) {
  if (!audio || !spieler.ref) return;
  const ziel = Math.min(Math.max(0, (audio.currentTime || 0) + sekunden), audio.duration || Infinity);
  try { audio.currentTime = ziel; } catch (e) {}
}

function setzeTempo(tempo) {
  zustand.tempo = tempo;
  if (audio) audio.playbackRate = tempo;
  speichereZustand();
  $('tempoKnopf').textContent = 'Tempo: ' + String(tempo).replace('.', ',') + '×';
}

function sleepTimerSetzen(wert) {
  if (spieler.sleepTimerId) { clearTimeout(spieler.sleepTimerId); spieler.sleepTimerId = null; }
  if (spieler.sleepIntervallId) { clearInterval(spieler.sleepIntervallId); spieler.sleepIntervallId = null; }
  spieler.sleepEnde = null;
  if (wert === 'folge') {
    spieler.sleepEnde = 'folge';
    $('sleepAnzeige').textContent = 'Sleep-Timer: Wiedergabe endet mit dieser Folge.';
  } else if (wert > 0) {
    spieler.sleepEnde = Date.now() + wert * 60 * 1000;
    spieler.sleepTimerId = setTimeout(() => {
      audio.pause();
      toast('Sleep-Timer: Wiedergabe gestoppt. Gute Nacht! 🌙');
      sleepTimerSetzen(0);
    }, wert * 60 * 1000);
    const anzeigeAktualisieren = () => {
      if (!spieler.sleepEnde || spieler.sleepEnde === 'folge') return;
      const rest = Math.max(0, Math.round((spieler.sleepEnde - Date.now()) / 1000));
      $('sleepAnzeige').textContent = 'Sleep-Timer: noch ' + formatDauer(rest) + ' übrig.';
    };
    anzeigeAktualisieren();
    spieler.sleepIntervallId = setInterval(anzeigeAktualisieren, 10000);
  } else {
    $('sleepAnzeige').textContent = '';
  }
  $('sleepKnopf').textContent = '😴 Sleep-Timer: ' + (wert === 'folge' ? 'Folgenende' : (wert > 0 ? wert + ' Min.' : 'Aus'));
}

function aktualisierePlayerAnzeige() {
  const ref = spieler.ref;
  $('miniPlayer').classList.toggle('versteckt', !ref);
  $('spieler').classList.toggle('versteckt', !ref || !$('spieler').dataset.offen);
  if (!ref) return;
  $('miniBild').src = ref.bild || ref.podcastBild || '';
  $('miniFolge').textContent = ref.titel;
  $('miniPodcast').textContent = ref.podcastTitel || '';
  $('spielerBild').src = ref.bild || ref.podcastBild || '';
  $('spielerFolge').textContent = ref.titel;
  $('spielerPodcast').textContent = ref.podcastTitel || '';
  const symbol = audio.paused ? '▶' : '⏸';
  $('miniPlay').textContent = symbol;
  $('grossPlay').textContent = symbol;
  $('tempoKnopf').textContent = 'Tempo: ' + String(zustand.tempo || 1).replace('.', ',') + '×';
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: ref.titel,
        artist: ref.podcastTitel || '',
        album: 'Chantis Podcast',
        artwork: (ref.bild || ref.podcastBild) ? [{ src: ref.bild || ref.podcastBild, sizes: '512x512' }] : []
      });
    } catch (e) { /* Media Session ist ein Bonus, kein Muss */ }
  }
}

function spielerOeffnen() { $('spieler').dataset.offen = '1'; $('spieler').classList.remove('versteckt'); }
function spielerSchliessen() { delete $('spieler').dataset.offen; $('spieler').classList.add('versteckt'); }

let letzteSpeicherung = 0;
function playerEreignisse() {
  audio.addEventListener('timeupdate', () => {
    if (!spieler.ref) return;
    const dauer = audio.duration || spieler.ref.dauerSek || 0;
    $('suchlauf').max = dauer || 100;
    $('suchlauf').value = audio.currentTime || 0;
    $('zeitAktuell').textContent = formatDauer(audio.currentTime || 0);
    $('zeitGesamt').textContent = formatDauer(dauer);
    const jetzt = Date.now();
    if (jetzt - letzteSpeicherung >= 5000) {
      letzteSpeicherung = jetzt;
      fortschrittSpeichern(spieler.ref, audio.currentTime || 0, dauer);
      zustand.spieler = { ref: spieler.ref, position: Math.floor(audio.currentTime || 0) };
      speichereZustand();
    }
  });
  audio.addEventListener('pause', () => {
    if (spieler.ref) fortschrittSpeichern(spieler.ref, audio.currentTime || 0, audio.duration || spieler.ref.dauerSek || 0);
    aktualisierePlayerAnzeige();
  });
  audio.addEventListener('play', aktualisierePlayerAnzeige);
  audio.addEventListener('ended', () => {
    if (spieler.ref) fortschrittSpeichern(spieler.ref, audio.duration || spieler.ref.dauerSek || 1, audio.duration || spieler.ref.dauerSek || 1);
    if (spieler.sleepEnde === 'folge') { sleepTimerSetzen(0); aktualisierePlayerAnzeige(); return; }
    if (zustand.warteschlange.length) {
      const naechste = zustand.warteschlange.shift();
      speichereZustand();
      toast('Weiter geht’s mit: ' + naechste.titel);
      spieleFolge(naechste, 0);
    }
    aktualisierePlayerAnzeige();
  });
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => umschaltenAbspielen());
      navigator.mediaSession.setActionHandler('pause', () => umschaltenAbspielen());
      navigator.mediaSession.setActionHandler('seekbackward', () => springe(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => springe(30));
    } catch (e) { /* ignorieren */ }
  }
}

/* ---------------- Download (ehrlich mit Fallback) ---------------- */

async function folgeHerunterladen(ref) {
  toast('Download wird versucht …');
  try {
    const antwort = await fetchImpl(ref.audioUrl);
    if (!antwort || !antwort.ok) throw new Error('HTTP');
    const blob = await antwort.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (ref.titel || 'folge').replace(/[\\/:*?"<>|]/g, '').slice(0, 80) + '.mp3';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Folge wird heruntergeladen.');
  } catch (e) {
    window.open(ref.audioUrl, '_blank');
    toast('Direkter Download vom Anbieter blockiert – die Folge wurde im Browser geöffnet. Dort kannst du sie über das Menü speichern.');
  }
}

/* ---------------- Ereignisse ---------------- */

function klickEreignisse() {
  document.addEventListener('click', async (ev) => {
    const ziel = ev.target.closest('[data-aktion]');
    const navi = ev.target.closest('.navi-knopf');
    if (navi) { zeigeAnsicht(navi.getAttribute('data-ansicht')); return; }
    if (ev.target.closest('[data-zurueck]')) { zeigeAnsicht(vorherigeAnsicht); return; }
    if (!ziel) return;
    const aktion = ziel.getAttribute('data-aktion');
    const key = ziel.getAttribute('data-key');
    const ref = key ? refAblage.get(key) : null;

    if (aktion === 'podcast-oeffnen') { oeffnePodcast(key); }
    else if (aktion === 'kategorie') { oeffneKategorie(parseInt(ziel.getAttribute('data-index'), 10)); }
    else if (aktion === 'spiele' && ref) {
      if (spieler.ref && epSchluessel(spieler.ref) === key) umschaltenAbspielen();
      else spieleFolge(ref);
      if (aktuelleAnsicht === 'weiter') zeichneWeiter();
    }
    else if (aktion === 'warteschlange' && ref) {
      if (spieler.ref && epSchluessel(spieler.ref) === key) { toast('Diese Folge läuft bereits.'); return; }
      toast(listeHinzufuegen('warteschlange', ref) ? 'Zur Warteschlange hinzugefügt.' : 'Ist schon in der Warteschlange.');
    }
    else if (aktion === 'spaeter' && ref) {
      toast(listeHinzufuegen('spaeter', ref) ? 'Für später vorgemerkt.' : 'Ist schon vorgemerkt.');
    }
    else if (aktion === 'herunterladen' && ref) { folgeHerunterladen(ref); }
    else if (aktion === 'aus-warteschlange' && ref) { listeEntfernen('warteschlange', ref); zeichneMehr(); }
    else if (aktion === 'aus-spaeter' && ref) { listeEntfernen('spaeter', ref); zeichneMehr(); }
    else if (aktion === 'von-vorn' && aktuellerPodcast) { starteVonVorn(); }
    else if (aktion === 'abo-umschalten' && aktuellerPodcast) {
      if (istAbonniert(aktuellerPodcast.feedUrl)) {
        aboEntfernen(aktuellerPodcast.feedUrl);
        toast('Abo entfernt.');
      } else {
        abonnieren(aktuellerPodcast);
        toast('„' + aktuellerPodcast.titel + '“ abonniert.');
      }
      zeichneDetail(aktuellerPodcast);
    }
    else if (aktion === 'mehr-folgen' && aktuellerPodcast) {
      detailFolgenAnzahl += 50;
      zeichneDetail(aktuellerPodcast);
    }
  });

  $('suchFormular').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const begriff = $('suchEingabe').value.trim();
    if (!begriff) return;
    $('suchErgebnisse').classList.remove('versteckt');
    $('suchListe').innerHTML = '<p class="ladehinweis">Suche läuft …</p>';
    try {
      const treffer = await suchePodcasts(begriff);
      $('suchListe').innerHTML = treffer.length
        ? treffer.map(p => podcastKarteHtml(p)).join('')
        : '<p class="leer">Nichts gefunden. Versuche es mit einem anderen Begriff.</p>';
    } catch (e) {
      $('suchListe').innerHTML = '<p class="leer">Die Suche ist fehlgeschlagen. Bist du online?</p>';
    }
  });
  $('sucheSchliessen').addEventListener('click', () => $('suchErgebnisse').classList.add('versteckt'));

  $('abosAktualisieren').addEventListener('click', async () => {
    toast('Abos werden aktualisiert …');
    neueFolgen = await abosAktualisieren();
    zeichneAbos();
    toast(neueFolgen.length ? neueFolgen.length + ' neue Folge(n) gefunden.' : 'Keine neuen Folgen.');
  });
  $('verlaufLeeren').addEventListener('click', () => {
    zustand.verlauf = [];
    speichereZustand();
    zeichneMehr();
    toast('Verlauf geleert.');
  });
  $('opmlExport').addEventListener('click', () => {
    if (!zustand.abos.length) { toast('Du hast noch keine Abos.'); return; }
    const blob = new Blob([opmlErzeugen()], { type: 'text/x-opml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'chantis-podcast-abos.opml';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  });
  $('datenLoeschen').addEventListener('click', () => {
    if (confirm('Wirklich alle Daten löschen? Abos, Fortschritt, Warteschlange und Verlauf gehen verloren.')) {
      localStorage.removeItem(LS_SCHLUESSEL);
      zustand = leererZustand();
      location.reload();
    }
  });
  $('themaWahl').addEventListener('click', (ev) => {
    const knopf = ev.target.closest('[data-thema-wert]');
    if (!knopf) return;
    zustand.thema = knopf.getAttribute('data-thema-wert');
    speichereZustand();
    themaAnwenden();
    zeichneMehr();
  });
  $('themaKnopf').addEventListener('click', () => {
    const aktuell = document.documentElement.getAttribute('data-theme');
    zustand.thema = aktuell === 'dunkel' ? 'hell' : 'dunkel';
    speichereZustand();
    themaAnwenden();
  });

  /* Player-Knöpfe */
  $('miniPlay').addEventListener('click', umschaltenAbspielen);
  $('grossPlay').addEventListener('click', umschaltenAbspielen);
  $('miniTitel').addEventListener('click', spielerOeffnen);
  $('spielerZu').addEventListener('click', spielerSchliessen);
  $('zurueck15').addEventListener('click', () => springe(-15));
  $('vor30').addEventListener('click', () => springe(30));
  $('suchlauf').addEventListener('input', (ev) => {
    if (audio) { try { audio.currentTime = parseFloat(ev.target.value); } catch (e) {} }
  });
  $('tempoKnopf').addEventListener('click', () => {
    const idx = TEMPI.indexOf(zustand.tempo || 1);
    setzeTempo(TEMPI[(idx + 1) % TEMPI.length]);
  });
  $('sleepKnopf').addEventListener('click', () => $('sleepOptionen').classList.toggle('versteckt'));
  $('sleepOptionen').addEventListener('click', (ev) => {
    const knopf = ev.target.closest('[data-sleep]');
    if (!knopf) return;
    const wert = knopf.getAttribute('data-sleep');
    sleepTimerSetzen(wert === 'folge' ? 'folge' : parseInt(wert, 10));
    $('sleepOptionen').classList.add('versteckt');
  });
  $('spielerWarteschlange').addEventListener('click', () => {
    toast('Die laufende Folge spielt bereits – Warteschlange ist für andere Folgen da.');
  });
}

/* ---------------- Thema ---------------- */

function themaAnwenden() {
  let thema = zustand.thema;
  if (thema === 'system') {
    thema = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'hell' : 'dunkel';
  }
  document.documentElement.setAttribute('data-theme', thema);
  $('themaKnopf').textContent = thema === 'dunkel' ? '☀️' : '🌙';
}

/* ---------------- Start ---------------- */

async function init() {
  ladeZustand();
  themaAnwenden();
  zeichneKategorien();
  klickEreignisse();
  playerEreignisse();

  /* Letzte Wiedergabe wieder anbieten (pausiert, an alter Position) */
  if (zustand.spieler && zustand.spieler.ref) {
    spieler.ref = zustand.spieler.ref;
    audio.src = spieler.ref.audioUrl;
    audio.playbackRate = zustand.tempo || 1;
    aktualisierePlayerAnzeige();
  }

  /* Entdecken: Charts + kuratierte Auswahl laden */
  try {
    const charts = await chartsPodcasts(null, 25);
    zeichneEntdeckenListen(charts, []);
    const aufgeloest = [];
    for (const k of KURATIERT) {
      try { aufgeloest.push(await appleLookupPodcast(k.itunesId)); } catch (e) { /* einzelner Ausfall ok */ }
    }
    zeichneEntdeckenListen(charts, aufgeloest);
  } catch (e) {
    $('chartsListe').innerHTML = '<p class="leer">Die Startinhalte konnten nicht geladen werden. Bist du online? Dann lade die Seite neu.</p>';
    $('kuratiertListe').innerHTML = '';
  }

  /* Abos im Hintergrund auf neue Folgen prüfen */
  if (zustand.abos.length) {
    abosAktualisieren().then(neu => { neueFolgen = neu; if (aktuelleAnsicht === 'abos') zeichneAbos(); }).catch(() => {});
  }

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

if (typeof document !== 'undefined' && !window.__CP_KEIN_AUTOINIT) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}

/* Test-Schnittstelle */
if (typeof window !== 'undefined') {
  window.PodcastApp = {
    ladeZustand, speichereZustand, leererZustand,
    parseFeed, dauerParsen, formatDauer, formatDatum, textSaeubern, epSchluessel,
    suchePodcasts, chartsPodcasts, appleLookupPodcast, appleFolgen, ladePodcast, ladeFeedRoh,
    abonnieren, aboEntfernen, istAbonniert, abosAktualisieren,
    fortschrittSpeichern, fortschrittLoeschen, verlaufEintragen,
    listeHinzufuegen, listeEntfernen, weiterhoerenListe, opmlErzeugen,
    folgenChronologisch, beginntMitErsterFolge, vonVornPlan, folgenFuerVonVornLaden, starteVonVorn,
    zeichneDetail,
    spieleFolge, umschaltenAbspielen, springe, setzeTempo, sleepTimerSetzen,
    init, zeichneAbos, zeichneWeiter, zeichneMehr, zeigeAnsicht, playerEreignisse,
    setzeFetch, KATEGORIEN, KURATIERT,
    get zustand() { return zustand; },
    get spieler() { return spieler; },
    audio: audio
  };
}
