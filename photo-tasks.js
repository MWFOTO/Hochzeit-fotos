'use strict';
/**
 * FinalSnap Fotoaufgaben (Paket 2, Claude, 15.12.2026)
 * Pool an Aufgaben je Anlass. Die IDs sind dauerhaft: nie ändern oder neu vergeben,
 * denn gespeicherte Auswahlen der Veranstalter verweisen darauf.
 * for: Liste der Anlässe oder 'all' (passt zu jeder Feier).
 */
const ALL = 'all';
const PARTYLIKE = ['party', 'summer', 'graduation'];

const TASKS = [
  // Passt zu jeder Feier
  { id: 'a01', for: ALL, title: 'Ein Prost auf den Tag', text: 'Halte einen gemeinsamen Toast fest – Gläser hoch!' },
  { id: 'a02', for: ALL, title: 'Ein Blick fürs Detail', text: 'Fotografiere eine Deko, Blume oder Tischkarte, die dir gefällt.' },
  { id: 'a03', for: ALL, title: 'Neue Bekanntschaft', text: 'Mach ein Selfie mit jemandem, den du heute erst kennengelernt hast.' },
  { id: 'a04', for: ALL, title: 'Tanzfläche in Bewegung', text: 'Fang einen Tanzmoment ein – gern mit etwas Bewegungsunschärfe.' },
  { id: 'a05', for: ALL, title: 'Alle lachen', text: 'Erwische einen Moment, in dem wirklich alle lachen.' },
  { id: 'a06', for: ALL, title: 'Mal ganz anders', text: 'Macht ein Gruppenfoto aus einem ungewöhnlichen (und sicheren) Blickwinkel.' },
  { id: 'a07', for: ALL, title: 'Hinter den Kulissen', text: 'Küche, Technik, fleißige Helfer: Zeig, wer die Feier möglich macht – mit Zustimmung.' },
  { id: 'a08', for: ALL, title: 'Deine Lieblingsfarbe', text: 'Entdecke etwas in deiner Lieblingsfarbe und fotografiere es.' },
  { id: 'a09', for: ALL, title: 'Herz aus Händen', text: 'Formt mit ein paar Freiwilligen ein Herz aus euren Händen.' },
  { id: 'a10', for: ALL, title: 'Jung und Alt', text: 'Bring den jüngsten und den ältesten Gast zusammen auf ein Foto.' },
  { id: 'a11', for: ALL, title: 'Schuhparade', text: 'Fotografiert die Schuhe aller Leute an eurem Tisch nebeneinander.' },
  { id: 'a12', for: ALL, title: 'Die ganze Tischrunde', text: 'Alle an deinem Tisch, alle im Bild – niemand drückt sich!' },
  { id: 'a13', for: ALL, title: 'Grimassen-Wettbewerb', text: 'Wer zieht die beste Grimasse? Haltet den Sieger fest.' },
  { id: 'a14', for: ALL, title: 'Fotograf fotografiert', text: 'Fotografiere jemanden, der gerade selbst ein Foto macht.' },
  { id: 'a15', for: ALL, title: 'Spieglein, Spieglein', text: 'Ein kreatives Foto mit einem Spiegel, Fenster oder einer Spiegelung.' },
  { id: 'a16', for: ALL, title: 'Das Buffet in Bestform', text: 'Fotografiere das schönste Essen – bevor es weg ist.' },
  { id: 'a17', for: ALL, title: 'Das schönste Licht', text: 'Halte das schönste Licht des Tages fest: Abendsonne, Kerzen oder Lichterketten.' },
  { id: 'a18', for: ALL, title: 'Farblich abgestimmt', text: 'Finde zwei Gäste, deren Outfits perfekt zusammenpassen.' },
  { id: 'a19', for: ALL, title: 'Luftsprung', text: 'Ein Sprungfoto mit mindestens drei Leuten – alle gleichzeitig in der Luft!' },
  { id: 'a20', for: ALL, title: 'Ganz nah dran', text: 'Ein Detailfoto von Händen, Gläsern oder Schmuck.' },
  { id: 'a21', for: ALL, title: 'Drei Generationen', text: 'Bring drei Generationen einer Familie auf ein Bild.' },
  { id: 'a22', for: ALL, title: 'Aus Kinderaugen', text: 'Fotografiere die Feier aus der Höhe eines Kindes.' },
  { id: 'a23', for: ALL, title: 'Die besten Moves', text: 'Wer hat heute die besten Tanzschritte? Beweisfoto bitte!' },
  { id: 'a24', for: ALL, title: 'Stimmung ohne Worte', text: 'Ein Foto, das ohne Erklärung zeigt, wie die Stimmung gerade ist.' },
  { id: 'a25', for: ALL, title: 'Damals und heute', text: 'Stellt mit Einverständnis aller ein altes Foto oder eine alte Pose nach.' },
  { id: 'a26', for: ALL, title: 'Ein Porträt in Schwarz-Weiß', text: 'Mach ein Porträt, das auch in Schwarz-Weiß wunderbar wirken würde.' },
  { id: 'a27', for: ALL, title: 'Strahlende Gastgeber', text: 'Halte fest, wie die Gastgeber gerade strahlen.' },
  { id: 'a28', for: ALL, title: 'Die Letzten auf der Tanzfläche', text: 'Wer tanzt am längsten? Mach später das Beweisfoto.' },
  { id: 'a29', for: ALL, title: 'Prost über den Tisch hinaus', text: 'Stoß mit jemandem von einem anderen Tisch an und haltet es fest.' },
  { id: 'a30', for: ALL, title: 'Dein persönlicher Höhepunkt', text: 'Fotografiere den Moment, der für dich heute besonders ist.' },

  // Hochzeit
  { id: 'w01', for: ['wedding'], title: 'Echtes Lachen', text: 'Erwische das Hochzeitspaar bei einem ungestellten Lachen.' },
  { id: 'w02', for: ['wedding'], title: 'Die Ringe', text: 'Setze die Ringe kreativ in Szene – mit Erlaubnis des Paares.' },
  { id: 'w03', for: ['wedding'], title: 'Der erste Tanz', text: 'Fotografiere den ersten Tanz aus deiner Perspektive.' },
  { id: 'w04', for: ['wedding'], title: 'Gerührt', text: 'Wer ist heute zu Tränen gerührt? Ein Foto mit Taktgefühl.' },
  { id: 'w05', for: ['wedding'], title: 'Die Hochzeitstorte', text: 'Fotografiere die Torte in ihrer ganzen Pracht, bevor sie angeschnitten wird.' },
  { id: 'w06', for: ['wedding'], title: 'Der Anschnitt', text: 'Halte den Moment des Tortenanschnitts fest.' },
  { id: 'w07', for: ['wedding'], title: 'Der Brautstrauß', text: 'Der Strauß in Großaufnahme – jede Blüte zählt.' },
  { id: 'w08', for: ['wedding'], title: 'Kuss des Tages', text: 'Ein Kuss des Hochzeitspaares aus deinem Blickwinkel.' },
  { id: 'w09', for: ['wedding'], title: 'Trauzeugen im Einsatz', text: 'Zeig die Trauzeugen bei der Arbeit.' },
  { id: 'w10', for: ['wedding'], title: 'Selfie mit dem Paar', text: 'Schnapp dir das Hochzeitspaar für ein gemeinsames Selfie.' },
  { id: 'w11', for: ['wedding'], title: 'Ein Eintrag fürs Gästebuch', text: 'Fotografiere jemanden, der gerade ins Gästebuch schreibt.' },
  { id: 'w12', for: ['wedding'], title: 'Dein Ehe-Tipp', text: 'Schreib deinen besten Ehe-Tipp auf einen Zettel und halte ihn in die Kamera.' },
  { id: 'w13', for: ['wedding'], title: 'Die kleinsten Gäste', text: 'Blumenkinder oder Ringträger in Aktion – mit Einverständnis der Eltern.' },
  { id: 'w14', for: ['wedding'], title: 'Die Hochzeitsschuhe', text: 'Fotografiere die Schuhe des Hochzeitspaares.' },
  { id: 'w15', for: ['wedding'], title: 'Das Paar tanzt', text: 'Das Hochzeitspaar auf der Tanzfläche – mitten im Getümmel.' },
  { id: 'w16', for: ['wedding'], title: 'Pose nachgestellt', text: 'Stellt mit Freiwilligen eine Pose des Hochzeitspaares nach.' },
  { id: 'w17', for: ['wedding', 'jubilee'], title: 'Liebe, die bleibt', text: 'Fotografiere ein Paar, das schon sehr lange zusammen ist.' },
  { id: 'w18', for: ['wedding'], title: 'Wo ist das Paar?', text: 'Fotografiere das Hochzeitspaar aus großer Entfernung, ganz klein im Bild.' },
  { id: 'w19', for: ['wedding'], title: 'Der Straußwurf', text: 'Halte den Moment fest, in dem der Brautstrauß durch die Luft fliegt.' },
  { id: 'w20', for: ['wedding'], title: 'Die Eltern', text: 'Ein Foto der Eltern des Hochzeitspaares – gern gemeinsam.' },
  { id: 'w21', for: ['wedding'], title: 'Das Hochzeitsauto', text: 'Fotografiere das geschmückte Hochzeitsauto.' },
  { id: 'w22', for: ['wedding'], title: 'Herz mit Paar', text: 'Formt ein Herz aus Händen – mit dem Hochzeitspaar im Hintergrund.' },
  { id: 'w23', for: ['wedding'], title: 'Endlich essen', text: 'Erwische das Hochzeitspaar freundlich beim Essen.' },
  { id: 'w24', for: ['wedding'], title: 'Funkelmoment', text: 'Wunderkerzen, Kerzen oder Lichterketten – fang das Funkeln ein.' },
  { id: 'w25', for: ['wedding', 'jubilee'], title: 'Die Rede', text: 'Fotografiere, wer gerade eine Rede hält – und wie die Gäste zuhören.' },

  // Geburtstag
  { id: 'b01', for: ['birthday'], title: 'Liegestütze!', text: 'Mach ein Foto, während das Geburtstagskind Liegestütze macht.' },
  { id: 'b02', for: ['birthday'], title: 'Kerzen auspusten', text: 'Halte den Moment fest, in dem die Kerzen ausgepustet werden.' },
  { id: 'b03', for: ['birthday'], title: 'Das Geschenke-Gesicht', text: 'Fotografiere die Reaktion beim Auspacken eines Geschenks.' },
  { id: 'b04', for: ['birthday'], title: 'Krone auf!', text: 'Das Geburtstagskind mit etwas auf dem Kopf: Hut, Krone oder Serviette.' },
  { id: 'b05', for: ['birthday'], title: 'Ein Ständchen', text: 'Fotografiere die Gäste beim „Happy Birthday“-Singen.' },
  { id: 'b06', for: ['birthday'], title: 'Ein altes Foto, neu', text: 'Stellt mit dem Geburtstagskind ein altes gemeinsames Foto nach.' },
  { id: 'b07', for: ['birthday'], title: 'Die Zahl des Tages', text: 'Stellt das neue Alter mit Händen, Gläsern oder Gästen dar.' },
  { id: 'b08', for: ['birthday'], title: 'Geburtstagstanz', text: 'Das Geburtstagskind auf der Tanzfläche.' },
  { id: 'b09', for: ['birthday'], title: 'Torten-Selfie', text: 'Ein Selfie mit dem Geburtstagskind und der Torte.' },
  { id: 'b10', for: ['birthday'], title: 'Die Geburtstagsrede', text: 'Wer hält eine Rede? Fotografiere Redner und Geburtstagskind.' },
  { id: 'b11', for: ['birthday'], title: 'Gleicher Jahrgang', text: 'Alle Gäste, die im selben Jahr geboren sind wie das Geburtstagskind, auf ein Foto.' },
  { id: 'b12', for: ['birthday'], title: 'Die längste Freundschaft', text: 'Wer kennt das Geburtstagskind am längsten? Ein Foto der beiden.' },
  { id: 'b13', for: ['birthday'], title: 'Glückwunschkarte', text: 'Halte deine Glückwunschkarte in die Kamera.' },
  { id: 'b14', for: ['birthday'], title: 'Konfetti!', text: 'Erwische den Moment, in dem Konfetti oder Luftschlangen fliegen.' },
  { id: 'b15', for: ['birthday'], title: 'Tränen gelacht', text: 'Bring das Geburtstagskind richtig zum Lachen und drück ab.' },
  { id: 'b16', for: ['birthday'], title: 'Die Imitation', text: 'Imitiere das Geburtstagskind – Foto Seite an Seite.' },
  { id: 'b17', for: ['birthday'], title: 'Luftballon-Foto', text: 'Ein kreatives Foto mit Luftballons.' },
  { id: 'b18', for: ['birthday'], title: 'Das Ständchen-Gesicht', text: 'Fotografiere das Gesicht des Geburtstagskindes, während alle singen.' },
  { id: 'b19', for: ['birthday'], title: 'Ein Wunsch fürs neue Jahr', text: 'Schreib einen Wunsch für das neue Lebensjahr auf und fotografiere ihn.' },
  { id: 'b20', for: ['birthday'], title: 'Gleiche Pose', text: 'Kopiert zu dritt die Lieblingspose des Geburtstagskindes.' },

  // Firmenfeier
  { id: 'f01', for: ['company'], title: 'Das ganze Team', text: 'Deine Abteilung komplett auf einem Foto.' },
  { id: 'f02', for: ['company'], title: 'Chefetage tanzt', text: 'Erwische die Chefin oder den Chef auf der Tanzfläche.' },
  { id: 'f03', for: ['company'], title: 'Über den Flur hinaus', text: 'Ein Selfie mit jemandem aus einer anderen Abteilung, den du kaum kennst.' },
  { id: 'f04', for: ['company'], title: 'Büro-Pose', text: 'Stellt eine typische Arbeitspose nach – nur in Feierlaune.' },
  { id: 'f05', for: ['company'], title: 'Prost aufs Team', text: 'Haltet einen gemeinsamen Toast eures Teams fest.' },
  { id: 'f06', for: ['company'], title: 'Die Ansprache', text: 'Fotografiere die Rede – und die Gesichter im Publikum.' },
  { id: 'f07', for: ['company'], title: 'Neu an Bord', text: 'Ein Foto mit der neuesten Kollegin oder dem neuesten Kollegen.' },
  { id: 'f08', for: ['company'], title: 'Am längsten dabei', text: 'Finde die Person, die am längsten im Unternehmen ist.' },
  { id: 'f09', for: ['company'], title: 'Logo-Jagd', text: 'Finde das Firmenlogo irgendwo auf der Feier und setze es in Szene.' },
  { id: 'f10', for: ['company'], title: 'Teamgeist', text: 'Stapelt die Hände von möglichst vielen Kolleginnen und Kollegen übereinander.' },
  { id: 'f11', for: ['company'], title: 'Feierabend-Gesicht', text: 'Wer hat das entspannteste Gesicht des Abends?' },
  { id: 'f12', for: ['company'], title: 'Danke sagen', text: 'Schreib „Danke“ für jemanden auf einen Zettel und fotografiert euch damit.' },

  // Party, Sommerfest, Abschlussfeier
  { id: 'p01', for: PARTYLIKE, title: 'Das beste Partygesicht', text: 'Wer feiert heute am ausgelassensten?' },
  { id: 'p02', for: PARTYLIKE, title: 'Am DJ-Pult', text: 'Fotografiere DJ oder Band in Aktion.' },
  { id: 'p03', for: PARTYLIKE, title: 'Polonaise!', text: 'Startet eine Polonaise und fotografiert die Schlange.' },
  { id: 'p04', for: PARTYLIKE, title: 'Lichtspuren', text: 'Fotografiere Lichter mit Bewegung – verwischt ist ausdrücklich erlaubt.' },
  { id: 'p05', for: PARTYLIKE, title: 'Drink des Abends', text: 'Fotografiere das schönste Getränk der Feier.' },
  { id: 'p06', for: PARTYLIKE, title: 'Die letzten Fünf', text: 'Wer ist um Mitternacht noch dabei? Gruppenfoto!' },
  { id: 's01', for: ['summer'], title: 'Sonnenbrillen-Gang', text: 'Ein Gruppenfoto, auf dem alle Sonnenbrille tragen.' },
  { id: 's02', for: ['summer'], title: 'Grillmeister', text: 'Fotografiere die Person am Grill bei der Arbeit.' },
  { id: 's03', for: ['summer'], title: 'Barfuß im Gras', text: 'Ein Foto von Füßen im Gras oder Sand.' },
  { id: 's04', for: ['summer'], title: 'Eiszeit', text: 'Erwische jemanden genüsslich beim Eisessen.' },
  { id: 's05', for: ['summer'], title: 'Sommerhimmel', text: 'Fotografiere den Himmel über der Feier.' },
  { id: 's06', for: ['summer'], title: 'Wasserspaß', text: 'Planschen, Spritzen, Wasserbomben – nur wenn alle mitmachen wollen.' },
  { id: 'g01', for: ['graduation'], title: 'Hut in die Luft', text: 'Fotografiere den Moment, in dem die Hüte (oder Mützen) fliegen.' },
  { id: 'g02', for: ['graduation'], title: 'Geschafft!', text: 'Der Absolvent oder die Absolventin mit dem Zeugnis.' },
  { id: 'g03', for: ['graduation'], title: 'Stolze Familie', text: 'Ein Foto mit den stolzen Eltern oder der Familie.' },
  { id: 'g04', for: ['graduation'], title: 'Und jetzt?', text: 'Schreib deinen Zukunftsplan auf einen Zettel und halte ihn in die Kamera.' },
  { id: 'g05', for: ['graduation'], title: 'Mit den Lehrenden', text: 'Ein Selfie mit einer Lehrerin, einem Lehrer oder Dozierenden.' },
  { id: 'g06', for: ['graduation'], title: 'Das neue Klassenfoto', text: 'Stellt ein Klassen- oder Kursfoto nach – diesmal in Feierlaune.' },

  // Jubiläum
  { id: 'j01', for: ['jubilee'], title: 'Wie alles begann', text: 'Stellt ein Foto von damals nach – mit den Jubilaren.' },
  { id: 'j02', for: ['jubilee'], title: 'Hand in Hand', text: 'Die Hände der Jubilare in Großaufnahme.' },
  { id: 'j03', for: ['jubilee'], title: 'Die Zahl der Jahre', text: 'Stellt die Zahl der Jahre mit Händen, Gläsern oder Gästen dar.' },
  { id: 'j04', for: ['jubilee'], title: 'Gratulanten-Schlange', text: 'Fotografiere die Schlange der Gratulantinnen und Gratulanten.' },
  { id: 'j05', for: ['jubilee'], title: 'Weggefährten', text: 'Alle, die von Anfang an dabei waren, auf einem Foto.' },
  { id: 'j06', for: ['jubilee'], title: 'Ein Tanz für die Jahre', text: 'Die Jubilare auf der Tanzfläche.' }
];

