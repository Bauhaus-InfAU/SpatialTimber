# Criteria

This file lists what must hold for a floor plan to count as valid; each line is answered with yes or no. A ticked line is in force, an unticked line is not. To change it for a project, tick or untick a line, change a number in bold or in the table, or add a line. Lengths are in metres and areas in m²; room sizes are measured inside the walls.

## Room types

The types of room and zone a plan may hold; a plan names each room or zone in its legend by its type. A ticked type may be drawn, an unticked type may not. The columns 1 room to 5 rooms give how many of the type an apartment of that size has: a number, 0-1 (at most one), 1+ (at least one), any, or - (none). Outdoor and Living area say whether the type is outdoor and whether its floor counts toward the living area. For a size that differs by apartment size, add a column such as "Min. area, 4-5 rooms"; an empty cell there means the general column. To add a zone type, add a row; a requirement of a type is a line of its own below.

| Type | Allowed | 1 room | 2 rooms | 3 rooms | 4 rooms | 5 rooms | Min. area (m²) | Min. width (m) | Max. area (m²) | Outdoor | Living area |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Living room <!-- id: type-living-room --> | [x] | - | 1 | 1 | 1 | 1 | 14.68 | 2.35 | 43.02 | no | yes |
| Studio <!-- id: type-studio --> | [x] | 1 | - | - | - | - | 14.68 | 2.35 | 43.02 | no | yes |
| Bedroom <!-- id: type-bedroom --> | [x] | - | 1 | 1 | 1 | 1 | 14 | 2.35 | 23.53 | no | yes |
| Children's room <!-- id: type-childrens-room --> | [x] | - | - | 1 | 2 | 3 | 10 | 2.35 | 18.69 | no | yes |
| Separate kitchen <!-- id: type-separate-kitchen --> | [x] | 0-1 | 0-1 | 0-1 | 0-1 | 0-1 | 5.28 | 2.35 | 14.83 | no | yes |
| Open kitchen zone <!-- id: type-open-kitchen --> | [x] | 0-1 | 0-1 | 0-1 | 0-1 | 0-1 | 5.26 | 1.725 | 10.99 | no | yes |
| Bathroom <!-- id: type-bathroom --> | [x] | 1 | 1 | 1 | 1 | 1 | 3.42 | 1.725 | 8.13 | no | yes |
| WC <!-- id: type-wc --> | [x] | - | - | - | 1 | 1 | 2.47 | 1.1 | 3.43 | no | yes |
| Hall <!-- id: type-hall --> | [x] | 0-1 | 0-1 | 0-1 | 0-1 | 0-1 | 0.71 | 1.1 | 10.99 | no | yes |
| Loggia <!-- id: loggia --> | [x] | 1 | 1 | 1 | 1 | 1 | 3.75 | 1.5 | | yes | no |
| Storage room <!-- id: storage-room --> | [x] | 1 | 1 | 1 | 1 | 1 | 1 | 1.1 | | no | yes |

## Programme and sizes

- [x] **Rooms of the apartment type.** Every apartment has the rooms and zones the table gives for its size, and exactly **1** kitchen, separate or open. <!-- id: programme-rooms -->
- [x] **Minimum room areas.** Every room has at least the minimum area of the table. An open kitchen zone does not count toward the area of the living room or studio it opens onto. <!-- id: min-room-area -->
- [x] **Minimum room widths.** Every room is at least as wide as the table gives, everywhere: every point of it lies in a square of that side inside the room. This also catches a narrow arm of an L-shaped room. <!-- id: min-room-width -->
- [x] **The bedroom is the largest bedroom.** No children's room is larger than the parents' bedroom. <!-- id: bedroom-largest -->
- [ ] **Maximum room areas.** No room is larger than the maximum area of the table. <!-- id: max-room-area -->
- [ ] **Maximum hall width.** A hall is at most **1.725 m** wide. <!-- id: max-hall-width -->
- [x] **Loggia on a facade.** Every loggia lies on a facade. <!-- id: loggia-on-facade -->
- [ ] **Loggia entered from the living room.** Every loggia is entered from the living room. <!-- id: loggia-entry -->
- [x] **Storage room off the hall.** Every storage room is entered from the hall. <!-- id: storage-room-entry -->
- [ ] **Short hall.** Every hall has at most **2 m²** of floor per door or opening it serves, the entrance included. <!-- id: short-hall -->
- [x] **Apartment living area.** The living area of an apartment, the floor inside the walls of its rooms and half the area of its loggia, is at least **35 m²** and at most **40 m²** with 1 room, **55 m²** with 2 rooms, **75 m²** with 3 rooms, **90 m²** with 4 rooms and **105 m²** with 5 rooms. The counted half of the loggia may come on top of the maximum, up to 6 m². <!-- id: apartment-living-area -->
- [x] **Largest loggia.** A loggia has at most **5 m²** in an apartment of 1 or 2 rooms and at most **6.25 m²** in a larger one. <!-- id: loggia-largest-area -->

