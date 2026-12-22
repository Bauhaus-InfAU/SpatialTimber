# Glossary: English and German

One name for each thing in all seven pages. A tool's German follows this list. A term that is missing here is added here, by message to the design system session, before a tool uses it.

How German is written:

- "Sie", or impersonal ("Grundriss wählen", "Wird berechnet"). Never "du".
- The terms of German housing planning and timber construction as an architect or a structural engineer uses them.
- No anglicism where a German term exists. Engine, Code, Website, Link, QR-Code stay as they are.
- Numbers with a decimal comma and a dot for thousands from 10 000 on (`num`, `pct` in ui); English groups from 1,000 on ("2,136", the project lead, 2026-12-18). Units keep their space: "40,00 m", "72,5 m²", "277 %".
- No em dashes.
- The tools' public names stay English in German: Design Studio, Apartment Archive, Apartment Mix, Layout Generator, Furnisher, Structure Check. So does SpatialTimber.

The project lead's decisions (2026-12-17): English is the default on a first visit, German once picked; the apartment types read "1 Zi." to "5 Zi."; the glossary is reviewed by the orchestrator (version 2, 2026-12-17; version 3 adds the tools' terms of the same day, version 4 stc's terms, version 5 the studio server's sentences of 2026-12-18, version 6 its merge 3 of the same day, version 7 the header's labels after the project lead's review of the German pages, reviewed by the orchestrator; version 8 undo, redo and side panel; version 9 the studio's words of 2026-12-18, agreed by the studio and the orchestrator, and the zone names on a plan; version 10 wall jog; version 11 the Design Studio's fourth wording round, 2026-12-22, approved by the orchestrator).

## Apartments and rooms

| English | German | Note |
|---|---|---|
| apartment | Wohnung | |
| apartment type 1r to 5r | 1 Zi. to 5 Zi. | `aptType(id)`; long form "2-Zimmer-Wohnung" |
| apartment mix | Wohnungsmix | |
| target mix | Zielmix | |
| floor plan, plan | Grundriss | |
| layout (of rooms) | Grundriss; Raumaufteilung where only the division into rooms is meant | |
| interior | Grundriss (with its rooms); Innenausbau is not meant | |
| room | Raum; Zimmer for the rooms counted in a type | |
| Living room | Wohnzimmer | `roomName(type)` in ui |
| Studio (the one room of a 1r) | Wohn- und Schlafraum | in every place, the short name too; a plan label too narrow breaks it into two lines ("Wohn- und", "Schlafraum") or sets it smaller (2026-12-21); the walk-through's access tree names the use, not the room ("Wohnen" for Living room and Studio, "Schlafen", "Bad", "Flur"), agreed by the orchestrator |
| Bedroom | Schlafzimmer | |
| Children | Kinderzimmer | |
| Kitchen | Küche | |
| Open kitchen | Offene Küche | |
| separate kitchen (in contrast to an open kitchen) | separate Küche | never "geschlossene" or "abgeschlossene Küche"; plain "Küche" stays the room's name (version 11) |
| Bathroom | Bad | |
| WC | WC | |
| Corridor, Hall | Flur | |
| Loggia | Loggia | a zone of the Bavarian set, labelled on a plan like a room (version 9) |
| Storage room | Abstellraum | a zone of the Bavarian set; "Abst." where the plan has no room for the name (version 9) |
| entrance | Eingang; Wohnungseingang where the apartment's door is meant | |
| window | Fenster | |
| door | Tür | |
| furniture, piece | Möbel, Möbelstück | the engine's piece names get their German in the Furnisher's table |
| furnishability | Möblierbarkeit | |
| furniture fits | möblierbar | |
| walk-through room | Durchgangszimmer | |
| wet room | Nassraum | |
| shaft | Schacht | |
| wall taken out | entfallene Wand | |
| stretched (interior) | angepasst (gestreckt) | |
| outline step, notch | Versprung, Einschnitt | |
| same plan on every floor | gleicher Grundriss in allen Geschossen | |
| dark floor | unbelichtete Fläche | |
| daylight | Tageslicht; Belichtung for the measure | Tageslicht on the canvas, where the light is drawn (version 9) |
| efficiency (circulation share) | Flächeneffizienz | |
| getting around (the measure, its share of area) | Erschließung | |
| the ways (the drawn paths) | Wege | |
| area | Fläche | "72,5 m²" |
| floor area | Wohnfläche | |

