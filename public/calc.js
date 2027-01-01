// SPDX-FileCopyrightText: 2027 Steffen Schoch
// SPDX-License-Identifier: MIT
/**
 * Rechenkern: macht aus Zählerständen, Tarifen und Abschlägen Verbrauch, Kosten und Prognose.
 *
 * Die Datei kennt weder die Oberfläche noch den Server und lässt sich deshalb auch in Node.js laden und testen.
 * app.js benutzt sie über das globale Objekt „Calc“.
 *
 * Grundregeln:
 * - Gerechnet wird mit ganzen Tagen (Tage seit dem 01.01.1970). Nach außen sind Daten Text im Format JJJJ-MM-TT.
 * - Ein Zählerstand gilt zu Beginn seines Tages.
 * - Zwischen zwei Ablesungen wird der Verbrauch gleichmäßig auf die Tage verteilt.
 *
 * Kurze Feldnamen, wie sie auch in der Datenbank und in den Sicherungen stehen:
 *
 * Ablesung (readings)
 *   s     Zähler, zum Beispiel „strom“ oder „rhaus“
 *   d     Datum
 *   v     Zählerstand
 *   neu   Startwert des neuen Zählers, nur bei einem Zählertausch
 *
 * Tarif (tariffs)
 *   s     Bereich: strom, gas, wasser oder pv
 *   from  gültig ab
 *   name  Anbieter oder Notiz
 *   ap    Arbeitspreis: Strom, Gas und PV in ct/kWh, Frischwasser in €/m³
 *   gp    Grundpreis: Strom und Gas in €/Monat, Wasser in €/Jahr
 *   bw, z Brennwert (kWh/m³) und Zustandszahl, nur Gas
 *   ab    Schmutzwasser in €/m³, nur Wasser (ebenso alle folgenden außer prov)
 *   mwst  MwSt. in Prozent auf Frischwasser und Grundgebühr; leer heißt, die Preise sind schon brutto
 *   nw    Niederschlagswasser in € je m² und Jahr
 *   flaeche  versiegelte Fläche in m²
 *   rw    Schmutzwasser auf Regenwasser im Haus: 1 ja, 0 nein, leer noch offen
 *   extra weitere Jahreskosten in €
 *   prov  1, solange der Preis noch nicht bestätigt ist
 *
 * Abschlag (payments)
 *   s, from  wie beim Tarif
 *   amount   Betrag je Rate in €
 *   n        Zahl der Raten im Jahr: 12, 11, 6, 4 oder 3
 */
