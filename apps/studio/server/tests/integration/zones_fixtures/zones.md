# Extra zones

This file lists the extra zone types of a floor plan: parts of the apartment's floor that are none of the nine room types, such as a loggia. A plan marks a zone in its legend with the zone type's name, which is the title of its line without the full stop (`"g": "Loggia"`, `protocol.md` section 4.2), and draws its doors like the doors of a room. The tools read every ticked line: the check judges each zone of a plan against its line, and the measures report the zones apart. Every line holds for any layout: lengths are in metres and areas in m². It is the master copy; a ticked line is in force, an unticked line is not, and a project or a job may keep its own copy.

## How to add a zone type

To add a zone type when the brief or the architect asks for one, add a line in the same form: a short title in bold that names the zone type, then plain sentences that say whether it is outdoor or indoor, whether it counts toward the living area or does not count toward the living area, whether it lies on a facade or needs no facade, which rooms it is entered from, and that it is at least so many metres deep and at least so many m² in area, with the numbers in bold, and a new id at the end. The tools read such a line without any change to them, and they hand every part they cannot read in these words, and every other wish of the line, back to the agent to judge.

## How the tools read a line

- Outdoor or indoor: for the plan checker a zone is taken out of the apartment like the space outside the outline; the wall between a room and an outdoor zone then counts as facade, so a window may lie there, and the wall to an indoor zone counts as an inside wall without windows.
- The living area: every measure of the apartment (its net floor area, the room areas and shares, daylight, furniture) is taken without the zones; each zone's area is reported apart, and a zone that counts toward the living area is also added to a second total.
- Lies on a facade: at least one piece of the zone's outline is facade in the brief.
- Entered from: the rooms a door into the zone may come from, by the room words living room, studio, bedroom, children's room, kitchen, open kitchen zone, bathroom, WC and hall, joined by commas and "or", or "any room".
- Deep: the zone's clear width; every part of the zone lies in a square of that size inside it.
- In area: the zone's floor area.

## Zone types

- [x] **Loggia.** An outdoor space recessed into the apartment outline, open to the outside on its facade side and covered by the storey above. It is outdoor and does not count toward the living area: the measures report its area apart, and the apartment's net floor area, room areas and shares are taken without it. It lies on a facade, is entered from the living room, and is at least **1.5 m** deep and at least **6 m²** in area. Open question: the German rules on the living area (*Wohnflächenverordnung*, the ordinance on how living area is counted) count a loggia at a quarter of its area, at most at a half; should the apartment's totals add it so? <!-- id: loggia -->
