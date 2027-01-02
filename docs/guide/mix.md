# Apartment Mix

**What it does:** you give a building and the apartments you want in it. The tool divides every floor into apartments and corridors in many ways and ranks the whole buildings it finds. It works by rules and search, not with a trained model.

**Address:** http://127.0.0.1:8772/

## Set up the building and the mix

![The Apartment Mix before the first run](images/mix-start.webp)

1. **Building:** choose one of three examples, or *draw* your own outline. To draw, click the corners on the canvas, and click the first corner again to close the outline.
2. **Outline:** open this row to edit the outline. Then drag a corner or a side on floor 1, or double-click a side to add a corner.
3. **Cores:** number, stair type, size and position of the stair cores. A core can also be dragged on the plan.
4. **Supports:** the columns on the facades and their largest span.
5. **Target mix:** number of storeys, apartments per core and corridor width. The text below says how many apartments fit.
6. **The mix:** drag the borders in the bar to change the shares of the types. In the rows below, drag the ends to change the smallest and largest area of a type, and the line to change its target area.
7. **Generate:** starts the search, which takes about 10 to 20 seconds for the start building. *Mixed floors* gives every storey its own plan; *same floors* repeats one plan.

## Read the result

![A result of the Apartment Mix](images/mix-result.webp)

1. **The plans** of the option you look at, floor by floor, with type and area of each apartment.
2. **The option on the canvas:** its measures. Click one to see it on the plans.
3. **Mix match:** how close the option comes to the mix you asked for. 100 is exact.
4. **Furnishable:** how many apartments have a furnished plan in the Apartment Archive that fits them.
5. **Shape:** how good the outlines are: compact, few corners, enough facade for the rooms.
6. **Structure:** how well the walls carry the floors above, estimated by the model of the [Structure Check](structure.md).
7. **Options, ranked:** all options as a table. Click a row to show it on the canvas, click a column to sort by it. *All* combines furnishable (60 %), shape (25 %) and structure (15 %).
8. **Columns:** a filled square carries a wall; an empty one has no wall on it.

## Good to know

- After a change to the building or the mix, press *Generate* again.
- The same input gives the same options.
- Nothing is saved. Reloading the page or *Start over* clears your building and the options.
- If no floor plans are found, try fewer apartments per core or another mix.

More depth: *How it works* in the header. Last checked: 2027-01-02.
