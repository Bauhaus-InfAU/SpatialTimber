/** @jsxRuntime automatic */
// The third part of the Documents panel, Tools of this project (STEP2.md sections 5.3 and 7, H068): one row per tool of
// the project's toolbox with its title, current version and the line it serves (measures or criteria, the line's text);
// Open shows the plain explanation, the automatic checks and the script of a version, read through `tool_file`; older
// versions are listed under the tool, each with its own Open. No Attach for tools and no review (AP23). Rendered by
// DocumentsPanel.tsx; its styles (styles/ptools.css) are imported by JobSheet.tsx: this module is imported by the node
// tests too (hence the automatic JSX runtime above, which the node tests' loader needs).
import { useEffect, useState } from "react";
import { noTools, olderVersions, openedTool, servesWords, toolVersionFileUrl, versionWords } from "../studio/ptools";
import type { OpenedTool, ToolboxTool } from "../studio/ptools";

/** What Open shows of one version of a tool: the plain explanation, the automatic checks, the script. */
export function ToolOpenView({ o, tag }: { o: OpenedTool | null; tag: string }) {
  if (!o) return <div className="pt-open"><p className="dc-empty">Reading {tag} …</p></div>;
  return (
    <div className="pt-open" aria-label={`The tool ${tag}`}>
      <span className="pt-open-h">What it does</span>
      <p>{o.explains ?? "No explanation was kept with this version."}</p>
      <span className="pt-open-h">Its checks{o.ok === null ? "" : o.ok ? ": all passed" : ": some failed"}</span>
      {o.checks.length ? (
        <ul>
          {o.checks.map((c) => (
            <li key={c.id} className={c.ok ? "ok" : "off"}>
              <span className="m">{c.ok ? "ok" : "failed"}</span>
              {c.title}
              {!c.ok && c.detail ? `: ${c.detail}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="dc-empty">No checks were kept with this version.</p>
      )}
      <span className="pt-open-h">The script</span>
      {o.script !== null ? <pre>{o.script}</pre> : <p className="dc-empty">The script could not be read.</p>}
    </div>
  );
}

/** One version opened: its three files read through `tool_file`. */
function ToolOpen({ folder, name, v, tag }: { folder: string; name: string; v: number; tag: string }) {
  const [o, setO] = useState<OpenedTool | null>(null);
  useEffect(() => {
    let live = true;
    setO(null);
    const get = async (path: "tool.json" | "checks.json" | "tool.py") => {
      try {
        const r = await fetch(toolVersionFileUrl(folder, name, v, path));
        if (!r.ok) return null;
        return path === "tool.py" ? await r.text() : await r.json();
      } catch {
        return null;
      }
    };
    void (async () => {
      const [t, c, s] = await Promise.all([get("tool.json"), get("checks.json"), get("tool.py")]);
      if (live) setO(openedTool(t, c, typeof s === "string" ? s : null));
    })();
    return () => {
      live = false;
    };
  }, [folder, name, v]);
  return <ToolOpenView o={o} tag={tag} />;
}

/** The third part of the panel: the tools of this project's toolbox. `opened` is the tag of the version open. */
export function ToolsPart({ folder, tools, opened = null, onOpen }: { folder: string; tools: ToolboxTool[] | null; opened?: string | null; onOpen?: (tag: string | null) => void }) {
  const toggle = (tag: string) => onOpen?.(opened === tag ? null : tag);
  return (
    <section className="dc-part">
      <h4>Tools of this project</h4>
      {tools === null ? (
        <p className="dc-empty">Reading…</p>
      ) : tools.length === 0 ? (
        <p className="dc-empty">{noTools()}</p>
      ) : (
        <ul>
          {tools.map((t) => {
            const older = olderVersions(t);
            const openVersion = t.versions.find((x) => x.tag === opened) ?? null;
            const cur = t.versions.find((x) => x.v === t.v) ?? null;
            return (
              <li key={t.name} className="dc-row pt-tool">
                <span className="dc-id">{t.tag}</span>
                <span className="dc-name">
                  <b>{t.title ?? t.name}</b>
                </span>
                <span className="dc-meta">
                  <span className="pt-line">{servesWords(t)}</span>
                  version {t.v}
                  {cur && versionWords(cur) ? ` · ${versionWords(cur)}` : ""}
                </span>
                {older.length > 0 && (
                  <ul className="pt-older" aria-label="Older versions">
                    {older.map((x) => (
                      <li key={x.tag}>
                        older: {x.tag}
                        {versionWords(x) ? ` · ${versionWords(x)}` : ""}
                        <button type="button" onClick={() => toggle(x.tag)}>{opened === x.tag ? "close" : "open"}</button>
                      </li>
                    ))}
                  </ul>
                )}
                <span className="dc-act">
                  <button type="button" onClick={() => toggle(t.tag)}>{opened === t.tag ? "close" : "open"}</button>
                </span>
                {openVersion && <ToolOpen folder={folder} name={t.name} v={openVersion.v} tag={openVersion.tag} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
