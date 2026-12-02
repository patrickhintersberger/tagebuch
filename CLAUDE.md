# Daily / Tagebuch

Persönliche PWA (Vanilla-JS, kein Build): Tagebuch im Diarium-Stil, Gewohnheiten, Checklisten, Länderzähler; Finanzen (inkl. Monatsplanung) seit 24.10.2026 nur noch als eigene App `finanzen.html` (`finanzen.js` + `fin-app.js`, gleiche Daten, Push bei neuen Bankbuchungen vom CRM); die Reisekarte (`../Google Maps`) ist unter `/reisekarte/` eingebunden. Lokale Notizen zur Bedienung: `README.md`.

## Wo es läuft (zwei Versionen)
- Branch `server` (aktuell ausgecheckt, Hauptversion): https://crm.mountainmediaonline.de/daily/, liefert der Container mm-mcp aus; Login mit CRM-Zugang; Sync gegen die Sync-API (`/store/…`) des eigenen Servers.
- Branch `main`: alte GitHub-Pages-Version (Repo `patrickhintersberger/tagebuch`), synchronisiert direkt mit GitHub per Token. Läuft laut MCP-Server/PLAN.md parallel als Übergangsphase; Änderungen gehören auf `server`.

## Lokal / Deploy
- Starten: `python3 -m http.server 8770 --directory Tagebuch` im Ordner `~/Claude` (oder `.claude/launch.json` „daily“) → http://localhost:8770 (Sync funktioniert lokal nur eingeschränkt).
- Deploy: auf `server` committen, dann aus `~/Claude/MCP-Server`: `scripts/deploy.sh --apps` (nimmt den Branch `server` per git archive; Ordner `_*`, `tools`, `docs` bleiben draußen). NIE parallel zu anderen Deploys auf dem 1-Kern-VPS: Sessions mergen nur, EINE deployt am Ende. Notfall: `~/Claude/RUNBOOK.md`.
- Neue Dateien in `SHELL` von `sw.js` eintragen und `CACHE` hochzählen, sonst bleibt die alte Version im Handy. Neue Material-Icons zusätzlich in `index.html` bei `icon_names=` (alphabetisch).

