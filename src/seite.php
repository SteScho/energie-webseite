<?php
/*
SPDX-FileCopyrightText: 2027 Steffen Schoch
SPDX-License-Identifier: MIT

Grundgerüst der Anwendung nach der Anmeldung, eingebunden von public/index.php.
Die Abschnitte mit „v-…“ sind die einzelnen Seiten. public/app.js füllt sie und blendet immer nur eine ein.
*/
?>
<div class="top"><a class="logo" href="#uebersicht"><img src="logo.svg" width="36" height="36" alt="Energiekosten im Blick, zur Übersicht"></a><span id="hier" aria-hidden="true"></span><button type="button" id="menu" aria-expanded="false" aria-controls="nav"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M2 5h16M2 10h16M2 15h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Menü</button><nav id="nav" aria-label="Bereiche"><a href="#uebersicht">Übersicht</a><a href="#eingabe">Zählerstände eingeben</a><a href="#strom">Strom</a><a href="#pv">PV</a><a href="#gas">Gas</a><a href="#wasser">Wasser</a><a href="#regen">Regenwasser</a><a href="#tarife">Tarife</a><a href="#vergleich">Vergleich</a><a href="#einstellungen">Einstellungen</a></nav></div>
<main>
<div id="load" class="band"><div class="in"><h2>Energiekosten im Blick</h2><p id="loadt" class="mut">Deine Werte werden geladen …</p></div></div>
<div id="v-uebersicht" hidden></div>
<section id="v-eingabe" class="band" hidden><div class="in">
 <div><h2>Zählerstände eingeben</h2><p class="mut">Du kannst alle Zähler auf einmal eintragen oder nur einzelne. Leere Felder werden übersprungen.</p></div>
 <form id="ef" class="stack0" novalidate>
  <label style="max-width:240px">Ablesedatum<input type="date" id="e-datum"></label>
  <div class="g3">
   <fieldset class="util" data-g><legend>Strom</legend>
    <div data-z="strom"><label><span class="dot" style="--c:var(--strom)"></span>Netzbezug (kWh, 1.8.0)<input id="e-strom" inputmode="decimal" autocomplete="off"></label><p id="h-strom" class="sm mut" aria-live="polite"></p></div>
    <div data-z="haus"><label><span class="dot" style="--c:var(--haus)"></span>Gesamtverbrauch im Haus (kWh)<input id="e-haus" inputmode="decimal" autocomplete="off"></label><p id="h-haus" class="sm mut" aria-live="polite"></p></div>
    <div data-z="pv"><label><span class="dot" style="--c:var(--pv)"></span>PV-Einspeisung (kWh, 2.8.0)<input id="e-pv" inputmode="decimal" autocomplete="off"></label><p id="h-pv" class="sm mut" aria-live="polite"></p></div>
   </fieldset>
   <fieldset class="util" data-g><legend>Gas</legend>
    <div data-z="gas"><label><span class="dot" style="--c:var(--gas)"></span>Gaszähler (m³)<input id="e-gas" inputmode="decimal" autocomplete="off"></label><p id="h-gas" class="sm mut" aria-live="polite"></p></div>
   </fieldset>
   <fieldset class="util" data-g><legend>Wasser</legend>
    <div data-z="wasser"><label><span class="dot" style="--c:var(--wasser)"></span>Trinkwasser (m³)<input id="e-wasser" inputmode="decimal" autocomplete="off"></label><p id="h-wasser" class="sm mut" aria-live="polite"></p></div>
    <div data-z="rhaus"><label><span class="dot" style="--c:var(--rhaus)"></span>Regenwasser Haus (m³)<input id="e-rhaus" inputmode="decimal" autocomplete="off"></label><p id="h-rhaus" class="sm mut" aria-live="polite"></p></div>
    <div data-z="rgarten"><label><span class="dot" style="--c:var(--rgarten)"></span>Regenwasser Garten (m³)<input id="e-rgarten" inputmode="decimal" autocomplete="off"></label><p id="h-rgarten" class="sm mut" aria-live="polite"></p></div>
   </fieldset>
  </div>
  <p id="e-err" class="err" role="alert"></p><button class="pri">Speichern</button>
 </form>
 <p class="sm mut">Bei einem Zählertausch: auf der Seite des Bereichs die letzte Ablesung bearbeiten und dort den Startwert des neuen Zählers eintragen.</p>
</div></section>
<section id="v-detail" class="band" hidden></section>
<section id="v-tarife" class="band" hidden></section>
<section id="v-vergleich" class="band" hidden><div class="in"><div><h2>Angebote vergleichen</h2><p class="mut">Trage die Preise eines Angebots ein und sieh, was es mit deinem Verbrauch kostet. Alle Preise brutto.</p></div>
 <label style="max-width:320px">Vergleichen nach<select id="c-sort"><option value="1">Kosten im ersten Jahr, mit Bonus</option><option value="2">Kosten ab dem zweiten Jahr, ohne Bonus</option></select></label>
 <div class="util stack0" data-v="strom"><div class="row sb"><h3><span class="dot" style="--c:var(--strom)"></span>Strom</h3><button class="pri" data-new="offers|strom">Angebot eintragen</button></div>
  <div class="row"><label style="width:200px">Jahresverbrauch (kWh)<input id="c-strom" inputmode="decimal" autocomplete="off"></label><p id="u-strom" class="sm mut" style="flex:1 1 220px"></p></div>
  <div id="r-strom" class="stack0" aria-live="polite"></div></div>
 <div class="util stack0" data-v="gas"><div class="row sb"><h3><span class="dot" style="--c:var(--gas)"></span>Gas</h3><button class="pri" data-new="offers|gas">Angebot eintragen</button></div>
  <div class="row"><label style="width:200px">Jahresverbrauch (kWh)<input id="c-gas" inputmode="decimal" autocomplete="off"></label><p id="u-gas" class="sm mut" style="flex:1 1 220px"></p></div>
  <div id="r-gas" class="stack0" aria-live="polite"></div></div>
</div></section>
<section id="v-einstellungen" class="band" hidden><div class="in"><div><h2>Einstellungen</h2><p class="mut">Schalte ab, was du nicht brauchst. Ausgeschaltete Bereiche sind nur ausgeblendet, ihre Daten bleiben erhalten.</p></div><div id="mods"></div>
 <form id="pf" class="stack0" style="max-width:420px" novalidate><h3>Passwort ändern</h3>
  <label>Bisheriges Passwort<input type="password" id="pw-old" autocomplete="current-password"></label>
  <label>Neues Passwort (mindestens 12 Zeichen)<input type="password" id="pw-new" autocomplete="new-password"></label>
  <label>Neues Passwort wiederholen<input type="password" id="pw-new2" autocomplete="new-password"></label>
  <p class="sm mut">Andere Geräte werden dabei abgemeldet.</p>
  <p id="pw-err" class="err" role="alert"></p><button class="pri">Passwort ändern</button></form>
 <p class="sm mut">Energiekosten im Blick, Version <?= h(VERSION) ?></p></div></section>
</main>
<footer><a href="api.php?export=1">Daten sichern (JSON)</a><button class="lk" id="imp">Sicherung einspielen</button><form method="post" action="index.php"><input type="hidden" name="csrf" value="<?= h(csrf()) ?>"><button class="lk" name="logout" value="1">Abmelden</button></form></footer>
<div id="tip" hidden></div><div id="toast" role="status" hidden></div>
<dialog id="dlg" aria-labelledby="dlgh"></dialog>
