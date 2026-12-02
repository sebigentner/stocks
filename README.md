# STOCKS

Kalt-brutalistisches Web-Terminal im dunklen Design mit subtilen Neumorphismus-Elementen zum Tracking der ETFs `BITO`, `IEFA`, `IEMG` und `QQQ`.

## Features

- **Instrumente:** `BITO`, `IEFA`, `IEMG`, `QQQ`
- **Eigene Detailseiten (`bito.html`, `iefa.html`, `iemg.html`, `qqq.html`):** Aktuelle ETF-Zusammensetzung mit Fokus auf Top 10 Beteiligungen, Sektor-Gewichtung bzw. Futures-/Collateral-Struktur sowie Fonds-Kennzahlen (`TER`, `AUM`, `Yield`, `KGV/KBV`)
- **Interaktiver Kursverlauf:** High-DPI-Canvas-Chart mit Fadenkreuz-HUD und Vergleichsmodus (`VERGLEICH % [ALLE 4]`)
- **Zeitraumfilter:** `GESAMT`, `YTD`, `3 MONATE`, `1 MONAT`, `1 WOCHE`
- **Aktuelle Veränderungen:** Tagesänderung, Zeitraumänderung, 52-Wochen-Spanne, Volumen und klickbare Performance-Matrix
- **Wichtige News:** Kuratierte Marktmeldungen mit Ticker-Filter (`ALLE`, `BITO`, `IEFA`, `IEMG`, `QQQ`)
- **Design:** Kalt-brutalistisches Dark-UI mit taktilen Neumorphismus-Buttons und vertieftem Chart-Well

## Lokal starten

```bash
# Marktdaten aktualisieren (Node.js >= 20)
node scripts/fetch-market-data.mjs

# Statischen Server starten
python3 -m http.server 8080
```

Danach `http://localhost:8080` im Browser öffnen.

## GitHub Pages

Der Workflow [deploy-pages.yml](.github/workflows/deploy-pages.yml) aktualisiert bei jedem Push auf `main` sowie automatisiert per Schedule die Marktdaten über `scripts/fetch-market-data.mjs` und veröffentlicht die statische Seite über GitHub Pages.
