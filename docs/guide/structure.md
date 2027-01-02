# Structure Check

**What it does:** you draw the walls of a timber building, and a trained model estimates at once how hard every wall and slab works and how much the slabs bend. It can also suggest which wall would help most.

**Important:** this is an estimate for comparing options early in a design. It does not replace a structural analysis by an engineer.

**Address:** http://127.0.0.1:8775/

## Draw and check

![The Structure Check with its start building](images/structure-check.webp)

1. **Draw and check** and **Ask the model** are the two pages of the tool.
2. **Building:** choose an example or draw your own, and set cores, supports and the number of floors. It works as in the [Apartment Mix](mix.md).
3. **Walls:** choose whether a new wall goes on *this floor* or on *every floor*, and whether the facades count as walls.
4. **The plans:** drag on a floor to draw a wall. Click a wall for its menu: take it out, or copy it to every floor. Every change is checked at once.
5. **The building in 3D:** drag to turn it, use the wheel to zoom. *Compact* and *Exploded* move the floors together or apart.
6. **The building:** the result for the whole building.
7. **Utilisation:** how much of its capacity a part uses. 100 % is the limit; hatched areas are above it. The number at the right is a typical high value: 99 of 100 spots use less.
8. **Deflection:** how much the slabs bend, compared with the same building without inner walls (100 %). It is not a value in millimetres.

Point at a wall or a slab to see its own numbers under *This element*.

## Ask the model

![The model suggests the next wall](images/structure-ask.webp)

1. **Ask the model** opens this page.
2. **Add walls or take walls out:** the model looks for the wall that helps most, or for the one you need least.
3. **Its suggestion**, drawn on the plan with the value the building would then have.
4. **Add it** puts the wall into the building.
5. **Show the next best** shows another suggestion.
6. **Keep adding** repeats this by itself until the building is below the value on the slider.

## Good to know

- The model knows buildings of one to five storeys, at most 19.4 x 59.4 m, with walls and slabs of 150 mm timber and one fixed load. Other materials, thicknesses and loads cannot be set.
- Your building is not saved. Reloading the page brings back the start building.

More depth: *How it works* in the header. Last checked: 2027-01-02.
