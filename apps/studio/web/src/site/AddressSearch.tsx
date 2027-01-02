/** @jsxRuntime automatic */
// The address search over every city offered (H290; IN80, IN81, R29), the one search of the page (IN100): since IN118 and
// IN120 (H355) it stands at the top of the Building tab of the Design Brief instead of on the 3D canvas. It matches as
// you type (the block's own addresses at once, the whole city's from the server's `site_search` a moment after the
// typing stops); Enter or a click chooses a match, which the page turns into "the city in 3D, flown to the address, its
// building selected" (site/searchBus.ts, site/SiteScene.tsx). With more than one city each match names its city, and the
// matches of the city in use stand first (site/addresses.ts mergeMatches). No three.js here: the tab is in the first bundle.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Address } from "./addresses";
import type { CityId } from "./sites";
import { noMatchWords } from "./mapData";
import { useTexts } from "@spatialtimber/ui";
import { BRIEF } from "../texts/brief";
import { loadAddresses, matchAddresses, mergeMatches, searchCities } from "./addresses";
import { onFocusSearch } from "./searchBus";

/** The addresses of a site, loaded once per page (the scene loads the same file for its own names); none for a site without
 *  a file of its own. */
const cache = new Map<string, Promise<Address[]>>();
export function useSiteAddresses(url: string | null): Address[] {
  const [list, setList] = useState<Address[]>([]);
  useEffect(() => {
    let live = true;
    if (url === null) { setList([]); return; }
    if (!cache.has(url)) cache.set(url, loadAddresses(url));
    void cache.get(url)!.then((a) => live && setList(a));
    return () => { live = false; };
  }, [url]);
  return list;
}

const BERLIN: readonly CityId[] = ["berlin"];

/** `addresses`: the block's own, of the city in use (`city`); `cities`: every city offered. */
export function AddressSearch({ addresses, onChoose, disabled = false, city = "berlin", cities = BERLIN }: { addresses: readonly Address[]; onChoose: (a: Address) => void; disabled?: boolean; city?: CityId; cities?: readonly CityId[] }) {
  const t = useTexts(BRIEF);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => onFocusSearch(() => { input.current?.focus(); input.current?.select(); }), []);
  const local = useMemo(() => matchAddresses(addresses, q, 8), [addresses, q]);
  // every city offered from the server (R29), a moment after the typing stops; an answer is for what was typed and for
  // the city in use then
  const all = cities.length > 1;
  const asked = `${city} ${q.trim()}`;
  const [found, setFound] = useState<{ asked: string; list: Address[]; error: string | null; note: string | null }>({ asked: "", list: [], error: null, note: null });
  useEffect(() => {
    const t = q.trim();
    if (t.length < 3) return;
    const ac = new AbortController();
    const h = window.setTimeout(() => void searchCities(t, city, all, ac.signal).then((r) => setFound({ asked: `${city} ${t}`, list: r.addresses, error: r.error, note: r.note })), 160);
    return () => { window.clearTimeout(h); ac.abort(); };
  }, [q, city, all]);
  const hits = useMemo(() => mergeMatches(local, found.asked === asked ? found.list : [], 8, city), [local, found, asked, city]);
  const choose = (a: Address) => {
    setQ(a.a);
    setOpen(false);
    onChoose({ ...a, city: a.city ?? city });
  };
  return (
    <div className="bf-search" role="search">
      <svg className="bf-search-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
      <input
        ref={input}
        type="search"
        className="bf-search-in"
        placeholder={t.searchAddress(cities)}
        aria-label={t.searchAddress(cities)}
        title={t.searchTitle}
        value={q}
        disabled={disabled}
        onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(hits.length - 1, h + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          else if (e.key === "Enter" && hits[hi]) { e.preventDefault(); choose(hits[hi]); }
          else if (e.key === "Escape") { e.stopPropagation(); setQ(""); setOpen(false); }
        }}
      />
      {open && q.trim() && (
        <ul className="bf-search-list" role="listbox" aria-label={t.searchMatches}>
          {hits.length ? hits.map((a, i) => (
            <li key={`${a.a}|${a.b}|${a.city ?? ""}`} role="option" aria-selected={i === hi} className={i === hi ? "on" : ""} onMouseDown={(e) => { e.preventDefault(); choose(a); }} onMouseEnter={() => setHi(i)}>
              {a.a}{(all || !a.b) && <span className="q">{t.cityName(a.city ?? city)}</span>}
            </li>
          )) : <li className="none">{found.asked === asked || q.trim().length < 3 ? (q.trim().length >= 3 ? noMatchWords(found.note, found.error, cities) : noMatchWords(null, null, cities)) : t.searching(cities)}</li>}
        </ul>
      )}
    </div>
  );
}
