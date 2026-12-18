// Full screen (D3 round 3, Canvas.dc.html: Select, Comment and full screen top right): the page fills the screen, the
// button or Esc leaves. The Fit that stood here is the zoom row's (ui ZoomPill).
import { useEffect, useState } from "react";
import { Icon } from "./Header";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

export function FullScreenButton() {
  const [on, setOn] = useState(() => typeof document !== "undefined" && !!document.fullscreenElement);
  useEffect(() => {
    const f = () => setOn(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  const t = useTexts(CANVAS);
  const title = on ? t.fullScreenLeave : t.fullScreen;
  return (
    <button type="button" className={`sd-iconbtn sn-fullscreen${on ? " on" : ""}`} title={title} aria-label={title} aria-pressed={on} onClick={toggle}>
      <Icon name="fit" />
    </button>
  );
}