const OCCASIONS = ['wedding', 'birthday', 'party', 'summer', 'company', 'jubilee', 'graduation', 'other'];
const byId = new Map(TASKS.map(t => [t.id, t]));
const LIMITS = { selected: 40, custom: 15, title: 60, text: 160, defaultCount: 12, specificShare: 6 };

const fits = (task, occasion) => task.for === ALL || task.for.includes(occasion);
const publicTask = task => ({ id: task.id, title: task.title, text: task.text, specific: task.for !== ALL });
function poolFor(occasion) { return TASKS.filter(t => fits(t, occasion)).map(publicTask); }
// Ganzer Katalog für die Anlass-Auswahl auf der Veranstalterseite
function catalog() { return TASKS.map(t => ({ id: t.id, title: t.title, text: t.text, for: t.for === ALL ? [ALL] : t.for.slice() })); }

// Gleiche Feier → gleiche Standardauswahl (kein Zufall bei jedem Seitenaufruf)
function seeded(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}
function shuffle(list, rnd) { const out = list.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; }
function defaultSelection(occasion, seed) {
  const rnd = seeded(seed), pool = TASKS.filter(t => fits(t, occasion));
  const specific = shuffle(pool.filter(t => t.for !== ALL), rnd).slice(0, LIMITS.specificShare);
  const general = shuffle(pool.filter(t => t.for === ALL), rnd).slice(0, LIMITS.defaultCount - specific.length);
  return shuffle([...specific, ...general], rnd).map(t => t.id);
}

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Prüft eine vom Veranstalter gesendete Auswahl. Unbekannte IDs werden verworfen.
function sanitize(value) {
  const selected = [];
  for (const id of Array.isArray(value?.selected) ? value.selected : []) if (typeof id === 'string' && byId.has(id) && !selected.includes(id) && selected.length < LIMITS.selected) selected.push(id);
  const custom = [];
  for (const item of Array.isArray(value?.custom) ? value.custom : []) {
    if (custom.length >= LIMITS.custom || !item || typeof item !== 'object') continue;
    const title = clean(item.title, LIMITS.title), text = clean(item.text, LIMITS.text);
    if (title) custom.push({ title, text });
  }
  return { selected, custom };
}
// Liste, die Gäste sehen
function resolve(saved, occasion, seed) {
  const plan = saved && (saved.selected?.length || saved.custom?.length) ? saved : { selected: defaultSelection(occasion, seed), custom: [] };
  return [
    ...plan.selected.filter(id => byId.has(id)).map(id => { const t = byId.get(id); return { id: t.id, title: t.title, text: t.text }; }),
    ...(plan.custom || []).map((c, i) => ({ id: `c${i + 1}`, title: c.title, text: c.text || '' }))
  ];
}

module.exports = { TASKS, OCCASIONS, LIMITS, poolFor, catalog, defaultSelection, sanitize, resolve };
