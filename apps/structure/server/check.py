"""Structure Check's own question: a building as drawn (outline, storeys, supports, cores, walls) straight into the
surrogate's raster, its loads and deflection, and, when asked, the gradient's suggestions where a wall helps most or
matters least, each suggestion checked exactly.

Format structure-check@1 (request body of POST /api/structure/check):
    {"building": {"outline": [[x, y], ...], "floors": 1..5, "supports": [[x, y], ...], "cores": [[[x, y], ...], ...],
                  "facade": true},                                     optional: false leaves the facade walls out
     "walls": [{"storey": 0.., "a": [x, y], "b": [x, y]}, ...],        interior walls the visitor drew, orthogonal
     "suggest": {"add": 5, "remove": 5, "length": 2.5, "gap": 2.5}}    optional
Metres, on the 0.625 m grid. A wall suggested for adding is at least "length" long and keeps "gap" from every parallel
wall alongside it and from the slab's edge (a room's width), so the suggestions read as rooms, not as stacked fins. The facade (the outline, unless "facade": false) and the cores' walls stand on every
storey and are never suggested for removal. A support off the outline is moved to the nearest node of the outline.

The engine is used as is: stbridge's encode (frame, steps, cell masks), evaluate (loaded pixels, metrics) and the
gradient of thin.py (_Gradient: the smooth stress measure softplus(10 (u - 0.8)) / 10 summed over loaded pixels).
"""
from __future__ import annotations

import math
import time

ADD_LIMIT = 400      # add candidates kept after ranking by the gradient
EXACT = 24           # suggestions checked exactly per direction


def _smooth(np, util, present):
    b = 10.0
    z = b * (util - 0.8)
    sp = np.where(z > 30, z, np.log1p(np.exp(np.minimum(z, 30)))) / b
    return float(sp[present].sum())


