# Layout Generator

**What it does:** you draw the outline of one apartment and say how many rooms it should have. A trained image model draws room layouts into it. The tool then turns each drawing into a plan with walls, doors, windows and furniture, and checks it.

**Address:** http://127.0.0.1:8773/

## Draw an outline and start

![The Layout Generator before a run](images/layout-start.webp)

1. **Draw outline:** click the corners on the canvas, and click the first one again to close the outline.
2. **Shapes:** or start from one of four prepared outlines.
3. **Support points** (optional): places on the outer walls where inner walls may meet them. Click an outer wall to set one.
4. **Suggest** sets the support points for you, about every 5.6 m.
5. **Settings:** rooms per design (the living room and the bedrooms), designs per run, and whether the run stops early once enough valid designs are found.
6. **Generate** starts the run. Ten designs take about a minute, including the furniture.
7. **The entrance zone**, in orange. It lies on an inner wall; drag its ends to change it.
8. **Outer and inner walls:** outer walls are thick and get the windows, inner walls are thin. Click a side to change its kind.

## Read the result

![Designs of one run](images/layout-result.webp)

1. **Valid designs:** how many of the designs have the right number of rooms and can be read as a plan. Often only three to six of ten pass. This is normal: the model draws many designs quickly, and the check sorts out the ones that do not work.
2. **The valid designs**, best first. Click one to open it. *Sort* changes the order.
3. **Not valid:** the other designs, each with the reason.
4. **Raw or Processed:** *Raw* shows what the model drew, *Processed* the finished plan.
5. **The plan**, with its furniture.
6. **Where the area goes:** how much floor each kind of room has.
7. **Performance:** the measures, compared with the plans of the [Apartment Archive](archive.md). Click one to see it on the plan.

## Good to know

- Another run on the same outline adds designs. A changed outline clears them.
- **One session for everybody:** all browser windows on this computer show the same outline and designs. If two people use the tool at once, they change each other's work.
- Each run gives new designs, so your result will differ from the picture.
- Nothing is saved. *Start over* clears everything.

More depth: *How it works* in the header. Last checked: 2027-01-02.
