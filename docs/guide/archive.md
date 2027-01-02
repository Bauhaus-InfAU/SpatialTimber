# Apartment Archive

**What it does:** the archive holds 1,804 apartment plans. Each was designed by an AI model inside a given outline, checked against a set of design criteria and measured. You can search them by their measures, or draw an outline and see which plans fit it.

**Address:** http://127.0.0.1:8771/

## Explore the archive

![The Explore page of the Apartment Archive](images/archive-explore.webp)

1. **Explore** and **Match an outline** are the two pages of the tool.
2. **The plans in range**, best furnished first. Click one to open it.
3. **Starting points:** this menu offers prepared selections such as *Family apartments*, chooses the criteria the plans must meet, and clears all ranges.
4. **The plot:** every line is one apartment, every vertical axis one measure. Drag on an axis to keep only a range; drag on further axes to narrow it more. The white line is the open plan. The plus at the right adds a measure.
5. **The plan**, with its furniture. Zoom in for more detail. The arrows at the top left step through the plans in range.
6. **Performance:** the measures of this plan, compared with the other plans of its type.

## See where a measure comes from

![The Daylight measure shown on the plans](images/archive-measure.webp)

1. **Click a measure**, here *Daylight*. It opens with a scale on which you can also drag a range. Click it again to let go.
2. **The plan** takes the colours of this measure. Here, hatched areas are more than 3.75 m away from a window.
3. **The small plans** take the same colours, so you can compare them at a glance.

## Find a plan for your outline

![The Match an outline page](images/archive-match.webp)

1. **Draw outline:** click the corners on the canvas; click the first one again to close it.
2. **Shapes:** or start from a prepared outline.
3. **Edit:** click a side to choose whether it is an outer or an inner wall. Drag a side or a point to change the shape.
4. **The entrance:** it lies on an inner wall, inside the orange zone.
5. **Search** places each matching plan on your outline and checks it there. This takes a few seconds per plan.
6. **Same outline:** plans made for exactly this outline. They appear at once.
7. **Stretched to fit:** other plans, widened or narrowed to fit your outline. The label says by how much.

## Good to know

- When the page opens, 255 of 1,762 plans are in range. The 1,762 are those that meet the criteria set *Project standard*. The other 42 were checked against other criteria; choose *All plans* in the menu (3) to see them.
- The tool only reads the archive. You cannot change or delete anything.

More depth: *How it works* in the header. The archive is also published as data: https://github.com/Bauhaus-InfAU/SpatialTimber-Apartment-Archive. Last checked: 2027-01-02.
