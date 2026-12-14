# Measures

This file defines the numbers reported for a finished plan, so that every number means the same thing in every report. They are reported, not judged: what must hold is in the criteria, what to aim for is in the goals. Room floors and dimensions are measured inside the walls (every wall is a timber panel 0.15 m thick on its grid line); lengths of wall, doors and windows count whole grid steps of 0.625 m. A ticked line is reported, an unticked line is not.

## Basic measures

- [x] **Apartment type as drawn.** The number of living rooms, studios, bedrooms and children's rooms the plan has; a plan with a studio and no other such room is a **1**-room apartment. Read from the drawing, so it may differ from the type asked for. <!-- id: apartment-type-drawn -->
- [x] **Net floor area.** The sum of the floor areas of all rooms, in m². <!-- id: net-floor-area -->
- [x] **Floor area of every room.** In m², with the room type. <!-- id: room-area -->
- [x] **Dimensions of every room.** The two sides of the smallest rectangle around the room and its clear width (the side of the largest square that fits at every point of the room), in m. <!-- id: room-width -->
- [x] **Rooms and floor area per room group.** The number of rooms and their floor area, in m² and as a share of the net floor area, for day rooms (living room, studio, separate kitchen, open kitchen zone), sleeping rooms (bedroom, children's room), wet rooms (bathroom, WC) and circulation (hall). <!-- id: room-roles -->
- [x] **Number of rooms.** Per room type and in total, halls and open kitchen zones included. <!-- id: room-count -->
- [x] **Bathrooms and WCs.** The number of bathrooms and of separate WCs. <!-- id: wet-room-count -->
- [x] **Kitchen.** Separate or open, its floor area in m², and for an open kitchen the room it opens onto. <!-- id: kitchen-kind -->
- [x] **Sleeping places.** **2** for every bedroom and **1** for every children's room. <!-- id: sleeping-places -->
- [x] **Outside wall.** The length of wall on the facade, in m, for the apartment and for every room, in total and per direction. Walls to a neighbour, the stair core or the public corridor are not counted. <!-- id: room-outside-wall -->
- [x] **Access.** The room the entrance opens into and, for every room, the room it is entered from. <!-- id: door-tree -->

## Quality measures

- [x] **Furnishability.** The apartment's furniture score, from **0** to **100**. Every room except the hall is tried with the standard furniture of its type, sized for the apartment type. A room scores 100 when every piece fits in at least **2** positions, less when a piece fits in only **1** position or only in a smaller size, and loses the piece's share when it fits nowhere. The apartment's score is the average of the room scores by room area. Also reported: the score of every room and the number of rooms in which a piece fits nowhere. Target: at least **90**. <!-- id: apartment-furniture-score -->
- [x] **Dark area.** The floor of the living room, studio, bedrooms, children's rooms and separate kitchen (an open kitchen zone counts with the room it opens onto) that lies farther than **3.75 m** from a window of the same room, in m² and as a share of that floor, with the number of rooms that have any. A window is one the brief gives or, where it gives none, every straight piece of outside wall of at least **1.25 m**. Also reported at **4.375 m**, **5.625 m** and **6.25 m**. The 3.75 m follows from a window head at **2.25 m** (storey height **2.8 m**) and a work plane at **0.8 m**. <!-- id: daylight-depth -->
- [x] **Circulation share.** The floor area of the halls divided by the net floor area, from **0** (no hall) to **1**. Target: at most **15 %**. <!-- id: hall-share -->
- [x] **Separation of day and sleeping zones.** The number of bedrooms and children's rooms whose way from the entrance passes through a living room, studio, kitchen or another sleeping room; **0** is a clean separation. Target: at most **0**. <!-- id: zoning-paths -->
- [x] **Walk-through rooms.** The number of rooms whose way from the entrance passes through a living room, studio, bedroom, children's room or separate kitchen. Target: at most **0**. <!-- id: walk-through-rooms -->
- [x] **Privacy of the sleeping rooms.** The depth of every room in doors from the entrance (**1** for the room the entrance opens into, **1** more for each room behind it), reported as the depth of the shallowest sleeping room and whether every sleeping room lies deeper than the living room or studio. <!-- id: door-depth -->
- [x] **Cross-ventilation.** The directions the apartment's windows face (at most **4**) and the kind: through (**2** opposite directions), corner (**2** or more directions, none opposite), single (**1** direction) or none. A window is one the brief gives or, where it gives none, every straight piece of outside wall of at least **1.25 m**. <!-- id: window-directions -->
- [x] **Daylight in bathrooms and WCs.** The share of bathrooms and WCs that have outside wall, from **0** to **1**. Target: at least **100 %**. <!-- id: wet-rooms-outside-wall -->
- [x] **Daylight in the hall.** The floor area of the halls farther than **3.75 m** from the hall's own outside wall, in m² (a hall without outside wall counts whole), and whether every hall has outside wall. <!-- id: hall-daylight -->
- [x] **Room proportions.** For every living room, studio, bedroom, children's room and separate kitchen, the longer side of the smallest rectangle around it divided by the shorter side, per room and as the largest value; **1** is a square. Target: at most **2.5**. <!-- id: room-elongation -->
- [x] **Simple room shapes.** The number of corners of every room (**4** for a rectangle, **6** for an L shape, **8** for a T, U or Z shape), reported as the number of rooms with more than **4** corners and the largest number of corners. <!-- id: room-corners -->
- [x] **Sleeping rooms beside the day zone.** The number of bedrooms and children's rooms that share a wall with a living room, studio, separate kitchen or open kitchen zone. <!-- id: sleeping-beside-day-zone -->
- [x] **Rooms facing only north.** Where the brief gives north, the number of living rooms, studios, bedrooms, children's rooms and separate kitchens whose windows all face within **45°** of north, and whether the living room or studio is one of them. <!-- id: north-only-rooms -->
- [x] **Interior wall length.** The total length of the walls between the rooms divided by the net floor area, in m per m². <!-- id: interior-wall-length -->
- [x] **Open hall.** For every hall, the rooms it is open to (no wall and no door between them) and the length of the opening, in m; and the number of halls open to a living room, studio or kitchen. <!-- id: open-hall -->
- [x] **Shape of the day space.** The living room or studio together with every room open to it (an open kitchen zone, an open hall): its rooms, the number of corners of its outline and the number of its steps of at most **0.625 m**. <!-- id: day-space-shape -->
- [x] **Wall jogs.** The number of places where a wall between rooms ends and continues on a parallel line **0.625 m** away; also reported for **1.25 m** and **1.875 m**. <!-- id: wall-jogs -->
- [x] **Hall area per door.** For every hall its floor area divided by the number of doors and openings it serves, the entrance included, in m², and the largest of these. <!-- id: hall-area-per-door -->
- [x] **Room sizes in proportion.** The largest bedroom or children's room and the kitchen (separate or open) as a share of the living room or studio, and the kitchen, the bathrooms and WCs and the living room or studio as a share of the net floor area. <!-- id: size-relations -->
