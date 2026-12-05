/**
 * FinalSnap Textvorschläge für Karten (card-studio.js)
 * Gestaltet von Claude, 26.11.2026, umgebaut am 05.12.2026.
 *
 * Kuratierte Textbausteine nach Anlass, Stimmung und Anrede.
 * Alles passiert im Browser. Es werden keine Daten an andere Dienste übertragen.
 */
(function () {
  'use strict';

  /* ---------- Textbausteine ---------- */
  // Kleine Zeile über dem Titel – je Anlass mehrere Varianten
  var KICKERS = {
    wedding: { ihr: ['UNSERE HOCHZEIT', 'WIR SAGEN JA', 'FÜR IMMER BEGINNT HEUTE', 'JA, WIR TRAUEN UNS'], du: ['UNSERE HOCHZEIT', 'WIR SAGEN JA', 'FÜR IMMER BEGINNT HEUTE', 'JA, WIR TRAUEN UNS'] },
    birthday: { ihr: ['GEBURTSTAG', 'LASST UNS FEIERN', 'EIN JAHR MEHR, EIN GRUND MEHR', 'HEUTE WIRD GEFEIERT'], du: ['GEBURTSTAG', 'LASS UNS FEIERN', 'EIN JAHR MEHR, EIN GRUND MEHR', 'HEUTE WIRD GEFEIERT'] },
    party: { ihr: ['UNSERE PARTY', 'HEUTE WIRD GEFEIERT', 'BÜHNE FREI', 'DIE NACHT GEHÖRT UNS'], du: ['UNSERE PARTY', 'HEUTE WIRD GEFEIERT', 'BÜHNE FREI', 'DIE NACHT GEHÖRT UNS'] },
    summer: { ihr: ['SOMMERFEST', 'ENDLICH SOMMER', 'SONNE, FREUNDE, GUTE ZEIT', 'SOMMER IN VOLLEN ZÜGEN'], du: ['SOMMERFEST', 'ENDLICH SOMMER', 'SONNE, FREUNDE, GUTE ZEIT', 'SOMMER IN VOLLEN ZÜGEN'] },
    company: { ihr: ['UNSERE FIRMENFEIER', 'GEMEINSAM FEIERN', 'DANKE FÜR EUREN EINSATZ', 'EIN ABEND FÜR UNS ALLE'], du: ['UNSERE FIRMENFEIER', 'GEMEINSAM FEIERN', 'DANKE FÜR DEINEN EINSATZ', 'EIN ABEND FÜR UNS ALLE'] },
    jubilee: { ihr: ['UNSER JUBILÄUM', 'EIN GRUND ZUM FEIERN', 'SO VIELE GEMEINSAME JAHRE', 'AUF DIE NÄCHSTEN JAHRE'], du: ['UNSER JUBILÄUM', 'EIN GRUND ZUM FEIERN', 'SO VIELE GEMEINSAME JAHRE', 'AUF DIE NÄCHSTEN JAHRE'] },
    graduation: { ihr: ['ABSCHLUSSFEIER', 'GESCHAFFT!', 'AUF DIE ZUKUNFT', 'DAS HABEN WIR UNS VERDIENT'], du: ['ABSCHLUSSFEIER', 'GESCHAFFT!', 'AUF DIE ZUKUNFT', 'DAS HABEN WIR UNS VERDIENT'] },
    other: { ihr: ['UNSERE FEIER', 'SCHÖN, DASS IHR DA SEID', 'HEUTE FEIERN WIR', 'GEMEINSAM ERLEBT'], du: ['UNSERE FEIER', 'SCHÖN, DASS DU DA BIST', 'HEUTE FEIERN WIR', 'GEMEINSAM ERLEBT'] }
  };

  // Einladung auf der Vorderseite – je Stimmung und Anrede
  var INVITES = {
    elegant: {
      ihr: ['Haltet diesen Tag mit uns fest: Code scannen und Fotos teilen.', 'Eure Bilder machen unsere Erinnerung vollständig. Bitte scannen und teilen.', 'Teilt eure schönsten Augenblicke mit uns – einfach den Code scannen.', 'Jeder Blickwinkel zählt. Scannt den Code und ladet eure Fotos hoch.'],
      du: ['Halte diesen Tag mit uns fest: Code scannen und Fotos teilen.', 'Deine Bilder machen unsere Erinnerung vollständig. Bitte scannen und teilen.', 'Teile deine schönsten Augenblicke mit uns – einfach den Code scannen.', 'Jeder Blickwinkel zählt. Scanne den Code und lade deine Fotos hoch.']
    },
    romantic: {
      ihr: ['Jedes eurer Fotos erzählt ein Stück unserer Geschichte. Teilt es mit uns.', 'Schenkt uns eure liebsten Momente – einfach scannen und hochladen.', 'Mit euren Augen gesehen: Teilt eure Fotos von diesem Tag mit uns.', 'Kleine Momente, große Erinnerungen. Scannt den Code und teilt eure Fotos.'],
      du: ['Jedes deiner Fotos erzählt ein Stück unserer Geschichte. Teile es mit uns.', 'Schenk uns deine liebsten Momente – einfach scannen und hochladen.', 'Mit deinen Augen gesehen: Teile deine Fotos von diesem Tag mit uns.', 'Kleine Momente, große Erinnerungen. Scanne den Code und teile deine Fotos.']
    },
    playful: {
      ihr: ['Handy raus, Code scannen, Fotos rein! Wir wollen alles sehen.', 'Schnappschüsse, Grimassen, Tanzfläche: Her mit euren Fotos!', 'Ihr wart dabei? Beweisfotos bitte hier hochladen.', 'Lächeln, knipsen, teilen! Euer Foto gehört in unser Album.'],
      du: ['Handy raus, Code scannen, Fotos rein! Wir wollen alles sehen.', 'Schnappschüsse, Grimassen, Tanzfläche: Her mit deinen Fotos!', 'Du warst dabei? Beweisfotos bitte hier hochladen.', 'Lächeln, knipsen, teilen! Dein Foto gehört in unser Album.']
    },
    modern: {
      ihr: ['Scannen. Hochladen. Fertig. Teilt eure Fotos in unserem Album.', 'Ein Album, viele Blickwinkel. Scannt den Code und ladet eure Fotos hoch.', 'Keine App, keine Anmeldung: Code scannen und Fotos teilen.', 'Eure Fotos, ein gemeinsames Album. In wenigen Sekunden hochgeladen.'],
      du: ['Scannen. Hochladen. Fertig. Teile deine Fotos in unserem Album.', 'Ein Album, viele Blickwinkel. Scanne den Code und lade deine Fotos hoch.', 'Keine App, keine Anmeldung: Code scannen und Fotos teilen.', 'Deine Fotos, ein gemeinsames Album. In wenigen Sekunden hochgeladen.']
    },
    natural: {
      ihr: ['Ganz ungezwungen: Scannt den Code und teilt eure Fotos mit uns.', 'Lieblingsmomente an einem Ort gesammelt. Einfach scannen und hochladen.', 'Ob Sonnenuntergang oder Schnappschuss: Wir freuen uns über jedes Foto.', 'Echte Momente statt perfekter Bilder. Teilt, was ihr heute seht.'],
      du: ['Ganz ungezwungen: Scanne den Code und teile deine Fotos mit uns.', 'Lieblingsmomente an einem Ort gesammelt. Einfach scannen und hochladen.', 'Ob Sonnenuntergang oder Schnappschuss: Wir freuen uns über jedes Foto.', 'Echte Momente statt perfekter Bilder. Teile, was du heute siehst.']
    }
  };

  // Rückseite des Tischaufstellers
  var BACK = {
    ihr: {
      kicker: ['TEILT EURE MOMENTE', 'FOTOS ERWÜNSCHT', 'GEMEINSAM ERINNERN', 'EURE SICHT AUF DEN TAG'],
      invite: ['Ohne App und ohne Anmeldung – in Sekunden hochgeladen.', 'Alle Fotos landen in einem gemeinsamen Album, das ihr auch selbst ansehen könnt.', 'Eure Fotos werden in voller Qualität gespeichert. Danke fürs Teilen!', 'Der Code funktioniert die ganze Feier über. Teilt, so oft ihr wollt.']
    },
    du: {
      kicker: ['TEILE DEINE MOMENTE', 'FOTOS ERWÜNSCHT', 'GEMEINSAM ERINNERN', 'DEINE SICHT AUF DEN TAG'],
      invite: ['Ohne App und ohne Anmeldung – in Sekunden hochgeladen.', 'Alle Fotos landen in einem gemeinsamen Album, das du auch selbst ansehen kannst.', 'Deine Fotos werden in voller Qualität gespeichert. Danke fürs Teilen!', 'Der Code funktioniert die ganze Feier über. Teile, so oft du willst.']
    }
  };

  function pick(list, n) { return list[((n % list.length) + list.length) % list.length]; }

  window.fsTexts = {
    suggest: function (opts) {
      var occasion = KICKERS[opts.occasion] ? opts.occasion : 'other';
      var mood = INVITES[opts.mood] ? opts.mood : 'elegant';
      var address = opts.address === 'du' ? 'du' : 'ihr';
      var n = opts.variant || 0;
      return {
        kicker: pick(KICKERS[occasion][address], n),
        invite: pick(INVITES[mood][address], n),
        // Rückseite bewusst versetzt, damit Vorder- und Rückseite nicht gleich klingen
        backKicker: pick(BACK[address].kicker, n + 1),
        backInvite: pick(BACK[address].invite, n + 1)
      };
    }
  };
})();
