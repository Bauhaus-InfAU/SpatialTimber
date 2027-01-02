/** @jsxRuntime automatic */
import { memo, useEffect, useMemo, useState } from "react";
import { AppHeader, useLang, useTexts } from "@spatialtimber/ui";
import type { LockButtonProps } from "@spatialtimber/ui";
import { FRAME } from "../texts/frame";
import { studioHow } from "../how";
import { offeredIds, useCities } from "../site/mapData";
import { STUDIO_LINKS } from "../links";
import type { Theme } from "../studio/theme";
// The top line: the shared header of the demo apps (@spatialtimber/ui AppHeader, header B; request Q4) holding the
// project as one button (D3 round 1): its name, and in its menu New project, Open a project and this project's folder.
// No Save: the server writes every step. The lockup comes from ui; the icons
// below are the studio's, used across the page.

const Ico = {
  plus: <path d="M12 5v14M5 12h14" />,
  open: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  swap: <path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />,
  lock: <path d="M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />,
  unlock: <path d="M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2" />,
  bin: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 10.5v6M13.5 10.5v6" />,
  prev: <path d="M15 18l-6-6 6-6" />,
  next: <path d="M9 18l6-6-6-6" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  select: <path d="M5 3l14 8-6 1.6L10 19Z" />,
  pin: <path d="M12 21s-6-5.4-6-10a6 6 0 0 1 12 0c0 4.6-6 10-6 10Z M12 8.5v3 M10.5 10h3" />,
  brief: <path d="M7 3h7l4 4v14H7Z M14 3v4h4 M10 12h5M10 15.5h5M10 9h2" />,
  send: <path d="M5 12h13M12 5l7 7-7 7" />,
  stop: <path d="M7 7h10v10H7Z" />,
  back: <path d="M10 6l-6 6 6 6M4 12h16" />,
  layers: <path d="M12 3l9 5-9 5-9-5Z M3 13l9 5 9-5" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
};
export type IconName = keyof typeof Ico;
export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {Ico[name]}
  </svg>
);

/** The top line (IN76, IN79; request Q4: header B of @spatialtimber/ui): the shared `AppHeader` (64 px, light in both
 *  themes, the lockup with the two universities, the tool's name and line, Home, About, light or dark, the funder's
 *  logos) with the studio's own part as its children: D3 round 1 (the architect's go 2026-12-13, Q2): one project button with
 *  the project's name; its menu holds New project, Open a project and this project's folder as text to copy. Settings
 *  is gone (its only content was the theme, which the header's sun button sets; App follows `data-theme` on <html>).
 *  The header is mounted anew when the theme changes, so its button shows the theme in force. */
/** Memoized with stable props from App (2026-12-13): ui's sheets (How it works, About) listen for Escape on the window
 *  and subscribe again whenever the header renders; a render of the studio between two listeners of one key press (its
 *  own Escape handlers set state, and React flushes between a real event's listeners) would take ui's listener away
 *  before it is called, so Escape did not close them. App's re-renders no longer reach the header. */
export const Header = memo(HeaderBar);
/** `lock`: the chat's lock (ui's LockButton, after About), there only while a PIN is set (ui/useChatLock.ts). */
function HeaderBar({ name, folder, onNew, onOpen, theme, onStartOver, startOverAsk, lock }: { name: string | null; folder: string | null; onNew: () => void; onOpen: () => void; theme?: Theme; onStartOver?: () => void; startOverAsk?: string; lock?: LockButtonProps }) {
  const t = useTexts(FRAME);
  // How it works is one document per language (ui rule 31): the one of the language shown, built once per language (and
  // again when the server has named the cities it offers)
  const lang = useLang();
  const cities = useCities();
  const how = useMemo(() => studioHow(lang, offeredIds(cities)), [lang, cities]);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.(".sn-projmenu-wrap")) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", off);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);
  const pick = (f: () => void) => () => {
    setMenu(false);
    f();
  };
  return (
    <AppHeader key={theme ?? "dark"} app="studio" links={STUDIO_LINKS} how={how} onStartOver={onStartOver} startOverAsk={startOverAsk} lock={lock}>
      <span className="sn-projmenu-wrap">
        <button type="button" className="st-topbtn sn-projbtn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)} title={folder ? t.projectTitle(name, folder) : t.projectTitleNone}>
          <Icon name="open" />
          <b className="sn-project-name">{name ?? t.noProject}</b>
          <span className="chev" aria-hidden="true">
            <Icon name="chevron" />
          </span>
        </button>
        {menu && (
          <span className="sn-projmenu" role="menu" aria-label={t.projectMenu}>
            <button type="button" role="menuitem" onClick={pick(onNew)} title={t.newProjectTitle}>
              <Icon name="plus" />
              {t.newProject}
            </button>
            <button type="button" role="menuitem" onClick={pick(onOpen)} title={t.openProjectTitle}>
              <Icon name="open" />
              {t.openProjectItem}
            </button>
            {folder && (
              <>
                <hr />
                <span className="lbl">{t.projectFolderOf}</span>
                <code className="sd-project-folder" title={t.selectAndCopy}>{folder}</code>
              </>
            )}
          </span>
        )}
      </span>
    </AppHeader>
  );
}