## Building and structure

| English | German | Note |
|---|---|---|
| building | Gebäude | |
| existing building | Bestandsgebäude | |
| vertical extension | Aufstockung | |
| rooftop | Dachfläche where the area to build on is meant, Dach otherwise | |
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
| column | Stütze | "18 Stützen"; in the Design Studio only in How it works' building figure, which draws columns (version 9) |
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
| slab spot (one 0.625 m cell of a slab) | Deckenfeld | |
| slab area | Deckenfläche | |
| 3D modes Compact, Exploded | Kompakt, Explodiert | |
| take a wall out, add a wall | herausnehmen, hinzufügen | the measure "walls out": Wände entfallen; the action: herausnehmen (version 9) |
| the structure model, the structure service | Tragwerksmodell, Tragwerksdienst | |
| Structure Check's modes Draw and check, Ask the model | Zeichnen und prüfen, Das Modell fragen | |
| panel (timber element) | Holzelement on first mention, Element after | |

## The tools' words

| English | German | Note |
|---|---|---|
| option, variant | Variante | |
| design | Entwurf | |
| measure (a score) | Kennwert | |
| score | Bewertung for the judgement; Punktzahl where a number out of 100 is shown | |
| performance | Leistung; "Performance" panel: Kennwerte | |
| result | Ergebnis | |
| input | Eingabe | |
| Generate | Generieren | the run button's default; "erzeugen" stays right in prose |
| Run, Check | Berechnen, Prüfen | |
| Start over | Zurücksetzen | the question "Zurücksetzen?", the note after it "Zurückgesetzt" (version 7) |
| How it works | So funktioniert es | the button and the panel's title; the section inside the panel "Das Verfahren" (version 7) |
| Undo, Redo | Rückgängig, Wiederholen | with the keys: Rückgängig (Strg+Z), Wiederholen (Strg+Y) (version 8) |
| side panel | Seitenleiste | "Seitenleiste „Ergebnis“ öffnen"; never "Bereich", which is the Archive's range (version 8) |
| About | Über das Projekt | never a bare "Über" |
| Home | Startseite | on the small button too (version 7) |
| Learned model | Trainiertes Modell | "gelernt" is not said of a model |
| Rule engine | Regelbasiertes Verfahren where set against the trained model; Regelwerk for the set of rules itself | |
| Procedure | Verfahren | |
| Collection | Sammlung | |
| engine | Engine | |
| in use | verwendet | |
| valid, not valid | gültig, nicht gültig | |
| preview | Vorschau | |
| Apply | Übernehmen | for every Apply; "übernehmen" in prose (version 9) |
| Let go | Auswahl aufheben | |
| Search | Suchen | |
| Sort | Sortieren | |
| Newest | Neueste | |
| picked, selected | gewählt | |
| not measured | nicht gemessen | |
| Design Brief (the studio's left panel) | Entwurfsvorgaben | |
| Options (panel) | Varianten | |
| Performance (panel) | Kennwerte | |
| step brief, floor, apartments, walls | Vorgaben, Geschoss, Wohnungen, Wände | display names by id; the ids stay English |
| zoom level apartments, rooms, furniture | Wohnungen, Räume, Möbel | by id |
| no result yet | noch kein Ergebnis | |
| zoom level outline, furniture, detail | Umriss, Möbel, Detail | the Layout Generator's zoom label; by id |
| presets Small bar, Slab on columns, Long bar, L | Kleiner Riegel, Platte auf Stützen, Langer Riegel, Winkel | the Design Studio's building presets |
| core around the lift, straight stair | Treppe um den Aufzug, gerade Treppe | CORE_NAME |
| Core n | Kern n | |
| range (on a plot) | Bereich | |
| parallel plot | Diagramm | |
| match (a found interior) | Treffer | |
| where the area goes | Flächenverteilung | |
| band (0.625 m) | Streifen | |
| stretch index | Streckungsindex | |
| preset | Vorlage | a named start; the presets' own names above |
| Start from (menu) | Ausgehend von | a menu heading, not "Ausgangslage" (a situation) |
| entrance zone | Eingangsbereich | |
| outer wall, inner wall | Außenwand, Innenwand | |
| party wall (between apartments) | Wohnungstrennwand; Trennwand where short | |
| the ramp's ends oat, clay | Hell, Tonrot | |
| support point | Auflagerpunkt | |
| Raw, Processed (the model's output after the clean-up step) | Roh, Nachbearbeitet | orchestrator review of version 3 |
| run | Durchlauf | |
| noise | Rauschen | |
| seed | Startwert | |
| room label (the model's label per cell) | Raumzuordnung | not "Raumbeschriftung", which reads as a written label in the plan |
| unread (a cell the code could not read) | nicht erkannt | |
| outline image | Umrissbild | |
| Corner L | Eckwohnung L | |
| Performance (panel section) | Kennwerte | |
| free area in front of a piece | Bewegungsfläche | DIN 18040 and DIN 18011 use it |
| footprint of a piece, door swing area | Stellfläche, Türfläche | |
| furniture set, furniture library, fallback piece | Möbelsatz, Möbelbibliothek, Ersatzmöbel | |
| position(s), weighting, starting apartment, place (verb) | Position(en), Gewichtung, Startwohnung, Platzieren | |
| planning catalogue, module, carcass (piece body) | Planungskatalog, Modul, Korpus | |
| wall edge, wall axis, corner piece, fitted kitchen, placing order | Wandkante, Wandachse, Eckmöbel, Einbauküche, Stellreihenfolge | |
| bed, double bed 1.60 m, wardrobe, sofa, dining table | Bett, Doppelbett 1,60 m, Kleiderschrank, Sofa, Esstisch | |
| kitchen unit, L kitchen 2.30 m, bath, shower, WC, washbasin, desk | Küchenzeile, L-Küche 2,30 m, Badewanne, Dusche, WC-Becken, Waschtisch, Schreibtisch | |
| layer(s) (a model's input channels) | Ebene(n) | |
| Learned model + rule engine | Trainiertes Modell + regelbasiertes Verfahren | KIND_DE |
| Mix fidelity | Mixtreue | the Mix's measure |
| Shape (measure) | Zuschnitt | as in "Wohnungszuschnitt" |
| Structure (measure) | Tragwerk | |
| total (score) | Gesamtwert | |
| canvas | Zeichenfläche | |
| ranked | nach Rang | not "gereiht" (Austrian) |
| candidate floor | Geschosskandidat | |
| the Mix's methods: apartments first, fragments | Wohnungen zuerst, Fragmente | |
| grid cell | Rasterfeld | |
| bar (building) | Riegel | |
| program solver | Programmlöser | |
| subdivision | Aufteilung | |
| maybe (furnishable) | bedingt | |
| ranked list heads total, Mix, furn., shape, struct. | ges., Mix, möbl., Zuschn., Trag. | not "Zus.", which reads as "zusammen" |
| control panel (the launcher's) | Steuerung | |
| model services | Modelldienste | |
| apps (Design Studio and the tools as running servers) | Anwendungen | a single tool stays "Werkzeug" |
| computer (the machine's measures) | Rechner | |
| log | Protokoll | |
| setup check; the button | Einrichtungsprüfung; Einrichtung prüfen | |
| design agent (an AI agent that designs an interior) | Entwurfsagent | |
| Added (tile tag: an interior added to the archive later from the Design Studio) | Ergänzt | |

## Rules, checks and measures (stc's sentences)

Taken over from stc's list (stc/src/stc/text/GLOSSARY_ADDITIONS.md, reviewed by the orchestrator 2026-12-17). Band, support point, subdivision and dining table are above.

| English | German | Note |
|---|---|---|
| stretch (of an interior, the noun) | Streckung | "Streckung über 3,75 m"; the adjective stays "angepasst (gestreckt)" |
| block (cells of an outline step or notch) | Teilfläche | |
| simpler outline | vereinfachter Umriss | |
| entrance wall | Eingangswand | |
| free-standing wall | frei stehende Wand | |
| room line (an open boundary between two rooms) | Raumgrenze | |
| side kinds (facade, neighbour, corridor) | Wandarten | |
| placed plan (an archive interior set onto an outline) | eingesetzter Grundriss | |
| provenance | Herkunft | |
| store of facts (the checked archive interiors) | Bestand an geprüften Grundrissen | |
| apartment type (the word) | Wohnungstyp | |
| programme (the rooms a type must have) | Raumprogramm | |
| criterion | Kriterium | |
| target (of a check) | Ziel | |
| threshold | Schwellenwert | |
| furniture score | Möblierbarkeit; Punktzahl for the number in a sentence | |
| minimum furniture score | Mindestpunktzahl der Möblierbarkeit | |
| cell side (one 0.625 m grid step along a wall) | Rasterschritt | |
| pinch point | Punktberührung | |
| hole (a room enclosing another) | Loch | |
| corner (of a room) | Ecke | |
| habitable room, habitable area | Aufenthaltsraum, Aufenthaltsfläche | |
| elongated | lang gestreckt | |
| room proportion | Raumproportion | |
| wall jog | Wandversprung, Wandversprünge | as the studio's texts; not "Wandversatz" (version 10) |
| interior door | Innentür | |
| opening (between two rooms, no door) | Öffnung | |
| loggia | Loggia | |
| storage room | Abstellraum | |
| zone | Zone | |
| sleeping room (bedroom or children's room) | Schlafraum | |
| bedrooms and children's rooms | Schlaf- und Kinderzimmer | |
| enclosed (closed by walls, doors only) | abgeschlossen | |
| hall share | Fluranteil | |
| clean zoning | klare Zonierung | |
| privacy gradient | Abstufung der Privatheit | |
| depth from the entrance (doors passed) | Tiefe ab Eingang | |
| cross ventilation | Querlüftung | |
| facade directions for ventilation | Fassadenrichtungen zum Lüften | |
| daylight depth | Belichtungstiefe | |
| unlit share of area | unbelichteter Flächenanteil | |
| area range of a type | Flächenspanne | |
| area deviation | Flächenabweichung | |
| ranking | Rangfolge | |
| deficit against the rules | Regelabweichung | orchestrator review |
| net, gross (area efficiency) | netto, brutto | |
| model's grid, model's result | Raster des Modells, Ergebnis des Modells | |

## The studio server's sentences (stc merge 2)

Taken over from stc's list, section "Merge 2" (reviewed by the orchestrator 2026-12-18). The furniture pieces are in ui's table `PIECES` (src/pieces.ts).

| English | German | Note |
|---|---|---|
| shape (of an apartment: outline, side kinds, entrance wall) | Zuschnitt | as the measure Shape |
| to comply, complying interior | die Kriterien erfüllen | no adjective; not "regelkonform" |
| fill (the run of the step Apartments) | Durchlauf; the action "Wohnungen berechnen" | |
| structure run | Tragwerksdurchlauf | |
| structure engine | Tragwerksverfahren | "the engine" alone is "das Verfahren"; "Engine" only inside a proper name |
| the structural engine (fill.reason.not_laid) | Tragwerksmodell | |
| candidate (an interior an apartment can take) | Kandidat | |
| source (archive, stretched, layout generator) | Quelle | |
| appliances (pieces that need a shaft) | Sanitär- und Küchenobjekte | |
| second pass, round | zweiter Durchlauf, Runde | |
| walls that can be left out | Wände, die entfallen können | |
| to place (an interior into an apartment outline) | einsetzen | |
| apartment outline | Wohnungsumriss | |
| a layout already listed | schon aufgeführter Grundriss | |
| export (the Apartment Mix's file) | Export | |
| design in use | verwendeter Entwurf | |
| design rule | Entwurfsregel | |
| the checker | die Prüfung | |
| maximum (of a room's area) | Höchstwert | |
| wall allowance | Wandanteil | |
| room type | Raumtyp | |
| legend | Legende | |
| polygon form | als Polygon gezeichnet | |
| issue (a measure's note on the canvas) | Hinweis | |
| doors deep | Türen ab Eingang | |
| faces only north | nur nach Norden orientiert | |
| briefed as | vorgegeben als | |
| try (one sample of the layout generator) | Versuch | |
| to review (a job's plans) | begutachten | |
| queue (of jobs) | Warteschlange | |
| no place for | kein Platz für | |
| wall to (a bedroom's wall shared with a day room) | Wand zu | |

## The studio's sentences (stc merge 3)

From the studio's German merge 3 (reviewed by the orchestrator 2026-12-18).

| English | German | Note |
|---|---|---|
| job | Auftrag | |
| proposal (a job not yet confirmed) | Vorschlag | |
| to dismiss | verwerfen | |
| to confirm | bestätigen | |
| lock | Sperre | |
| to lock | sperren | |
| the chat agent | Studio-Agent | |
| to accept (a plan) | übernehmen | |
| to take out (an interior) | herausnehmen | |
| to go back (in the tree) | zurückgehen | |
| the building is fixed | steht fest | |
| addition (to the archive) | Ergänzung | |
| by hand | von Hand | |
| the architect's edit | Bearbeitung von Hand | |
| carried (a design across a walls edit) | mitgeführt | |
| day zone | Tagbereich | |
| day room | Raum im Tagbereich | |
| reached directly | direkt erreichbar | |
| facing other ways too | auch zu anderen Seiten orientiert | |
| report | Bericht | |
| review (the document) | Begutachtung | |
| question to the architect | Rückfrage | |
| tool | Werkzeug | |
| command | Befehl | |
| time limit | Zeitlimit | |
| usage or credit limit | Nutzungs- oder Guthabengrenze | in a sentence: Nutzungslimit erreicht oder Guthaben aufgebraucht |
| exit code | Exit-Code | |
| runner error | Fehler im Ablauf | |
| repaired | repariert | |
| repaired with larger changes | repariert (mit größeren Eingriffen) | |
| room line (as a counted item) | Raumgrenze 2 | |
| free wall | frei stehende Wand | |
| job states | vorgeschlagen, wartend, in Arbeit, in Begutachtung, wird gemessen, wartet auf Antwort, abgeschlossen, fehlgeschlagen, angehalten, verworfen | |
| supports changed | Auflager geändert | |
| In use | Verwendet | |
| As drawn | Wie gezeichnet | |
| by Run | über „Berechnen“ | the button's name in German quotation marks |
| furniture program | Möblierungsprogramm | |
| lowest rooms | niedrigste Räume | |
| corridor (of the building) | Flur | Erschließungsflur where the apartment's Flur stands in the same sentence |

## The studio's words (version 9)

Agreed by the studio and the orchestrator, 2026-12-18.

| English | German | Note |
|---|---|---|
| job sheet | Auftragsblatt | |
| studio building block | Studio-Baustein | |
| placed | platziert | "14 von 14 platziert" |
| pause (a running thing) | anhalten | the state: angehalten |
| started over | Zurückgesetzt | as the header's note (version 7) |
| add, added | hinzufügen, hinzugefügt | for every "add" |
| walls out (the measure) | Wände entfallen | |
| take out (the action) | herausnehmen | |
| n/a | entfällt | |
| bar buildings (row-shaped) | zeilenförmige Gebäude | |
| structural safety | Standsicherheit | |
| structural estimate (where a tool estimates) | statische Vorabschätzung | |
| column | Stütze | only in How it works' building figure; a support stays Auflager |

## The studio's words (version 11)

The Design Studio's fourth wording round, approved by the orchestrator, 2026-12-22.

| English | German | Note |
|---|---|---|
| access gallery | Laubengang | |
| private outdoor space (balcony, loggia or terrace of an apartment) | Freisitz | |
| main room (the living room; in a one-room apartment the studio) | Hauptraum | |
| kitchenette | Kochnische | |
| barrier-free | barrierefrei | |
| Binding (the word before a rule sentence) | Muss | |
| Should (the word before a rule sentence) | Soll | |

## About and the project

| English | German | Note |
|---|---|---|
| This tool | Dieses Werkzeug | |
| Research team | Forschungsteam | |
| Project links | Links zum Projekt | |
| Funding | Förderung | the prescribed German acknowledgement alone |
| Funding code | Förderkennzeichen | |
| Practice | Praxis | |
| Housing association | Wohnungsunternehmen | the role label; GWG is a Wohnungsbaugesellschaft by name |
| Duration | Laufzeit | |
| Coordination | Koordination | |
| Supervision | Betreuung | |
| Chair (the person) | Leitung der Professur | |
| Research associate | Wissenschaftliche Mitarbeit | |
| concept, development, prototype, interface | Konzept, Entwicklung, Prototyp, Benutzeroberfläche | |
| Chair of Structural Design, TU Dresden | Professur für Tragwerksplanung | |
| Chair of Informatics in Architecture and Urbanism (InfAU) | Professur Informatik in der Architektur und Urbanistik (InfAU) | the chair's list writes the name without the abbreviation; ui keeps it, as in English |
| the project's title | Optimierte Grundrisslösungen für nachhaltige Raumtragwerke zur Nachverdichtung im Wohnungsbau | TU Dresden's project page |