const Calc = (() => {
  /** Datum (JJJJ-MM-TT) in Tage seit 1970 umrechnen. */
  const day = s => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 864e5;
  };

  /** Umkehrung von day(): Tage seit 1970 in ein Datum JJJJ-MM-TT umrechnen. */
  const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);

  /**
   * Verschiebt ein Datum um k Monate, auch rückwärts. Gibt es den Tag im Zielmonat nicht,
   * gilt dessen letzter Tag: 31.01. plus 1 Monat ergibt 28.02. oder 29.02.
   */
  const addM = (s, k) => {
    const [y, m, d] = s.split('-').map(Number),
      t = new Date(Date.UTC(y, m - 1 + k, 1)),
      last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return iso(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last)) / 864e5);
  };

  /**
   * Liefert den Eintrag, der am Datum d gilt. Die Liste muss nach „from“ aufsteigend sortiert sein.
   * Liegt d vor dem ersten Eintrag, gilt der erste. Eine leere Liste ergibt null.
   */
  const at = (list, d) => {
    let r = null;
    for (const x of list) if (x.from <= d) r = x;
    return r || list[0] || null;
  };

  /**
   * Auf wie viele gleiche Teile sich die Jahreskosten verteilen. Bei 11 oder 3 Abschlägen
   * ist die Schlussrechnung die letzte Rate, also sind es 12 oder 4 Teile.
   */
  const parts = n => ({ 11: 12, 3: 4 })[n] || n;

  /**
   * Bruttopreis beim Wasser. Die MwSt. gilt nur für Frischwasser und Grundgebühr;
   * ohne Angabe im Tarif ist der Preis schon brutto.
   */
  const net = (t, x) => x * (1 + (t.mwst || 0) / 100);

  /**
   * Preis in Euro je Zählereinheit (kWh oder m³) im Tarif t. Beim Gas rechnen Zustandszahl und
   * Brennwert die m³ in kWh um, beim Wasser kommt das Schmutzwasser dazu.
   */
  const unit = (s, t) => (s === 'strom' || s === 'pv' ? t.ap / 100 : s === 'gas' ? (t.ap / 100) * t.z * t.bw : net(t, t.ap) + t.ab);

  /** Feste Kosten im Jahr in Euro: Grundpreis, beim Wasser zusätzlich Niederschlagswasser und Weiteres. */
  const fixY = (s, t) => (s === 'wasser' ? net(t, t.gp) + (t.nw || 0) * (t.flaeche || 0) + (t.extra || 0) : t.gp * 12);

  /**
   * Baut das Modell eines Zählers. Alle Auswertungen der Oberfläche beruhen darauf.
   *
   * @param s        Zähler, zum Beispiel „strom“
   * @param readings alle Ablesungen, auch die anderer Zähler
   * @param tariffs  alle Tarife
   * @param pays     alle Abschläge
   * @param start    Beginn des Abrechnungsjahres als MM-TT
   * @param rain     nur beim Wasser: Modell des Regenwasserzählers im Haus, dessen Menge
   *                 je nach Tarif Schmutzwasser kostet
   * @returns Das Ergebnis wächst mit den vorhandenen Daten:
   *
   * Immer: R, T, P (sortierte Ablesungen, Tarife, Abschläge) und ok (genug Daten für Kosten)
   *
   * Ab zwei Ablesungen:
   *   first, last  erster und letzter erfasster Tag
   *   avg          Durchschnittsverbrauch pro Tag, höchstens aus den letzten 365 Tagen
   *   use(d)       Verbrauch am Tag d, in der Zukunft geschätzt
   *   sum(a, b)    Verbrauch von Tag a bis vor Tag b
   *   cost(a, b)   Kosten im selben Zeitraum (braucht einen Tarif)
   *   month(ym)    Verbrauch und Kosten im Monat JJJJ-MM oder null
   *   year         Verbrauch der letzten 365 Tage
   *
   * Zusätzlich mit Tarif:
   *   next         erwartete Kosten der 365 Tage nach der letzten Ablesung
   *   rainYear     Regenwasser im Haus in den letzten 365 Tagen
   *   tCost(t)     Jahreskosten mit Tarif t und dem eigenen Verbrauch
   *   per          Abrechnungsjahr: from, to, known (bisherige Kosten), rest (Prognose), total,
   *                gap (Ablesungen zum Beginn fehlen), days (verbleibende Tage)
   *
   * Zusätzlich mit Abschlag:
   *   per.paid     Summe der Abschläge im Abrechnungsjahr
   *   per.planned  Anteil, den die Schlussrechnung planmäßig trägt
   *   pay          aktueller Abschlag
   *   fit          passender Abschlag
   *   diff         Abweichung, positiv heißt: Abschlag ist höher als nötig
   */
  function model(s, readings, tariffs, pays, start, rain) {
    // Datumstexte im Format JJJJ-MM-TT lassen sich direkt vergleichen.
    const by = (a, b) => (a < b ? -1 : 1);
    const R = readings.filter(r => r.s === s).sort((a, b) => by(a.d, b.d)),
      T = tariffs.filter(t => t.s === s).sort((a, b) => by(a.from, b.from)),
      P = pays.filter(p => p.s === s).sort((a, b) => by(a.from, b.from));
    const m = { s, R, T, P, ok: R.length > 1 && T.length > 0 };
    if (R.length < 2) return m;
    const first = day(R[0].d),
      last = day(R.at(-1).d),
      u = [];
    // u: Verbrauch je Tag ab „first“. Nach einem Zählertausch zählt ab dem Startwert des neuen Zählers.
    for (let i = 1; i < R.length; i++) {
      const a = R[i - 1],
        b = R[i],
        n = day(b.d) - day(a.d),
        q = (b.v - (a.neu ?? a.v)) / n;
      for (let k = 0; k < n; k++) u.push(q);
    }
    const avg = u.slice(-365).reduce((a, b) => a + b, 0) / Math.min(365, u.length);
    // Zukunft: Verbrauch am gleichen Kalendertag im Vorjahr. Vor der ersten Ablesung: Durchschnitt.
    const use = d => {
      while (d >= last) d -= 365;
      return d >= first ? u[d - first] : avg;
    };
    const sum = (a, b) => {
      let x = 0;
      for (let d = a; d < b; d++) x += use(d);
      return x;
    };
    // Schmutzwasser auf Regenwasser am Tag d. Vor der ersten Ablesung gab es kein Regenwasser.
    const wet = (t, d) => (t.rw === 1 && rain?.use && d >= rain.first ? rain.use(d) * t.ab : 0);
    // Tag für Tag, damit Preisänderungen mitten im Zeitraum richtig zählen.
    const cost = (a, b) => {
      let x = 0;
      for (let d = a; d < b; d++) {
        const t = at(T, iso(d));
        x += use(d) * unit(s, t) + fixY(s, t) / 365 + wet(t, d);
      }
      return x;
    };
    // Kalendermonat; ab 27 erfassten Tagen auf den vollen Monat ergänzt
    const month = ym => {
      const a = day(ym + '-01'),
        b = day(addM(ym + '-01', 1)),
        f = Math.max(a, first),
        l = Math.min(b, last),
        n = l - f;
      if (n < 27) return null;
      return { use: (sum(f, l) / n) * (b - a), cost: T.length ? (cost(f, l) / n) * (b - a) : 0 };
    };
    Object.assign(m, { first, last, avg, use, sum, cost, month });
    m.year = sum(last - 365, last);
    if (!m.ok) return m;
    m.next = cost(last, last + 365);
    m.rainYear = rain?.use ? rain.sum(Math.max(last - 365, rain.first), Math.max(last, rain.first)) : 0;
    m.tCost = t => m.year * unit(s, t) + fixY(s, t) + (t.rw === 1 ? m.rainYear * t.ab : 0);
    // Abrechnungsjahr, in dem der Tag vor der letzten Ablesung liegt
    const ref = iso(last - 1);
    let ps = ref.slice(0, 4) + '-' + start;
    if (ps > ref) ps = +ref.slice(0, 4) - 1 + '-' + start;
    const pe = addM(ps, 12),
      a = day(ps),
      b = day(pe),
      from = Math.max(a, first);
    m.per = {
      from: ps,
      to: iso(b - 1),
      known: cost(from, Math.min(last, b)),
      rest: last < b ? cost(last, b) : 0,
      gap: first > a,
      days: b - last,
    };
    m.per.total = m.per.known + m.per.rest;
    // Jede Rate zählt mit dem Betrag, der an ihrem Termin gilt.
    if (P.length) {
      m.per.paid = 0;
      const n = at(P, iso(last)).n,
        step = 12 / parts(n);
      for (let i = 0; i < n; i++) m.per.paid += at(P, addM(ps, i * step)).amount;
      m.per.planned = n < parts(n) ? m.per.total / parts(n) : 0; // Anteil, den die Schlussrechnung planmäßig trägt
      m.pay = at(P, iso(last));
      m.fit = m.next / parts(m.pay.n);
      m.diff = m.pay.amount - m.fit;
    }
    return m;
  }
  return { day, iso, addM, at, parts, net, unit, fixY, model };
})();
// Erlaubt require('./calc.js') in Node.js. Im Browser gibt es „module“ nicht.
if (typeof module !== 'undefined') module.exports = Calc;