class Check:
    def __init__(self, wk, model):
        np, E, EV, P, V = wk._modules()
        self.np, self.E, self.EV = np, E, EV
        EV.SUPPORT_EXCLUDE = True
        self.m = model
        from stbridge.thin import _Gradient, pieces
        self._Gradient, self.pieces = _Gradient, pieces

    # ------------------------------------------------------------------ geometry
    def _frame(self, outline):
        E = self.E
        ring = [{"x": float(p[0]), "y": float(p[1])} for p in outline]
        return E.make_frame({"contours": [{"points": ring}]}), ring

    def _world(self, f, r, c):
        G = self.E.GRID
        fx, fy = f.x0 + (c - f.off_c) * G, f.y0 + (r - f.off_r) * G
        return (round(fy, 4), round(fx, 4)) if f.swap else (round(fx, 4), round(fy, 4))

    def _seg_steps(self, f, a, b):
        r1, c1 = f.node(*a)
        r2, c2 = f.node(*b)
        if r1 == r2 and c1 != c2:
            return {("x", r1, c) for c in range(min(c1, c2), max(c1, c2))}
        if c1 == c2 and r1 != r2:
            return {("y", r, c1) for r in range(min(r1, r2), max(r1, r2))}
        if (r1, c1) == (r2, c2):
            return set()
        raise ValueError(f"wall {a} to {b} is not orthogonal")

    def _step_world(self, f, s):
        kind, r, c = s
        a = self._world(f, r, c)
        b = self._world(f, r, c + 1) if kind == "x" else self._world(f, r + 1, c)
        return a, b

    # ------------------------------------------------------------------ encoding
    def encode(self, q):
        np, E = self.np, self.E
        bd = q["building"]
        n = int(bd["floors"])
        if not 1 <= n <= E.MAX_FLOORS:
            raise ValueError(f"floors must be 1 to {E.MAX_FLOORS}")
        f, ring = self._frame(bd["outline"])
        x = np.zeros((17, E.H, E.W), np.uint8)
        mask = E.cell_mask(f, [ring])
        for k in range(n + 1):
            x[E.slab_ch(k)][mask] = 1
        ring_steps = E.ring_steps(f, ring)
        facade = ring_steps if bd.get("facade", True) else set()
        cores = set()
        for cr in bd.get("cores") or []:
            cores |= E.ring_steps(f, [{"x": float(p[0]), "y": float(p[1])} for p in cr])
        user = {k: set() for k in range(n)}
        for w in q.get("walls") or []:
            k = int(w["storey"])
            if not 0 <= k < n:
                raise ValueError(f"wall on storey {k}: the building has storeys 0 to {n - 1}")
            user[k] |= self._seg_steps(f, w["a"], w["b"]) - facade - cores
        for k in range(n):
            E.draw_steps(x, k, facade | cores | user[k])
        # supports: the nearest node of the outline
        nodes = sorted({(r, c) for _, r, c in ring_steps} | {(r, c + 1) for kd, r, c in ring_steps if kd == "x"} |
                       {(r + 1, c) for kd, r, c in ring_steps if kd == "y"})
        G = E.GRID
        placed = []
        for p in bd.get("supports") or []:
            fx, fy = f.world(float(p[0]), float(p[1]))
            j, i = (fx - f.x0) / G + f.off_c, (fy - f.y0) / G + f.off_r
            r, c = min(nodes, key=lambda rc: (rc[0] - i) ** 2 + (rc[1] - j) ** 2)
            x[E.SUPPORT_CH, r, c] = 1
            placed.append(self._world(f, r, c))
        return {"x": x, "frame": f, "n": n, "mask": mask, "facade": facade, "cores": cores, "user": user,
                "supports": placed, "warnings": list(f.warnings) + ([f"{len(f.off_grid)} points moved onto the 0.625 m grid"] if f.off_grid else [])}

    # ------------------------------------------------------------------ model
    def predict(self, xs):
        np = self.np
        xs = np.asarray(xs)
        return self.m.to_real(self.m.predict(xs.astype(np.float32)))

    def measures(self, real, x):
        np, EV = self.np, self.EV
        me = EV.metrics(real, x).as_dict()
        present = EV.loaded(x)
        me["smooth"] = round(_smooth(np, real[:16], present), 4)
        me["over_m"] = round(float(((real[:16] > 1.0) & present)[[c for c in range(16) if c % 3]].sum()) * self.E.GRID, 3)
        return {k: (round(v, 4) if isinstance(v, float) else v) for k, v in me.items()}

    # ------------------------------------------------------------------ the answer
    def drawing(self, enc, real):
        np, E = self.np, self.E
        f, x, n = enc["frame"], enc["x"], enc["n"]
        G = E.GRID
        storeys = []
        for k in range(n + 1):
            ch = E.slab_ch(k)
            slab = []
            for r, c in np.argwhere(x[ch] > 0):
                a = self._world(f, r, c)
                b = self._world(f, r + 1, c + 1)
                slab.append({"x": min(a[0], b[0]), "y": min(a[1], b[1]), "u": round(float(real[ch, r, c]), 4),
                             "d": round(float(real[16 + k, r, c]), 5) if 16 + k < real.shape[0] else 0.0})
            walls = []
            if k < n:
                for kind, wch in (("x", E.xwall_ch(k)), ("y", E.ywall_ch(k))):
                    for r, c in np.argwhere(x[wch] > 0):
                        s = (kind, int(r), int(c))
                        a, b = self._step_world(f, s)
                        role = "facade" if s in enc["facade"] else "core" if s in enc["cores"] else "interior"
                        walls.append({"a": a, "b": b, "u": round(float(real[wch, r, c]), 4), "role": role})
            storeys.append({"storey": k, "slab": slab, "walls": walls})
        return storeys

    def _piece_world(self, f, k, steps):
        pts = [p for s in steps for p in self._step_world(f, s)]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        ks = list(k) if isinstance(k, tuple) else [k]
        return {"storeys": ks, "a": [min(xs), min(ys)], "b": [max(xs), max(ys)], "m": round(len(steps) * len(ks) * self.E.GRID, 3)}

    def _spans(self, x, n, mask, g, enc, length=4, gap=4):
        """Add candidates: on every grid line, the empty sides inside the slab split where a wall of the other direction
        meets the line (a wall from wall to wall, as one would draw it); each on one storey and, where the line is free
        on all storeys, stacked over all of them. (est, storeys, steps), est the gradient summed over the sides.
        Two rules keep the walls something one could live between: a wall is at least `length` sides long, and it keeps
        `gap` sides (a room's width) from every parallel wall alongside it and from the slab's edge."""
        E, np = self.E, self.np
        H, W = mask.shape
        runs = {}

        def roomy(kind, xw, yw, line, p0, p1):
            for d in range(1, gap):
                for l in (line - d, line + d):
                    for pos in range(p0, p1 + 1):
                        if kind == "x":
                            if not (0 < l < H and mask[l - 1, pos] and mask[l, pos]) or xw[l, pos]:
                                return False
                        elif not (0 < l < W and mask[pos, l - 1] and mask[pos, l]) or yw[pos, l]:
                            return False
            return True
        for k in range(n):
            xw, yw = x[E.xwall_ch(k)] > 0, x[E.ywall_ch(k)] > 0

            def has_y(r, c):
                return (0 < r <= H and yw[r - 1, c]) or (0 <= r < H and yw[r, c])

            def has_x(r, c):
                return (0 < c <= W and xw[r, c - 1]) or (0 <= c < W and xw[r, c])
            for kind in ("x", "y"):
                lines = range(1, H) if kind == "x" else range(1, W)
                for line in lines:
                    cur = []
                    span = range(W) if kind == "x" else range(H)
                    def keep(cur):
                        if len(cur) >= max(2, length) and roomy(kind, xw, yw, line, cur[0], cur[-1]):
                            runs.setdefault((kind, line, cur[0], cur[-1]), set()).add(k)
                    for pos in span:
                        if kind == "x":
                            ok = mask[line - 1, pos] and mask[line, pos] and not xw[line, pos]
                            cut = has_y(line, pos)
                        else:
                            ok = mask[pos, line - 1] and mask[pos, line] and not yw[pos, line]
                            cut = has_x(pos, line)
                        if cur and (cut or not ok):
                            keep(cur)
                            cur = []
                        if ok:
                            cur.append(pos)
                    keep(cur)
        out = []
        for (kind, line, p0, p1), ks in runs.items():
            steps = [(kind, line, p) if kind == "x" else (kind, p, line) for p in range(p0, p1 + 1)]
            per = {}
            for k in ks:
                ch = E.xwall_ch(k) if kind == "x" else E.ywall_ch(k)
                per[k] = float(sum(g[ch, s[1], s[2]] for s in steps))
                out.append((per[k], k, steps))
            if len(ks) == n and n > 1:
                out.append((sum(per.values()), tuple(range(n)), steps))
        return out

    def suggest(self, enc, real, opts):
        """The gradient once (dJ/dx for every wall side of every storey), then the best add and remove pieces checked
        exactly in one batch each. est: the gradient's first-order change of the smooth measure; exact: the change
        predicted with the piece added or removed, with the measures of the building then."""
        np, E = self.np, self.E
        f, x, n = enc["frame"], enc["x"], enc["n"]
        t0 = time.perf_counter()

        class Ev:
            model = self.m
        g = self._Gradient(Ev, x)(x)
        t_grad = time.perf_counter() - t0
        J0 = _smooth(np, real[:16], self.EV.loaded(x))
        L = max(1, round(float(opts.get("length", 2.5)) / E.GRID))
        mask = enc["mask"]
        H, W = mask.shape

        def inside_x(r, c):   # horizontal side between cell rows r-1 and r, column c: slab on both sides
            return 0 < r < H and mask[r - 1, c] and mask[r, c]

        def inside_y(r, c):
            return 0 < c < W and mask[r, c - 1] and mask[r, c]

        gap = max(1, round(float(opts.get("gap", 2.5)) / E.GRID))
        adds = self._spans(x, n, mask, g, enc, L, gap)
        adds.sort(key=lambda t: t[0])
        best_add = adds[:ADD_LIMIT]
        rems = []
        for k in range(n):
            for _, piece in self.pieces(x, k, enc["user"][k]):
                ch_of = lambda s: E.xwall_ch(k) if s[0] == "x" else E.ywall_ch(k)
                est = -float(sum(g[ch_of(s), s[1], s[2]] for s in piece))
                rems.append((est, k, piece))
        rems.sort(key=lambda t: t[0])

        def exact(cands, value):
            if not cands:
                return [], 0.0
            t = time.perf_counter()
            xs = []
            for _, ks, steps in cands:
                xx = x.copy()
                for k in (ks if isinstance(ks, tuple) else (ks,)):
                    for s in steps:
                        xx[E.xwall_ch(k) if s[0] == "x" else E.ywall_ch(k), s[1], s[2]] = value
                xs.append(xx)
            reals = self.predict(np.stack(xs))
            out = []
            for (est, k, steps), xx, rr in zip(cands, xs, reals):
                me = self.measures(rr, xx)
                out.append({**self._piece_world(f, k, steps), "est": round(est, 4), "exact": round(me["smooth"] - J0, 4),
                            "measures": {kk: me[kk] for kk in ("max_util", "p99_util", "overloaded_px", "over_m", "max_disp_mm", "wall_m")}})
            out.sort(key=lambda s: s["exact"])
            return out, time.perf_counter() - t

        n_add, n_rem = int(opts.get("add", 5)), int(opts.get("remove", 5))
        add, t_add = exact(best_add[:max(EXACT, n_add)], 1) if n_add else ([], 0.0)
        rem, t_rem = exact(rems[:max(EXACT, n_rem)], 0) if n_rem else ([], 0.0)
        # the gradient field itself, per storey, for drawing: every empty inside side and every user wall side
        field = []
        for k in range(n):
            for kind, ch in (("x", E.xwall_ch(k)), ("y", E.ywall_ch(k))):
                for r in range(H):
                    for c in range(W):
                        inside = inside_x(r, c) if kind == "x" else inside_y(r, c)
                        s = (kind, r, c)
                        if (inside and x[ch, r, c] == 0) or s in enc["user"][k]:
                            v = float(g[ch, r, c])
                            if abs(v) > 1e-4:
                                a, b = self._step_world(f, s)
                                field.append([k, a[0], a[1], b[0], b[1], round(v if x[ch, r, c] == 0 else -v, 4), int(x[ch, r, c])])
        return {"add": add[:n_add], "remove": rem[:n_rem], "candidates": {"add": len(adds), "remove": len(rems)},
                "field": field, "seconds": {"gradient": round(t_grad, 4), "add": round(t_add, 4), "remove": round(t_rem, 4)}}

    def run(self, q):
        t0 = time.perf_counter()
        enc = self.encode(q)
        t1 = time.perf_counter()
        real = self.predict(enc["x"][None])[0]
        t2 = time.perf_counter()
        out = {"format": "structure-check@1", "floors": enc["n"], "frame": {"swap": bool(enc["frame"].swap)},
               "supports": enc["supports"], "measures": self.measures(real, enc["x"]), "storeys": self.drawing(enc, real),
               "warnings": enc["warnings"]}
        if q.get("suggest"):
            out["suggest"] = self.suggest(enc, real, q["suggest"])
        out["seconds"] = {"encode": round(t1 - t0, 4), "predict": round(t2 - t1, 4), "all": round(time.perf_counter() - t0, 4)}
        return out
