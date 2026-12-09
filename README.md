# Luftschifferdenkmal × Airbus A400M (1:1)

UdK Berlin · GWK · Modul 14 (Gestaltungspraxis) — Virtuelle Neu-Kontextualisierung des Berliner **Luftschifferdenkmals** (Victor Seifert, 1931) für den **Mierendorffplatz** in Berlin.

## Konzept & Maßstab 1:1

Statt eines miniaturisierten historischen Zeppelins schwebt über der gescannten 3,8 m hohen Bronzefigur ein zeitgenössisches militärisches Absetzflugzeug — der **Airbus A400M „Atlas“** der Bundeswehr — im **exakten Maßstab 1:1**:

| Objekt | Realmaß (1:1) | Verhältnis zum Denkmal (`3,8 m`) |
|---|---:|---:|
| Luftschifferdenkmal (Scan) | `3,80 m` Höhe | `1,00 ×` |
| Airbus A400M – Länge | `45,10 m` | `11,87 ×` |
| Airbus A400M – Spannweite | `42,36 m` | `11,15 ×` |
| Airbus A400M – Höhe (T-Leitwerk) | `14,70 m` | `3,87 ×` |
| Airbus A400M – Rumpfdurchmesser | `5,64 m` | `1,48 ×` |
| TP400-Propeller (4 × 8-Blatt) | `5,33 m` Ø | `1,40 ×` |
| Mierendorffplatz Nordteil (Bodenraster) | `120 m × 80 m` | — |

### Ansichten & Höhen im Viewer
- **Gesamt**: 1:1-Überblick über Denkmal, Sprunglinie und A400M (mit freiem Zoom).
- **Denkmal**: Nahansicht des 3D-Scans.
- **Bewegen**: Fußgängerperspektive auf Augenhöhe (`1,70 m`) auf dem Mierendorffplatz mit Blick nach oben.
- **Heckrampe**: Perspektivwechsel in die geöffnete Heckrampe des A400M mit Blick senkrecht hinunter auf das Denkmal.
- **Flughöhe (1:1)**: Direkt umschaltbar zwischen **50 m** (knapp über Berliner Traufhöhe), **120 m** (Überflug Charlottenburg) und **300 m** (reale Automatik-Absetzhöhe).

## Lokal starten

Reine statische ES-Module (kein Build-Schritt nötig):

```bash
python3 -m http.server 8080
```

Danach im Browser `http://localhost:8080` öffnen. Das Repo lässt sich direkt statisch über **Vercel** oder **GitHub Pages** deployen.

## Quellen & Lizenz des 3D-Scans

- **Original-Kunstwerk:** „Luftschifferdenkmal“ von Victor Seifert (1930/1931), Berlin-Neukölln
- **3D-Scan:** vimune, [Zenodo Record 10381004](https://zenodo.org/records/10381004)
- **Lizenz des 3D-Scans:** [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/) (Teile zusammengefügt und Draco-komprimiert; mobile Variante mit 25 % Flächen)
