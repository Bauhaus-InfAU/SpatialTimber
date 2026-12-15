// The hover label of a 3D view (the Design Studio's extension, Martin 2026-12-15): what is under the cursor, in the ui's
// tooltip look (the inverse surface of the context menu's tooltips), placed by the app at a screen point (the surface
// hit projected to the view). A plain element, no three: the app projects the point and passes pixels relative to the
// view's positioned box. It never takes the pointer, so it never steals the hover it describes.

export type Tip3DProps = {
  /** the point in px, relative to the nearest positioned ancestor (the 3D view's box) */
  x: number;
  y: number;
  /** a small mono line above: what kind of thing ("4-room apartment", "Bedroom in F3-01", "Daylight") */
  eyebrow?: string;
  /** its name or size ("F3-01 · 91.2 m²", "Bedroom") */
  label: string;
  /** an analysis value as text ("0.82", "96 %"); shown in mono at the right */
  value?: string;
  /** the value's colour on the ramp (rampColour or utilColour3D), a small swatch before the value */
  swatch?: string;
};

/** A label over a point of a 3D view: it stands centred above the point, 10 px clear of it. */
export function Tip3D({ x, y, eyebrow, label, value, swatch }: Tip3DProps) {
  return (
    <div className="st-tip3d" role="status" style={{ left: x, top: y }}>
      <div className="st-tip3d-txt">
        {eyebrow ? <span className="st-tip3d-eye">{eyebrow}</span> : null}
        <span className="st-tip3d-label">{label}</span>
      </div>
      {value != null ? (
        <span className="st-tip3d-value">
          {swatch ? <i className="st-tip3d-sw" style={{ background: swatch }} aria-hidden="true" /> : null}
          {value}
        </span>
      ) : null}
    </div>
  );
}