## Daten
- Vermietung (seit 24.10.2026 eigene App `vermietung.html` + `vermietung.js`, Symbol `vm-icon*`, Service Worker `vm-sw.js`): Immobilien, Mieter mit Mietverlauf, Kosten und Absender liegen in `fmeta` (Typen `robj`, `rten`, `rcost`, `rset`, Beträge in Cent); Mieteingänge und Kosten kommen aus den Bankbuchungen (`TB_FINANZEN.enriched`). Nebenkostenabrechnung als Druckansicht.
- Vermietung Ranking + Marktwert (`vm-rank.js`, seit 02.12.2026): Bereich „Ranking“ sortiert die Immobilien nach Eigenkapitalrendite (Cashflow nach Steuern + Tilgung + Wertsteigerung ÷ Wert minus Kredite) gegen eine Vergleichsrendite (`vm-settings.rankAlt`, Standard 5 %); Reiter „Marktwert“ je Immobilie sammelt Vergleichsangebote (fmeta `rcomp`) und schätzt den Wert per Median € je m² minus Abschlag (`robj.compCut`). Kein ImmoScout-Zugriff per Schnittstelle (nur Suchlinks), Angebote trägt man von Hand ein.
- Vermietung Objektakte (`vm-akte.js`, 02.12.2026): Reiter je Immobilie mit Stammdaten (buyDate, built, land, hv, info), Schlüsseln (`robj.keys`), Zählern mit Nummer und Grundversorger (`robj.meters`), Bildern/Grundriss über `TB_STORE.addPhoto` (`robj.pics`) und Dokument-Links (`robj.files`), Zimmer (`robj.rooms`), Exposé-Texte (`robj.expo`) mit Druckansicht „Exposé erstellen“ (über `TB_VM_PLUS.print`, kind `expose`). Verkaufs-CRM ist ein eigenes, abschaltbares Modul `vm-verkauf.js` (fmeta `rlead`, `robj.sale`): Zeile in `vermietung.html` weglassen = Reiter weg (Wunsch Patrick, für Hausverwaltungen).
- Gruppen (wie Splitwise, Bereich „Gruppen“ der Finanzen-App): `gruppen.js` (Rechnen + Ansicht, auch für Gäste), `fin-gruppen.js` (Patricks Seite: Anlegen, Einladungslink, Verknüpfung mit Bankbuchungen über `split[].g` bzw. `repay`+`rg`), Gast-Seite `gruppe.html#<Schlüssel>` ohne Login. Daten liegen nur auf dem Server (Tabellen `fin_groups`/`fin_group_items` in `apps.db`, API `/store/groups` und `/store/gast`, siehe `../MCP-Server/src/store/groups.ts`), nicht im GitHub-Spiegel.
- Finanzen-Erweiterungen (`fin-extra.js`, seit 24.10.2026): „Buchungen ohne Beleg“ (Belege per `/store/belege` aus dem CRM-DMS, Abgleich in der App, von Hand fmeta `belegtx`), Erstattungen (fmeta `refund`), Freiheits-Zahl + Monats-Momentaufnahme Vermögen (fmeta `freedom`, `nw-YYYY-MM`), Steuer-Sammelmappe privat (fmeta `taxmark`/`taxrule`, Bereich „Steuermappe“, Druckansicht), Rückblick Plan gegen Ist (Bereich „Rückblick“; Text für den Push am 1. in fmeta `fin-close`, verschickt vom MCP-Server `src/daily/fin-close-push.ts`).
- Rubbelkarte (`rubbelkarte.js`, Bereich „Rubbelkarte“ unter Reisen): Weltkarte aus `geo.js`, gezählt werden 195 Länder (193 UN-Staaten plus Vatikanstadt und Palästina), Kosovo, Taiwan und abhängige Gebiete stehen getrennt daneben. Automatisch frei durch Tagebuch-Einträge mit Ort (`TB_GEO.stats`) und erledigte Orte der Reisekarte (`/store/reisekarte/contents/places.json`, Zwischenspeicher `tb-rubbel-orte` auf dem Gerät); von Hand in fmeta `rubbelkarte` {on, off}, `off` schlägt die Automatik.
- Ziele (Daily, Bereich „Ziele“): Quartalsziele liegen in `identity` mit `kind: 'goal'` (Fortschritt von Hand + verknüpfte Gewohnheiten).
- Maßgeblich: SQLite `apps.db` im Docker-Volume `mcp-data` auf dem VPS (Backups in `/data/backups`, Spiegel nachts in das private Repo `tagebuch-daten`: `data/<Jahr>.json`, `photos/`, `thumbs/`). Claude greift über die MCP-Tools `daily_*` zu (Server `mm-apps`).
- Auf dem Gerät: IndexedDB. Zusammenführung pro Eintrag nach `updatedAt`, Löschungen bleiben als Markierung.
- `_daten/` (nicht im Git): lokale Importquellen (Finanzguru-Export, Numbers-Jahresübersichten, Vermögen, `identitaet/`). Nicht committen, keine Inhalte in Antworten ausbreiten.
- Freigaben (zeitlich begrenzte, verschlüsselte Reisetage) landen im Repo `freigaben` (`~/Claude/Freigaben`).

## Videos
- Ablauf: Video kommt sofort unverändert in den Eintrag und in `pendingVideos`. Nach dem Sync läuft `processVideos` (store.js): komprimieren auf 1080p/4 Mbit/s (`mediabunny.min.js`, Version 1.65.0, Lizenz MPL-2.0), dann als Datei hochladen (PUT mit `video/mp4`). Einstellungen in `config.js`. Klappt das Komprimieren nicht, wird das Original hochgeladen.
- Über 70 MB gehen Videos nicht in den GitHub-Spiegel (`tagebuch-daten`), sie liegen nur im Docker-Volume auf dem VPS.

## Stolperfallen
- Zwei Branches mit gleichem Code-Ursprung: Änderungen für die Live-App immer auf `server`. Vorlagen/Finanzlogik ändern ggf. auch die MCP-Tools in `../MCP-Server/src` (z. B. `daily/finance.ts`).
- Monatsplanung hat kein MCP-Tool zum Schreiben (Daten in `fmeta` `mp-YYYY-MM`).
