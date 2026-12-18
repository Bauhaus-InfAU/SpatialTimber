// A project's folder as the page shows it: relative to the projects folder ("projects\my project"), never the
// machine's full path, which carries a user name. The page still holds and sends the real path; this is only what a
// visitor reads (the project dialog's field, the header's project button and menu, the notice of a new project, the
// editor's try-out list). The server's refusals follow the same rule (stc_studio/folders.py `shown_folder`).

const parts = (s: string): string[] => s.split(/[\\/]+/).filter(Boolean);
/** The separator of the server's machine, read from its projects folder. */
const sepOf = (root: string | null): string => (root && root.includes("/") && !root.includes("\\") ? "/" : "\\");
/** A Windows path compares without case. */
const same = (a: string, b: string, root: string): boolean => (sepOf(root) === "\\" ? a.toLowerCase() === b.toLowerCase() : a === b);

/** A drive, a share or a root at the start: a full path, as against a name under the projects folder. */
export const isFullPath = (s: string): boolean => /^\s*([A-Za-z]:|[\\/])/.test(s);

/** The projects folder's own name, the first part of every folder shown ("projects"). */
export function rootName(root: string | null): string {
  const p = root ? parts(root) : [];
  return p.length ? p[p.length - 1] : "projects";
}

/** `folder` as shown: under the projects folder `root` its path from there, led by that folder's name; elsewhere (or
 *  with no root known) its last folder name only. */
export function shownFolder(folder: string | null | undefined, root: string | null): string {
  if (!folder) return "";
  const f = parts(folder);
  if (!isFullPath(folder)) return [rootName(root), ...stripRoot(f, root)].join(sepOf(root));
  const r = root ? parts(root) : [];
  const under = !!root && r.length > 0 && f.length >= r.length && r.every((x, i) => same(x, f[i], root));
  if (under) return [rootName(root), ...f.slice(r.length)].join(sepOf(root));
  return f.length ? f[f.length - 1] : "";
}

/** A name under the projects folder without the folder's own name in front ("projects\a" is "a"). */
function stripRoot(f: string[], root: string | null): string[] {
  return f.length > 1 && same(f[0], rootName(root), root ?? "\\") ? f.slice(1) : f;
}

/** The folder a new project gets when the field is left alone, as shown. */
export const defaultShown = (name: string, root: string | null): string => (root ? `${rootName(root)}${sepOf(root)}${name}` : "");

/** What the page sends for a folder typed into the field: a full path as typed; a name as the server reads it, under
 *  its projects folder (the folder's own name in front, as the field shows it, is taken off). */
export function typedFolder(typed: string, root: string | null): string {
  const s = typed.trim();
  if (!s || isFullPath(s)) return s;
  return stripRoot(parts(s), root).join(sepOf(root));
}

// ── a folder in a link ──
// A link the visitor opens (an upload's Open, the try-out page's project links) stands in the browser's address bar:
// a project under the projects folder is named there from that folder on ("my project", "deep/two"), which the
// server reads under its projects folder (stc_studio/folders.py `check_folder`); only a project outside it keeps its
// full path, since nothing shorter names it.

let known: string | null = null;
/** The server's projects folder, told once it is read (ui/useProject.ts from `info`, editor/Shell.tsx from `projects`). */
export const setProjectsRoot = (root: string | null | undefined): void => {
  known = root && root.trim() ? root : null;
};
/** The projects folder the page knows now (null: not read yet). */
export const projectsRoot = (): string | null => known;

/** `folder` as a link carries it: under the projects folder `root` its path from there, in the server's separator;
 *  the projects folder itself, a folder elsewhere, or with no root known: as it is. A name that is already relative
 *  stays. */
export function linkFolder(folder: string, root: string | null = known): string {
  if (!isFullPath(folder) || !root) return folder;
  const f = parts(folder);
  const r = parts(root);
  const under = r.length > 0 && f.length > r.length && r.every((x, i) => same(x, f[i], root));
  return under ? f.slice(r.length).join(sepOf(root)) : folder;
}