## Shape of rooms

- [x] **Rooms in one piece.** The floor of every room is one connected area; parts that touch only at a corner are two rooms. <!-- id: room-one-piece -->
- [x] **No holes or pinch points.** No room encloses another room, and no room's outline touches itself at a point. <!-- id: no-hole-or-pinch -->
- [x] **Maximum corners per room.** Every room has at most **8** corners (a rectangle has 4, an L shape 6, a T, U or Z shape 8). <!-- id: max-corners -->
- [x] **No elongated habitable rooms.** The longer side of the smallest rectangle around a living room, studio, bedroom, children's room or separate kitchen is at most **2.5** times its shorter side. Bathrooms, WCs, halls and open kitchen zones are exempt. <!-- id: max-elongation -->
- [ ] **No wall jogs.** No wall between rooms ends and continues on a parallel line only **0.625 m** away. <!-- id: no-wall-jog -->

## Light

- [x] **Window in every habitable room.** Every living room, studio, bedroom, children's room and separate kitchen has at least **1.25 m** of outside wall. Walls to a neighbour, the stair core or the public corridor do not count. Bathrooms, WCs, halls and open kitchen zones are exempt. <!-- id: window-habitable -->

## Open kitchen

- [x] **Open kitchen.** A kitchen is open when it opens onto the living room or studio over one straight stretch of at least **2.5 m** without a wall or a door; it then needs no window of its own. A kitchen with a narrower opening is a separate kitchen, and an opening narrower than **1.25 m** cannot be walked through. <!-- id: open-kitchen-contact -->
- [x] **Kitchen off the living room is open.** A kitchen reached only from the living room or studio is open to it. <!-- id: kitchen-off-living-open -->

## Access and doors

- [x] **Rooms reached through circulation.** Every room is reached from the entrance through the drawn doors and openings, and a room is entered only from the hall, the living room or the studio. An open kitchen is reached through its opening, which is at least **1.25 m** wide. <!-- id: reach-through-circulation -->
- [x] **Room behind the entrance.** The entrance opens into the hall, the living room or the studio. <!-- id: entrance-into-hub -->
- [x] **Entrance into a hall.** In an apartment of **2** or more rooms the entrance opens into a hall; the hall may be open to the living room. <!-- id: entrance-into-hall -->
- [x] **No hall on the facade.** No hall has an outside wall. <!-- id: no-hall-on-facade -->
- [x] **Bedrooms off the hall.** At most **0** bedrooms and children's rooms are reached only through the living room, studio or kitchen. <!-- id: sleeping-rooms-off-the-hall -->
- [x] **Entrance position and width.** The entrance is one straight opening of exactly **1.25 m** on the entrance wall the brief gives, for a door leaf of **1.0 m**, and one room lies behind the whole opening. <!-- id: entrance-on-door-wall -->
- [x] **Interior door width and position.** Every interior door is one straight opening of exactly **1.25 m** in the wall the two rooms share. An open kitchen zone has no door. <!-- id: interior-door-form -->
- [ ] **Doors per room.** Every room has exactly **1** way in, a door or an opening, so no loop runs through the apartment. <!-- id: one-door-per-room -->
- [x] **No walk-through bedrooms.** No room is reached only through a bedroom or children's room. <!-- id: no-walk-through-bedroom -->
- [x] **Bathrooms off the hall.** In an apartment of **2** or more rooms every bathroom and WC is entered from the hall and from no other room. <!-- id: sanitary-rooms-off-the-hall -->
- [x] **Loggia off the living room or studio.** Every loggia is entered from the living room or the studio. <!-- id: loggia-off-living-room-or-studio -->

## Openings and free-standing walls

- [x] **Opening width.** Every opening between two rooms (a stretch with no wall and no door) is at least **1.25 m** wide; its longest straight piece is its width. <!-- id: opening-width -->
- [ ] **Wall beside an opening.** A wall left beside an opening is at least **0.625 m** long. <!-- id: wall-beside-opening -->
- [x] **Bedrooms and bathrooms enclosed.** Every bedroom, children's room, bathroom and WC is enclosed by walls on all sides and entered through doors only. <!-- id: private-rooms-enclosed -->
- [x] **Passage beside a free-standing wall.** A wall that stands free inside a room leaves at least **1.1 m** of floor on both sides and ahead of each free end. <!-- id: free-wall-passage -->

## Furniture

- [x] **Furniture score.** The full standard furniture set can be placed in every room except the hall, and the apartment's furniture score (0 to 100, the room scores averaged by room area) is at least **90**. <!-- id: furniture-quality-threshold -->
