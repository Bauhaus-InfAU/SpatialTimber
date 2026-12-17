# Glossary: English and German

One name for each thing in all seven pages. A tool's German follows this list. A term that is missing here is added here, by message to the design system session, before a tool uses it.

How German is written:

- "Sie", or impersonal ("Grundriss wählen", "Wird berechnet"). Never "du".
- The terms of German housing planning and timber construction as an architect or a structural engineer uses them.
- No anglicism where a German term exists. Engine, Code, Website, Link, QR-Code stay as they are.
- Numbers with a decimal comma and a dot for thousands from 10 000 on (`num`, `pct` in ui). Units keep their space: "40,00 m", "72,5 m²", "277 %".
- No em dashes.
- The tools' public names stay English in German: Design Studio, Archive, Apartment Mix, Layout Generator, Furnisher, Structure Check. So does SpatialTimber.

Marked (?) are open for the project lead.

## Apartments and rooms

| English | German | Note |
|---|---|---|
| apartment | Wohnung | |
| apartment type 1r to 5r | 1 Zi. to 5 Zi. (?) | `aptType(id)`; long form "2-Zimmer-Wohnung" |
| apartment mix | Wohnungsmix | |
| target mix | Zielmix | |
| floor plan, plan | Grundriss | |
| layout (of rooms) | Grundriss; Raumaufteilung where only the division into rooms is meant | |
| interior | Grundriss (with its rooms); Innenausbau is not meant | |
| room | Raum; Zimmer for the rooms counted in a type | |
| Living room | Wohnzimmer | `roomName(type)` in ui |
| Studio (the one room of a 1r) | Wohnraum | |
| Bedroom | Schlafzimmer | |
| Children | Kinderzimmer | |
| Kitchen | Küche | |
| Open kitchen | Offene Küche | |
| Bathroom | Bad | |
| WC | WC | |
| Corridor, Hall | Flur | |
| entrance | Eingang; Wohnungseingang where the apartment's door is meant | |
| window | Fenster | |
| door | Tür | |
| furniture, piece | Möbel, Möbelstück | the engine's piece names get their German in the Furnisher's table |
| furnishability | Möblierbarkeit | |
| daylight | Tageslicht; Belichtung for the measure | |
| efficiency (circulation share) | Flächeneffizienz | |
| getting around (the ways) | Wege | |
| area | Fläche | "72,5 m²" |
| floor area | Wohnfläche | |

## Building and structure

| English | German | Note |
|---|---|---|
| building | Gebäude | |
| existing building | Bestandsgebäude | |
| vertical extension | Aufstockung | |
| rooftop | Dach | |
| site | Grundstück; Standort where the place in the city is meant | |
| outline | Umriss | |
| floor (storey) | Geschoss | "Geschoss 1", numbered as in English, not EG or 1. OG |
| core | Kern; Treppenhauskern where a stair is meant | |
| core wall | Kernwand | |
| facade wall | Außenwand | the facade is the envelope, so not "Fassadenwand" |
| facade | Fassade | |
| wall | Wand | |
| inner wall | Innenwand | |
| load-bearing wall | tragende Wand | |
| apartment boundary (wall between apartments) | Wohnungstrennwand | |
| slab | Decke; Geschossdecke in prose | |
| roof | Dach | |
| column | Stütze | "18 Stützen" |
| support | Auflager | where a wall or slab rests; Stütze is the column |
| span | Spannweite | |
| load | Last | |
| structure (load-bearing) | Tragwerk | |
| utilisation | Ausnutzung; Ausnutzungsgrad in formal prose | 100 % is "die Grenze" |
| typical high load (the 99 % value) | typische Spitzenausnutzung | |
| highest | höchste Ausnutzung | |
| overloaded | überlastet | |
| deflection | Durchbiegung | |
| timber | Holz | |
| timber construction | Holzbau | |
| CLT | Brettsperrholz (BSP) | |
| grid | Raster | "Raster 0,625 m" |
| panel (timber element) | Element | |

## The tools' words

| English | German | Note |
|---|---|---|
| option, variant | Variante | |
| design | Entwurf | |
| measure (a score) | Kennwert | |
| score | Bewertung | |
| performance | Leistung; "Performance" panel: Kennwerte | |
| result | Ergebnis | |
| input | Eingabe | |
| Generate | Erzeugen | the run button's default |
| Run, Check | Berechnen, Prüfen | |
| Start over | Neu beginnen | |
| How it works | So funktioniert es | |
| About | Über | |
| Home | Start | |
| Learned model | Gelerntes Modell | |
| Rule engine | Regelwerk | |
| Procedure | Verfahren | |
| Collection | Sammlung | |
| engine | Engine | |
| in use | in Verwendung | |
| picked, selected | gewählt | |
| not measured | nicht gemessen | |
| Design Brief (the studio's left panel) | Entwurfsvorgaben | |
| Options (panel) | Varianten | |
| Performance (panel) | Kennwerte | |
| step brief, floor, apartments, walls | Vorgaben, Geschoss, Wohnungen, Wände | display names by id; the ids stay English |
| zoom level apartments, rooms, furniture | Wohnungen, Räume, Möbel | by id |
| no result yet | noch kein Ergebnis | |

## About and the project

| English | German | Note |
|---|---|---|
| This tool | Dieses Werkzeug | |
| Research team | Forschungsteam | |
| Project links | Links zum Projekt | |
| Funding | Förderung | the prescribed German acknowledgement alone |
| Funding code | Förderkennzeichen | |
| Practice | Praxis | |
| Housing association | Wohnungsbaugesellschaft | |
| Duration | Laufzeit | |
| Coordination | Koordination | |
| Supervision | Betreuung | |
| Chair (the person) | Leitung der Professur | |
| Research associate | Wissenschaftliche Mitarbeit | |
| concept, development, prototype, interface | Konzept, Entwicklung, Prototyp, Benutzeroberfläche | |
| Chair of Structural Design, TU Dresden | Professur für Tragwerksplanung (?) | the chair's own German name to be checked |
| Chair of Informatics in Architecture and Urbanism (InfAU) | Professur Informatik in der Architektur und Urbanistik (InfAU) (?) | to be checked |
| the project's title | Optimierte Grundrisslösungen für nachhaltige Holztragwerke in der urbanen Nachverdichtung (?) | ours until the project's own German title is given |
