// SPDX-FileCopyrightText: 2027 Steffen Schoch
// SPDX-License-Identifier: MIT
/**
 * Oberfläche der Anwendung: zeigt alle Seiten an und schickt Eingaben an api.php.
 *
 * So läuft es ab:
 * 1. load() holt den gesamten Datenstand vom Server und legt ihn in D ab.
 * 2. render() baut daraus mit Calc.model() (calc.js) je Zähler ein Modell in M und zeichnet die aktuelle Seite.
 * 3. Jede Änderung geht über api() an den Server. Er antwortet mit dem vollständigen neuen Stand, danach wieder Schritt 2.
 *
 * Die aktuelle Seite steht in der Adresse hinter dem #, zum Beispiel #strom. Das Grundgerüst der Seiten liegt in src/seite.php.
 * Die kurzen Feldnamen der Daten (ap, gp, from, …) sind am Anfang von calc.js erklärt.
 *
 * Wichtig bei Änderungen: Texte aus Eingaben immer mit esc() in HTML einsetzen.
 */
{
  const { day, iso, addM, at, parts, net, model } = Calc,
    $ = i => document.getElementById(i);

  // --- Grundlagen
  /**
   * S: alle Zähler und Bereiche mit Namen (n) und Einheit (u). „haus“ ist der Gesamtverbrauch aus PV und Netz.
   * Z: die Zähler, also S ohne den Sammelbereich „regen“.
   * fine(s): Zähler, deren Werte eine Nachkommastelle mehr brauchen (Wasser und Regenwasser).
   * VIEWS: erlaubte Seiten in der Adresse.
   */
  const S = {
      strom: { n: 'Strom', u: 'kWh' },
      gas: { n: 'Gas', u: 'm³' },
      wasser: { n: 'Wasser', u: 'm³' },
      pv: { n: 'PV', u: 'kWh' },
      haus: { n: 'Gesamtverbrauch', u: 'kWh' },
      regen: { n: 'Regenwasser', u: 'm³' },
      rhaus: { n: 'Regenwasser Haus', u: 'm³' },
      rgarten: { n: 'Regenwasser Garten', u: 'm³' },
    },
    Z = Object.keys(S).filter(s => s !== 'regen'),
    fine = s => S[s].u === 'm³' && s !== 'gas',
    VIEWS = ['uebersicht', 'eingabe', 'strom', 'gas', 'wasser', 'regen', 'pv', 'tarife', 'vergleich', 'einstellungen'];

  /**
   * on(s): Ist der Bereich eingeschaltet? Zähler ohne eigenen Schalter folgen ihrem Bereich.
   * cost() und show(): eingeschaltete Bereiche mit Kosten, in der Reihenfolge für Diagramme und für Karten.
   */
  const on = s => !!D.modules?.[{ haus: 'pv', rhaus: 'regen', rgarten: 'regen' }[s] || s],
    cost = () => ['strom', 'wasser', 'gas'].filter(on),
    show = () => ['strom', 'gas', 'wasser'].filter(on);
  const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

  /** Datenstand vom Server, null solange noch nicht geladen. Aufbau wie in state() in src/app.php. */
  const D = { readings: null, tariffs: null, payments: null, settings: null, modules: null, offers: null };

  /**
   * M: berechnetes Modell je Zähler, siehe Calc.model().
   * dlg: gesetzt, solange ein Eingabefenster offen ist; dann wird nicht automatisch neu geladen.
   * dateEdited: Das Ablesedatum wurde von Hand geändert und bleibt deshalb stehen.
   */
  let M = {},
    dlg = null,
    dateEdited = false;

  /** Macht Text für HTML ungefährlich. Pflicht für alles, was jemand eingegeben hat. */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  /** Zahl in deutscher Schreibweise mit höchstens d und mindestens min Nachkommastellen. */
  const num = (x, d = 0, min = d) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: min });

  /** eur(): Betrag mit Eurozeichen, ohne „-0 €“. dat(): JJJJ-MM-TT als TT.MM.JJJJ. */
  const eur = (x, d = 0) => num(Math.abs(x) < 0.5 && !d ? 0 : x, d) + ' €',
    dat = s => s.split('-').reverse().join('.');

  /** Heutiges Datum in Ortszeit als JJJJ-MM-TT. */
  const today = () => {
    const t = new Date();
    return [t.getFullYear(), t.getMonth() + 1, t.getDate()].map(x => String(x).padStart(2, '0')).join('-');
  };

  /** Menge mit Einheit, passend gerundet, zum Beispiel „120 kWh“. */
  const used = (s, x) => num(x, fine(s) ? 1 : 0) + ' ' + S[s].u;

  /**
   * Liest eine Zahl aus einem Eingabefeld, mit Komma oder Punkt. Ungültiges ergibt NaN.
   * „1.234“ kann 1234 oder 1,234 heißen: Mit ref (letzter Stand) gewinnt der Wert, der näher daran liegt.
   */
  function parse(t, ref) {
    t = t.trim().replace(/\s/g, '');
    if (!/^-?[\d.,]+$/.test(t)) return NaN;
    if (t.includes(',')) return Number(t.replace(/\./g, '').replace(',', '.'));
    if (ref != null && /^\d{1,3}(\.\d{3})+$/.test(t)) {
      const a = Number(t.replace(/\./g, '')),
        b = Number(t);
      return isNaN(b) || Math.abs(a - ref) < Math.abs(b - ref) ? a : b;
    }
    return Number(t);
  }

  /** Kurze Meldung am unteren Rand. Mit undo erscheint zusätzlich „Rückgängig“. */
  function toast(t, undo) {
    const e = $('toast');
    e.textContent = t;
    if (undo) {
      const b = document.createElement('button');
      b.className = 'lk';
      b.textContent = 'Rückgängig';
      b.onclick = () => {
        e.hidden = true;
        undo();
      };
      e.append(b);
    }
    e.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (e.hidden = true), undo ? 9000 : 4000);
  }

  /** Schlüssel gegen fremd ausgelöste Anfragen. Der Server verlangt ihn bei jeder Änderung. */
  const csrf = document.querySelector('meta[name=csrf]').content;

  /**
   * Spricht mit api.php: ohne body nur laden, mit body ändern. Übernimmt den Datenstand aus der Antwort
   * und zeichnet neu. Wirft bei Fehlern eine Meldung, die sich direkt anzeigen lässt.
   * @returns beim Ergänzen einer Sicherung die Zahl neuer und vorhandener Einträge
   */
  async function api(body) {
    const r = await fetch(
      'api.php',
      body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF': csrf }, body: JSON.stringify(body) }
        : { cache: 'no-store' },
    );
    const j = await r.json().catch(() => ({}));
    if (!r.ok)
      throw Error(
        r.status === 401 || r.status === 403
          ? 'Deine Anmeldung ist abgelaufen. Lade die Seite neu und melde dich wieder an.'
          : j.error || 'Der Server meldet einen Fehler. Bitte versuche es noch einmal.',
      );
    const { info, ...d } = j;
    Object.assign(D, d);
    render();
    return info;
  }

  /** Speichert einen oder mehrere Einträge. Mit id wird geändert, ohne id angelegt. */
  const save = (table, ...items) => api({ op: 'save', table, items });

  /** Löscht Eintrag x aus Tabelle c und bietet an, ihn wiederherzustellen. */
  async function del(c, x) {
    const { id, ...v } = x;
    try {
      await api({ op: 'delete', table: c, id });
      toast('Gelöscht.', () => save(c, v).catch(oops));
    } catch (e) {
      oops(e);
    }
  }

  /** Zeigt einen Fehler als Meldung. */
  const oops = e => toast(e.message);

  // --- Diagramm und Tabelle
  /**
   * Zeichnet ein Säulendiagramm als HTML.
   * @param cols  je Säulengruppe { l: Beschriftung, tip: Zeilen für den Hinweis als [Text, Wert, Farbname],
   *              bars: [{ v: Wert, c: Farbe, cls: 'pv' für die blasse Variante }] }
   * @param stack true stapelt die Säulen, false stellt sie nebeneinander
   * @param unit  Einheit an der obersten Linie
   */
  function chart(cols, stack, unit) {
    // Runde Schrittweite, sodass höchstens vier Abschnitte bis zum größten Wert reichen
    const top = Math.max(1e-9, ...cols.map(c => (stack ? c.bars.reduce((a, b) => a + b.v, 0) : Math.max(0, ...c.bars.map(b => b.v))))),
      p = 10 ** Math.floor(Math.log10(top / 4)),
      st = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x * 4 >= top),
      mx = Math.ceil(top / st - 1e-9) * st;
    let g = '';
    for (let y = 0; y <= mx + 1e-9; y += st)
      g += `<i style="bottom:${(y / mx) * 100}%"><b>${num(y, Number.isInteger(st) ? 0 : 1, 0)}${y + st > mx + 1e-9 ? ' ' + unit : ''}</b></i>`;
    return `<div class="ch">${g}<div class="cols">${cols
      .map(c => {
        const b = c.bars
          .map(
            b => `<span class="${stack ? '' : 'bar '}${b.cls || ''}" style="--c:${b.c};height:${Math.max(0, (b.v / mx) * 100)}%"></span>`,
          )
          .join('');
        return `<div class="col" tabindex="0" role="img" aria-label="${esc(c.tip.map(t => t[0] + ' ' + t[1]).join(', '))}" data-tip="${esc(JSON.stringify(c.tip))}">${stack ? `<div class="st">${b}</div>` : b}<em>${c.l}</em></div>`;
      })
      .join('')}</div></div>`;
  }

  /** lab(): Monat als Achsentext, auf schmalen Bildschirmen nur der erste Buchstabe. mname(): „Jan 2026“. */
  const lab = ym => {
      const m = MON[ym.slice(5) - 1];
      return m[0] + `<span class="r">${m.slice(1)}</span>`;
    },
    mname = ym => MON[ym.slice(5) - 1] + ' ' + ym.slice(0, 4);

  /**
   * Baut eine Tabelle. h sind die Überschriften, rows die Zeilen mit fertigem HTML (Eingaben vorher mit esc() behandeln).
   * Eine leere Überschrift kennzeichnet die Spalte mit Knöpfen.
   */
  const table = (h, rows, cls = '') =>
    `<div class="scroll"><table class="${cls}"><thead><tr>${h.map(x => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => (h[i] === '' ? `<td class="a">${c}</td>` : `<td data-l="${h[i]}">${c}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;

  /** Die 12 Monate (JJJJ-MM) bis zur letzten Ablesung der Zähler K. Ein zu kurzer letzter Monat entfällt. */
  const last12 = (K = cost()) => {
    const l = Math.max(...K.map(s => M[s].last || 0));
    let e = iso(l).slice(0, 7);
    if (!K.some(s => M[s].month?.(e))) e = addM(e + '-01', -1).slice(0, 7);
    return [...Array(12)].map((_, i) => addM(e + '-01', i - 11).slice(0, 7));
  };

  // --- Übersicht
  /**
   * Bewertet den Abschlag: bis 5 % Abweichung passt er.
   * @returns [CSS-Klasse, Text]
   */
  function verdict(m) {
    if (!m.pay) return ['', 'Kein Abschlag hinterlegt'];
    const t = at(m.T, iso(m.last));
    if (m.s === 'wasser' && openW(m)) return ['', 'Noch nicht bewertbar'];
    const p = m.diff / m.fit,
      v = m.T.some(t => t.prov && day(t.from) < m.last + 365 && day(t.from) >= m.last) ? 'Vorläufig: ' : '';
    return Math.abs(p) <= 0.05
      ? ['', v + 'Abschlag passt']
      : p > 0
        ? ['', v + 'Abschlag eher zu hoch']
        : ['bad', v + 'Abschlag zu niedrig'];
  }

  /** Ergebnis eines Abrechnungsjahres als [Bezeichnung, Betrag]. */
  const result = p => {
    const r = p.paid - p.total;
    return [r >= 0 ? 'Guthaben' : p.planned ? 'Schlussrechnung' : 'Nachzahlung', eur(Math.abs(r))];
  };

  /** Hinweise auf vorläufige Tarife, die für die Auswertung noch eine Rolle spielen. */
  const prov = m =>
    m.T.filter((t, i) => t.prov && !(m.T[i + 1] && day(m.T[i + 1].from) <= m.last - 365))
      .map(
        t =>
          `<p class="sm mut">${m.s === 'pv' ? 'Die Einspeisevergütung' : `Der ${S[m.s].n}preis`} ab ${dat(t.from)} ist vorläufig. Trage den richtigen Wert unter Tarife ein, sobald er feststeht.</p>`,
      )
      .join('');

  /** Was im Wassertarif noch fehlt, damit die Kosten vollständig sind. Leerer Text heißt: nichts. */
  const openW = m => {
    const t = at(m.T, iso(m.last)),
      o = [];
    if (!t) return '';
    if (t.nw != null && t.flaeche == null) o.push('die versiegelte Fläche für das Niederschlagswasser');
    else if (t.nw == null && t.extra == null) o.push('das Niederschlagswasser');
    if (t.rw == null && M.rhaus?.R.length > 1) o.push('ob für Regenwasser im Haus Schmutzwasser berechnet wird');
    return o.length ? `Noch offen: ${o.join(' und ')}. Ergänze es unter Tarife.` : '';
  };

  /** Seite „Übersicht“: Monatskosten, Bewertung der Abschläge, Karten für PV und Regenwasser. */
  function overview() {
    const ok = cost().filter(s => M[s].ok),
      v = $('v-uebersicht');
    if (!ok.length && on('pv') && M.pv.R.length > 1) {
      v.innerHTML = pvCard('header');
      return;
    }
    if (!ok.length) {
      v.innerHTML = `<header class="band"><div class="in stack0"><h1>Noch keine Übersicht</h1><p class="mut">Für die Auswertung braucht jeder Bereich zwei Ablesungen und einen Tarif. Was du erfassen willst, legst du in den Einstellungen fest.</p><p class="row"><a href="#einstellungen">Bereiche auswählen</a><a href="#eingabe">Zählerstände eingeben</a><a href="#tarife">Tarif anlegen</a></p><p class="mut">Hast du schon eine Sicherung? Dann wähle ganz unten „Sicherung einspielen“.</p></div></header>`;
      return;
    }
    const tot = ok.reduce((a, s) => a + M[s].next, 0),
      ms = last12(),
      C = ms.map(ym => ({ ym, x: ok.map(s => ({ s, c: M[s].month(ym)?.cost || 0 })) })),
      sum = C.reduce((a, c) => a + c.x.reduce((p, q) => p + q.c, 0), 0);
    v.innerHTML = `<header class="band" style="padding-top:20px"><div class="in"><div class="row sb" style="align-items:end"><h1>Rund ${eur(tot / 12)} im Monat für ${ok
      .map(s => S[s].n)
      .join(', ')
      .replace(
        /, ([^,]*)$/,
        ' und $1',
      )}</h1><p class="mut" style="max-width:34ch">Prognose für 12 Monate ab der letzten Ablesung, mit deinem Jahresverbrauch und allen eingetragenen Preisen.</p></div>
  <div class="panel"><div class="row sb"><h3>Kosten pro Monat, zusammen ${eur(sum)} in 12 Monaten</h3><div class="leg">${ok.map(s => `<span><span class="dot" style="--c:var(--${s})"></span>${S[s].n}</span>`).join('')}</div></div>
  ${chart(
    C.map(c => ({
      l: lab(c.ym),
      tip: [[mname(c.ym), eur(c.x.reduce((p, q) => p + q.c, 0))], ...c.x.map(q => [S[q.s].n, eur(q.c), q.s])],
      bars: c.x.map(q => ({ v: q.c, c: `var(--${q.s})` })),
    })),
    true,
    '€',
  )}
  <details><summary>Als Tabelle</summary>${table(
    ['Monat', ...ok.map(s => S[s].n), 'Summe'],
    C.map(c => [mname(c.ym), ...c.x.map(q => eur(q.c)), eur(c.x.reduce((p, q) => p + q.c, 0))]),
  )}</details></div></div></header>
  <section class="band"><div class="in"><h2>Stimmen die Abschläge?</h2><div class="g3">${show()
    .map(s => {
      const m = M[s];
      if (!m.ok) return `<div class="util stack0"><h3>${S[s].n}</h3><p class="mut">Es fehlen Ablesungen oder ein Tarif.</p></div>`;
      const [c, t] = verdict(m),
        per = m.pay && (m.pay.n === 12 || m.pay.n === 11) ? 'pro Monat' : 'je Rate';
      return `<div class="util stack0"><h3><span class="dot" style="--c:var(--${s})"></span>${S[s].n}</h3><p><span class="stat ${c}">${t}</span></p>${m.pay ? `<p><span class="big">${eur(m.fit)}</span> <span class="mut">${s === 'wasser' && openW(m) ? per + ', noch unvollständig' : per + ' wären passend'}</span></p>` : ''}
    <dl>${m.pay ? `<div><dt>Aktueller Abschlag</dt><dd>${eur(m.pay.amount)}</dd></div>` : ''}<div><dt>Kosten, nächste 12 Monate</dt><dd>${eur(m.next)}</dd></div>${m.per.paid != null && !m.per.gap ? `<div><dt>${result(m.per)[0]} zum ${dat(m.per.to)}</dt><dd>${result(m.per)[1]}</dd></div>` : ''}<div><dt>Letzte Ablesung</dt><dd>${dat(m.R.at(-1).d)}</dd></div></dl>
    ${s === 'wasser' && openW(m) ? `<p class="sm mut">${openW(m)}</p>` : ''}${prov(m)}<p><a href="#${s}">${S[s].n} im Detail</a></p></div>`;
    })
    .join('')}</div></div></section>${on('pv') ? pvCard('section') : ''}${on('regen') ? rainCard() : ''}`;
  }

  // --- PV: Eigenverbrauch = Gesamtverbrauch minus Netzbezug, bewertet mit dem Arbeitspreis des Monats
  /**
   * Monatswerte der PV-Anlage: f Einspeisung, h Gesamtverbrauch, own Eigenverbrauch,
   * save gesparte Stromkosten, p Einspeisung im Vorjahresmonat. Fehlende Werte sind leer.
   */
  function pvMonths() {
    return last12(['pv']).map(ym => {
      const f = M.pv.month?.(ym),
        h = M.haus.month?.(ym),
        b = M.strom.month?.(ym),
        t = at(M.strom.T, ym + '-15'),
        own = h && b ? Math.max(0, h.use - b.use) : null;
      return {
        ym,
        f,
        h: h?.use,
        own,
        save: own != null && t ? (own * t.ap) / 100 : null,
        p: M.pv.month?.(addM(ym + '-01', -12).slice(0, 7)),
      };
    });
  }

  /**
   * Fasst die Monate zusammen: C alle Monate, k nur die mit vollständigen Werten, feed Einspeisung,
   * pay Vergütung, own Eigenverbrauch, save Ersparnis, quote Anteil des selbst verbrauchten Solarstroms,
   * aut Anteil des Solarstroms am Gesamtverbrauch (beide in Prozent), span Zeitraum als Text.
   */
  function pvSum() {
    const C = pvMonths(),
      k = C.filter(c => c.own != null && c.f),
      q = (L, g) => L.reduce((a, c) => a + g(c), 0),
      own = q(k, c => c.own),
      f = q(k, c => c.f.use),
      h = q(k, c => c.h);
    return {
      C,
      k,
      pay: M.pv.ok ? q(C, c => c.f?.cost || 0) : null,
      feed: q(C, c => c.f?.use || 0),
      n: C.filter(c => c.f).length,
      own,
      save: k.every(c => c.save != null) ? q(k, c => c.save) : null,
      quote: own + f ? (own / (own + f)) * 100 : 0,
      aut: h ? (own / h) * 100 : 0,
      span: k.length ? mname(k[0].ym) + ' bis ' + mname(k.at(-1).ym) : '',
    };
  }

  /** Kennzahl mit großem Wert v, Beschreibung t und Zusatz s. */
  const fact = (v, t, s) => `<div class="util"><p class="big">${v}</p><p>${t}</p>${s ? `<p class="sm mut">${s}</p>` : ''}</div>`;
  // Hinweis, solange keine Einspeisevergütung eingetragen ist
  const pvOpen =
    '<p class="mut">Die Einspeisevergütung ist noch offen. Trage sie unter <a href="#tarife">Tarife</a> ein, dann siehst du die Einnahmen.</p>';

  /** Kennzahlen der PV-Anlage aus dem Ergebnis von pvSum(). */
  const pvFacts = x =>
    `<div class="g3">${fact(num(x.feed) + ' kWh', 'eingespeist', x.n === 12 ? 'letzte 12 Monate' : `${x.n} erfasste Monate`)}${x.pay != null ? fact(eur(x.pay), 'Einspeisevergütung', x.n === 12 ? 'letzte 12 Monate' : `${x.n} erfasste Monate`) : ''}${x.k.length && x.save != null ? fact(eur(x.save), 'Stromkosten gespart', x.span) : ''}</div>`;

  /** PV-Abschnitt der Übersicht. Ohne andere Bereiche dient er mit tag „header“ als Seitenkopf. */
  function pvCard(tag) {
    const m = M.pv,
      h = tag === 'header' ? 'h1' : 'h2';
    const body =
      m.R.length < 2
        ? '<p class="mut">Für die Auswertung fehlen noch Ablesungen der Einspeisung.</p>'
        : pvFacts(pvSum()) + (m.T.length ? prov(m) : pvOpen);
    return `<section class="band"${tag === 'header' ? '' : ' style="background:var(--soft)"'}><div class="in"><${h}>Das bringt die PV-Anlage</${h}>${body}<p><a href="#pv">PV im Detail</a></p></div></section>`;
  }

  /** Seite „PV“. */
  function pvDetail() {
    const m = M.pv,
      c = 'var(--pv)';
    let h = `<div class="in"><div class="row sb"><h2><span class="dot" style="--c:${c}"></span>PV</h2><a href="#eingabe">Zählerstand eingeben</a></div>`;
    if (m.R.length < 2) h += '<p class="mut">Für die Auswertung fehlen noch Ablesungen der Einspeisung.</p>';
    else {
      const x = pvSum(),
        C = x.C;
      h +=
        pvFacts(x) +
        (m.T.length ? prov(m) : pvOpen) +
        `<div><div class="row sb"><h3>Einspeisung pro Monat</h3><div class="leg"><span><span class="dot pv" style="--c:${c}"></span>Vorjahresmonat</span><span><span class="dot" style="--c:${c}"></span>Letzte 12 Monate</span></div></div>
    ${chart(
      C.map(q => ({
        l: lab(q.ym),
        tip: [
          [mname(q.ym), q.f ? used('pv', q.f.use) : 'keine Werte', 'pv'],
          ['Vorjahr', q.p ? used('pv', q.p.use) : 'keine Werte'],
          ...(m.ok ? [['Vergütung', q.f ? eur(q.f.cost) : '–']] : []),
        ],
        bars: [
          { v: q.p?.use || 0, c, cls: 'pv' },
          { v: q.f?.use || 0, c },
        ],
      })),
      false,
      'kWh',
    )}
    <details><summary>Als Tabelle</summary>${table(
      ['Monat', 'Einspeisung', 'Vorjahr', 'Vergütung'],
      C.map(q => [mname(q.ym), q.f ? used('pv', q.f.use) : '–', q.p ? used('pv', q.p.use) : '–', m.ok && q.f ? eur(q.f.cost) : '–']),
    )}</details></div>`;
      h += x.k.length
        ? `<div><div class="row sb"><h3>${num(x.quote)} % des Solarstroms hast du selbst verbraucht</h3><div class="leg"><span><span class="dot" style="--c:var(--haus)"></span>Selbst verbraucht</span><span><span class="dot" style="--c:${c}"></span>Eingespeist</span></div></div>
    ${chart(
      x.k.map(q => ({
        l: lab(q.ym),
        tip: [
          [mname(q.ym) + ' erzeugt', used('pv', q.own + q.f.use)],
          ['selbst verbraucht', used('pv', q.own), 'haus'],
          ['eingespeist', used('pv', q.f.use), 'pv'],
          ['Gesamtverbrauch', used('pv', q.h)],
        ],
        bars: [
          { v: q.own, c: 'var(--haus)' },
          { v: q.f.use, c },
        ],
      })),
      true,
      'kWh',
    )}
    <p>Von ${x.span} kamen ${num(x.aut)} % deines Stroms vom eigenen Dach. ${x.save != null ? `Das hat ${eur(x.save)} Stromkosten gespart, gerechnet mit dem jeweiligen Arbeitspreis.` : ''}</p>
    <details><summary>Als Tabelle</summary>${table(
      ['Monat', 'Selbst verbraucht', 'Eingespeist', 'Gesamtverbrauch', 'Gespart'],
      x.k.map(q => [mname(q.ym), used('pv', q.own), used('pv', q.f.use), used('pv', q.h), q.save != null ? eur(q.save) : '–']),
    )}</details></div>`
        : '<p class="mut">Für Eigenverbrauch und Ersparnis braucht es zusätzlich den Gesamtverbrauch im Haus und den Strombezug aus dem Netz.</p>';
    }
    $('v-detail').innerHTML = h + readings('pv', 'Ablesungen Einspeisung') + readings('haus', 'Ablesungen Gesamtverbrauch') + '</div>';
  }

  // --- Regenwasser: gespart ist das Trinkwasser, das sonst aus der Leitung gekommen wäre
  /**
   * Monatswerte und Summen zum Regenwasser: h Haus, g Garten, save gespartes Trinkwasser in Euro,
   * share Anteil des Regenwassers am Wasser im Haus in Prozent.
   */
  function rainSum() {
    const C = last12(['rhaus', 'rgarten'])
        .map(ym => {
          const h = M.rhaus.month?.(ym)?.use,
            g = M.rgarten.month?.(ym)?.use,
            w = M.wasser.month?.(ym)?.use,
            t = at(M.wasser.T, ym + '-15');
          return { ym, h, g, w, save: t ? ((h || 0) + (g || 0)) * net(t, t.ap) : null };
        })
        .filter(c => c.h != null || c.g != null),
      q = g => C.reduce((a, c) => a + (g(c) || 0), 0),
      W = C.filter(c => c.h != null && c.w != null);
    const wh = W.reduce((a, c) => a + c.h, 0),
      ww = W.reduce((a, c) => a + c.w, 0);
    return {
      C,
      h: q(c => c.h),
      g: q(c => c.g),
      save: C.every(c => c.save != null) ? q(c => c.save) : null,
      share: wh + ww ? (wh / (wh + ww)) * 100 : null,
    };
  }
  // Gibt es genug Ablesungen für eine Auswertung? Und der Hinweis, falls nicht.
  const rainOk = () => M.rhaus.R.length > 1 || M.rgarten.R.length > 1,
    rainNo = '<p class="mut">Für die Auswertung fehlen noch Ablesungen.</p>';

  /** Kennzahlen zum Regenwasser aus dem Ergebnis von rainSum(). */
  function rainFacts(x) {
    const t = x.C.length === 12 ? 'letzte 12 Monate' : `${x.C.length} erfasste Monate`;
    return `<div class="g3">${fact(num(x.h + x.g, 1) + ' m³', 'Regenwasser genutzt', t)}${x.save != null ? fact(eur(x.save), 'Trinkwasser gespart', t + ', mit MwSt.') : ''}${x.share != null ? fact(num(x.share) + ' %', 'des Wassers im Haus ist Regenwasser', t) : ''}</div>`;
  }

  /** Regenwasser-Abschnitt der Übersicht. */
  const rainCard = () =>
    `<section class="band"><div class="in"><h2>Das bringt die Zisterne</h2>${rainOk() ? rainFacts(rainSum()) : rainNo}<p><a href="#regen">Regenwasser im Detail</a></p></div></section>`;

  /** Seite „Regenwasser“. */
  function rainDetail() {
    let h = `<div class="in"><div class="row sb"><h2><span class="dot" style="--c:var(--regen)"></span>Regenwasser</h2><a href="#eingabe">Zählerstand eingeben</a></div>`;
    if (!rainOk()) h += rainNo;
    else {
      const x = rainSum(),
        t = at(M.wasser.T, today()),
        m = M.wasser;
      h +=
        rainFacts(x) +
        `<div><div class="row sb"><h3>Regenwasser pro Monat</h3><div class="leg"><span><span class="dot" style="--c:var(--rhaus)"></span>Haus</span><span><span class="dot" style="--c:var(--rgarten)"></span>Garten</span></div></div>
    ${chart(
      x.C.map(c => ({
        l: lab(c.ym),
        tip: [
          [mname(c.ym), used('rhaus', (c.h || 0) + (c.g || 0))],
          ['Haus', used('rhaus', c.h || 0), 'rhaus'],
          ['Garten', used('rgarten', c.g || 0), 'rgarten'],
        ],
        bars: [
          { v: c.h || 0, c: 'var(--rhaus)' },
          { v: c.g || 0, c: 'var(--rgarten)' },
        ],
      })),
      true,
      'm³',
    )}
    <details><summary>Als Tabelle</summary>${table(
      ['Monat', 'Haus', 'Garten', 'Trinkwasser gespart'],
      x.C.map(c => [mname(c.ym), used('rhaus', c.h || 0), used('rgarten', c.g || 0), c.save != null ? num(c.save, 2) + ' €' : '–']),
    )}</details></div>
    <p>${!t ? 'Lege einen Wassertarif an, um Ersparnis und Schmutzwasser zu sehen.' : t.rw === 1 ? `Für das Regenwasser im Haus fallen etwa ${eur((m.rainYear || 0) * t.ab)} Schmutzwasser im Jahr an. Sie sind in den Wasserkosten enthalten.` : t.rw === 0 ? 'Für das Regenwasser im Haus fällt laut Tarif kein Schmutzwasser an.' : `Noch offen: Berechnet deine Gemeinde Schmutzwasser für das Regenwasser im Haus? Das wären etwa ${eur((m.rainYear || 0) * t.ab)} im Jahr. Trage es unter <a href="#tarife">Tarife</a> beim Wasser ein.`}</p>`;
    }
    $('v-detail').innerHTML = h + readings('rhaus', 'Ablesungen Haus') + readings('rgarten', 'Ablesungen Garten') + '</div>';
  }

  /** Jahreskosten des aktuellen Wassertarifs nach Bestandteilen. m ist das Modell des Wasserzählers. */
  function waterParts(m) {
    const t = at(m.T, iso(m.last)),
      L = [
        ['Frischwasser, ' + used('wasser', m.year), eur(net(t, t.ap) * m.year)],
        ['Grundgebühr', eur(net(t, t.gp))],
        ['Schmutzwasser', eur(t.ab * m.year)],
      ];
    if (t.rw === 1) L.push(['Schmutzwasser für Regenwasser, ' + used('wasser', m.rainYear), eur(t.ab * m.rainYear)]);
    else if (t.rw == null && m.rainYear) L.push(['Schmutzwasser für Regenwasser', 'offen']);
    if (t.nw != null)
      L.push([
        'Niederschlagswasser' + (t.flaeche != null ? ', ' + num(t.flaeche, 1, 0) + ' m²' : ''),
        t.flaeche != null ? eur(t.nw * t.flaeche) : 'offen',
      ]);
    else if (t.extra == null) L.push(['Niederschlagswasser', 'offen']);
    if (t.extra) L.push(['Weitere Kosten', eur(t.extra)]);
    L.push([L.some(x => x[1] === 'offen') ? 'Summe ohne offene Posten' : 'Summe', eur(m.tCost(t))]);
    return `<div><h3>So setzen sich die Wasserkosten zusammen</h3><p class="sm mut">Tarif ab ${dat(t.from)}, mit deinem Verbrauch der letzten 365 Tage</p><dl style="max-width:640px">${L.map(x => `<div><dt>${x[0]}</dt><dd>${x[1]}</dd></div>`).join('')}</dl></div>`;
  }

  // --- Detailseiten für Strom, Gas und Wasser
  /** Liste der Ablesungen eines Zählers, neueste zuerst; ab der siebten eingeklappt. */
  function readings(s, title) {
    const m = M[s];
    const rows = m.R.map((r, i) => {
        const p = m.R[i - 1],
          n = p ? day(r.d) - day(p.d) : 0,
          x = p ? r.v - (p.neu ?? p.v) : 0;
        return [
          dat(r.d) + (r.neu != null ? ' (Zählertausch)' : ''),
          num(r.v, 4, 0),
          p ? used(s, x) : '–',
          p ? num(x / n, fine(s) ? 2 : 1) : '–',
          `<button class="lk" data-ed="readings|${esc(r.id)}" aria-label="Ablesung vom ${dat(r.d)} bearbeiten">Bearbeiten</button>`,
        ];
      }).reverse(),
      H = ['Datum', 'Zählerstand', 'Verbrauch', 'Pro Tag', ''];
    if (s === 'pv') H[2] = 'Einspeisung';
    return `<div><h3>${title}</h3>${rows.length ? table(H, rows.slice(0, 6), 'stack') + (rows.length > 6 ? `<details><summary>${rows.length - 6} ältere Ablesungen</summary>${table(H, rows.slice(6), 'stack')}</details>` : '') : '<p class="mut">Noch keine.</p>'}</div>`;
  }

  /** Seiten „Strom“, „Gas“ und „Wasser“: Verbrauch, Abrechnungsjahr und Jahreswerte. */
  function detail(s) {
    const m = M[s],
      e = $('v-detail');
    let h = `<div class="in"><div class="row sb"><h2><span class="dot" style="--c:var(--${s})"></span>${S[s].n}</h2><a href="#eingabe">Zählerstand eingeben</a></div>`;
    if (m.ok) {
      const ms = last12(),
        C = ms.map(ym => ({ ym, a: m.month(ym), b: m.month(addM(ym + '-01', -12).slice(0, 7)) })),
        q = C.slice(-3).filter(c => c.a && c.b),
        A = q.reduce((x, c) => x + c.a.use, 0),
        B = q.reduce((x, c) => x + c.b.use, 0),
        pc = B ? (A / B - 1) * 100 : 0,
        c = 'var(--' + s + ')',
        p = m.per,
        w = Math.max(p.total, p.paid || 0);
      h += `<div><div class="row sb"><h3>${q.length === 3 ? `Zuletzt ${Math.abs(pc) < 3 ? 'etwa so viel' : num(Math.abs(pc)) + ' % ' + (pc > 0 ? 'mehr' : 'weniger')} verbraucht ${Math.abs(pc) < 3 ? 'wie' : 'als'} im Vorjahr (${MON[q[0].ym.slice(5) - 1]} bis ${MON[q[2].ym.slice(5) - 1]})` : 'Verbrauch pro Monat'}</h3><div class="leg"><span><span class="dot pv" style="--c:${c}"></span>Vorjahresmonat</span><span><span class="dot" style="--c:${c}"></span>Letzte 12 Monate</span></div></div>
    ${chart(
      C.map(x => ({
        l: lab(x.ym),
        tip: [
          [mname(x.ym), x.a ? used(s, x.a.use) : 'keine Werte', s],
          ['Vorjahr', x.b ? used(s, x.b.use) : 'keine Werte'],
          ['Kosten', x.a ? eur(x.a.cost) : '–'],
        ],
        bars: [
          { v: x.b?.use || 0, c, cls: 'pv' },
          { v: x.a?.use || 0, c },
        ],
      })),
      false,
      S[s].u,
    )}
    <details><summary>Als Tabelle</summary>${table(
      ['Monat', 'Verbrauch', 'Vorjahr', 'Kosten'],
      C.map(x => [mname(x.ym), x.a ? used(s, x.a.use) : '–', x.b ? used(s, x.b.use) : '–', x.a ? eur(x.a.cost) : '–']),
    )}</details></div>
    <div class="g2"><div class="stack0"><h3>Abrechnung ${dat(p.from)} bis ${dat(p.to)}</h3>${p.gap ? '<p class="mut">Für den Beginn dieses Zeitraums fehlen Ablesungen.</p>' : `<div><p class="row sb"><span>Kosten${p.rest ? ' (blasser Teil: Prognose ab ' + dat(iso(m.last)) + ')' : ''}</span><b>${eur(p.total)}</b></p><div class="hb" style="--c:${c}"><span style="width:${(p.known / w) * 100}%"></span>${p.rest ? `<span class="pv" style="width:${(p.rest / w) * 100}%"></span>` : ''}</div>${p.paid != null ? `<p class="row sb"><span>Abschläge im Zeitraum</span><b>${eur(p.paid)}</b></p><div class="hb" style="--c:var(--mut)"><span style="width:${(p.paid / w) * 100}%"></span></div><p class="big">${result(p)[1]} ${result(p)[0]}</p>${p.planned ? `<p class="sm mut">Die Schlussrechnung ist die letzte Rate. Planmäßig trägt sie etwa ${eur(p.planned)}, ${p.paid >= p.total ? 'hier ergibt sich stattdessen ein Guthaben.' : p.planned > p.total - p.paid + 1 ? 'hier fällt sie niedriger aus.' : p.planned < p.total - p.paid - 1 ? 'hier fällt sie höher aus.' : 'das passt genau.'}</p>` : ''}` : ''}</div>`}
    ${s === 'wasser' && openW(m) ? `<p class="sm mut">${openW(m)}</p>` : ''}</div>
    <div class="stack0"><h3>Auf ein Jahr gerechnet</h3><dl><div><dt>Verbrauch, letzte 365 Tage</dt><dd>${used(s, m.year)}</dd></div>${s === 'gas' ? `<div><dt>Entspricht</dt><dd>${num(m.year * at(m.T, iso(m.last)).z * at(m.T, iso(m.last)).bw)} kWh</dd></div>` : ''}<div><dt>Durchschnitt pro Tag</dt><dd>${num(m.year / 365, 2)} ${S[s].u}</dd></div><div><dt>Kosten, nächste 12 Monate</dt><dd>${eur(m.next)}</dd></div>${m.pay ? `<div><dt>Passender Abschlag</dt><dd>${eur(m.fit)}</dd></div><div><dt>Aktueller Abschlag</dt><dd>${eur(m.pay.amount)}</dd></div>` : ''}</dl></div></div>`;
    } else h += `<p class="mut">Für die Auswertung fehlen noch Ablesungen oder ein Tarif.</p>`;
    if (s === 'wasser' && m.ok) h += waterParts(m);
    e.innerHTML = h + readings(s, 'Ablesungen') + '</div>';
  }

  // --- Tarife und Abschläge
  // Zahlweisen der Abschläge. Die Schlüssel sind die Raten im Jahr, erlaubt sind dieselben wie in clean() in src/app.php.
  const PAYN = {
    12: '12 im Jahr',
    11: '11 im Jahr und Schlussrechnung',
    6: '6 im Jahr',
    4: '4 im Jahr',
    3: '3 im Jahr und Schlussrechnung',
  };

  /** Seite „Tarife“: alle Tarife und Abschläge je Bereich. */
  function tariffs() {
    const now = today();
    $('v-tarife').innerHTML =
      `<div class="in"><div><h2>Tarife und Abschläge</h2><p class="mut">Jeder Eintrag gilt ab seinem Datum, bis der nächste beginnt. Bei einer Preisänderung legst du einen neuen Tarif an, alte Kosten bleiben so richtig berechnet.</p></div>${[
        'strom',
        'pv',
        'gas',
        'wasser',
      ]
        .filter(on)
        .map(s => {
          const m = M[s],
            cur = m.T.filter(t => t.from <= now).at(-1),
            cp = m.P.filter(t => t.from <= now).at(-1),
            tag = (t, c) =>
              t.prov
                ? ' <span class="stat bad">vorläufig</span>'
                : t === c
                  ? ' <span class="stat">aktuell</span>'
                  : t.from > now
                    ? ' <span class="stat">geplant</span>'
                    : '',
            b = (c, t) => `<button class="lk" data-ed="${c}|${esc(t.id)}">Bearbeiten</button>`;
          const H =
            s === 'wasser'
              ? [
                  'Gültig ab',
                  'Versorger',
                  'Frischwasser',
                  'Schmutzwasser',
                  'Grundgebühr',
                  'Niederschlag und Weiteres',
                  'Kosten im Jahr',
                  '',
                ]
              : ['Gültig ab', 'Anbieter', 'Arbeitspreis', 'Grundpreis', 'Kosten im Jahr', ''];
          if (s === 'pv')
            return `<div class="util stack0"><div class="row sb"><h3><span class="dot" style="--c:var(--pv)"></span>PV-Einspeisevergütung</h3><button class="pri" data-new="tariffs|pv">Neue Vergütung</button></div>${
              m.T.length
                ? table(
                    ['Gültig ab', 'Notiz', 'Vergütung', 'Einnahmen im Jahr', ''],
                    [...m.T]
                      .reverse()
                      .map(t => [
                        dat(t.from) + tag(t, cur),
                        esc(t.name) || '–',
                        num(t.ap, 2) + ' ct/kWh',
                        m.year != null ? eur((m.year * t.ap) / 100) : '–',
                        b('tariffs', t),
                      ]),
                    'stack',
                  )
                : '<p class="mut">Noch offen.</p>'
            }</div>`;
          return `<div class="util stack0"><div class="row sb"><h3><span class="dot" style="--c:var(--${s})"></span>${S[s].n}</h3><div class="row"><button class="pri" data-new="tariffs|${s}">Neuer Tarif</button><button data-new="payments|${s}">Neuer Abschlag</button></div></div>
  ${
    m.T.length
      ? table(
          H,
          [...m.T].reverse().map(t => {
            const y = m.tCost ? eur(m.tCost(t)) : '–',
              a = [dat(t.from) + tag(t, cur), esc(t.name) || '–'];
            return s === 'wasser'
              ? [
                  ...a,
                  num(net(t, t.ap), 2) + ' €/m³',
                  num(t.ab, 2) + ' €/m³',
                  num(net(t, t.gp), 2) + ' €/Jahr',
                  (t.nw != null ? t.flaeche == null : t.extra == null)
                    ? 'offen'
                    : num((t.nw || 0) * (t.flaeche || 0) + (t.extra || 0), 2) + ' €/Jahr',
                  y,
                  b('tariffs', t),
                ]
              : [...a, num(t.ap, 2) + ' ct/kWh', num(t.gp, 2) + ' €/Monat', y, b('tariffs', t)];
          }),
          'stack',
        )
      : '<p class="mut">Noch kein Tarif.</p>'
  }
  ${
    m.P.length
      ? table(
          ['Abschlag ab', 'Betrag', 'Zahlweise', ''],
          [...m.P].reverse().map(p => [dat(p.from) + tag(p, cp), num(p.amount, 2) + ' €', PAYN[p.n] || p.n, b('payments', p)]),
          'stack',
        )
      : '<p class="mut">Noch kein Abschlag.</p>'
  }
  <p class="sm">Abrechnungsjahr beginnt am ${dat('x-' + start(s)).replace('.x', '.')} <button class="lk" data-new="settings|${s}">Ändern</button></p></div>`;
        })
        .join(
          '',
        )}<p class="sm mut">„Kosten im Jahr“ rechnet jeden Tarif mit deinem Verbrauch der letzten 365 Tage. Alle Preise sind hier einschließlich MwSt. angezeigt.</p></div>`;
  }

  /** Beginn des Abrechnungsjahres als MM-TT, ohne Einstellung der 1. Januar. */
  const start = s => D.settings?.[s] || '01-01';

  // --- Angebotsvergleich
  /** same(): gleiche Namen trotz Groß- und Kleinschreibung. edited: Verbrauch von Hand geändert, je Bereich. */
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase(),
    edited = {};

  /** Eigener Jahresverbrauch in kWh oder null. Gas wird mit Brennwert und Zustandszahl des eigenen Tarifs umgerechnet. */
  const ownUse = s => {
    const m = M[s];
    if (m.year == null) return null;
    if (s === 'strom') return m.year;
    const t = at(m.T, iso(m.last));
    return t ? m.year * t.z * t.bw : null;
  };

  /**
   * Seite „Vergleich“: stellt Angebote neben den eigenen Tarif. Bezug ist der letzte eigene Tarif,
   * auch wenn er erst noch beginnt. y1 sind die Kosten im ersten Jahr mit Bonus, y2 die ab dem zweiten.
   */
  function compare() {
    for (const s of ['strom', 'gas']) {
      const box = document.querySelector(`[data-v=${s}]`);
      box.hidden = !on(s);
      if (!on(s)) continue;
      const own = ownUse(s),
        i = $('c-' + s),
        u = $('u-' + s),
        R = $('r-' + s),
        m = M[s],
        c = `var(--${s})`,
        two = $('c-sort').value === '2';
      if (!edited[s] && document.activeElement !== i) i.value = own != null ? Math.round(own) : '';
      const kwh = edited[s] || own == null ? parse(i.value, own) : own;
      u.innerHTML =
        own == null
          ? 'Sobald es genug Ablesungen gibt, steht hier dein eigener Verbrauch.'
          : `Deine letzten 365 Tage: ${num(own)} kWh.${edited[s] ? ` <button class="lk" data-use="${s}">Wieder übernehmen</button>` : ''}`;
      if (!(kwh > 0)) {
        R.innerHTML = '<p class="mut">Gib einen Jahresverbrauch ein.</p>';
        continue;
      }
      const mk = (x, gp) => {
          const y = (x.ap / 100) * kwh + gp * 12;
          return { ...x, gp, y2: y, y1: y - (x.bonus || 0) };
        },
        now = today(),
        cur = m.T.filter(t => t.from <= now).at(-1);
      const mine = m.T.filter(t => t === cur || t.from > now).map(t => ({ ...mk(t, t.gp), own: t })),
        base = mine.at(-1),
        offers = D.offers.filter(o => o.s === s).map(o => mk(o, (o.gp * o.je) / 12)),
        k = two ? 'y2' : 'y1',
        L = [...mine, ...offers].sort((a, b) => a[k] - b[k]),
        mx = Math.max(...L.map(x => x.y2), 1);
      const nm = x => (x.own ? `Dein Tarif ab ${dat(x.own.from)}` : esc(x.name)),
        best = [...offers].sort((a, b) => a[k] - b[k])[0],
        d = best && base ? best[k] - base[k] : null,
        when = two ? 'ab dem zweiten Jahr' : 'im ersten Jahr';
      const diff = x => {
        if (!base) return '–';
        if (x === base) return 'Bezug';
        const q = x[k] - base[k];
        return Math.abs(q) < 0.5 ? 'gleich' : (q > 0 ? '+' : '−') + eur(Math.abs(q));
      };
      const info = x =>
        x.own
          ? [x.own.name, x.own.prov ? 'vorläufig' : '']
          : [
              x.garantie != null ? `Preisgarantie ${num(x.garantie, 0)} Monate` : '',
              x.laufzeit != null ? `Laufzeit ${num(x.laufzeit, 0)} Monate` : '',
              x.notiz,
            ];
      let h = '';
      if (!offers.length) h += '<p class="mut">Noch keine Angebote eingetragen.</p>';
      else if (d != null)
        h += `<p class="big" style="font-size:24px">${d < -0.5 ? `${esc(best.name)} ist ${when} ${eur(-d)} günstiger als dein Tarif` : d > 0.5 ? `Kein Angebot ist ${when} günstiger als dein Tarif` : `${esc(best.name)} kostet ${when} gleich viel wie dein Tarif`}</p>`;
      if (base?.own.prov)
        h += `<p class="note"><b>Bezug vorläufig:</b> Dein Tarif ab ${dat(base.own.from)} ist noch nicht bestätigt. Der Unterschied ist deshalb nur ein Anhaltspunkt.</p>`;
      if (L.length)
        h += `<div class="leg">${mine.length ? '<span><span class="dot" style="--c:var(--mut)"></span>Dein Tarif</span>' : ''}${offers.length ? `<span><span class="dot" style="--c:${c}"></span>Angebot</span>` : ''}${!two && offers.some(x => x.bonus) ? `<span><span class="dot pv" style="--c:${c}"></span>Bonus, fällt ab dem zweiten Jahr weg</span>` : ''}</div>
   <div>${L.map(x => `<div class="ob"><span>${nm(x)}</span><div class="hb" style="--c:${x.own ? 'var(--mut)' : c}"><span style="width:${(Math.max(0, x[k]) / mx) * 100}%"></span>${!two && x.bonus ? `<span class="pv" style="width:${(Math.min(x.bonus, x.y2) / mx) * 100}%"></span>` : ''}</div><b>${eur(x[k])}</b></div>`).join('')}</div>
   ${table(
     ['Tarif', 'Arbeitspreis', 'Grundpreis', 'Bonus', 'Erstes Jahr', 'Ab 2. Jahr', 'Unterschied', 'Abschlag', ''],
     L.map(x => [
       `<b>${nm(x)}</b>${info(x)
         .filter(Boolean)
         .map(t => `<br><span class="sm mut">${esc(t)}</span>`)
         .join('')}`,
       num(x.ap, 2) + ' ct/kWh',
       num(x.gp, 2) + ' €/Monat',
       x.bonus ? num(x.bonus, 2, 0) + ' €' : '–',
       eur(x.y1),
       eur(x.y2),
       diff(x),
       eur(x.y2 / 12),
       x.own
         ? ''
         : `<button class="lk" data-ed="offers|${x.id}" aria-label="${esc(x.name)} bearbeiten">Bearbeiten</button><button class="lk" data-take="${x.id}" aria-label="${esc(x.name)} als eigenen Tarif übernehmen">Übernehmen</button>`,
     ]),
     'stack cmp',
   )}
   <p class="sm mut">„Unterschied“ bezieht sich auf die Kosten ${when}${base ? ` und auf deinen Tarif ab ${dat(base.own.from)}` : ''}. „Abschlag“ ist ein Zwölftel der Jahreskosten ohne Bonus.</p>`;
      R.innerHTML = h;
    }
  }
  $('v-vergleich').addEventListener('input', e => {
    const s = e.target.id.slice(2);
    if (s === 'strom' || s === 'gas') edited[s] = !!e.target.value.trim();
    compare();
  });
  $('v-vergleich').addEventListener('click', e => {
    const b = e.target.closest('[data-use],[data-take]');
    if (!b) return;
    if (b.dataset.use) {
      edited[b.dataset.use] = false;
      compare();
      return;
    }
    // Ein noch vorläufiger letzter Tarif ist ein Platzhalter und wird durch das Angebot ersetzt.
    const o = D.offers.find(x => x.id === +b.dataset.take),
      l = M[o.s].T.at(-1),
      pre = { name: o.name, ap: o.ap, gp: Math.round(((o.gp * o.je) / 12) * 1e4) / 1e4, prov: 0 };
    openDlg('tariffs', o.s, l?.prov ? l.id : null, pre);
  });

  // --- Eingabefenster
  /**
   * Felder des Eingabefensters für Tabelle c und Bereich s.
   * k: Feldname, l: Beschriftung, opt: darf leer sein, o: Auswahl,
   * t: Art (n Zahl, t Text, date Datum, sel Auswahlliste, chk Kästchen)
   */
  function fields(c, s) {
    const d = { k: 'from', l: 'Gültig ab', t: 'date' };
    if (c === 'readings')
      return [
        { k: 'd', l: 'Ablesedatum', t: 'date' },
        { k: 'v', l: `Zählerstand (${S[s].u})`, t: 'n' },
        { k: 'neu', l: 'Nur bei Zählertausch: Startwert des neuen Zählers', t: 'n', opt: 1 },
      ];
    if (c === 'payments') return [d, { k: 'amount', l: 'Betrag je Abschlag (€)', t: 'n' }, { k: 'n', l: 'Zahlweise', t: 'sel', o: PAYN }];
    if (c === 'settings') return [{ k: 'day', l: 'Ein Datum, an dem dein Abrechnungsjahr beginnt (das Jahr ist egal)', t: 'date' }];
    if (c === 'offers')
      return [
        { k: 'name', l: 'Anbieter und Tarif', t: 't' },
        { k: 'ap', l: 'Arbeitspreis, brutto inklusive aller Steuern (ct/kWh)', t: 'n' },
        { k: 'gp', l: 'Grundpreis, brutto (€)', t: 'n' },
        { k: 'je', l: 'Der Grundpreis gilt', t: 'sel', o: { 1: 'pro Jahr', 12: 'pro Monat' } },
        { k: 'bonus', l: 'Einmaliger Bonus, alle zusammen (€)', t: 'n', opt: 1 },
        { k: 'garantie', l: 'Preisgarantie (Monate)', t: 'n', opt: 1 },
        { k: 'laufzeit', l: 'Vertragslaufzeit (Monate)', t: 'n', opt: 1 },
        { k: 'notiz', l: 'Notiz', t: 't', opt: 1 },
      ];
    const pv = { k: 'prov', l: 'Vorläufig, Preis noch nicht bestätigt', t: 'chk', opt: 1 },
      a = { k: 'name', l: s === 'wasser' ? 'Versorger' : 'Anbieter', t: 't', opt: 1 };
    if (s === 'pv') return [d, { k: 'ap', l: 'Einspeisevergütung (ct/kWh)', t: 'n' }, { k: 'name', l: 'Notiz', t: 't', opt: 1 }, pv];
    return s === 'wasser'
      ? [
          d,
          a,
          { k: 'ap', l: 'Frischwasser (€/m³)', t: 'n' },
          { k: 'gp', l: 'Grundgebühr (€ im Jahr)', t: 'n' },
          { k: 'mwst', l: 'MwSt. auf Frischwasser und Grundgebühr (%), leer = Preise sind schon brutto', t: 'n', opt: 1 },
          { k: 'ab', l: 'Schmutzwasser, zu zahlender Betrag (€/m³)', t: 'n' },
          { k: 'nw', l: 'Niederschlagswasser (€ je m² im Jahr)', t: 'n', opt: 1 },
          { k: 'flaeche', l: 'Versiegelte Fläche (m²)', t: 'n', opt: 1 },
          {
            k: 'rw',
            l: 'Schmutzwasser auch für Regenwasser im Haus?',
            t: 'sel',
            o: { '': 'Noch offen', 1: 'Ja, wird berechnet', 0: 'Nein' },
            opt: 1,
          },
          { k: 'extra', l: 'Weitere Jahreskosten (€)', t: 'n', opt: 1 },
          pv,
        ]
      : [
          d,
          a,
          { k: 'ap', l: 'Arbeitspreis, brutto inklusive aller Steuern (ct/kWh)', t: 'n' },
          { k: 'gp', l: 'Grundpreis, brutto (€ im Monat)', t: 'n' },
          ...(s === 'gas'
            ? [
                { k: 'bw', l: 'Brennwert (kWh/m³)', t: 'n' },
                { k: 'z', l: 'Zustandszahl', t: 'n' },
              ]
            : []),
          pv,
        ];
  }

  /**
   * Öffnet das Eingabefenster zum Anlegen oder Bearbeiten.
   * @param c   Tabelle: readings, tariffs, payments, offers oder settings (Beginn des Abrechnungsjahres)
   * @param s   Bereich; beim Bearbeiten ergibt er sich aus dem Eintrag
   * @param id  Eintrag, der bearbeitet wird
   * @param pre vorausgefüllte Werte, wenn ein Angebot als Tarif übernommen wird
   */
  function openDlg(c, s, id, pre) {
    const old = id ? D[c].find(x => x.id === +id) : null;
    if (id && !old) return;
    id = old ? old.id : null;
    s = s || old.s;
    const tpl = {
        ...(old ||
          (c === 'tariffs'
            ? { ...M[s].T.at(-1), from: today(), prov: 0 }
            : c === 'payments'
              ? { n: 12, ...M[s].P.at(-1), from: today(), amount: null }
              : c === 'settings'
                ? { day: today().slice(0, 5) + start(s) }
                : c === 'offers'
                  ? { je: 12 }
                  : {})),
        ...pre,
      },
      F = fields(c, s),
      what = {
        offers: 'Angebot',
        readings: 'Ablesung',
        tariffs: s === 'pv' ? 'Vergütung' : 'Tarif',
        payments: 'Abschlag',
        settings: 'Abrechnungsjahr',
      }[c];
    dlg = { c, s, id };
    const val = f => (f.t === 'n' ? (tpl[f.k] == null ? '' : String(tpl[f.k]).replace('.', ',')) : (tpl[f.k] ?? ''));
    $('dlg').innerHTML =
      `<form class="stack0" novalidate><h3 id="dlgh">${S[s].n}: ${what} ${pre ? 'aus Angebot übernehmen' : old || c === 'settings' ? 'bearbeiten' : 'anlegen'}</h3>${pre ? `<p class="sm mut">${old ? `Ersetzt den vorläufigen Tarif ab ${dat(old.from)}. ` : ''}Prüfe das Startdatum und die Preise laut Vertragsbestätigung.${s === 'gas' ? ' Brennwert und Zustandszahl stammen aus deinem letzten Tarif.' : ''}</p>` : ''}${F.map(
        f =>
          f.t === 'chk'
            ? `<label class="ck"><input id="d-${f.k}" type="checkbox"${val(f) ? ' checked' : ''}>${f.l}</label>`
            : `<label>${f.l}${
                f.t === 'sel'
                  ? `<select id="d-${f.k}">${Object.keys(f.o)
                      .reverse()
                      .map(n => `<option value="${n}"${n === String(val(f)) ? ' selected' : ''}>${f.o[n]}</option>`)
                      .join('')}</select>`
                  : `<input id="d-${f.k}" type="${f.t === 'date' ? 'date' : 'text'}" ${f.t === 'n' ? 'inputmode="decimal"' : ''} autocomplete="off" value="${esc(val(f))}">`
              }</label>`,
      ).join(
        '',
      )}<p class="err" id="d-err" role="alert"></p><div class="row"><button class="pri">Speichern</button><button type="button" id="d-x">Abbrechen</button>${old && !pre ? '<button type="button" class="lk" id="d-del">Löschen</button>' : ''}</div></form>`;
    const el = $('dlg');
    if (!el.open) el.showModal();
    $('d-x').onclick = () => el.close();
    if (old && !pre)
      $('d-del').onclick = () => {
        el.close();
        del(c, old);
      };
    el.querySelector('form').onsubmit = async ev => {
      ev.preventDefault();
      const o = c === 'settings' ? {} : c === 'tariffs' && s === 'pv' ? { s, gp: 0 } : { s },
        E = t => ($('d-err').textContent = t);
      for (const f of F) {
        if (f.t === 'chk') {
          o[f.k] = +$('d-' + f.k).checked;
          continue;
        }
        const r = $('d-' + f.k).value.trim();
        if (!r) {
          if (!f.opt) return E(`Bitte ausfüllen: ${f.l}`);
          if (f.t !== 't') continue;
        }
        if (f.t === 'n') {
          const n = parse(r, c === 'readings' ? (old?.v ?? null) : null);
          if (!(n >= 0)) return E(`Keine gültige Zahl: ${f.l}`);
          o[f.k] = n;
        } else o[f.k] = f.t === 'sel' ? +r : r;
      }
      if (c === 'offers') {
        if (D[c].some(x => x.s === s && x.id !== id && same(x.name, o.name))) return E('Ein Angebot mit diesem Namen gibt es schon.');
      } else if (c !== 'settings' && D[c].some(x => x.s === s && x.id !== id && (x.from ?? x.d) === (o.from ?? o.d)))
        return E('Für dieses Datum gibt es schon einen Eintrag.');
      if (c === 'readings') {
        const e = check(s, o.d, o.v, id, o.neu);
        if (e) return E(e);
      }
      try {
        await save(c, c === 'settings' ? { s, start: o.day.slice(5) } : { ...o, id });
        el.close();
        toast('Gespeichert.');
      } catch (e) {
        E(e.message);
      }
    };
  }
  $('dlg').addEventListener('close', () => {
    dlg = null;
    $('dlg').innerHTML = '';
  });

  // --- Ablesung prüfen
  /**
   * Prüft eine Ablesung: nicht in der Zukunft und zwischen den Nachbarwerten.
   * id ist der Eintrag, der gerade bearbeitet wird und deshalb nicht mitzählt.
   * @returns Fehlertext oder leerer Text
   */
  function check(s, d, v, id, neu) {
    const o = M[s].R.filter(r => r.id !== id),
      p = o.filter(r => r.d < d).at(-1),
      n = o.find(r => r.d > d);
    if (d > today()) return 'Das Ablesedatum liegt in der Zukunft.';
    if (p && v < (p.neu ?? p.v)) return `${S[s].n}: Der Stand liegt unter dem vom ${dat(p.d)} (${num(p.neu ?? p.v, 4, 0)}).`;
    if (n && (neu ?? v) > n.v) return `${S[s].n}: Der Stand liegt über dem vom ${dat(n.d)} (${num(n.v, 4, 0)}).`;
    return '';
  }

  /** Gewähltes Ablesedatum, sonst heute. */
  const edate = () => (dateEdited && $('e-datum').value) || today();

  /** Aktualisiert unter jedem Zählerfeld den Hinweis mit letztem Stand, Verbrauch oder Fehler. */
  function hints() {
    if (!M.strom) return;
    const d = edate();
    document.querySelectorAll('[data-g]').forEach(g => (g.hidden = ![...g.querySelectorAll('[data-z]')].some(z => on(z.dataset.z))));
    for (const s of Z) {
      document.querySelector(`[data-z=${s}]`).hidden = !on(s);
      const r = M[s].R.filter(x => x.d < d).at(-1),
        h = $('h-' + s),
        t = $('e-' + s).value;
      h.className = 'sm mut';
      if (!r) {
        h.textContent = 'Noch keine frühere Ablesung.';
        continue;
      }
      const base = r.neu ?? r.v;
      if (!t.trim()) {
        h.textContent = `Zuletzt ${num(base, 4, 0)} am ${dat(r.d)}`;
        continue;
      }
      const v = parse(t, base),
        e = isNaN(v) ? 'Das ist keine gültige Zahl.' : check(s, d, v, M[s].R.find(x => x.d === d)?.id);
      if (e) {
        h.className = 'sm err';
        h.textContent = e;
        continue;
      }
      const n = day(d) - day(r.d),
        q = (v - base) / n,
        m = M[s],
        ly = m.sum && day(r.d) - 365 >= m.first ? m.sum(day(r.d) - 365, day(d) - 365) / n : null,
        ex = M[s].R.some(x => x.d === d);
      h.textContent = `${used(s, v - base)} seit ${dat(r.d)}, ${num(q, fine(s) ? 2 : 1)} pro Tag${ly != null ? ` (Vorjahr ${num(ly, fine(s) ? 2 : 1)})` : ''}.${ex ? ' Ersetzt die Ablesung von diesem Tag.' : ''}`;
    }
  }
  // Formular „Zählerstände eingeben“: erst alles prüfen, dann gemeinsam speichern
  $('ef').addEventListener('input', e => {
    if (e.target.id === 'e-datum') dateEdited = true;
    $('e-err').textContent = '';
    hints();
  });
  $('ef').onsubmit = async ev => {
    ev.preventDefault();
    const d = edate(),
      E = t => ($('e-err').textContent = t),
      W = [];
    for (const s of Z) {
      const t = $('e-' + s).value;
      if (!on(s) || !t.trim()) continue;
      const r = M[s].R.filter(x => x.d < d).at(-1),
        v = parse(t, r ? (r.neu ?? r.v) : null);
      if (!(v >= 0)) return E(`${S[s].n}: Das ist keine gültige Zahl.`);
      const e = check(s, d, v, M[s].R.find(x => x.d === d)?.id);
      if (e) return E(e);
      W.push([s, v]);
    }
    if (!W.length) return E('Bitte trage mindestens einen Zählerstand ein.');
    try {
      await save('readings', ...W.map(([s, v]) => ({ ...M[s].R.find(x => x.d === d), s, d, v })));
      for (const [s] of W) $('e-' + s).value = '';
      dateEdited = false;
      $('e-datum').value = today();
      location.hash = 'uebersicht';
      toast(`${W.map(x => S[x[0]].n).join(', ')} zum ${dat(d)} gespeichert.`);
    } catch (e) {
      E(e.message + ' Deine Eingaben stehen noch in den Feldern.');
    }
  };

  // --- Einstellungen: Passwort und Bereiche
  $('pf').onsubmit = async ev => {
    ev.preventDefault();
    const E = t => ($('pw-err').textContent = t),
      o = $('pw-old').value,
      n = $('pw-new').value;
    E('');
    if (!o) return E('Bitte gib dein bisheriges Passwort ein.');
    if (n.length < 12) return E('Das neue Passwort braucht mindestens 12 Zeichen.');
    if (n !== $('pw-new2').value) return E('Die beiden neuen Passwörter sind verschieden.');
    try {
      await api({ op: 'password', old: o, new: n });
      $('pf').reset();
      toast('Passwort geändert.');
    } catch (e) {
      E(e.message);
    }
  };
  // Schalter auf der Seite „Einstellungen“: Name und Erklärung je Bereich
  const MODS = {
    strom: ['Strom', 'Netzbezug, Tarife und Abschläge'],
    pv: ['PV', 'Einspeisung, Vergütung und Eigenverbrauch'],
    gas: ['Gas', 'Verbrauch, Tarife und Abschläge'],
    wasser: ['Wasser', 'Frischwasser, Abwasser und Abschläge'],
    regen: ['Regenwasser', 'Zisterne mit Zählern für Haus und Garten'],
  };

  /** Zeigt die Schalter der Bereiche im aktuellen Zustand. */
  function mods() {
    const e = $('mods');
    if (!e.children.length)
      e.innerHTML = Object.entries(MODS)
        .map(
          ([s, [n, t]]) =>
            `<label class="sw"><input type="checkbox" role="switch" id="m-${s}"><span>${n}<br><span class="sm mut">${t}</span></span></label>`,
        )
        .join('');
    for (const s in MODS) $('m-' + s).checked = on(s);
  }
  $('mods').addEventListener('change', async e => {
    const s = e.target.id.slice(2);
    try {
      await api({ op: 'modules', modules: { [s]: e.target.checked ? 1 : 0 } });
      toast(`${MODS[s][0]} ist ${on(s) ? 'eingeschaltet' : 'ausgeblendet'}.`);
    } catch (x) {
      mods();
      oops(x);
    }
  });

  // --- Ansicht
  /** Aktuelle Seite aus der Adresse. Unbekannte und ausgeschaltete Seiten führen zur Übersicht. */
  const view = () => {
    const h = location.hash.slice(1);
    return VIEWS.includes(h) && (!D.modules || (h === 'vergleich' ? on('strom') || on('gas') : !S[h] || on(h))) ? h : 'uebersicht';
  };

  /**
   * Rechnet alle Modelle neu und zeichnet die aktuelle Seite. Solange noch Daten fehlen,
   * bleibt der Ladehinweis stehen.
   */
  function render() {
    const v = view();
    document.querySelectorAll('nav a').forEach(a => {
      const s = a.hash.slice(1);
      a.hidden = s === 'vergleich' ? !on('strom') && !on('gas') : !!S[s] && !on(s);
      a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    });
    $('hier').textContent = document.querySelector('nav [aria-current]')?.textContent ?? '';
    const ready = Object.values(D).every(Boolean);
    $('load').hidden = ready;
    for (const x of ['uebersicht', 'eingabe', 'tarife', 'vergleich', 'einstellungen']) $('v-' + x).hidden = !ready || v !== x;
    $('v-detail').hidden = !ready || !S[v];
    if (!ready) return;
    // Rückwärts, weil das Modell für Wasser das des Regenwassers im Haus braucht
    for (const s of [...Z].reverse()) M[s] = model(s, D.readings, D.tariffs, D.payments, start(s), s === 'wasser' ? M.rhaus : null);
    $('tip').hidden = true;
    if (v === 'uebersicht') overview();
    else if (v === 'tarife') tariffs();
    else if (v === 'vergleich') compare();
    else if (v === 'einstellungen') mods();
    else if (v === 'pv') pvDetail();
    else if (v === 'regen') rainDetail();
    else if (S[v]) detail(v);
    else {
      if (!dateEdited && document.activeElement !== $('e-datum')) $('e-datum').value = today();
      hints();
    }
  }
  // Menü-Knopf auf kleinen Displays
  const menu = o => $('menu').setAttribute('aria-expanded', o),
    menuOpen = () => $('menu').getAttribute('aria-expanded') === 'true';
  $('menu').onclick = () => menu(!menuOpen());
  document.addEventListener('click', e => {
    if (menuOpen() && !e.target.closest('#menu') && (e.target.closest('nav a') || !e.target.closest('.top'))) menu(false);
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && menuOpen()) {
      menu(false);
      $('menu').focus();
    }
  });
  // Seitenwechsel
  addEventListener('hashchange', () => {
    menu(false);
    render();
    scrollTo(0, 0);
  });
  addEventListener('click', e => {
    // Knöpfe „Bearbeiten“ (data-ed="Tabelle|id") und „Neu“ (data-new="Tabelle|Bereich") auf allen Seiten
    const b = e.target.closest('[data-ed],[data-new]');
    if (!b) return;
    const [c, x] = (b.dataset.ed || b.dataset.new).split('|');
    b.dataset.ed ? openDlg(c, null, x) : openDlg(c, x);
  });

  /** Zeigt die Werte einer Diagrammsäule, mit der Maus oder per Tastatur. */
  const tip = e => {
    const c = e.target.closest?.('.col'),
      t = $('tip');
    if (!c) {
      t.hidden = true;
      return;
    }
    t.replaceChildren(
      ...JSON.parse(c.dataset.tip).map(([a, b, k]) => {
        const p = document.createElement('div'),
          w = document.createElement('b');
        if (k) {
          const o = document.createElement('span');
          o.className = 'dot';
          o.style.cssText = `--c:var(--${k});height:3px;vertical-align:middle`;
          p.append(o);
        }
        w.textContent = b;
        p.append(w, ' ' + a);
        return p;
      }),
    );
    t.hidden = false;
    const r = c.getBoundingClientRect(),
      w = t.offsetWidth;
    t.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    t.style.top = Math.max(8, r.top - t.offsetHeight + 30) + 'px';
  };
  addEventListener('pointerover', tip);
  addEventListener('focusin', tip);
  addEventListener('scroll', () => ($('tip').hidden = true), { passive: true });

  // --- Sicherung einspielen
  // Ohne vorhandene Daten entfällt die Frage, ob ergänzt oder ersetzt werden soll.
  $('imp').onclick = () => {
    const el = $('dlg'),
      n = (D.readings?.length || 0) + (D.tariffs?.length || 0) + (D.payments?.length || 0);
    dlg = {};
    el.innerHTML = `<form class="stack0" novalidate><h3 id="dlgh">Sicherung einspielen</h3>${n ? '<label class="ck"><input type="radio" name="mode" id="d-merge" checked>Ergänzen: Vorhandene Einträge bleiben unverändert</label><label class="ck"><input type="radio" name="mode" id="d-all">Alles ersetzen: Vorhandene Daten werden gelöscht</label>' : '<p>Wähle die JSON-Datei mit deinen Daten.</p>'}<label>Datei<input type="file" id="d-file" accept=".json,application/json"></label><p class="err" id="d-err" role="alert"></p><div class="row"><button class="pri">Einspielen</button><button type="button" id="d-x">Abbrechen</button></div></form>`;
    el.showModal();
    $('d-x').onclick = () => el.close();
    el.querySelector('form').onsubmit = async ev => {
      ev.preventDefault();
      const E = t => ($('d-err').textContent = t),
        f = $('d-file').files[0];
      if (!f) return E('Bitte wähle eine Datei.');
      let data;
      try {
        data = JSON.parse(await f.text());
      } catch {
        return E('Die Datei ist kein gültiges JSON.');
      }
      const merge = !!$('d-merge')?.checked;
      try {
        const i = await api({ op: 'import', mode: merge ? 'merge' : 'replace', data });
        el.close();
        toast(i ? `${i.neu} Einträge ergänzt, ${i.vorhanden} waren schon da.` : 'Sicherung eingespielt.');
      } catch (e) {
        E(e.message);
      }
    };
  };

  // --- Start
  /** Holt den Datenstand. Scheitert schon der erste Versuch, erscheint der Fehler anstelle des Ladehinweises. */
  const load = () =>
    api().catch(e => {
      if (D.readings) oops(e);
      else $('loadt').textContent = e.message;
    });
  render();
  load();
  // Beim Zurückkehren zur Seite aktualisieren, aber keine offene Eingabe stören
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !dlg) load();
  });
}
