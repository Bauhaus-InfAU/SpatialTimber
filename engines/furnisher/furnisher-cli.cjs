var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// ../../furnisher-engine/node_modules/splaytree/dist/splaytree.umd.cjs
var require_splaytree_umd = __commonJS({
  "../../furnisher-engine/node_modules/splaytree/dist/splaytree.umd.cjs"(exports2, module2) {
    (function(h, c) {
      typeof exports2 == "object" && typeof module2 < "u" ? module2.exports = c() : typeof define == "function" && define.amd ? define(c) : (h = typeof globalThis < "u" ? globalThis : h || self, h.SplayTree = c());
    })(exports2, (function() {
      "use strict";
      class h {
        constructor(t, e) {
          this.next = null, this.key = t, this.data = e, this.left = null, this.right = null;
        }
      }
      function c(n, t) {
        return n > t ? 1 : n < t ? -1 : 0;
      }
      function u(n, t, e) {
        const r = new h(null, null);
        let i = r, l = r;
        for (; ; ) {
          const o = e(n, t.key);
          if (o < 0) {
            if (t.left === null) break;
            if (e(n, t.left.key) < 0) {
              const s = t.left;
              if (t.left = s.right, s.right = t, t = s, t.left === null) break;
            }
            l.left = t, l = t, t = t.left;
          } else if (o > 0) {
            if (t.right === null) break;
            if (e(n, t.right.key) > 0) {
              const s = t.right;
              if (t.right = s.left, s.left = t, t = s, t.right === null) break;
            }
            i.right = t, i = t, t = t.right;
          } else break;
        }
        return i.right = t.left, l.left = t.right, t.left = r.right, t.right = r.left, t;
      }
      function _(n, t, e, r) {
        const i = new h(n, t);
        if (e === null) return i.left = i.right = null, i;
        e = u(n, e, r);
        const l = r(n, e.key);
        return l < 0 ? (i.left = e.left, i.right = e, e.left = null) : l >= 0 && (i.right = e.right, i.left = e, e.right = null), i;
      }
      function d(n, t, e) {
        let r = null, i = null;
        if (t) {
          t = u(n, t, e);
          const l = e(t.key, n);
          l === 0 ? (r = t.left, i = t.right) : l < 0 ? (i = t.right, t.right = null, r = t) : (r = t.left, t.left = null, i = t);
        }
        return { left: r, right: i };
      }
      function w(n, t, e) {
        return t === null ? n : (n === null || (t = u(n.key, t, e), t.left = n), t);
      }
      function a(n, t, e, r, i) {
        if (n) {
          r(`${t}${e ? "\u2514\u2500\u2500 " : "\u251C\u2500\u2500 "}${i(n)}
`);
          const l = t + (e ? "    " : "\u2502   ");
          n.left && a(n.left, l, false, r, i), n.right && a(n.right, l, true, r, i);
        }
      }
      class x {
        constructor(t = c) {
          this._root = null, this._size = 0, this._comparator = t;
        }
        insert(t, e) {
          return this._size++, this._root = _(t, e, this._root, this._comparator);
        }
        add(t, e) {
          const r = new h(t, e);
          this._root === null && (r.left = r.right = null, this._size++, this._root = r);
          const i = this._comparator, l = u(t, this._root, i), o = i(t, l.key);
          return o === 0 ? this._root = l : (o < 0 ? (r.left = l.left, r.right = l, l.left = null) : o > 0 && (r.right = l.right, r.left = l, l.right = null), this._size++, this._root = r), this._root;
        }
        remove(t) {
          this._root = this._remove(t, this._root, this._comparator);
        }
        _remove(t, e, r) {
          let i;
          return e === null ? null : (e = u(t, e, r), r(t, e.key) === 0 ? (e.left === null ? i = e.right : (i = u(t, e.left, r), i.right = e.right), this._size--, i) : e);
        }
        pop() {
          let t = this._root;
          if (t) {
            for (; t.left; ) t = t.left;
            return this._root = u(t.key, this._root, this._comparator), this._root = this._remove(t.key, this._root, this._comparator), { key: t.key, data: t.data };
          }
          return null;
        }
        findStatic(t) {
          let e = this._root;
          const r = this._comparator;
          for (; e; ) {
            const i = r(t, e.key);
            if (i === 0) return e;
            i < 0 ? e = e.left : e = e.right;
          }
          return null;
        }
        find(t) {
          return this._root && (this._root = u(t, this._root, this._comparator), this._comparator(t, this._root.key) !== 0) ? null : this._root;
        }
        contains(t) {
          let e = this._root;
          const r = this._comparator;
          for (; e; ) {
            const i = r(t, e.key);
            if (i === 0) return true;
            i < 0 ? e = e.left : e = e.right;
          }
          return false;
        }
        forEach(t, e) {
          let r = this._root;
          const i = [];
          let l = false;
          for (; !l; ) r !== null ? (i.push(r), r = r.left) : i.length !== 0 ? (r = i.pop(), t.call(e, r), r = r.right) : l = true;
          return this;
        }
        range(t, e, r, i) {
          const l = [], o = this._comparator;
          let s = this._root, f;
          for (; l.length !== 0 || s; ) if (s) l.push(s), s = s.left;
          else {
            if (s = l.pop(), f = o(s.key, e), f > 0) break;
            if (o(s.key, t) >= 0 && r.call(i, s)) return this;
            s = s.right;
          }
          return this;
        }
        keys() {
          const t = [];
          return this.forEach(({ key: e }) => {
            t.push(e);
          }), t;
        }
        values() {
          const t = [];
          return this.forEach(({ data: e }) => {
            t.push(e);
          }), t;
        }
        min() {
          return this._root ? this.minNode(this._root).key : null;
        }
        max() {
          return this._root ? this.maxNode(this._root).key : null;
        }
        minNode(t = this._root) {
          if (t) for (; t.left; ) t = t.left;
          return t;
        }
        maxNode(t = this._root) {
          if (t) for (; t.right; ) t = t.right;
          return t;
        }
        at(t) {
          let e = this._root, r = false, i = 0;
          const l = [];
          for (; !r; ) if (e) l.push(e), e = e.left;
          else if (l.length > 0) {
            if (e = l.pop(), i === t) return e;
            i++, e = e.right;
          } else r = true;
          return null;
        }
        next(t) {
          let e = this._root, r = null;
          if (t.right) {
            for (r = t.right; r.left; ) r = r.left;
            return r;
          }
          const i = this._comparator;
          for (; e; ) {
            const l = i(t.key, e.key);
            if (l === 0) break;
            l < 0 ? (r = e, e = e.left) : e = e.right;
          }
          return r;
        }
        prev(t) {
          let e = this._root, r = null;
          if (t.left !== null) {
            for (r = t.left; r.right; ) r = r.right;
            return r;
          }
          const i = this._comparator;
          for (; e; ) {
            const l = i(t.key, e.key);
            if (l === 0) break;
            l < 0 ? e = e.left : (r = e, e = e.right);
          }
          return r;
        }
        clear() {
          return this._root = null, this._size = 0, this;
        }
        toList() {
          return y(this._root);
        }
        load(t, e = [], r = false) {
          let i = t.length;
          const l = this._comparator;
          if (r && m(t, e, 0, i - 1, l), this._root === null) this._root = p(t, e, 0, i), this._size = i;
          else {
            const o = z(this.toList(), k(t, e), l);
            i = this._size + i, this._root = g({ head: o }, 0, i);
          }
          return this;
        }
        isEmpty() {
          return this._root === null;
        }
        get size() {
          return this._size;
        }
        get root() {
          return this._root;
        }
        toString(t = (e) => String(e.key)) {
          const e = [];
          return a(this._root, "", true, (r) => e.push(r), t), e.join("");
        }
        update(t, e, r) {
          const i = this._comparator;
          let { left: l, right: o } = d(t, this._root, i);
          i(t, e) < 0 ? o = _(e, r, o, i) : l = _(e, r, l, i), this._root = w(l, o, i);
        }
        split(t) {
          return d(t, this._root, this._comparator);
        }
        *[Symbol.iterator]() {
          let t = this._root;
          const e = [];
          let r = false;
          for (; !r; ) t !== null ? (e.push(t), t = t.left) : e.length !== 0 ? (t = e.pop(), yield t, t = t.right) : r = true;
        }
      }
      function p(n, t, e, r) {
        const i = r - e;
        if (i > 0) {
          const l = e + Math.floor(i / 2), o = n[l], s = t[l], f = new h(o, s);
          return f.left = p(n, t, e, l), f.right = p(n, t, l + 1, r), f;
        }
        return null;
      }
      function k(n, t) {
        const e = new h(null, null);
        let r = e;
        for (let i = 0; i < n.length; i++) r = r.next = new h(n[i], t[i]);
        return r.next = null, e.next;
      }
      function y(n) {
        let t = n;
        const e = [];
        let r = false;
        const i = new h(null, null);
        let l = i;
        for (; !r; ) t ? (e.push(t), t = t.left) : e.length > 0 ? (t = l = l.next = e.pop(), t = t.right) : r = true;
        return l.next = null, i.next;
      }
      function g(n, t, e) {
        const r = e - t;
        if (r > 0) {
          const i = t + Math.floor(r / 2), l = g(n, t, i), o = n.head;
          return o.left = l, n.head = n.head.next, o.right = g(n, i + 1, e), o;
        }
        return null;
      }
      function z(n, t, e) {
        const r = new h(null, null);
        let i = r, l = n, o = t;
        for (; l !== null && o !== null; ) e(l.key, o.key) < 0 ? (i.next = l, l = l.next) : (i.next = o, o = o.next), i = i.next;
        return l !== null ? i.next = l : o !== null && (i.next = o), r.next;
      }
      function m(n, t, e, r, i) {
        if (e >= r) return;
        const l = n[e + r >> 1];
        let o = e - 1, s = r + 1;
        for (; ; ) {
          do
            o++;
          while (i(n[o], l) < 0);
          do
            s--;
          while (i(n[s], l) > 0);
          if (o >= s) break;
          let f = n[o];
          n[o] = n[s], n[s] = f, f = t[o], t[o] = t[s], t[s] = f;
        }
        m(n, t, e, s, i), m(n, t, s + 1, r, i);
      }
      return x;
    }));
  }
});

// ../../furnisher-engine/node_modules/polygon-clipping/dist/polygon-clipping.cjs.js
var require_polygon_clipping_cjs = __commonJS({
  "../../furnisher-engine/node_modules/polygon-clipping/dist/polygon-clipping.cjs.js"(exports2, module2) {
    "use strict";
    var SplayTree = require_splaytree_umd();
    function _interopDefaultLegacy(e) {
      return e && typeof e === "object" && "default" in e ? e : { "default": e };
    }
    var SplayTree__default = /* @__PURE__ */ _interopDefaultLegacy(SplayTree);
    var isInBbox = (bbox, point) => {
      return bbox.ll.x <= point.x && point.x <= bbox.ur.x && bbox.ll.y <= point.y && point.y <= bbox.ur.y;
    };
    var getBboxOverlap = (b1, b2) => {
      if (b2.ur.x < b1.ll.x || b1.ur.x < b2.ll.x || b2.ur.y < b1.ll.y || b1.ur.y < b2.ll.y) return null;
      const lowerX = b1.ll.x < b2.ll.x ? b2.ll.x : b1.ll.x;
      const upperX = b1.ur.x < b2.ur.x ? b1.ur.x : b2.ur.x;
      const lowerY = b1.ll.y < b2.ll.y ? b2.ll.y : b1.ll.y;
      const upperY = b1.ur.y < b2.ur.y ? b1.ur.y : b2.ur.y;
      return {
        ll: {
          x: lowerX,
          y: lowerY
        },
        ur: {
          x: upperX,
          y: upperY
        }
      };
    };
    var epsilon$1 = Number.EPSILON;
    if (epsilon$1 === void 0) epsilon$1 = Math.pow(2, -52);
    var EPSILON_SQ = epsilon$1 * epsilon$1;
    var cmp = (a, b) => {
      if (-epsilon$1 < a && a < epsilon$1) {
        if (-epsilon$1 < b && b < epsilon$1) {
          return 0;
        }
      }
      const ab = a - b;
      if (ab * ab < EPSILON_SQ * a * b) {
        return 0;
      }
      return a < b ? -1 : 1;
    };
    var PtRounder = class {
      constructor() {
        this.reset();
      }
      reset() {
        this.xRounder = new CoordRounder();
        this.yRounder = new CoordRounder();
      }
      round(x, y) {
        return {
          x: this.xRounder.round(x),
          y: this.yRounder.round(y)
        };
      }
    };
    var CoordRounder = class {
      constructor() {
        this.tree = new SplayTree__default["default"]();
        this.round(0);
      }
      // Note: this can rounds input values backwards or forwards.
      //       You might ask, why not restrict this to just rounding
      //       forwards? Wouldn't that allow left endpoints to always
      //       remain left endpoints during splitting (never change to
      //       right). No - it wouldn't, because we snap intersections
      //       to endpoints (to establish independence from the segment
      //       angle for t-intersections).
      round(coord) {
        const node = this.tree.add(coord);
        const prevNode = this.tree.prev(node);
        if (prevNode !== null && cmp(node.key, prevNode.key) === 0) {
          this.tree.remove(coord);
          return prevNode.key;
        }
        const nextNode = this.tree.next(node);
        if (nextNode !== null && cmp(node.key, nextNode.key) === 0) {
          this.tree.remove(coord);
          return nextNode.key;
        }
        return coord;
      }
    };
    var rounder = new PtRounder();
    var epsilon = 11102230246251565e-32;
    var splitter = 134217729;
    var resulterrbound = (3 + 8 * epsilon) * epsilon;
    function sum(elen, e, flen, f, h) {
      let Q, Qnew, hh, bvirt;
      let enow = e[0];
      let fnow = f[0];
      let eindex = 0;
      let findex = 0;
      if (fnow > enow === fnow > -enow) {
        Q = enow;
        enow = e[++eindex];
      } else {
        Q = fnow;
        fnow = f[++findex];
      }
      let hindex = 0;
      if (eindex < elen && findex < flen) {
        if (fnow > enow === fnow > -enow) {
          Qnew = enow + Q;
          hh = Q - (Qnew - enow);
          enow = e[++eindex];
        } else {
          Qnew = fnow + Q;
          hh = Q - (Qnew - fnow);
          fnow = f[++findex];
        }
        Q = Qnew;
        if (hh !== 0) {
          h[hindex++] = hh;
        }
        while (eindex < elen && findex < flen) {
          if (fnow > enow === fnow > -enow) {
            Qnew = Q + enow;
            bvirt = Qnew - Q;
            hh = Q - (Qnew - bvirt) + (enow - bvirt);
            enow = e[++eindex];
          } else {
            Qnew = Q + fnow;
            bvirt = Qnew - Q;
            hh = Q - (Qnew - bvirt) + (fnow - bvirt);
            fnow = f[++findex];
          }
          Q = Qnew;
          if (hh !== 0) {
            h[hindex++] = hh;
          }
        }
      }
      while (eindex < elen) {
        Qnew = Q + enow;
        bvirt = Qnew - Q;
        hh = Q - (Qnew - bvirt) + (enow - bvirt);
        enow = e[++eindex];
        Q = Qnew;
        if (hh !== 0) {
          h[hindex++] = hh;
        }
      }
      while (findex < flen) {
        Qnew = Q + fnow;
        bvirt = Qnew - Q;
        hh = Q - (Qnew - bvirt) + (fnow - bvirt);
        fnow = f[++findex];
        Q = Qnew;
        if (hh !== 0) {
          h[hindex++] = hh;
        }
      }
      if (Q !== 0 || hindex === 0) {
        h[hindex++] = Q;
      }
      return hindex;
    }
    function estimate(elen, e) {
      let Q = e[0];
      for (let i = 1; i < elen; i++) Q += e[i];
      return Q;
    }
    function vec(n) {
      return new Float64Array(n);
    }
    var ccwerrboundA = (3 + 16 * epsilon) * epsilon;
    var ccwerrboundB = (2 + 12 * epsilon) * epsilon;
    var ccwerrboundC = (9 + 64 * epsilon) * epsilon * epsilon;
    var B = vec(4);
    var C1 = vec(8);
    var C2 = vec(12);
    var D = vec(16);
    var u = vec(4);
    function orient2dadapt(ax, ay, bx, by, cx, cy, detsum) {
      let acxtail, acytail, bcxtail, bcytail;
      let bvirt, c, ahi, alo, bhi, blo, _i, _j, _0, s1, s0, t1, t0, u3;
      const acx = ax - cx;
      const bcx = bx - cx;
      const acy = ay - cy;
      const bcy = by - cy;
      s1 = acx * bcy;
      c = splitter * acx;
      ahi = c - (c - acx);
      alo = acx - ahi;
      c = splitter * bcy;
      bhi = c - (c - bcy);
      blo = bcy - bhi;
      s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
      t1 = acy * bcx;
      c = splitter * acy;
      ahi = c - (c - acy);
      alo = acy - ahi;
      c = splitter * bcx;
      bhi = c - (c - bcx);
      blo = bcx - bhi;
      t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
      _i = s0 - t0;
      bvirt = s0 - _i;
      B[0] = s0 - (_i + bvirt) + (bvirt - t0);
      _j = s1 + _i;
      bvirt = _j - s1;
      _0 = s1 - (_j - bvirt) + (_i - bvirt);
      _i = _0 - t1;
      bvirt = _0 - _i;
      B[1] = _0 - (_i + bvirt) + (bvirt - t1);
      u3 = _j + _i;
      bvirt = u3 - _j;
      B[2] = _j - (u3 - bvirt) + (_i - bvirt);
      B[3] = u3;
      let det = estimate(4, B);
      let errbound = ccwerrboundB * detsum;
      if (det >= errbound || -det >= errbound) {
        return det;
      }
      bvirt = ax - acx;
      acxtail = ax - (acx + bvirt) + (bvirt - cx);
      bvirt = bx - bcx;
      bcxtail = bx - (bcx + bvirt) + (bvirt - cx);
      bvirt = ay - acy;
      acytail = ay - (acy + bvirt) + (bvirt - cy);
      bvirt = by - bcy;
      bcytail = by - (bcy + bvirt) + (bvirt - cy);
      if (acxtail === 0 && acytail === 0 && bcxtail === 0 && bcytail === 0) {
        return det;
      }
      errbound = ccwerrboundC * detsum + resulterrbound * Math.abs(det);
      det += acx * bcytail + bcy * acxtail - (acy * bcxtail + bcx * acytail);
      if (det >= errbound || -det >= errbound) return det;
      s1 = acxtail * bcy;
      c = splitter * acxtail;
      ahi = c - (c - acxtail);
      alo = acxtail - ahi;
      c = splitter * bcy;
      bhi = c - (c - bcy);
      blo = bcy - bhi;
      s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
      t1 = acytail * bcx;
      c = splitter * acytail;
      ahi = c - (c - acytail);
      alo = acytail - ahi;
      c = splitter * bcx;
      bhi = c - (c - bcx);
      blo = bcx - bhi;
      t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
      _i = s0 - t0;
      bvirt = s0 - _i;
      u[0] = s0 - (_i + bvirt) + (bvirt - t0);
      _j = s1 + _i;
      bvirt = _j - s1;
      _0 = s1 - (_j - bvirt) + (_i - bvirt);
      _i = _0 - t1;
      bvirt = _0 - _i;
      u[1] = _0 - (_i + bvirt) + (bvirt - t1);
      u3 = _j + _i;
      bvirt = u3 - _j;
      u[2] = _j - (u3 - bvirt) + (_i - bvirt);
      u[3] = u3;
      const C1len = sum(4, B, 4, u, C1);
      s1 = acx * bcytail;
      c = splitter * acx;
      ahi = c - (c - acx);
      alo = acx - ahi;
      c = splitter * bcytail;
      bhi = c - (c - bcytail);
      blo = bcytail - bhi;
      s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
      t1 = acy * bcxtail;
      c = splitter * acy;
      ahi = c - (c - acy);
      alo = acy - ahi;
      c = splitter * bcxtail;
      bhi = c - (c - bcxtail);
      blo = bcxtail - bhi;
      t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
      _i = s0 - t0;
      bvirt = s0 - _i;
      u[0] = s0 - (_i + bvirt) + (bvirt - t0);
      _j = s1 + _i;
      bvirt = _j - s1;
      _0 = s1 - (_j - bvirt) + (_i - bvirt);
      _i = _0 - t1;
      bvirt = _0 - _i;
      u[1] = _0 - (_i + bvirt) + (bvirt - t1);
      u3 = _j + _i;
      bvirt = u3 - _j;
      u[2] = _j - (u3 - bvirt) + (_i - bvirt);
      u[3] = u3;
      const C2len = sum(C1len, C1, 4, u, C2);
      s1 = acxtail * bcytail;
      c = splitter * acxtail;
      ahi = c - (c - acxtail);
      alo = acxtail - ahi;
      c = splitter * bcytail;
      bhi = c - (c - bcytail);
      blo = bcytail - bhi;
      s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
      t1 = acytail * bcxtail;
      c = splitter * acytail;
      ahi = c - (c - acytail);
      alo = acytail - ahi;
      c = splitter * bcxtail;
      bhi = c - (c - bcxtail);
      blo = bcxtail - bhi;
      t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
      _i = s0 - t0;
      bvirt = s0 - _i;
      u[0] = s0 - (_i + bvirt) + (bvirt - t0);
      _j = s1 + _i;
      bvirt = _j - s1;
      _0 = s1 - (_j - bvirt) + (_i - bvirt);
      _i = _0 - t1;
      bvirt = _0 - _i;
      u[1] = _0 - (_i + bvirt) + (bvirt - t1);
      u3 = _j + _i;
      bvirt = u3 - _j;
      u[2] = _j - (u3 - bvirt) + (_i - bvirt);
      u[3] = u3;
      const Dlen = sum(C2len, C2, 4, u, D);
      return D[Dlen - 1];
    }
    function orient2d(ax, ay, bx, by, cx, cy) {
      const detleft = (ay - cy) * (bx - cx);
      const detright = (ax - cx) * (by - cy);
      const det = detleft - detright;
      const detsum = Math.abs(detleft + detright);
      if (Math.abs(det) >= ccwerrboundA * detsum) return det;
      return -orient2dadapt(ax, ay, bx, by, cx, cy, detsum);
    }
    var crossProduct = (a, b) => a.x * b.y - a.y * b.x;
    var dotProduct = (a, b) => a.x * b.x + a.y * b.y;
    var compareVectorAngles = (basePt, endPt1, endPt2) => {
      const res = orient2d(basePt.x, basePt.y, endPt1.x, endPt1.y, endPt2.x, endPt2.y);
      if (res > 0) return -1;
      if (res < 0) return 1;
      return 0;
    };
    var length = (v) => Math.sqrt(dotProduct(v, v));
    var sineOfAngle = (pShared, pBase, pAngle) => {
      const vBase = {
        x: pBase.x - pShared.x,
        y: pBase.y - pShared.y
      };
      const vAngle = {
        x: pAngle.x - pShared.x,
        y: pAngle.y - pShared.y
      };
      return crossProduct(vAngle, vBase) / length(vAngle) / length(vBase);
    };
    var cosineOfAngle = (pShared, pBase, pAngle) => {
      const vBase = {
        x: pBase.x - pShared.x,
        y: pBase.y - pShared.y
      };
      const vAngle = {
        x: pAngle.x - pShared.x,
        y: pAngle.y - pShared.y
      };
      return dotProduct(vAngle, vBase) / length(vAngle) / length(vBase);
    };
    var horizontalIntersection = (pt, v, y) => {
      if (v.y === 0) return null;
      return {
        x: pt.x + v.x / v.y * (y - pt.y),
        y
      };
    };
    var verticalIntersection = (pt, v, x) => {
      if (v.x === 0) return null;
      return {
        x,
        y: pt.y + v.y / v.x * (x - pt.x)
      };
    };
    var intersection$1 = (pt1, v1, pt2, v2) => {
      if (v1.x === 0) return verticalIntersection(pt2, v2, pt1.x);
      if (v2.x === 0) return verticalIntersection(pt1, v1, pt2.x);
      if (v1.y === 0) return horizontalIntersection(pt2, v2, pt1.y);
      if (v2.y === 0) return horizontalIntersection(pt1, v1, pt2.y);
      const kross = crossProduct(v1, v2);
      if (kross == 0) return null;
      const ve = {
        x: pt2.x - pt1.x,
        y: pt2.y - pt1.y
      };
      const d1 = crossProduct(ve, v1) / kross;
      const d2 = crossProduct(ve, v2) / kross;
      const x1 = pt1.x + d2 * v1.x, x2 = pt2.x + d1 * v2.x;
      const y1 = pt1.y + d2 * v1.y, y2 = pt2.y + d1 * v2.y;
      const x = (x1 + x2) / 2;
      const y = (y1 + y2) / 2;
      return {
        x,
        y
      };
    };
    var SweepEvent = class _SweepEvent {
      // for ordering sweep events in the sweep event queue
      static compare(a, b) {
        const ptCmp = _SweepEvent.comparePoints(a.point, b.point);
        if (ptCmp !== 0) return ptCmp;
        if (a.point !== b.point) a.link(b);
        if (a.isLeft !== b.isLeft) return a.isLeft ? 1 : -1;
        return Segment.compare(a.segment, b.segment);
      }
      // for ordering points in sweep line order
      static comparePoints(aPt, bPt) {
        if (aPt.x < bPt.x) return -1;
        if (aPt.x > bPt.x) return 1;
        if (aPt.y < bPt.y) return -1;
        if (aPt.y > bPt.y) return 1;
        return 0;
      }
      // Warning: 'point' input will be modified and re-used (for performance)
      constructor(point, isLeft) {
        if (point.events === void 0) point.events = [this];
        else point.events.push(this);
        this.point = point;
        this.isLeft = isLeft;
      }
      link(other) {
        if (other.point === this.point) {
          throw new Error("Tried to link already linked events");
        }
        const otherEvents = other.point.events;
        for (let i = 0, iMax = otherEvents.length; i < iMax; i++) {
          const evt = otherEvents[i];
          this.point.events.push(evt);
          evt.point = this.point;
        }
        this.checkForConsuming();
      }
      /* Do a pass over our linked events and check to see if any pair
       * of segments match, and should be consumed. */
      checkForConsuming() {
        const numEvents = this.point.events.length;
        for (let i = 0; i < numEvents; i++) {
          const evt1 = this.point.events[i];
          if (evt1.segment.consumedBy !== void 0) continue;
          for (let j = i + 1; j < numEvents; j++) {
            const evt2 = this.point.events[j];
            if (evt2.consumedBy !== void 0) continue;
            if (evt1.otherSE.point.events !== evt2.otherSE.point.events) continue;
            evt1.segment.consume(evt2.segment);
          }
        }
      }
      getAvailableLinkedEvents() {
        const events = [];
        for (let i = 0, iMax = this.point.events.length; i < iMax; i++) {
          const evt = this.point.events[i];
          if (evt !== this && !evt.segment.ringOut && evt.segment.isInResult()) {
            events.push(evt);
          }
        }
        return events;
      }
      /**
       * Returns a comparator function for sorting linked events that will
       * favor the event that will give us the smallest left-side angle.
       * All ring construction starts as low as possible heading to the right,
       * so by always turning left as sharp as possible we'll get polygons
       * without uncessary loops & holes.
       *
       * The comparator function has a compute cache such that it avoids
       * re-computing already-computed values.
       */
      getLeftmostComparator(baseEvent) {
        const cache = /* @__PURE__ */ new Map();
        const fillCache = (linkedEvent) => {
          const nextEvent = linkedEvent.otherSE;
          cache.set(linkedEvent, {
            sine: sineOfAngle(this.point, baseEvent.point, nextEvent.point),
            cosine: cosineOfAngle(this.point, baseEvent.point, nextEvent.point)
          });
        };
        return (a, b) => {
          if (!cache.has(a)) fillCache(a);
          if (!cache.has(b)) fillCache(b);
          const {
            sine: asine,
            cosine: acosine
          } = cache.get(a);
          const {
            sine: bsine,
            cosine: bcosine
          } = cache.get(b);
          if (asine >= 0 && bsine >= 0) {
            if (acosine < bcosine) return 1;
            if (acosine > bcosine) return -1;
            return 0;
          }
          if (asine < 0 && bsine < 0) {
            if (acosine < bcosine) return -1;
            if (acosine > bcosine) return 1;
            return 0;
          }
          if (bsine < asine) return -1;
          if (bsine > asine) return 1;
          return 0;
        };
      }
    };
    var segmentId = 0;
    var Segment = class _Segment {
      /* This compare() function is for ordering segments in the sweep
       * line tree, and does so according to the following criteria:
       *
       * Consider the vertical line that lies an infinestimal step to the
       * right of the right-more of the two left endpoints of the input
       * segments. Imagine slowly moving a point up from negative infinity
       * in the increasing y direction. Which of the two segments will that
       * point intersect first? That segment comes 'before' the other one.
       *
       * If neither segment would be intersected by such a line, (if one
       * or more of the segments are vertical) then the line to be considered
       * is directly on the right-more of the two left inputs.
       */
      static compare(a, b) {
        const alx = a.leftSE.point.x;
        const blx = b.leftSE.point.x;
        const arx = a.rightSE.point.x;
        const brx = b.rightSE.point.x;
        if (brx < alx) return 1;
        if (arx < blx) return -1;
        const aly = a.leftSE.point.y;
        const bly = b.leftSE.point.y;
        const ary = a.rightSE.point.y;
        const bry = b.rightSE.point.y;
        if (alx < blx) {
          if (bly < aly && bly < ary) return 1;
          if (bly > aly && bly > ary) return -1;
          const aCmpBLeft = a.comparePoint(b.leftSE.point);
          if (aCmpBLeft < 0) return 1;
          if (aCmpBLeft > 0) return -1;
          const bCmpARight = b.comparePoint(a.rightSE.point);
          if (bCmpARight !== 0) return bCmpARight;
          return -1;
        }
        if (alx > blx) {
          if (aly < bly && aly < bry) return -1;
          if (aly > bly && aly > bry) return 1;
          const bCmpALeft = b.comparePoint(a.leftSE.point);
          if (bCmpALeft !== 0) return bCmpALeft;
          const aCmpBRight = a.comparePoint(b.rightSE.point);
          if (aCmpBRight < 0) return 1;
          if (aCmpBRight > 0) return -1;
          return 1;
        }
        if (aly < bly) return -1;
        if (aly > bly) return 1;
        if (arx < brx) {
          const bCmpARight = b.comparePoint(a.rightSE.point);
          if (bCmpARight !== 0) return bCmpARight;
        }
        if (arx > brx) {
          const aCmpBRight = a.comparePoint(b.rightSE.point);
          if (aCmpBRight < 0) return 1;
          if (aCmpBRight > 0) return -1;
        }
        if (arx !== brx) {
          const ay = ary - aly;
          const ax = arx - alx;
          const by = bry - bly;
          const bx = brx - blx;
          if (ay > ax && by < bx) return 1;
          if (ay < ax && by > bx) return -1;
        }
        if (arx > brx) return 1;
        if (arx < brx) return -1;
        if (ary < bry) return -1;
        if (ary > bry) return 1;
        if (a.id < b.id) return -1;
        if (a.id > b.id) return 1;
        return 0;
      }
      /* Warning: a reference to ringWindings input will be stored,
       *  and possibly will be later modified */
      constructor(leftSE, rightSE, rings, windings) {
        this.id = ++segmentId;
        this.leftSE = leftSE;
        leftSE.segment = this;
        leftSE.otherSE = rightSE;
        this.rightSE = rightSE;
        rightSE.segment = this;
        rightSE.otherSE = leftSE;
        this.rings = rings;
        this.windings = windings;
      }
      static fromRing(pt1, pt2, ring) {
        let leftPt, rightPt, winding;
        const cmpPts = SweepEvent.comparePoints(pt1, pt2);
        if (cmpPts < 0) {
          leftPt = pt1;
          rightPt = pt2;
          winding = 1;
        } else if (cmpPts > 0) {
          leftPt = pt2;
          rightPt = pt1;
          winding = -1;
        } else throw new Error(`Tried to create degenerate segment at [${pt1.x}, ${pt1.y}]`);
        const leftSE = new SweepEvent(leftPt, true);
        const rightSE = new SweepEvent(rightPt, false);
        return new _Segment(leftSE, rightSE, [ring], [winding]);
      }
      /* When a segment is split, the rightSE is replaced with a new sweep event */
      replaceRightSE(newRightSE) {
        this.rightSE = newRightSE;
        this.rightSE.segment = this;
        this.rightSE.otherSE = this.leftSE;
        this.leftSE.otherSE = this.rightSE;
      }
      bbox() {
        const y1 = this.leftSE.point.y;
        const y2 = this.rightSE.point.y;
        return {
          ll: {
            x: this.leftSE.point.x,
            y: y1 < y2 ? y1 : y2
          },
          ur: {
            x: this.rightSE.point.x,
            y: y1 > y2 ? y1 : y2
          }
        };
      }
      /* A vector from the left point to the right */
      vector() {
        return {
          x: this.rightSE.point.x - this.leftSE.point.x,
          y: this.rightSE.point.y - this.leftSE.point.y
        };
      }
      isAnEndpoint(pt) {
        return pt.x === this.leftSE.point.x && pt.y === this.leftSE.point.y || pt.x === this.rightSE.point.x && pt.y === this.rightSE.point.y;
      }
      /* Compare this segment with a point.
       *
       * A point P is considered to be colinear to a segment if there
       * exists a distance D such that if we travel along the segment
       * from one * endpoint towards the other a distance D, we find
       * ourselves at point P.
       *
       * Return value indicates:
       *
       *   1: point lies above the segment (to the left of vertical)
       *   0: point is colinear to segment
       *  -1: point lies below the segment (to the right of vertical)
       */
      comparePoint(point) {
        if (this.isAnEndpoint(point)) return 0;
        const lPt = this.leftSE.point;
        const rPt = this.rightSE.point;
        const v = this.vector();
        if (lPt.x === rPt.x) {
          if (point.x === lPt.x) return 0;
          return point.x < lPt.x ? 1 : -1;
        }
        const yDist = (point.y - lPt.y) / v.y;
        const xFromYDist = lPt.x + yDist * v.x;
        if (point.x === xFromYDist) return 0;
        const xDist = (point.x - lPt.x) / v.x;
        const yFromXDist = lPt.y + xDist * v.y;
        if (point.y === yFromXDist) return 0;
        return point.y < yFromXDist ? -1 : 1;
      }
      /**
       * Given another segment, returns the first non-trivial intersection
       * between the two segments (in terms of sweep line ordering), if it exists.
       *
       * A 'non-trivial' intersection is one that will cause one or both of the
       * segments to be split(). As such, 'trivial' vs. 'non-trivial' intersection:
       *
       *   * endpoint of segA with endpoint of segB --> trivial
       *   * endpoint of segA with point along segB --> non-trivial
       *   * endpoint of segB with point along segA --> non-trivial
       *   * point along segA with point along segB --> non-trivial
       *
       * If no non-trivial intersection exists, return null
       * Else, return null.
       */
      getIntersection(other) {
        const tBbox = this.bbox();
        const oBbox = other.bbox();
        const bboxOverlap = getBboxOverlap(tBbox, oBbox);
        if (bboxOverlap === null) return null;
        const tlp = this.leftSE.point;
        const trp = this.rightSE.point;
        const olp = other.leftSE.point;
        const orp = other.rightSE.point;
        const touchesOtherLSE = isInBbox(tBbox, olp) && this.comparePoint(olp) === 0;
        const touchesThisLSE = isInBbox(oBbox, tlp) && other.comparePoint(tlp) === 0;
        const touchesOtherRSE = isInBbox(tBbox, orp) && this.comparePoint(orp) === 0;
        const touchesThisRSE = isInBbox(oBbox, trp) && other.comparePoint(trp) === 0;
        if (touchesThisLSE && touchesOtherLSE) {
          if (touchesThisRSE && !touchesOtherRSE) return trp;
          if (!touchesThisRSE && touchesOtherRSE) return orp;
          return null;
        }
        if (touchesThisLSE) {
          if (touchesOtherRSE) {
            if (tlp.x === orp.x && tlp.y === orp.y) return null;
          }
          return tlp;
        }
        if (touchesOtherLSE) {
          if (touchesThisRSE) {
            if (trp.x === olp.x && trp.y === olp.y) return null;
          }
          return olp;
        }
        if (touchesThisRSE && touchesOtherRSE) return null;
        if (touchesThisRSE) return trp;
        if (touchesOtherRSE) return orp;
        const pt = intersection$1(tlp, this.vector(), olp, other.vector());
        if (pt === null) return null;
        if (!isInBbox(bboxOverlap, pt)) return null;
        return rounder.round(pt.x, pt.y);
      }
      /**
       * Split the given segment into multiple segments on the given points.
       *  * Each existing segment will retain its leftSE and a new rightSE will be
       *    generated for it.
       *  * A new segment will be generated which will adopt the original segment's
       *    rightSE, and a new leftSE will be generated for it.
       *  * If there are more than two points given to split on, new segments
       *    in the middle will be generated with new leftSE and rightSE's.
       *  * An array of the newly generated SweepEvents will be returned.
       *
       * Warning: input array of points is modified
       */
      split(point) {
        const newEvents = [];
        const alreadyLinked = point.events !== void 0;
        const newLeftSE = new SweepEvent(point, true);
        const newRightSE = new SweepEvent(point, false);
        const oldRightSE = this.rightSE;
        this.replaceRightSE(newRightSE);
        newEvents.push(newRightSE);
        newEvents.push(newLeftSE);
        const newSeg = new _Segment(newLeftSE, oldRightSE, this.rings.slice(), this.windings.slice());
        if (SweepEvent.comparePoints(newSeg.leftSE.point, newSeg.rightSE.point) > 0) {
          newSeg.swapEvents();
        }
        if (SweepEvent.comparePoints(this.leftSE.point, this.rightSE.point) > 0) {
          this.swapEvents();
        }
        if (alreadyLinked) {
          newLeftSE.checkForConsuming();
          newRightSE.checkForConsuming();
        }
        return newEvents;
      }
      /* Swap which event is left and right */
      swapEvents() {
        const tmpEvt = this.rightSE;
        this.rightSE = this.leftSE;
        this.leftSE = tmpEvt;
        this.leftSE.isLeft = true;
        this.rightSE.isLeft = false;
        for (let i = 0, iMax = this.windings.length; i < iMax; i++) {
          this.windings[i] *= -1;
        }
      }
      /* Consume another segment. We take their rings under our wing
       * and mark them as consumed. Use for perfectly overlapping segments */
      consume(other) {
        let consumer = this;
        let consumee = other;
        while (consumer.consumedBy) consumer = consumer.consumedBy;
        while (consumee.consumedBy) consumee = consumee.consumedBy;
        const cmp2 = _Segment.compare(consumer, consumee);
        if (cmp2 === 0) return;
        if (cmp2 > 0) {
          const tmp = consumer;
          consumer = consumee;
          consumee = tmp;
        }
        if (consumer.prev === consumee) {
          const tmp = consumer;
          consumer = consumee;
          consumee = tmp;
        }
        for (let i = 0, iMax = consumee.rings.length; i < iMax; i++) {
          const ring = consumee.rings[i];
          const winding = consumee.windings[i];
          const index2 = consumer.rings.indexOf(ring);
          if (index2 === -1) {
            consumer.rings.push(ring);
            consumer.windings.push(winding);
          } else consumer.windings[index2] += winding;
        }
        consumee.rings = null;
        consumee.windings = null;
        consumee.consumedBy = consumer;
        consumee.leftSE.consumedBy = consumer.leftSE;
        consumee.rightSE.consumedBy = consumer.rightSE;
      }
      /* The first segment previous segment chain that is in the result */
      prevInResult() {
        if (this._prevInResult !== void 0) return this._prevInResult;
        if (!this.prev) this._prevInResult = null;
        else if (this.prev.isInResult()) this._prevInResult = this.prev;
        else this._prevInResult = this.prev.prevInResult();
        return this._prevInResult;
      }
      beforeState() {
        if (this._beforeState !== void 0) return this._beforeState;
        if (!this.prev) this._beforeState = {
          rings: [],
          windings: [],
          multiPolys: []
        };
        else {
          const seg = this.prev.consumedBy || this.prev;
          this._beforeState = seg.afterState();
        }
        return this._beforeState;
      }
      afterState() {
        if (this._afterState !== void 0) return this._afterState;
        const beforeState = this.beforeState();
        this._afterState = {
          rings: beforeState.rings.slice(0),
          windings: beforeState.windings.slice(0),
          multiPolys: []
        };
        const ringsAfter = this._afterState.rings;
        const windingsAfter = this._afterState.windings;
        const mpsAfter = this._afterState.multiPolys;
        for (let i = 0, iMax = this.rings.length; i < iMax; i++) {
          const ring = this.rings[i];
          const winding = this.windings[i];
          const index2 = ringsAfter.indexOf(ring);
          if (index2 === -1) {
            ringsAfter.push(ring);
            windingsAfter.push(winding);
          } else windingsAfter[index2] += winding;
        }
        const polysAfter = [];
        const polysExclude = [];
        for (let i = 0, iMax = ringsAfter.length; i < iMax; i++) {
          if (windingsAfter[i] === 0) continue;
          const ring = ringsAfter[i];
          const poly = ring.poly;
          if (polysExclude.indexOf(poly) !== -1) continue;
          if (ring.isExterior) polysAfter.push(poly);
          else {
            if (polysExclude.indexOf(poly) === -1) polysExclude.push(poly);
            const index2 = polysAfter.indexOf(ring.poly);
            if (index2 !== -1) polysAfter.splice(index2, 1);
          }
        }
        for (let i = 0, iMax = polysAfter.length; i < iMax; i++) {
          const mp = polysAfter[i].multiPoly;
          if (mpsAfter.indexOf(mp) === -1) mpsAfter.push(mp);
        }
        return this._afterState;
      }
      /* Is this segment part of the final result? */
      isInResult() {
        if (this.consumedBy) return false;
        if (this._isInResult !== void 0) return this._isInResult;
        const mpsBefore = this.beforeState().multiPolys;
        const mpsAfter = this.afterState().multiPolys;
        switch (operation.type) {
          case "union": {
            const noBefores = mpsBefore.length === 0;
            const noAfters = mpsAfter.length === 0;
            this._isInResult = noBefores !== noAfters;
            break;
          }
          case "intersection": {
            let least;
            let most;
            if (mpsBefore.length < mpsAfter.length) {
              least = mpsBefore.length;
              most = mpsAfter.length;
            } else {
              least = mpsAfter.length;
              most = mpsBefore.length;
            }
            this._isInResult = most === operation.numMultiPolys && least < most;
            break;
          }
          case "xor": {
            const diff = Math.abs(mpsBefore.length - mpsAfter.length);
            this._isInResult = diff % 2 === 1;
            break;
          }
          case "difference": {
            const isJustSubject = (mps) => mps.length === 1 && mps[0].isSubject;
            this._isInResult = isJustSubject(mpsBefore) !== isJustSubject(mpsAfter);
            break;
          }
          default:
            throw new Error(`Unrecognized operation type found ${operation.type}`);
        }
        return this._isInResult;
      }
    };
    var RingIn = class {
      constructor(geomRing, poly, isExterior) {
        if (!Array.isArray(geomRing) || geomRing.length === 0) {
          throw new Error("Input geometry is not a valid Polygon or MultiPolygon");
        }
        this.poly = poly;
        this.isExterior = isExterior;
        this.segments = [];
        if (typeof geomRing[0][0] !== "number" || typeof geomRing[0][1] !== "number") {
          throw new Error("Input geometry is not a valid Polygon or MultiPolygon");
        }
        const firstPoint = rounder.round(geomRing[0][0], geomRing[0][1]);
        this.bbox = {
          ll: {
            x: firstPoint.x,
            y: firstPoint.y
          },
          ur: {
            x: firstPoint.x,
            y: firstPoint.y
          }
        };
        let prevPoint = firstPoint;
        for (let i = 1, iMax = geomRing.length; i < iMax; i++) {
          if (typeof geomRing[i][0] !== "number" || typeof geomRing[i][1] !== "number") {
            throw new Error("Input geometry is not a valid Polygon or MultiPolygon");
          }
          let point = rounder.round(geomRing[i][0], geomRing[i][1]);
          if (point.x === prevPoint.x && point.y === prevPoint.y) continue;
          this.segments.push(Segment.fromRing(prevPoint, point, this));
          if (point.x < this.bbox.ll.x) this.bbox.ll.x = point.x;
          if (point.y < this.bbox.ll.y) this.bbox.ll.y = point.y;
          if (point.x > this.bbox.ur.x) this.bbox.ur.x = point.x;
          if (point.y > this.bbox.ur.y) this.bbox.ur.y = point.y;
          prevPoint = point;
        }
        if (firstPoint.x !== prevPoint.x || firstPoint.y !== prevPoint.y) {
          this.segments.push(Segment.fromRing(prevPoint, firstPoint, this));
        }
      }
      getSweepEvents() {
        const sweepEvents = [];
        for (let i = 0, iMax = this.segments.length; i < iMax; i++) {
          const segment = this.segments[i];
          sweepEvents.push(segment.leftSE);
          sweepEvents.push(segment.rightSE);
        }
        return sweepEvents;
      }
    };
    var PolyIn = class {
      constructor(geomPoly, multiPoly) {
        if (!Array.isArray(geomPoly)) {
          throw new Error("Input geometry is not a valid Polygon or MultiPolygon");
        }
        this.exteriorRing = new RingIn(geomPoly[0], this, true);
        this.bbox = {
          ll: {
            x: this.exteriorRing.bbox.ll.x,
            y: this.exteriorRing.bbox.ll.y
          },
          ur: {
            x: this.exteriorRing.bbox.ur.x,
            y: this.exteriorRing.bbox.ur.y
          }
        };
        this.interiorRings = [];
        for (let i = 1, iMax = geomPoly.length; i < iMax; i++) {
          const ring = new RingIn(geomPoly[i], this, false);
          if (ring.bbox.ll.x < this.bbox.ll.x) this.bbox.ll.x = ring.bbox.ll.x;
          if (ring.bbox.ll.y < this.bbox.ll.y) this.bbox.ll.y = ring.bbox.ll.y;
          if (ring.bbox.ur.x > this.bbox.ur.x) this.bbox.ur.x = ring.bbox.ur.x;
          if (ring.bbox.ur.y > this.bbox.ur.y) this.bbox.ur.y = ring.bbox.ur.y;
          this.interiorRings.push(ring);
        }
        this.multiPoly = multiPoly;
      }
      getSweepEvents() {
        const sweepEvents = this.exteriorRing.getSweepEvents();
        for (let i = 0, iMax = this.interiorRings.length; i < iMax; i++) {
          const ringSweepEvents = this.interiorRings[i].getSweepEvents();
          for (let j = 0, jMax = ringSweepEvents.length; j < jMax; j++) {
            sweepEvents.push(ringSweepEvents[j]);
          }
        }
        return sweepEvents;
      }
    };
    var MultiPolyIn = class {
      constructor(geom, isSubject) {
        if (!Array.isArray(geom)) {
          throw new Error("Input geometry is not a valid Polygon or MultiPolygon");
        }
        try {
          if (typeof geom[0][0][0] === "number") geom = [geom];
        } catch (ex) {
        }
        this.polys = [];
        this.bbox = {
          ll: {
            x: Number.POSITIVE_INFINITY,
            y: Number.POSITIVE_INFINITY
          },
          ur: {
            x: Number.NEGATIVE_INFINITY,
            y: Number.NEGATIVE_INFINITY
          }
        };
        for (let i = 0, iMax = geom.length; i < iMax; i++) {
          const poly = new PolyIn(geom[i], this);
          if (poly.bbox.ll.x < this.bbox.ll.x) this.bbox.ll.x = poly.bbox.ll.x;
          if (poly.bbox.ll.y < this.bbox.ll.y) this.bbox.ll.y = poly.bbox.ll.y;
          if (poly.bbox.ur.x > this.bbox.ur.x) this.bbox.ur.x = poly.bbox.ur.x;
          if (poly.bbox.ur.y > this.bbox.ur.y) this.bbox.ur.y = poly.bbox.ur.y;
          this.polys.push(poly);
        }
        this.isSubject = isSubject;
      }
      getSweepEvents() {
        const sweepEvents = [];
        for (let i = 0, iMax = this.polys.length; i < iMax; i++) {
          const polySweepEvents = this.polys[i].getSweepEvents();
          for (let j = 0, jMax = polySweepEvents.length; j < jMax; j++) {
            sweepEvents.push(polySweepEvents[j]);
          }
        }
        return sweepEvents;
      }
    };
    var RingOut = class _RingOut {
      /* Given the segments from the sweep line pass, compute & return a series
       * of closed rings from all the segments marked to be part of the result */
      static factory(allSegments) {
        const ringsOut = [];
        for (let i = 0, iMax = allSegments.length; i < iMax; i++) {
          const segment = allSegments[i];
          if (!segment.isInResult() || segment.ringOut) continue;
          let prevEvent = null;
          let event = segment.leftSE;
          let nextEvent = segment.rightSE;
          const events = [event];
          const startingPoint = event.point;
          const intersectionLEs = [];
          while (true) {
            prevEvent = event;
            event = nextEvent;
            events.push(event);
            if (event.point === startingPoint) break;
            while (true) {
              const availableLEs = event.getAvailableLinkedEvents();
              if (availableLEs.length === 0) {
                const firstPt = events[0].point;
                const lastPt = events[events.length - 1].point;
                throw new Error(`Unable to complete output ring starting at [${firstPt.x}, ${firstPt.y}]. Last matching segment found ends at [${lastPt.x}, ${lastPt.y}].`);
              }
              if (availableLEs.length === 1) {
                nextEvent = availableLEs[0].otherSE;
                break;
              }
              let indexLE = null;
              for (let j = 0, jMax = intersectionLEs.length; j < jMax; j++) {
                if (intersectionLEs[j].point === event.point) {
                  indexLE = j;
                  break;
                }
              }
              if (indexLE !== null) {
                const intersectionLE = intersectionLEs.splice(indexLE)[0];
                const ringEvents = events.splice(intersectionLE.index);
                ringEvents.unshift(ringEvents[0].otherSE);
                ringsOut.push(new _RingOut(ringEvents.reverse()));
                continue;
              }
              intersectionLEs.push({
                index: events.length,
                point: event.point
              });
              const comparator = event.getLeftmostComparator(prevEvent);
              nextEvent = availableLEs.sort(comparator)[0].otherSE;
              break;
            }
          }
          ringsOut.push(new _RingOut(events));
        }
        return ringsOut;
      }
      constructor(events) {
        this.events = events;
        for (let i = 0, iMax = events.length; i < iMax; i++) {
          events[i].segment.ringOut = this;
        }
        this.poly = null;
      }
      getGeom() {
        let prevPt = this.events[0].point;
        const points = [prevPt];
        for (let i = 1, iMax = this.events.length - 1; i < iMax; i++) {
          const pt2 = this.events[i].point;
          const nextPt2 = this.events[i + 1].point;
          if (compareVectorAngles(pt2, prevPt, nextPt2) === 0) continue;
          points.push(pt2);
          prevPt = pt2;
        }
        if (points.length === 1) return null;
        const pt = points[0];
        const nextPt = points[1];
        if (compareVectorAngles(pt, prevPt, nextPt) === 0) points.shift();
        points.push(points[0]);
        const step = this.isExteriorRing() ? 1 : -1;
        const iStart = this.isExteriorRing() ? 0 : points.length - 1;
        const iEnd = this.isExteriorRing() ? points.length : -1;
        const orderedPoints = [];
        for (let i = iStart; i != iEnd; i += step) orderedPoints.push([points[i].x, points[i].y]);
        return orderedPoints;
      }
      isExteriorRing() {
        if (this._isExteriorRing === void 0) {
          const enclosing = this.enclosingRing();
          this._isExteriorRing = enclosing ? !enclosing.isExteriorRing() : true;
        }
        return this._isExteriorRing;
      }
      enclosingRing() {
        if (this._enclosingRing === void 0) {
          this._enclosingRing = this._calcEnclosingRing();
        }
        return this._enclosingRing;
      }
      /* Returns the ring that encloses this one, if any */
      _calcEnclosingRing() {
        let leftMostEvt = this.events[0];
        for (let i = 1, iMax = this.events.length; i < iMax; i++) {
          const evt = this.events[i];
          if (SweepEvent.compare(leftMostEvt, evt) > 0) leftMostEvt = evt;
        }
        let prevSeg = leftMostEvt.segment.prevInResult();
        let prevPrevSeg = prevSeg ? prevSeg.prevInResult() : null;
        while (true) {
          if (!prevSeg) return null;
          if (!prevPrevSeg) return prevSeg.ringOut;
          if (prevPrevSeg.ringOut !== prevSeg.ringOut) {
            if (prevPrevSeg.ringOut.enclosingRing() !== prevSeg.ringOut) {
              return prevSeg.ringOut;
            } else return prevSeg.ringOut.enclosingRing();
          }
          prevSeg = prevPrevSeg.prevInResult();
          prevPrevSeg = prevSeg ? prevSeg.prevInResult() : null;
        }
      }
    };
    var PolyOut = class {
      constructor(exteriorRing) {
        this.exteriorRing = exteriorRing;
        exteriorRing.poly = this;
        this.interiorRings = [];
      }
      addInterior(ring) {
        this.interiorRings.push(ring);
        ring.poly = this;
      }
      getGeom() {
        const geom = [this.exteriorRing.getGeom()];
        if (geom[0] === null) return null;
        for (let i = 0, iMax = this.interiorRings.length; i < iMax; i++) {
          const ringGeom = this.interiorRings[i].getGeom();
          if (ringGeom === null) continue;
          geom.push(ringGeom);
        }
        return geom;
      }
    };
    var MultiPolyOut = class {
      constructor(rings) {
        this.rings = rings;
        this.polys = this._composePolys(rings);
      }
      getGeom() {
        const geom = [];
        for (let i = 0, iMax = this.polys.length; i < iMax; i++) {
          const polyGeom = this.polys[i].getGeom();
          if (polyGeom === null) continue;
          geom.push(polyGeom);
        }
        return geom;
      }
      _composePolys(rings) {
        const polys = [];
        for (let i = 0, iMax = rings.length; i < iMax; i++) {
          const ring = rings[i];
          if (ring.poly) continue;
          if (ring.isExteriorRing()) polys.push(new PolyOut(ring));
          else {
            const enclosingRing = ring.enclosingRing();
            if (!enclosingRing.poly) polys.push(new PolyOut(enclosingRing));
            enclosingRing.poly.addInterior(ring);
          }
        }
        return polys;
      }
    };
    var SweepLine = class {
      constructor(queue) {
        let comparator = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : Segment.compare;
        this.queue = queue;
        this.tree = new SplayTree__default["default"](comparator);
        this.segments = [];
      }
      process(event) {
        const segment = event.segment;
        const newEvents = [];
        if (event.consumedBy) {
          if (event.isLeft) this.queue.remove(event.otherSE);
          else this.tree.remove(segment);
          return newEvents;
        }
        const node = event.isLeft ? this.tree.add(segment) : this.tree.find(segment);
        if (!node) throw new Error(`Unable to find segment #${segment.id} [${segment.leftSE.point.x}, ${segment.leftSE.point.y}] -> [${segment.rightSE.point.x}, ${segment.rightSE.point.y}] in SweepLine tree.`);
        let prevNode = node;
        let nextNode = node;
        let prevSeg = void 0;
        let nextSeg = void 0;
        while (prevSeg === void 0) {
          prevNode = this.tree.prev(prevNode);
          if (prevNode === null) prevSeg = null;
          else if (prevNode.key.consumedBy === void 0) prevSeg = prevNode.key;
        }
        while (nextSeg === void 0) {
          nextNode = this.tree.next(nextNode);
          if (nextNode === null) nextSeg = null;
          else if (nextNode.key.consumedBy === void 0) nextSeg = nextNode.key;
        }
        if (event.isLeft) {
          let prevMySplitter = null;
          if (prevSeg) {
            const prevInter = prevSeg.getIntersection(segment);
            if (prevInter !== null) {
              if (!segment.isAnEndpoint(prevInter)) prevMySplitter = prevInter;
              if (!prevSeg.isAnEndpoint(prevInter)) {
                const newEventsFromSplit = this._splitSafely(prevSeg, prevInter);
                for (let i = 0, iMax = newEventsFromSplit.length; i < iMax; i++) {
                  newEvents.push(newEventsFromSplit[i]);
                }
              }
            }
          }
          let nextMySplitter = null;
          if (nextSeg) {
            const nextInter = nextSeg.getIntersection(segment);
            if (nextInter !== null) {
              if (!segment.isAnEndpoint(nextInter)) nextMySplitter = nextInter;
              if (!nextSeg.isAnEndpoint(nextInter)) {
                const newEventsFromSplit = this._splitSafely(nextSeg, nextInter);
                for (let i = 0, iMax = newEventsFromSplit.length; i < iMax; i++) {
                  newEvents.push(newEventsFromSplit[i]);
                }
              }
            }
          }
          if (prevMySplitter !== null || nextMySplitter !== null) {
            let mySplitter = null;
            if (prevMySplitter === null) mySplitter = nextMySplitter;
            else if (nextMySplitter === null) mySplitter = prevMySplitter;
            else {
              const cmpSplitters = SweepEvent.comparePoints(prevMySplitter, nextMySplitter);
              mySplitter = cmpSplitters <= 0 ? prevMySplitter : nextMySplitter;
            }
            this.queue.remove(segment.rightSE);
            newEvents.push(segment.rightSE);
            const newEventsFromSplit = segment.split(mySplitter);
            for (let i = 0, iMax = newEventsFromSplit.length; i < iMax; i++) {
              newEvents.push(newEventsFromSplit[i]);
            }
          }
          if (newEvents.length > 0) {
            this.tree.remove(segment);
            newEvents.push(event);
          } else {
            this.segments.push(segment);
            segment.prev = prevSeg;
          }
        } else {
          if (prevSeg && nextSeg) {
            const inter = prevSeg.getIntersection(nextSeg);
            if (inter !== null) {
              if (!prevSeg.isAnEndpoint(inter)) {
                const newEventsFromSplit = this._splitSafely(prevSeg, inter);
                for (let i = 0, iMax = newEventsFromSplit.length; i < iMax; i++) {
                  newEvents.push(newEventsFromSplit[i]);
                }
              }
              if (!nextSeg.isAnEndpoint(inter)) {
                const newEventsFromSplit = this._splitSafely(nextSeg, inter);
                for (let i = 0, iMax = newEventsFromSplit.length; i < iMax; i++) {
                  newEvents.push(newEventsFromSplit[i]);
                }
              }
            }
          }
          this.tree.remove(segment);
        }
        return newEvents;
      }
      /* Safely split a segment that is currently in the datastructures
       * IE - a segment other than the one that is currently being processed. */
      _splitSafely(seg, pt) {
        this.tree.remove(seg);
        const rightSE = seg.rightSE;
        this.queue.remove(rightSE);
        const newEvents = seg.split(pt);
        newEvents.push(rightSE);
        if (seg.consumedBy === void 0) this.tree.add(seg);
        return newEvents;
      }
    };
    var POLYGON_CLIPPING_MAX_QUEUE_SIZE = typeof process !== "undefined" && process.env.POLYGON_CLIPPING_MAX_QUEUE_SIZE || 1e6;
    var POLYGON_CLIPPING_MAX_SWEEPLINE_SEGMENTS = typeof process !== "undefined" && process.env.POLYGON_CLIPPING_MAX_SWEEPLINE_SEGMENTS || 1e6;
    var Operation = class {
      run(type, geom, moreGeoms) {
        operation.type = type;
        rounder.reset();
        const multipolys = [new MultiPolyIn(geom, true)];
        for (let i = 0, iMax = moreGeoms.length; i < iMax; i++) {
          multipolys.push(new MultiPolyIn(moreGeoms[i], false));
        }
        operation.numMultiPolys = multipolys.length;
        if (operation.type === "difference") {
          const subject = multipolys[0];
          let i = 1;
          while (i < multipolys.length) {
            if (getBboxOverlap(multipolys[i].bbox, subject.bbox) !== null) i++;
            else multipolys.splice(i, 1);
          }
        }
        if (operation.type === "intersection") {
          for (let i = 0, iMax = multipolys.length; i < iMax; i++) {
            const mpA = multipolys[i];
            for (let j = i + 1, jMax = multipolys.length; j < jMax; j++) {
              if (getBboxOverlap(mpA.bbox, multipolys[j].bbox) === null) return [];
            }
          }
        }
        const queue = new SplayTree__default["default"](SweepEvent.compare);
        for (let i = 0, iMax = multipolys.length; i < iMax; i++) {
          const sweepEvents = multipolys[i].getSweepEvents();
          for (let j = 0, jMax = sweepEvents.length; j < jMax; j++) {
            queue.insert(sweepEvents[j]);
            if (queue.size > POLYGON_CLIPPING_MAX_QUEUE_SIZE) {
              throw new Error("Infinite loop when putting segment endpoints in a priority queue (queue size too big).");
            }
          }
        }
        const sweepLine = new SweepLine(queue);
        let prevQueueSize = queue.size;
        let node = queue.pop();
        while (node) {
          const evt = node.key;
          if (queue.size === prevQueueSize) {
            const seg = evt.segment;
            throw new Error(`Unable to pop() ${evt.isLeft ? "left" : "right"} SweepEvent [${evt.point.x}, ${evt.point.y}] from segment #${seg.id} [${seg.leftSE.point.x}, ${seg.leftSE.point.y}] -> [${seg.rightSE.point.x}, ${seg.rightSE.point.y}] from queue.`);
          }
          if (queue.size > POLYGON_CLIPPING_MAX_QUEUE_SIZE) {
            throw new Error("Infinite loop when passing sweep line over endpoints (queue size too big).");
          }
          if (sweepLine.segments.length > POLYGON_CLIPPING_MAX_SWEEPLINE_SEGMENTS) {
            throw new Error("Infinite loop when passing sweep line over endpoints (too many sweep line segments).");
          }
          const newEvents = sweepLine.process(evt);
          for (let i = 0, iMax = newEvents.length; i < iMax; i++) {
            const evt2 = newEvents[i];
            if (evt2.consumedBy === void 0) queue.insert(evt2);
          }
          prevQueueSize = queue.size;
          node = queue.pop();
        }
        rounder.reset();
        const ringsOut = RingOut.factory(sweepLine.segments);
        const result = new MultiPolyOut(ringsOut);
        return result.getGeom();
      }
    };
    var operation = new Operation();
    var union = function(geom) {
      for (var _len = arguments.length, moreGeoms = new Array(_len > 1 ? _len - 1 : 0), _key = 1; _key < _len; _key++) {
        moreGeoms[_key - 1] = arguments[_key];
      }
      return operation.run("union", geom, moreGeoms);
    };
    var intersection = function(geom) {
      for (var _len2 = arguments.length, moreGeoms = new Array(_len2 > 1 ? _len2 - 1 : 0), _key2 = 1; _key2 < _len2; _key2++) {
        moreGeoms[_key2 - 1] = arguments[_key2];
      }
      return operation.run("intersection", geom, moreGeoms);
    };
    var xor = function(geom) {
      for (var _len3 = arguments.length, moreGeoms = new Array(_len3 > 1 ? _len3 - 1 : 0), _key3 = 1; _key3 < _len3; _key3++) {
        moreGeoms[_key3 - 1] = arguments[_key3];
      }
      return operation.run("xor", geom, moreGeoms);
    };
    var difference2 = function(subjectGeom) {
      for (var _len4 = arguments.length, clippingGeoms = new Array(_len4 > 1 ? _len4 - 1 : 0), _key4 = 1; _key4 < _len4; _key4++) {
        clippingGeoms[_key4 - 1] = arguments[_key4];
      }
      return operation.run("difference", subjectGeom, clippingGeoms);
    };
    var index = {
      union,
      intersection,
      xor,
      difference: difference2
    };
    module2.exports = index;
  }
});

// ../../furnisher-engine/src/engine/placer.ts
function traceOn() {
  return globalThis.__FURNISHER_DEBUG__ === true;
}
function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1]];
}
function add(a, b) {
  return [a[0] + b[0], a[1] + b[1]];
}
function scalePt(v, s) {
  return [v[0] * s, v[1] * s];
}
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1];
}
function vlen(v) {
  return Math.hypot(v[0], v[1]);
}
function normalize(v) {
  const l = vlen(v);
  return l > 1e-12 ? [v[0] / l, v[1] / l] : [0, 0];
}
function segmentLength(a, b) {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}
function distToSeg(pt, a, b) {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 < 1e-12) return vlen(sub(pt, a));
  const t = Math.max(0, Math.min(1, dot(sub(pt, a), ab) / len2));
  return vlen(sub(pt, add(a, scalePt(ab, t))));
}
function perpCCW(v) {
  return [-v[1], v[0]];
}
function pointInPolygon(pt, polygon) {
  const [px, py] = pt;
  const n = polygon.length;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > py !== yj > py && px < (xj - xi) * (py - yi) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}
function simplifyPolygon(poly, minEdge = 0.15, collinearTol = 0.02, angTolDeg = 6) {
  if (poly.length < 4) return poly;
  let pts = poly.map((p) => [p[0], p[1]]);
  let changed = true;
  while (changed && pts.length > 4) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < minEdge) {
        pts[i] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        pts.splice((i + 1) % pts.length, 1);
        changed = true;
        break;
      }
    }
  }
  const tan = Math.tan(angTolDeg * Math.PI / 180);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const dx = pts[j][0] - pts[i][0], dy = pts[j][1] - pts[i][1];
      const adx = Math.abs(dx), ady = Math.abs(dy);
      if (adx > 1e-9 && ady <= adx * tan) {
        const y = (pts[i][1] + pts[j][1]) / 2;
        pts[i][1] = y;
        pts[j][1] = y;
      } else if (ady > 1e-9 && adx <= ady * tan) {
        const x = (pts[i][0] + pts[j][0]) / 2;
        pts[i][0] = x;
        pts[j][0] = x;
      }
    }
  }
  changed = true;
  while (changed && pts.length > 4) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
      const base = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (cross / base < collinearTol) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return pts.length >= 3 ? pts : poly;
}
function rayNearestWallHit(origin, dir, polygon, skipEdges) {
  const n = polygon.length;
  let tMin = Infinity;
  for (let j = 0; j < n; j++) {
    if (skipEdges.includes(j)) continue;
    const c = polygon[j];
    const d = polygon[(j + 1) % n];
    const cd = sub(d, c);
    const denom = dir[0] * cd[1] - dir[1] * cd[0];
    if (Math.abs(denom) < 1e-10) continue;
    const cp = sub(c, origin);
    const t = (cp[0] * cd[1] - cp[1] * cd[0]) / denom;
    const s = (cp[0] * dir[1] - cp[1] * dir[0]) / denom;
    if (t > 1e-6 && s >= -1e-6 && s <= 1 + 1e-6) tMin = Math.min(tMin, t);
  }
  return tMin;
}
function segmentsIntersect(a, b, c, d) {
  function cross3(o, u, v) {
    return (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  }
  const d1 = cross3(c, d, a), d2 = cross3(c, d, b);
  const d3 = cross3(a, b, c), d4 = cross3(a, b, d);
  return (d1 > 0 && d2 < 0 || d1 < 0 && d2 > 0) && (d3 > 0 && d4 < 0 || d3 < 0 && d4 > 0);
}
function doorWidth(roomName) {
  return roomName === "Bathroom" || roomName === "WC" ? 0.8 : 0.9;
}
function getDoorObstacleSegments(room, dw) {
  const doors = room.doors ?? [];
  if (doors.length === 0) return [];
  const { polygon } = room;
  const n = polygon.length;
  const allSegments = [];
  for (const door of doors) {
    let wallA = polygon[0];
    let wallB = polygon[1];
    let minDist = Infinity;
    for (let i = 0; i < n; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % n];
      const d = distToSeg(door, a, b);
      if (d < minDist) {
        minDist = d;
        wallA = a;
        wallB = b;
      }
    }
    const wallDir = normalize(sub(wallB, wallA));
    const n1 = perpCCW(wallDir);
    const mid = add(wallA, scalePt(wallDir, dot(sub(door, wallA), wallDir)));
    const inward = pointInPolygon(add(mid, scalePt(n1, 0.05)), polygon) ? n1 : scalePt(n1, -1);
    const c0 = add(door, scalePt(wallDir, -dw / 2));
    const c1 = add(door, scalePt(wallDir, dw / 2));
    const c2 = add(c1, scalePt(inward, dw));
    const c3 = add(c0, scalePt(inward, dw));
    allSegments.push([c1, c2], [c2, c3], [c3, c0]);
  }
  return allSegments;
}
function getDoorRectangles(room) {
  const doors = room.doors ?? [];
  if (doors.length === 0) return [];
  const dw = doorWidth(room.name);
  const { polygon } = room;
  const n = polygon.length;
  const result = [];
  for (const door of doors) {
    let wallA = polygon[0];
    let wallB = polygon[1];
    let minDist = Infinity;
    for (let i = 0; i < n; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % n];
      const d = distToSeg(door, a, b);
      if (d < minDist) {
        minDist = d;
        wallA = a;
        wallB = b;
      }
    }
    const wallDir = normalize(sub(wallB, wallA));
    const n1 = perpCCW(wallDir);
    const mid = add(wallA, scalePt(wallDir, dot(sub(door, wallA), wallDir)));
    const inward = pointInPolygon(add(mid, scalePt(n1, 0.05)), polygon) ? n1 : scalePt(n1, -1);
    const c0 = add(door, scalePt(wallDir, -dw / 2));
    const c1 = add(door, scalePt(wallDir, dw / 2));
    const c2 = add(c1, scalePt(inward, dw));
    const c3 = add(c0, scalePt(inward, dw));
    result.push([c0, c1, c2, c3]);
  }
  return result;
}
function getWallCandidates(minWidth, edgePolygon, collisionPolygon, referenceWalls) {
  const n = edgePolygon.length;
  const candidates = [];
  for (let i = 0; i < n; i++) {
    const a = edgePolygon[i];
    const b = edgePolygon[(i + 1) % n];
    const dir = normalize(sub(b, a));
    const n1 = perpCCW(dir);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const testPt = add(mid, scalePt(n1, 0.05));
    const inwardNormal = pointInPolygon(testPt, collisionPolygon) ? n1 : scalePt(n1, -1);
    if (referenceWalls) {
      let onWall = false;
      for (const [w0, w1] of referenceWalls) {
        if (distToSeg(mid, w0, w1) < 0.02) {
          onWall = true;
          break;
        }
      }
      if (!onWall) continue;
    }
    const MAX_EXT_FRAC = 0.5;
    const physLen = segmentLength(a, b);
    const canFwd = pointInPolygon(add(b, scalePt(dir, 0.01)), collisionPolygon);
    const canBwd = pointInPolygon(add(a, scalePt(dir, -0.01)), collisionPolygon);
    const tFwdRaw = canFwd ? rayNearestWallHit(b, dir, collisionPolygon, []) : 0;
    const tBwdRaw = canBwd ? rayNearestWallHit(a, scalePt(dir, -1), collisionPolygon, []) : 0;
    const maxFwd = Math.min(tFwdRaw, physLen * MAX_EXT_FRAC);
    const maxBwd = Math.min(tBwdRaw, physLen * MAX_EXT_FRAC);
    let tFwd;
    let tBwd;
    if (physLen >= minWidth) {
      tFwd = 0;
      tBwd = 0;
    } else {
      const deficit = minWidth - physLen;
      tBwd = Math.min(deficit / 2, maxBwd);
      tFwd = Math.min(deficit / 2, maxFwd);
      let shortfall = deficit - tBwd - tFwd;
      if (shortfall > 0) {
        const extraBwd = Math.min(shortfall, maxBwd - tBwd);
        tBwd += extraBwd;
        shortfall -= extraBwd;
      }
      if (shortfall > 0) {
        const extraFwd = Math.min(shortfall, maxFwd - tFwd);
        tFwd += extraFwd;
        shortfall -= extraFwd;
      }
      if (shortfall > 1e-6) continue;
    }
    const extStart = tBwd > 0 ? add(a, scalePt(dir, -tBwd)) : a;
    const extEnd = tFwd > 0 ? add(b, scalePt(dir, tFwd)) : b;
    const extLen = physLen + tFwd + tBwd;
    if (extLen < minWidth) continue;
    candidates.push({ start: extStart, end: extEnd, length: extLen, inwardNormal });
  }
  candidates.sort((a, b) => b.length - a.length);
  return candidates;
}
function getSourceFrame(variant) {
  const lp = variant.linePlacement.points;
  const origin = lp[0];
  const xAxis = normalize(sub(lp[1], origin));
  const bboxPts = variant.bboxBig.points;
  const cx = bboxPts.reduce((s, p) => s + p[0], 0) / bboxPts.length;
  const cy = bboxPts.reduce((s, p) => s + p[1], 0) / bboxPts.length;
  const bboxCenter = [cx, cy];
  const candidateY = perpCCW(xAxis);
  const toCenter = sub(bboxCenter, origin);
  const yAxis = dot(candidateY, toCenter) > 0 ? candidateY : scalePt(candidateY, -1);
  return { origin, xAxis, yAxis };
}
function getFurnitureDepths(variant, srcFrame) {
  const localY = (p) => dot(sub(p, srcFrame.origin), srcFrame.yAxis);
  const depthBig = Math.max(...variant.bboxBig.points.map((p) => localY(p)));
  const depthSmall = Math.max(...variant.bboxSmall.points.map((p) => localY(p)));
  return { depthBig, depthSmall };
}
function rayExitsRoom(start, dir, depth, polygon, extra = []) {
  const end = add(start, scalePt(dir, depth));
  const n = polygon.length;
  for (let j = 0; j < n; j++) {
    if (segmentsIntersect(start, end, polygon[j], polygon[(j + 1) % n])) return true;
  }
  for (const [c, d] of extra) {
    if (segmentsIntersect(start, end, c, d)) return true;
  }
  return !pointInPolygon(end, polygon);
}
function findUsableSegment(wall, depthBig, depthSmall, scMin, scMax, lpLen, bigPolygon, smallPolygon, doorObstacles, doorOpeningZones, subdivs = 40) {
  const wallDir = normalize(sub(wall.end, wall.start));
  const EPSILON = 0.02;
  const step = wall.length / subdivs;
  const bigOkArr = [];
  const smallOkArr = [];
  for (let i = 0; i <= subdivs; i++) {
    const t = i / subdivs * wall.length;
    const pt = add(wall.start, scalePt(wallDir, t));
    const rs = add(pt, scalePt(wall.inwardNormal, EPSILON));
    const bigOk = !rayExitsRoom(rs, wall.inwardNormal, Math.max(0, depthBig - EPSILON), bigPolygon);
    const inDoorOpening = doorOpeningZones.some((z) => t >= z[0] && t <= z[1]);
    const smallOk = !inDoorOpening && !rayExitsRoom(rs, wall.inwardNormal, Math.max(0, depthSmall - EPSILON), smallPolygon, doorObstacles);
    if (!bigOk || !smallOk) {
      if (traceOn()) console.log(
        `    [ray i=${i} t=${t.toFixed(2)}]  pt=(${pt[0].toFixed(2)},${pt[1].toFixed(2)})  bigOk=${bigOk}  smallOk=${smallOk}` + (inDoorOpening ? "  [door opening]" : "")
      );
    }
    bigOkArr.push(bigOk);
    smallOkArr.push(smallOk);
  }
  const bigPfx = new Array(subdivs + 2).fill(0);
  const smallPfx = new Array(subdivs + 2).fill(0);
  for (let i = 0; i <= subdivs; i++) {
    bigPfx[i + 1] = bigPfx[i] + (bigOkArr[i] ? 1 : 0);
    smallPfx[i + 1] = smallPfx[i] + (smallOkArr[i] ? 1 : 0);
  }
  const allBig = (l, r) => {
    const lo = Math.max(l, 0), hi = Math.min(r, subdivs);
    return lo > hi || bigPfx[hi + 1] - bigPfx[lo] === hi - lo + 1;
  };
  const allSmall = (l, r) => {
    const lo = Math.max(l, 0), hi = Math.min(r, subdivs);
    return lo > hi || smallPfx[hi + 1] - smallPfx[lo] === hi - lo + 1;
  };
  const N_big = Math.round(lpLen / step);
  const N_scMin = Math.round(scMin / step);
  const N_scMax = Math.round(scMax / step);
  let bestStart = -1, bestLen = 0;
  let runStart = -1, runLen = 0;
  for (let s = 0; s + N_big <= subdivs; s++) {
    const ok = allBig(s, s + N_big) && allSmall(s + N_scMin, s + N_scMax);
    if (ok) {
      if (runStart < 0) runStart = s;
      runLen++;
      if (runLen > bestLen) {
        bestLen = runLen;
        bestStart = runStart;
      }
    } else {
      runStart = -1;
      runLen = 0;
    }
  }
  if (bestStart < 0 || bestLen < 1) return null;
  const tRaw0 = bestStart / subdivs * wall.length;
  const tRaw1 = (bestStart + bestLen - 1) / subdivs * wall.length + lpLen;
  let t0;
  if (bestStart === 0) {
    t0 = 0;
  } else {
    let lo = (bestStart - 1) / subdivs * wall.length;
    let hi = tRaw0;
    const probeStart = (t) => {
      const pt = add(wall.start, scalePt(wallDir, t + scMin));
      const rs = add(pt, scalePt(wall.inwardNormal, EPSILON));
      return !rayExitsRoom(rs, wall.inwardNormal, Math.max(0, depthSmall - EPSILON), smallPolygon, doorObstacles);
    };
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (probeStart(mid)) hi = mid;
      else lo = mid;
    }
    t0 = hi;
  }
  const t1 = tRaw1;
  return [
    add(wall.start, scalePt(wallDir, t0)),
    add(wall.start, scalePt(wallDir, Math.min(t1, wall.length)))
  ];
}
function transformPoint(pt, src, tgt) {
  const rel = sub(pt, src.origin);
  const u = dot(rel, src.xAxis);
  const v = dot(rel, src.yAxis);
  return [
    tgt.origin[0] + u * tgt.xAxis[0] + v * tgt.yAxis[0],
    tgt.origin[1] + u * tgt.xAxis[1] + v * tgt.yAxis[1]
  ];
}
function isCornerVariant(variant) {
  return variant.linePlacement.points.length >= 3;
}
function mirrorVariant(variant) {
  const pts = variant.linePlacement.points;
  let mirrored;
  if (pts.length >= 3) {
    mirrored = [pts[2], pts[1], pts[0], ...pts.slice(3)];
  } else {
    mirrored = [...pts].reverse();
  }
  return { ...variant, linePlacement: { points: mirrored } };
}
function makeStraightVariant(variant) {
  const pts = variant.linePlacement.points;
  if (pts.length < 3) return variant;
  const corner = pts[1];
  const a1 = pts[0], a2 = pts[2];
  const mainEnd = segmentLength(corner, a2) >= segmentLength(corner, a1) ? a2 : a1;
  return { ...variant, linePlacement: { points: [corner, mainEnd] } };
}
function placementSignature(p) {
  return p.transformedSmallBbox.map((pt) => `${pt[0].toFixed(2)},${pt[1].toFixed(2)}`).sort().join("|");
}
function dedupePlacements(options) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const opt of options) {
    const sig = placementSignature(opt.placed);
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(opt);
  }
  return out;
}
function insetInside(pts, poly) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const MARGIN = 0.03;
  const inset = pts.map((p) => {
    const dx = cx - p[0], dy = cy - p[1];
    const l = Math.hypot(dx, dy);
    if (l < 1e-9) return [p[0], p[1]];
    const k = Math.min(MARGIN, l * 0.5) / l;
    return [p[0] + dx * k, p[1] + dy * k];
  });
  if (!inset.every((p) => pointInPolygon(p, poly))) return false;
  const m = inset.length;
  for (let i = 0; i < m; i++) {
    const a = inset[i], b = inset[(i + 1) % m];
    for (let j = 0; j < poly.length; j++) {
      if (segmentsIntersect(a, b, poly[j], poly[(j + 1) % poly.length])) return false;
    }
  }
  return true;
}
function placeCornerVariant(room, entry, variant, vi, opts) {
  const lp = variant.linePlacement.points;
  if (lp.length < 3) return [];
  const edgePoly = opts.edgePolygon ?? room.polygon;
  const collisionPoly = opts.collisionPolygon ?? room.polygon;
  const { polygon } = room;
  const n = polygon.length;
  const options = [];
  const cornerSrc = lp[1];
  const arm1EndSrc = lp[0];
  const arm2EndSrc = lp[2];
  const arm1Dir_src = normalize(sub(arm1EndSrc, cornerSrc));
  const arm2Dir_src = normalize(sub(arm2EndSrc, cornerSrc));
  const arm1Len = segmentLength(cornerSrc, arm1EndSrc);
  const arm2Len = segmentLength(cornerSrc, arm2EndSrc);
  const srcYperp = perpCCW(arm2Dir_src);
  const srcFrame = {
    origin: cornerSrc,
    xAxis: arm2Dir_src,
    yAxis: dot(srcYperp, arm1Dir_src) >= 0 ? srcYperp : scalePt(srcYperp, -1)
  };
  for (let i = 0; i < n; i++) {
    const cornerPt = polygon[i];
    const prevPt = polygon[(i - 1 + n) % n];
    const nextPt = polygon[(i + 1) % n];
    const prevDir = normalize(sub(prevPt, cornerPt));
    const nextDir = normalize(sub(nextPt, cornerPt));
    const prevLen = segmentLength(cornerPt, prevPt);
    const nextLen = segmentLength(cornerPt, nextPt);
    if (Math.abs(dot(prevDir, nextDir)) > 0.15) continue;
    const nextCanFwd = pointInPolygon(add(nextPt, scalePt(nextDir, 0.01)), polygon);
    const prevCanFwd = pointInPolygon(add(prevPt, scalePt(prevDir, 0.01)), polygon);
    const nextTFwd = nextCanFwd ? Math.min(rayNearestWallHit(nextPt, nextDir, polygon, [i, (i + 1) % n]), nextLen) : 0;
    const prevTFwd = prevCanFwd ? Math.min(
      rayNearestWallHit(prevPt, prevDir, polygon, [(i - 1 + n) % n, (i - 2 + n) % n]),
      prevLen
    ) : 0;
    const arm1WallLen = nextLen + (nextTFwd < Infinity ? nextTFwd : 0);
    const arm2WallLen = prevLen + (prevTFwd < Infinity ? prevTFwd : 0);
    if (arm1WallLen < arm1Len - 1e-6 || arm2WallLen < arm2Len - 1e-6) continue;
    const tgtYperp = perpCCW(prevDir);
    const tgtFrame = {
      origin: cornerPt,
      xAxis: prevDir,
      yAxis: dot(tgtYperp, nextDir) >= 0 ? tgtYperp : scalePt(tgtYperp, -1)
    };
    const tp = (p) => transformPoint(p, srcFrame, tgtFrame);
    const transformedSmallBbox = variant.bboxSmall.points.map((p) => tp(p));
    const transformedBbox = variant.bboxBig.points.map((p) => tp(p));
    if (!insetInside(transformedSmallBbox, edgePoly)) continue;
    if (!insetInside(transformedBbox, collisionPoly)) continue;
    const arm1EndPt = add(cornerPt, scalePt(nextDir, arm1Len));
    const arm2EndPt = add(cornerPt, scalePt(prevDir, arm2Len));
    options.push({
      variantIndex: vi,
      placed: {
        name: `${entry.furnitureName} \u2014 V${vi + 1}`,
        transformedGeometry: variant.geometry.map((geo) => ({
          closed: geo.closed,
          points: geo.points.map((p) => tp(p))
        })),
        transformedBbox,
        transformedSmallBbox,
        wallSegment: [arm1EndPt, arm2EndPt],
        smallCutout: transformedSmallBbox,
        largeCutout: transformedBbox
      }
    });
  }
  return options;
}
function placeKitchenVariant(room, entry, variant, vi) {
  const dw = doorWidth(room.name);
  const doorObstacles = getDoorObstacleSegments(room, dw);
  const { polygon } = room;
  const n = polygon.length;
  const options = [];
  const reducedLen = (cornerPt, armDir, fullLen) => {
    const doors = room.doors ?? [];
    if (doors.length === 0) return fullLen;
    let result = fullLen;
    for (const door of doors) {
      const toDoor = sub(door, cornerPt);
      if (Math.abs(dot(toDoor, perpCCW(armDir))) >= 0.35) continue;
      const proj = dot(toDoor, armDir);
      const gapStart = proj - dw / 2;
      if (gapStart <= 0) return 0;
      result = Math.min(result, gapStart);
    }
    return result;
  };
  const inwardOf = (cornerPt, armDir, len) => {
    const cand = perpCCW(armDir);
    const mid = add(cornerPt, scalePt(armDir, len / 2));
    return pointInPolygon(add(mid, scalePt(cand, 0.05)), polygon) ? cand : scalePt(cand, -1);
  };
  const KITCHEN_DEPTH = 0.7;
  const EPSILON = 0.02;
  const ARM_SUBDIVS = 20;
  const armClear = (cornerPt, armDir, armLen, normal) => {
    for (let k = 0; k < ARM_SUBDIVS; k++) {
      const t = (k + 0.5) / ARM_SUBDIVS * armLen;
      const pt = add(cornerPt, scalePt(armDir, t));
      const rs = add(pt, scalePt(normal, EPSILON));
      if (rayExitsRoom(rs, normal, KITCHEN_DEPTH - EPSILON, polygon, doorObstacles)) return false;
    }
    return true;
  };
  const lp = variant.linePlacement.points;
  if (lp.length < 3) return [];
  {
    const cornerSrc = lp[1];
    const arm1EndSrc = lp[0];
    const arm2EndSrc = lp[2];
    const arm1Dir_src = normalize(sub(arm1EndSrc, cornerSrc));
    const arm2Dir_src = normalize(sub(arm2EndSrc, cornerSrc));
    const arm1Len = segmentLength(cornerSrc, arm1EndSrc);
    const arm2Len = segmentLength(cornerSrc, arm2EndSrc);
    const srcFrame = {
      origin: cornerSrc,
      xAxis: arm2Dir_src,
      yAxis: arm1Dir_src
    };
    if (traceOn()) console.log(`[kitchen] V${vi + 1}  arm1Len=${arm1Len.toFixed(2)}  arm2Len=${arm2Len.toFixed(2)}`);
    for (let i = 0; i < n; i++) {
      const cornerPt = polygon[i];
      const prevPt = polygon[(i - 1 + n) % n];
      const nextPt = polygon[(i + 1) % n];
      const prevDir = normalize(sub(prevPt, cornerPt));
      const nextDir = normalize(sub(nextPt, cornerPt));
      const prevLen = segmentLength(cornerPt, prevPt);
      const nextLen = segmentLength(cornerPt, nextPt);
      if (Math.abs(dot(prevDir, nextDir)) > 0.15) continue;
      const nextCanFwd = pointInPolygon(add(nextPt, scalePt(nextDir, 0.01)), polygon);
      const prevCanFwd = pointInPolygon(add(prevPt, scalePt(prevDir, 0.01)), polygon);
      const nextTFwd = nextCanFwd ? Math.min(rayNearestWallHit(nextPt, nextDir, polygon, [i, (i + 1) % n]), nextLen) : 0;
      const prevTFwd = prevCanFwd ? Math.min(
        rayNearestWallHit(prevPt, prevDir, polygon, [(i - 1 + n) % n, (i - 2 + n) % n]),
        prevLen
      ) : 0;
      const nextExtLen = nextLen + (nextTFwd < Infinity ? nextTFwd : 0);
      const prevExtLen = prevLen + (prevTFwd < Infinity ? prevTFwd : 0);
      const arm1Dir = nextDir;
      const arm1WallLen = nextExtLen;
      const arm2Dir = prevDir;
      const arm2WallLen = prevExtLen;
      if (arm1WallLen < arm1Len || arm2WallLen < arm2Len) continue;
      if (reducedLen(cornerPt, arm1Dir, arm1WallLen) < arm1Len) {
        if (traceOn()) console.log(`  [kitchen] corner ${i} skip: arm1 crosses door gap`);
        continue;
      }
      if (reducedLen(cornerPt, arm2Dir, arm2WallLen) < arm2Len) {
        if (traceOn()) console.log(`  [kitchen] corner ${i} skip: arm2 crosses door gap`);
        continue;
      }
      const arm1Normal = inwardOf(cornerPt, arm1Dir, arm1Len);
      const arm2Normal = inwardOf(cornerPt, arm2Dir, arm2Len);
      if (!armClear(cornerPt, arm1Dir, arm1Len, arm1Normal)) {
        if (traceOn()) console.log(`  [kitchen] corner ${i} skip: arm1 depth ray blocked`);
        continue;
      }
      if (!armClear(cornerPt, arm2Dir, arm2Len, arm2Normal)) {
        if (traceOn()) console.log(`  [kitchen] corner ${i} skip: arm2 depth ray blocked`);
        continue;
      }
      const tgtFrame = {
        origin: cornerPt,
        xAxis: arm2Dir,
        yAxis: arm1Dir
      };
      const tp = (p) => transformPoint(p, srcFrame, tgtFrame);
      const transformedSmallBbox = variant.bboxSmall.points.map((p) => tp(p));
      const transformedBbox = variant.bboxBig.points.map((p) => tp(p));
      const arm1EndPt = add(cornerPt, scalePt(arm1Dir, arm1Len));
      const arm2EndPt = add(cornerPt, scalePt(arm2Dir, arm2Len));
      if (traceOn()) console.log(
        `  [kitchen] corner ${i} PLACED  arm1=(${arm1Dir[0].toFixed(1)},${arm1Dir[1].toFixed(1)})  arm2=(${arm2Dir[0].toFixed(1)},${arm2Dir[1].toFixed(1)})`
      );
      const kD = KITCHEN_DEPTH;
      const smallCutout = [
        arm2EndPt,
        cornerPt,
        arm1EndPt,
        add(arm1EndPt, scalePt(arm1Normal, kD)),
        [
          cornerPt[0] + arm1Normal[0] * kD + arm2Normal[0] * kD,
          cornerPt[1] + arm1Normal[1] * kD + arm2Normal[1] * kD
        ],
        add(arm2EndPt, scalePt(arm2Normal, kD))
      ];
      options.push({
        variantIndex: vi,
        placed: {
          name: `${entry.furnitureName} \u2014 V${vi + 1}`,
          transformedGeometry: variant.geometry.map((geo) => ({
            closed: geo.closed,
            points: geo.points.map((p) => tp(p))
          })),
          transformedBbox,
          transformedSmallBbox,
          wallSegment: [arm1EndPt, arm2EndPt],
          smallCutout,
          largeCutout: transformedBbox
        }
      });
    }
  }
  return options;
}
var WINDOW_SENSITIVE_FURNITURE = /* @__PURE__ */ new Set(["Wardrobe"]);
function windowHalfWidth(roomName) {
  return roomName === "Bathroom" || roomName === "WC" || roomName === "Kitchen" ? 0.5 : 0.75;
}
function placeLineVariant(room, entry, variant, vi, opts) {
  const dw = doorWidth(room.name);
  const doorObstacles = getDoorObstacleSegments(room, dw);
  const windowSensitive = WINDOW_SENSITIVE_FURNITURE.has(entry.furnitureName);
  const windows = room.windows ?? [];
  const options = [];
  const edgePoly = opts.edgePolygon ?? room.polygon;
  const collisionPoly = opts.collisionPolygon ?? room.polygon;
  {
    const lp = variant.linePlacement.points;
    const linePlacementLength = segmentLength(lp[0], lp[1]);
    const srcFrame = getSourceFrame(variant);
    const { depthBig, depthSmall } = getFurnitureDepths(variant, srcFrame);
    const walls = getWallCandidates(linePlacementLength, edgePoly, collisionPoly, opts.referenceWalls);
    const srcDet = srcFrame.xAxis[0] * srcFrame.yAxis[1] - srcFrame.xAxis[1] * srcFrame.yAxis[0];
    const isFlipped = srcDet < 0;
    const localU = (p) => dot(sub(p, srcFrame.origin), srcFrame.xAxis);
    const smallUs = variant.bboxSmall.points.map((p) => localU(p));
    const uMin = Math.min(...smallUs);
    const uMax = Math.max(...smallUs);
    const scMin = isFlipped ? linePlacementLength - uMax : uMin;
    const scMax = isFlipped ? linePlacementLength - uMin : uMax;
    if (traceOn()) console.log(
      `[placer] V${vi + 1}  lpLen=${linePlacementLength.toFixed(2)}  depthBig=${depthBig.toFixed(2)}  depthSmall=${depthSmall.toFixed(2)}  flipped=${isFlipped}  wallCandidates=${walls.length}`
    );
    for (const wall of walls) {
      const wallLabel = () => `(${wall.start[0].toFixed(2)},${wall.start[1].toFixed(2)})\u2192(${wall.end[0].toFixed(2)},${wall.end[1].toFixed(2)}) len=${wall.length.toFixed(2)}`;
      const wallDir0 = normalize(sub(wall.end, wall.start));
      if (windowSensitive && windows.length > 0) {
        const wHalf = windowHalfWidth(room.name);
        const hasWindow = windows.some((win) => {
          const toWin = sub(win, wall.start);
          const tProj = dot(toWin, wallDir0);
          const perpDist = Math.abs(dot(toWin, perpCCW(wallDir0)));
          return perpDist < 0.15 && tProj > -wHalf && tProj < wall.length + wHalf;
        });
        if (hasWindow) {
          if (traceOn()) console.log(`  [wall] ${wallLabel()}  \u2192 window present, skip for ${entry.furnitureName}`);
          continue;
        }
      }
      const doorOpeningZones = [];
      for (const door of room.doors ?? []) {
        const toDoor = sub(door, wall.start);
        const tProj = dot(toDoor, wallDir0);
        const perpDist = Math.abs(dot(toDoor, perpCCW(wallDir0)));
        if (perpDist < 0.15 && tProj > -dw / 2 && tProj < wall.length + dw / 2) {
          doorOpeningZones.push([Math.max(0, tProj - dw / 2), Math.min(wall.length, tProj + dw / 2)]);
        }
      }
      const usable = findUsableSegment(
        wall,
        depthBig,
        depthSmall,
        scMin,
        scMax,
        linePlacementLength,
        collisionPoly,
        edgePoly,
        doorObstacles,
        doorOpeningZones
      );
      if (!usable) {
        if (traceOn()) console.log(`  [wall] ${wallLabel()}  \u2192 no usable segment`);
        continue;
      }
      const [usableStart, usableEnd] = usable;
      const usableLen = segmentLength(usableStart, usableEnd);
      if (usableLen < linePlacementLength) {
        if (traceOn()) console.log(`  [wall] ${wallLabel()}  \u2192 usableLen=${usableLen.toFixed(2)} < lpLen=${linePlacementLength.toFixed(2)}  SKIP`);
        continue;
      }
      if (traceOn()) console.log(`  [wall] ${wallLabel()}  \u2192 usableLen=${usableLen.toFixed(2)}  OK`);
      const wallDir = normalize(sub(wall.end, wall.start));
      const flushEnd = usableLen - linePlacementLength;
      const offsets = [];
      if (usableLen >= 1.4 * linePlacementLength) {
        offsets.push((usableLen - linePlacementLength) / 2);
        offsets.push(0);
        offsets.push(flushEnd);
      } else {
        offsets.push(0);
        if (flushEnd > 1e-6) offsets.push(flushEnd);
      }
      for (const offset of offsets) {
        const wallOffset = isFlipped ? offset + linePlacementLength : offset;
        const targetOrigin = add(usableStart, scalePt(wallDir, wallOffset));
        const tgtXAxis = isFlipped ? scalePt(wallDir, -1) : wallDir;
        const tgtFrame = {
          origin: targetOrigin,
          xAxis: tgtXAxis,
          yAxis: wall.inwardNormal
        };
        const tp = (p) => transformPoint(p, srcFrame, tgtFrame);
        const transformedSmallBbox = variant.bboxSmall.points.map((p) => tp(p));
        const transformedBbox = variant.bboxBig.points.map((p) => tp(p));
        if (!insetInside(transformedSmallBbox, edgePoly)) continue;
        options.push({
          variantIndex: vi,
          placed: {
            name: `${entry.furnitureName} \u2014 V${vi + 1}`,
            transformedGeometry: variant.geometry.map((geo) => ({
              closed: geo.closed,
              points: geo.points.map((p) => tp(p))
            })),
            transformedBbox,
            transformedSmallBbox,
            wallSegment: [wall.start, wall.end],
            smallCutout: transformedSmallBbox,
            largeCutout: transformedBbox
          }
        });
      }
    }
  }
  return options;
}
function getAllPlacements(room, entry, opts = {}) {
  const piece = entry.pieces[0];
  if (!piece) return [];
  const isKitchen = entry.category === "Kitchen";
  const KITCHEN_BEND_ON_ANGLED_CORNERS = true;
  const placeOne = (variant, vi) => {
    if (isCornerVariant(variant)) {
      if (isKitchen && KITCHEN_BEND_ON_ANGLED_CORNERS) {
        return placeKitchenVariant(room, entry, variant, vi);
      }
      const cornerOpts = placeCornerVariant(room, entry, variant, vi, opts);
      if (isKitchen) {
        const straightOpts = placeLineVariant(room, entry, makeStraightVariant(variant), vi, opts);
        return [...cornerOpts, ...straightOpts];
      }
      return cornerOpts;
    }
    return placeLineVariant(room, entry, variant, vi, opts);
  };
  const options = [];
  for (let vi = 0; vi < piece.variants.length; vi++) {
    options.push(...placeOne(piece.variants[vi], vi));
  }
  for (let vi = 0; vi < piece.variants.length; vi++) {
    options.push(...placeOne(mirrorVariant(piece.variants[vi]), vi));
  }
  return dedupePlacements(options);
}

// ../../furnisher-engine/src/engine/subtraction.ts
var import_polygon_clipping = __toESM(require_polygon_clipping_cjs(), 1);
var { difference: _rawDifference } = import_polygon_clipping.default;
function snapGeom(g, grid) {
  if (typeof g[0] === "number") {
    return [Math.round(g[0] / grid) * grid, Math.round(g[1] / grid) * grid];
  }
  return g.map((child) => snapGeom(child, grid));
}
function rotateGeom(g, cos, sin) {
  if (typeof g[0] === "number") {
    return [g[0] * cos - g[1] * sin, g[0] * sin + g[1] * cos];
  }
  return g.map((child) => rotateGeom(child, cos, sin));
}
var SNAP_LADDER = [1e-5, 1e-4, 1e-6, 1e-3];
var ROT_LADDER = [0.013, -0.019, 0.037];
function difference(subject, ...clips) {
  let lastErr;
  for (const grid of SNAP_LADDER) {
    try {
      return _rawDifference(
        snapGeom(subject, grid),
        ...clips.map((c) => snapGeom(c, grid))
      );
    } catch (e) {
      lastErr = e;
    }
  }
  for (const deg of ROT_LADDER) {
    const a = deg * Math.PI / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    try {
      const res = _rawDifference(
        snapGeom(rotateGeom(subject, cos, sin), 1e-6),
        ...clips.map((c) => snapGeom(rotateGeom(c, cos, sin), 1e-6))
      );
      return rotateGeom(res, cos, -sin);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
function ringSignedArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
function pickLargest(mp) {
  if (mp.length === 0) return [];
  let best = mp[0];
  let bestArea = Math.abs(ringSignedArea(best[0]));
  for (const poly of mp.slice(1)) {
    const a = Math.abs(ringSignedArea(poly[0]));
    if (a > bestArea) {
      bestArea = a;
      best = poly;
    }
  }
  return best[0];
}
function toClipPoly(pts) {
  return [pts];
}
function subtractPolygon(poly, cutout) {
  const result = difference(toClipPoly(poly), toClipPoly(cutout));
  return pickLargest(result);
}

// ../../furnisher-engine/src/library/default/furniture_library.json
var furniture_library_default = {
  version: "1.0",
  generated: "2026-12-19T21:50:35Z",
  count: {
    files: 58,
    pieces: 58,
    variants: 91
  },
  furniture: [
    {
      id: "1_Bathroom_Shower",
      apartmentType: 1,
      category: "Bathroom",
      furnitureName: "Shower",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 1,
          category: "Bathroom",
          furnitureName: "Shower",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    22.4352,
                    -6
                  ],
                  [
                    21.5352,
                    -6
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  21.5352,
                  -7.275
                ],
                width: 0.9,
                height: 1.275,
                rotation: 0,
                points: [
                  [
                    21.5352,
                    -7.275
                  ],
                  [
                    22.4352,
                    -7.275
                  ],
                  [
                    22.4352,
                    -6
                  ],
                  [
                    21.5352,
                    -6
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  22.4352,
                  -6.9
                ],
                width: 0.9,
                height: 0.9,
                rotation: 180,
                points: [
                  [
                    22.4352,
                    -6.9
                  ],
                  [
                    21.5352,
                    -6.9
                  ],
                  [
                    21.5352,
                    -6
                  ],
                  [
                    22.4352,
                    -6
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      22.4065,
                      -6.9
                    ],
                    [
                      21.5639,
                      -6.9
                    ],
                    [
                      21.5583,
                      -6.8994
                    ],
                    [
                      21.5529,
                      -6.8978
                    ],
                    [
                      21.548,
                      -6.8952
                    ],
                    [
                      21.5436,
                      -6.8916
                    ],
                    [
                      21.5401,
                      -6.8872
                    ],
                    [
                      21.5374,
                      -6.8823
                    ],
                    [
                      21.5358,
                      -6.8769
                    ],
                    [
                      21.5352,
                      -6.8713
                    ],
                    [
                      21.5352,
                      -6.0287
                    ],
                    [
                      21.5358,
                      -6.0231
                    ],
                    [
                      21.5374,
                      -6.0177
                    ],
                    [
                      21.5401,
                      -6.0128
                    ],
                    [
                      21.5436,
                      -6.0084
                    ],
                    [
                      21.548,
                      -6.0048
                    ],
                    [
                      21.5529,
                      -6.0022
                    ],
                    [
                      21.5583,
                      -6.0006
                    ],
                    [
                      21.5639,
                      -6
                    ],
                    [
                      22.4065,
                      -6
                    ],
                    [
                      22.4121,
                      -6.0006
                    ],
                    [
                      22.4175,
                      -6.0022
                    ],
                    [
                      22.4225,
                      -6.0048
                    ],
                    [
                      22.4268,
                      -6.0084
                    ],
                    [
                      22.4304,
                      -6.0128
                    ],
                    [
                      22.433,
                      -6.0177
                    ],
                    [
                      22.4347,
                      -6.0231
                    ],
                    [
                      22.4352,
                      -6.0287
                    ],
                    [
                      22.4352,
                      -6.8713
                    ],
                    [
                      22.4347,
                      -6.8769
                    ],
                    [
                      22.433,
                      -6.8823
                    ],
                    [
                      22.4304,
                      -6.8872
                    ],
                    [
                      22.4268,
                      -6.8916
                    ],
                    [
                      22.4225,
                      -6.8952
                    ],
                    [
                      22.4175,
                      -6.8978
                    ],
                    [
                      22.4121,
                      -6.8994
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.2496,
                      -6.157
                    ],
                    [
                      22.2502,
                      -6.1628
                    ],
                    [
                      22.2518,
                      -6.1681
                    ],
                    [
                      22.2544,
                      -6.173
                    ],
                    [
                      22.2578,
                      -6.1772
                    ],
                    [
                      22.262,
                      -6.1807
                    ],
                    [
                      22.2667,
                      -6.1833
                    ],
                    [
                      22.272,
                      -6.185
                    ],
                    [
                      22.2776,
                      -6.1856
                    ],
                    [
                      22.2833,
                      -6.185
                    ],
                    [
                      22.2886,
                      -6.1833
                    ],
                    [
                      22.2933,
                      -6.1807
                    ],
                    [
                      22.2975,
                      -6.1772
                    ],
                    [
                      22.3009,
                      -6.173
                    ],
                    [
                      22.3035,
                      -6.1681
                    ],
                    [
                      22.3051,
                      -6.1628
                    ],
                    [
                      22.3057,
                      -6.157
                    ],
                    [
                      22.3051,
                      -6.1512
                    ],
                    [
                      22.3035,
                      -6.1459
                    ],
                    [
                      22.3009,
                      -6.141
                    ],
                    [
                      22.2975,
                      -6.1368
                    ],
                    [
                      22.2933,
                      -6.1333
                    ],
                    [
                      22.2886,
                      -6.1306
                    ],
                    [
                      22.2833,
                      -6.129
                    ],
                    [
                      22.2776,
                      -6.1284
                    ],
                    [
                      22.272,
                      -6.129
                    ],
                    [
                      22.2667,
                      -6.1306
                    ],
                    [
                      22.262,
                      -6.1333
                    ],
                    [
                      22.2578,
                      -6.1368
                    ],
                    [
                      22.2544,
                      -6.141
                    ],
                    [
                      22.2518,
                      -6.1459
                    ],
                    [
                      22.2502,
                      -6.1512
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      21.5971,
                      -6.7588
                    ],
                    [
                      21.5987,
                      -6.7748
                    ],
                    [
                      21.6033,
                      -6.7897
                    ],
                    [
                      21.6105,
                      -6.8032
                    ],
                    [
                      21.62,
                      -6.8149
                    ],
                    [
                      21.6316,
                      -6.8246
                    ],
                    [
                      21.6449,
                      -6.8319
                    ],
                    [
                      21.6595,
                      -6.8365
                    ],
                    [
                      21.6753,
                      -6.8381
                    ],
                    [
                      22.2951,
                      -6.8381
                    ],
                    [
                      22.3109,
                      -6.8365
                    ],
                    [
                      22.3256,
                      -6.8319
                    ],
                    [
                      22.3389,
                      -6.8246
                    ],
                    [
                      22.3505,
                      -6.8149
                    ],
                    [
                      22.36,
                      -6.8032
                    ],
                    [
                      22.3672,
                      -6.7897
                    ],
                    [
                      22.3718,
                      -6.7748
                    ],
                    [
                      22.3734,
                      -6.7588
                    ],
                    [
                      22.3734,
                      -6.1401
                    ],
                    [
                      22.3718,
                      -6.1243
                    ],
                    [
                      22.3672,
                      -6.1096
                    ],
                    [
                      22.36,
                      -6.0963
                    ],
                    [
                      22.3505,
                      -6.0848
                    ],
                    [
                      22.3389,
                      -6.0752
                    ],
                    [
                      22.3256,
                      -6.068
                    ],
                    [
                      22.3109,
                      -6.0635
                    ],
                    [
                      22.2951,
                      -6.0619
                    ],
                    [
                      21.6753,
                      -6.0619
                    ],
                    [
                      21.6595,
                      -6.0635
                    ],
                    [
                      21.6449,
                      -6.068
                    ],
                    [
                      21.6316,
                      -6.0752
                    ],
                    [
                      21.62,
                      -6.0848
                    ],
                    [
                      21.6105,
                      -6.0963
                    ],
                    [
                      21.6033,
                      -6.1096
                    ],
                    [
                      21.5987,
                      -6.1243
                    ],
                    [
                      21.5971,
                      -6.1401
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Bathroom_Sinc",
      apartmentType: 1,
      category: "Bathroom",
      furnitureName: "Sinc",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 1,
          category: "Bathroom",
          furnitureName: "Sinc",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.9151
                ],
                width: 0.9,
                height: 1.15,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.9151
                  ],
                  [
                    42.89,
                    -70.9151
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Bathroom_Sinc112",
      apartmentType: 1,
      category: "Bathroom",
      furnitureName: "Sinc112",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 1,
          category: "Bathroom",
          furnitureName: "Sinc112",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.8851
                ],
                width: 0.9,
                height: 1.12,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.8851
                  ],
                  [
                    42.89,
                    -70.8851
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Bathroom_Toilet",
      apartmentType: 1,
      category: "Bathroom",
      furnitureName: "Toilet",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 1,
          category: "Bathroom",
          furnitureName: "Toilet",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -68.9666
                ],
                width: 0.9,
                height: 1.2015,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -68.9666
                  ],
                  [
                    42.89,
                    -68.9666
                  ],
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.24,
                  -68.3651
                ],
                width: 0.4,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    42.24,
                    -68.3651
                  ],
                  [
                    42.64,
                    -68.3651
                  ],
                  [
                    42.64,
                    -67.7651
                  ],
                  [
                    42.24,
                    -67.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.2394,
                      -68.1647
                    ],
                    [
                      42.2504,
                      -67.9869
                    ],
                    [
                      42.2832,
                      -67.8541
                    ],
                    [
                      42.5968,
                      -67.8541
                    ],
                    [
                      42.6292,
                      -67.9869
                    ],
                    [
                      42.64,
                      -68.1647
                    ],
                    [
                      42.6362,
                      -68.2038
                    ],
                    [
                      42.6248,
                      -68.2414
                    ],
                    [
                      42.6063,
                      -68.276
                    ],
                    [
                      42.5813,
                      -68.3064
                    ],
                    [
                      42.551,
                      -68.3313
                    ],
                    [
                      42.5164,
                      -68.3498
                    ],
                    [
                      42.4788,
                      -68.3612
                    ],
                    [
                      42.4397,
                      -68.3651
                    ],
                    [
                      42.4006,
                      -68.3612
                    ],
                    [
                      42.3631,
                      -68.3498
                    ],
                    [
                      42.3284,
                      -68.3313
                    ],
                    [
                      42.2981,
                      -68.3064
                    ],
                    [
                      42.2732,
                      -68.276
                    ],
                    [
                      42.2547,
                      -68.2414
                    ],
                    [
                      42.2433,
                      -68.2038
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.63,
                      -67.9929
                    ],
                    [
                      42.63,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.994
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Kitchen_Kitchen",
      apartmentType: 1,
      category: "Kitchen",
      furnitureName: "Kitchen",
      pieces: [
        {
          id: "kitchen",
          name: "Kitchen",
          apartmentType: 1,
          category: "Kitchen",
          furnitureName: "Kitchen",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    13.6488,
                    -1.0979
                  ],
                  [
                    13.0488,
                    -1.0979
                  ],
                  [
                    13.0488,
                    -3.4979
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  13.0488,
                  -3.5479
                ],
                width: 1.35,
                height: 2.5,
                rotation: -0,
                points: [
                  [
                    13.0488,
                    -3.5479
                  ],
                  [
                    14.3988,
                    -3.5479
                  ],
                  [
                    14.3988,
                    -1.0479
                  ],
                  [
                    13.0488,
                    -1.0479
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.0488,
                  -3.4979
                ],
                width: 0.6,
                height: 2.4,
                rotation: -0,
                points: [
                  [
                    13.0488,
                    -3.4979
                  ],
                  [
                    13.6488,
                    -3.4979
                  ],
                  [
                    13.6488,
                    -1.0979
                  ],
                  [
                    13.0488,
                    -1.0979
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      13.1313,
                      -2.5782
                    ],
                    [
                      13.1313,
                      -2.3882
                    ],
                    [
                      13.1336,
                      -2.3765
                    ],
                    [
                      13.1401,
                      -2.367
                    ],
                    [
                      13.1496,
                      -2.3605
                    ],
                    [
                      13.1614,
                      -2.3582
                    ],
                    [
                      13.4724,
                      -2.3582
                    ],
                    [
                      13.5219,
                      -2.3582
                    ],
                    [
                      13.5336,
                      -2.3605
                    ],
                    [
                      13.5431,
                      -2.367
                    ],
                    [
                      13.5496,
                      -2.3765
                    ],
                    [
                      13.552,
                      -2.3882
                    ],
                    [
                      13.552,
                      -2.8076
                    ],
                    [
                      13.5496,
                      -2.8193
                    ],
                    [
                      13.5431,
                      -2.8289
                    ],
                    [
                      13.5336,
                      -2.8353
                    ],
                    [
                      13.5219,
                      -2.8377
                    ],
                    [
                      13.4724,
                      -2.8377
                    ],
                    [
                      13.1614,
                      -2.8377
                    ],
                    [
                      13.1496,
                      -2.8353
                    ],
                    [
                      13.1401,
                      -2.8289
                    ],
                    [
                      13.1336,
                      -2.8193
                    ],
                    [
                      13.1313,
                      -2.8076
                    ],
                    [
                      13.1313,
                      -2.6176
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.3988,
                      -2.1479
                    ],
                    [
                      13.4064,
                      -2.1862
                    ],
                    [
                      13.428,
                      -2.2186
                    ],
                    [
                      13.4605,
                      -2.2403
                    ],
                    [
                      13.4988,
                      -2.2479
                    ],
                    [
                      13.537,
                      -2.2403
                    ],
                    [
                      13.5695,
                      -2.2186
                    ],
                    [
                      13.5911,
                      -2.1862
                    ],
                    [
                      13.5988,
                      -2.1479
                    ],
                    [
                      13.5911,
                      -2.1096
                    ],
                    [
                      13.5695,
                      -2.0772
                    ],
                    [
                      13.537,
                      -2.0555
                    ],
                    [
                      13.4988,
                      -2.0479
                    ],
                    [
                      13.4605,
                      -2.0555
                    ],
                    [
                      13.428,
                      -2.0772
                    ],
                    [
                      13.4064,
                      -2.1096
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.2988,
                      -2.1479
                    ],
                    [
                      13.2911,
                      -2.1862
                    ],
                    [
                      13.2695,
                      -2.2186
                    ],
                    [
                      13.237,
                      -2.2403
                    ],
                    [
                      13.1988,
                      -2.2479
                    ],
                    [
                      13.1605,
                      -2.2403
                    ],
                    [
                      13.128,
                      -2.2186
                    ],
                    [
                      13.1064,
                      -2.1862
                    ],
                    [
                      13.0988,
                      -2.1479
                    ],
                    [
                      13.1064,
                      -2.1096
                    ],
                    [
                      13.128,
                      -2.0772
                    ],
                    [
                      13.1605,
                      -2.0555
                    ],
                    [
                      13.1988,
                      -2.0479
                    ],
                    [
                      13.237,
                      -2.0555
                    ],
                    [
                      13.2695,
                      -2.0772
                    ],
                    [
                      13.2911,
                      -2.1096
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.2988,
                      -1.8479
                    ],
                    [
                      13.2911,
                      -1.8096
                    ],
                    [
                      13.2695,
                      -1.7772
                    ],
                    [
                      13.237,
                      -1.7555
                    ],
                    [
                      13.1988,
                      -1.7479
                    ],
                    [
                      13.1605,
                      -1.7555
                    ],
                    [
                      13.128,
                      -1.7772
                    ],
                    [
                      13.1064,
                      -1.8096
                    ],
                    [
                      13.0988,
                      -1.8479
                    ],
                    [
                      13.1064,
                      -1.8862
                    ],
                    [
                      13.128,
                      -1.9186
                    ],
                    [
                      13.1605,
                      -1.9403
                    ],
                    [
                      13.1988,
                      -1.9479
                    ],
                    [
                      13.237,
                      -1.9403
                    ],
                    [
                      13.2695,
                      -1.9186
                    ],
                    [
                      13.2911,
                      -1.8862
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.3988,
                      -1.8479
                    ],
                    [
                      13.4064,
                      -1.8096
                    ],
                    [
                      13.428,
                      -1.7772
                    ],
                    [
                      13.4605,
                      -1.7555
                    ],
                    [
                      13.4988,
                      -1.7479
                    ],
                    [
                      13.537,
                      -1.7555
                    ],
                    [
                      13.5695,
                      -1.7772
                    ],
                    [
                      13.5911,
                      -1.8096
                    ],
                    [
                      13.5988,
                      -1.8479
                    ],
                    [
                      13.5911,
                      -1.8862
                    ],
                    [
                      13.5695,
                      -1.9186
                    ],
                    [
                      13.537,
                      -1.9403
                    ],
                    [
                      13.4988,
                      -1.9479
                    ],
                    [
                      13.4605,
                      -1.9403
                    ],
                    [
                      13.428,
                      -1.9186
                    ],
                    [
                      13.4064,
                      -1.8862
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.5738,
                      -1.6979
                    ],
                    [
                      13.5738,
                      -1.0979
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.4488,
                      -1.3979
                    ],
                    [
                      13.2488,
                      -1.3979
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.3988,
                      -1.3113
                    ],
                    [
                      13.2988,
                      -1.4845
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.3988,
                      -1.4845
                    ],
                    [
                      13.2988,
                      -1.3113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.6488,
                      -1.6979
                    ],
                    [
                      13.6488,
                      -1.0979
                    ],
                    [
                      13.0488,
                      -1.0979
                    ],
                    [
                      13.0488,
                      -1.6979
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.0488,
                      -3.4979
                    ],
                    [
                      13.6488,
                      -3.4979
                    ],
                    [
                      13.6488,
                      -2.8979
                    ],
                    [
                      13.0488,
                      -2.8979
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.6488,
                      -2.8979
                    ],
                    [
                      13.6488,
                      -2.2979
                    ],
                    [
                      13.0488,
                      -2.2979
                    ],
                    [
                      13.0488,
                      -2.8979
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.2892,
                      -2.5782
                    ],
                    [
                      13.0488,
                      -2.5782
                    ],
                    [
                      13.0488,
                      -2.6176
                    ],
                    [
                      13.2892,
                      -2.6176
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.0488,
                      -2.2979
                    ],
                    [
                      13.6488,
                      -2.2979
                    ],
                    [
                      13.6488,
                      -1.6979
                    ],
                    [
                      13.0488,
                      -1.6979
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Kitchen_Kitchen220",
      apartmentType: 1,
      category: "Kitchen",
      furnitureName: "Kitchen220",
      pieces: [
        {
          id: "kitchen",
          name: "Kitchen",
          apartmentType: 1,
          category: "Kitchen",
          furnitureName: "Kitchen220",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    13.6488,
                    -1.0979
                  ],
                  [
                    13.0488,
                    -1.0979
                  ],
                  [
                    13.0488,
                    -3.2979
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  13.0488,
                  -3.3479
                ],
                width: 1.35,
                height: 2.3,
                rotation: -0,
                points: [
                  [
                    13.0488,
                    -3.3479
                  ],
                  [
                    14.3988,
                    -3.3479
                  ],
                  [
                    14.3988,
                    -1.0479
                  ],
                  [
                    13.0488,
                    -1.0479
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.0488,
                  -3.2979
                ],
                width: 0.6,
                height: 2.2,
                rotation: -0,
                points: [
                  [
                    13.0488,
                    -3.2979
                  ],
                  [
                    13.6488,
                    -3.2979
                  ],
                  [
                    13.6488,
                    -1.0979
                  ],
                  [
                    13.0488,
                    -1.0979
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      13.1313,
                      -2.454842
                    ],
                    [
                      13.1313,
                      -2.280675
                    ],
                    [
                      13.1336,
                      -2.26995
                    ],
                    [
                      13.1401,
                      -2.261242
                    ],
                    [
                      13.1496,
                      -2.255283
                    ],
                    [
                      13.1614,
                      -2.253175
                    ],
                    [
                      13.4724,
                      -2.253175
                    ],
                    [
                      13.5219,
                      -2.253175
                    ],
                    [
                      13.5336,
                      -2.255283
                    ],
                    [
                      13.5431,
                      -2.261242
                    ],
                    [
                      13.5496,
                      -2.26995
                    ],
                    [
                      13.552,
                      -2.280675
                    ],
                    [
                      13.552,
                      -2.665125
                    ],
                    [
                      13.5496,
                      -2.67585
                    ],
                    [
                      13.5431,
                      -2.68465
                    ],
                    [
                      13.5336,
                      -2.690517
                    ],
                    [
                      13.5219,
                      -2.692717
                    ],
                    [
                      13.4724,
                      -2.692717
                    ],
                    [
                      13.1614,
                      -2.692717
                    ],
                    [
                      13.1496,
                      -2.690517
                    ],
                    [
                      13.1401,
                      -2.68465
                    ],
                    [
                      13.1336,
                      -2.67585
                    ],
                    [
                      13.1313,
                      -2.665125
                    ],
                    [
                      13.1313,
                      -2.490958
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.3988,
                      -2.0604
                    ],
                    [
                      13.4064,
                      -2.095508
                    ],
                    [
                      13.428,
                      -2.125208
                    ],
                    [
                      13.4605,
                      -2.1451
                    ],
                    [
                      13.4988,
                      -2.152067
                    ],
                    [
                      13.537,
                      -2.1451
                    ],
                    [
                      13.5695,
                      -2.125208
                    ],
                    [
                      13.5911,
                      -2.095508
                    ],
                    [
                      13.5988,
                      -2.0604
                    ],
                    [
                      13.5911,
                      -2.025292
                    ],
                    [
                      13.5695,
                      -1.995592
                    ],
                    [
                      13.537,
                      -1.9757
                    ],
                    [
                      13.4988,
                      -1.968733
                    ],
                    [
                      13.4605,
                      -1.9757
                    ],
                    [
                      13.428,
                      -1.995592
                    ],
                    [
                      13.4064,
                      -2.025292
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.2988,
                      -2.0604
                    ],
                    [
                      13.2911,
                      -2.095508
                    ],
                    [
                      13.2695,
                      -2.125208
                    ],
                    [
                      13.237,
                      -2.1451
                    ],
                    [
                      13.1988,
                      -2.152067
                    ],
                    [
                      13.1605,
                      -2.1451
                    ],
                    [
                      13.128,
                      -2.125208
                    ],
                    [
                      13.1064,
                      -2.095508
                    ],
                    [
                      13.0988,
                      -2.0604
                    ],
                    [
                      13.1064,
                      -2.025292
                    ],
                    [
                      13.128,
                      -1.995592
                    ],
                    [
                      13.1605,
                      -1.9757
                    ],
                    [
                      13.1988,
                      -1.968733
                    ],
                    [
                      13.237,
                      -1.9757
                    ],
                    [
                      13.2695,
                      -1.995592
                    ],
                    [
                      13.2911,
                      -2.025292
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.2988,
                      -1.7854
                    ],
                    [
                      13.2911,
                      -1.750292
                    ],
                    [
                      13.2695,
                      -1.720592
                    ],
                    [
                      13.237,
                      -1.7007
                    ],
                    [
                      13.1988,
                      -1.693733
                    ],
                    [
                      13.1605,
                      -1.7007
                    ],
                    [
                      13.128,
                      -1.720592
                    ],
                    [
                      13.1064,
                      -1.750292
                    ],
                    [
                      13.0988,
                      -1.7854
                    ],
                    [
                      13.1064,
                      -1.820508
                    ],
                    [
                      13.128,
                      -1.850208
                    ],
                    [
                      13.1605,
                      -1.8701
                    ],
                    [
                      13.1988,
                      -1.877067
                    ],
                    [
                      13.237,
                      -1.8701
                    ],
                    [
                      13.2695,
                      -1.850208
                    ],
                    [
                      13.2911,
                      -1.820508
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.3988,
                      -1.7854
                    ],
                    [
                      13.4064,
                      -1.750292
                    ],
                    [
                      13.428,
                      -1.720592
                    ],
                    [
                      13.4605,
                      -1.7007
                    ],
                    [
                      13.4988,
                      -1.693733
                    ],
                    [
                      13.537,
                      -1.7007
                    ],
                    [
                      13.5695,
                      -1.720592
                    ],
                    [
                      13.5911,
                      -1.750292
                    ],
                    [
                      13.5988,
                      -1.7854
                    ],
                    [
                      13.5911,
                      -1.820508
                    ],
                    [
                      13.5695,
                      -1.850208
                    ],
                    [
                      13.537,
                      -1.8701
                    ],
                    [
                      13.4988,
                      -1.877067
                    ],
                    [
                      13.4605,
                      -1.8701
                    ],
                    [
                      13.428,
                      -1.850208
                    ],
                    [
                      13.4064,
                      -1.820508
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.5738,
                      -1.6479
                    ],
                    [
                      13.5738,
                      -1.0979
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.4488,
                      -1.3729
                    ],
                    [
                      13.2488,
                      -1.3729
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.3988,
                      -1.293517
                    ],
                    [
                      13.2988,
                      -1.452283
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.3988,
                      -1.452283
                    ],
                    [
                      13.2988,
                      -1.293517
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.6488,
                      -1.6479
                    ],
                    [
                      13.6488,
                      -1.0979
                    ],
                    [
                      13.0488,
                      -1.0979
                    ],
                    [
                      13.0488,
                      -1.6479
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.0488,
                      -3.2979
                    ],
                    [
                      13.6488,
                      -3.2979
                    ],
                    [
                      13.6488,
                      -2.7479
                    ],
                    [
                      13.0488,
                      -2.7479
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.6488,
                      -2.7479
                    ],
                    [
                      13.6488,
                      -2.1979
                    ],
                    [
                      13.0488,
                      -2.1979
                    ],
                    [
                      13.0488,
                      -2.7479
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.2892,
                      -2.454842
                    ],
                    [
                      13.0488,
                      -2.454842
                    ],
                    [
                      13.0488,
                      -2.490958
                    ],
                    [
                      13.2892,
                      -2.490958
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.0488,
                      -2.1979
                    ],
                    [
                      13.6488,
                      -2.1979
                    ],
                    [
                      13.6488,
                      -1.6479
                    ],
                    [
                      13.0488,
                      -1.6479
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Livingroom_Dining",
      apartmentType: 1,
      category: "Livingroom",
      furnitureName: "Dining",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 1,
          category: "Livingroom",
          furnitureName: "Dining",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.7861,
                    -8.8168
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  10.7861,
                  -10.2168
                ],
                width: 2.4,
                height: 1.4,
                rotation: 0,
                points: [
                  [
                    10.7861,
                    -10.2168
                  ],
                  [
                    13.1861,
                    -10.2168
                  ],
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.7861,
                    -8.8168
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  11.2861,
                  -9.6168
                ],
                width: 1.4,
                height: 0.8,
                rotation: 0,
                points: [
                  [
                    11.2861,
                    -9.6168
                  ],
                  [
                    12.6861,
                    -9.6168
                  ],
                  [
                    12.6861,
                    -8.8168
                  ],
                  [
                    11.2861,
                    -8.8168
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      11.5861,
                      -9.6168
                    ],
                    [
                      12.3861,
                      -9.6168
                    ],
                    [
                      12.3861,
                      -8.8168
                    ],
                    [
                      11.5861,
                      -8.8168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      11.3361,
                      -9.0168
                    ],
                    [
                      11.3361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      11.5861,
                      -9.0168
                    ],
                    [
                      11.5861,
                      -9.4168
                    ],
                    [
                      11.2861,
                      -9.4168
                    ],
                    [
                      11.2861,
                      -9.0168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      12.6361,
                      -9.0168
                    ],
                    [
                      12.6361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      12.3861,
                      -9.0168
                    ],
                    [
                      12.3861,
                      -9.4168
                    ],
                    [
                      12.6861,
                      -9.4168
                    ],
                    [
                      12.6861,
                      -9.0168
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Livingroom_DiningC",
      apartmentType: 1,
      category: "Livingroom",
      furnitureName: "DiningC",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 1,
          category: "Livingroom",
          furnitureName: "DiningC",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.9861,
                    -8.8168
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  10.9861,
                  -10.1168
                ],
                width: 2.2,
                height: 1.3,
                rotation: 0,
                points: [
                  [
                    10.9861,
                    -10.1168
                  ],
                  [
                    13.1861,
                    -10.1168
                  ],
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.9861,
                    -8.8168
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  11.3861,
                  -9.6168
                ],
                width: 1.4,
                height: 0.8,
                rotation: 0,
                points: [
                  [
                    11.3861,
                    -9.6168
                  ],
                  [
                    12.7861,
                    -9.6168
                  ],
                  [
                    12.7861,
                    -8.8168
                  ],
                  [
                    11.3861,
                    -8.8168
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      11.6861,
                      -9.6168
                    ],
                    [
                      12.4861,
                      -9.6168
                    ],
                    [
                      12.4861,
                      -8.8168
                    ],
                    [
                      11.6861,
                      -8.8168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      11.4361,
                      -9.0168
                    ],
                    [
                      11.4361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      11.6861,
                      -9.0168
                    ],
                    [
                      11.6861,
                      -9.4168
                    ],
                    [
                      11.3861,
                      -9.4168
                    ],
                    [
                      11.3861,
                      -9.0168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      12.7361,
                      -9.0168
                    ],
                    [
                      12.7361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      12.4861,
                      -9.0168
                    ],
                    [
                      12.4861,
                      -9.4168
                    ],
                    [
                      12.7861,
                      -9.4168
                    ],
                    [
                      12.7861,
                      -9.0168
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "1_Livingroom_Sofa",
      apartmentType: 1,
      category: "Livingroom",
      furnitureName: "Sofa",
      pieces: [
        {
          id: "sofa",
          name: "Sofa",
          apartmentType: 1,
          category: "Livingroom",
          furnitureName: "Sofa",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    3.3348,
                    -5.9539
                  ],
                  [
                    1.3348,
                    -5.9539
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  1.3348,
                  -7.2539
                ],
                width: 2,
                height: 1.3,
                rotation: 0,
                points: [
                  [
                    1.3348,
                    -7.2539
                  ],
                  [
                    3.3348,
                    -7.2539
                  ],
                  [
                    3.3348,
                    -5.9539
                  ],
                  [
                    1.3348,
                    -5.9539
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  1.6348,
                  -6.7539
                ],
                width: 1.4,
                height: 0.8,
                rotation: 0,
                points: [
                  [
                    1.6348,
                    -6.7539
                  ],
                  [
                    3.0348,
                    -6.7539
                  ],
                  [
                    3.0348,
                    -5.9539
                  ],
                  [
                    1.6348,
                    -5.9539
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      2.8348,
                      -5.9539
                    ],
                    [
                      2.8348,
                      -6.1539
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      2.8348,
                      -6.1539
                    ],
                    [
                      2.8348,
                      -6.7539
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      1.8348,
                      -6.1539
                    ],
                    [
                      2.8348,
                      -6.1539
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      1.8348,
                      -6.7539
                    ],
                    [
                      1.8348,
                      -6.1539
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      1.8348,
                      -6.1539
                    ],
                    [
                      1.8348,
                      -5.9539
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      2.3348,
                      -6.1539
                    ],
                    [
                      2.3348,
                      -6.7539
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      1.6348,
                      -6.7539
                    ],
                    [
                      3.0348,
                      -6.7539
                    ],
                    [
                      3.0348,
                      -5.9539
                    ],
                    [
                      1.6348,
                      -5.9539
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Bathroom_Shower",
      apartmentType: 2,
      category: "Bathroom",
      furnitureName: "Shower",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 2,
          category: "Bathroom",
          furnitureName: "Shower",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    22.4352,
                    -6
                  ],
                  [
                    21.5352,
                    -6
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  21.5352,
                  -7.275
                ],
                width: 0.9,
                height: 1.275,
                rotation: 0,
                points: [
                  [
                    21.5352,
                    -7.275
                  ],
                  [
                    22.4352,
                    -7.275
                  ],
                  [
                    22.4352,
                    -6
                  ],
                  [
                    21.5352,
                    -6
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  22.4352,
                  -6.9
                ],
                width: 0.9,
                height: 0.9,
                rotation: 180,
                points: [
                  [
                    22.4352,
                    -6.9
                  ],
                  [
                    21.5352,
                    -6.9
                  ],
                  [
                    21.5352,
                    -6
                  ],
                  [
                    22.4352,
                    -6
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      22.4065,
                      -6.9
                    ],
                    [
                      21.5639,
                      -6.9
                    ],
                    [
                      21.5583,
                      -6.8994
                    ],
                    [
                      21.5529,
                      -6.8978
                    ],
                    [
                      21.548,
                      -6.8952
                    ],
                    [
                      21.5436,
                      -6.8916
                    ],
                    [
                      21.5401,
                      -6.8872
                    ],
                    [
                      21.5374,
                      -6.8823
                    ],
                    [
                      21.5358,
                      -6.8769
                    ],
                    [
                      21.5352,
                      -6.8713
                    ],
                    [
                      21.5352,
                      -6.0287
                    ],
                    [
                      21.5358,
                      -6.0231
                    ],
                    [
                      21.5374,
                      -6.0177
                    ],
                    [
                      21.5401,
                      -6.0128
                    ],
                    [
                      21.5436,
                      -6.0084
                    ],
                    [
                      21.548,
                      -6.0048
                    ],
                    [
                      21.5529,
                      -6.0022
                    ],
                    [
                      21.5583,
                      -6.0006
                    ],
                    [
                      21.5639,
                      -6
                    ],
                    [
                      22.4065,
                      -6
                    ],
                    [
                      22.4121,
                      -6.0006
                    ],
                    [
                      22.4175,
                      -6.0022
                    ],
                    [
                      22.4225,
                      -6.0048
                    ],
                    [
                      22.4268,
                      -6.0084
                    ],
                    [
                      22.4304,
                      -6.0128
                    ],
                    [
                      22.433,
                      -6.0177
                    ],
                    [
                      22.4347,
                      -6.0231
                    ],
                    [
                      22.4352,
                      -6.0287
                    ],
                    [
                      22.4352,
                      -6.8713
                    ],
                    [
                      22.4347,
                      -6.8769
                    ],
                    [
                      22.433,
                      -6.8823
                    ],
                    [
                      22.4304,
                      -6.8872
                    ],
                    [
                      22.4268,
                      -6.8916
                    ],
                    [
                      22.4225,
                      -6.8952
                    ],
                    [
                      22.4175,
                      -6.8978
                    ],
                    [
                      22.4121,
                      -6.8994
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.2496,
                      -6.157
                    ],
                    [
                      22.2502,
                      -6.1628
                    ],
                    [
                      22.2518,
                      -6.1681
                    ],
                    [
                      22.2544,
                      -6.173
                    ],
                    [
                      22.2578,
                      -6.1772
                    ],
                    [
                      22.262,
                      -6.1807
                    ],
                    [
                      22.2667,
                      -6.1833
                    ],
                    [
                      22.272,
                      -6.185
                    ],
                    [
                      22.2776,
                      -6.1856
                    ],
                    [
                      22.2833,
                      -6.185
                    ],
                    [
                      22.2886,
                      -6.1833
                    ],
                    [
                      22.2933,
                      -6.1807
                    ],
                    [
                      22.2975,
                      -6.1772
                    ],
                    [
                      22.3009,
                      -6.173
                    ],
                    [
                      22.3035,
                      -6.1681
                    ],
                    [
                      22.3051,
                      -6.1628
                    ],
                    [
                      22.3057,
                      -6.157
                    ],
                    [
                      22.3051,
                      -6.1512
                    ],
                    [
                      22.3035,
                      -6.1459
                    ],
                    [
                      22.3009,
                      -6.141
                    ],
                    [
                      22.2975,
                      -6.1368
                    ],
                    [
                      22.2933,
                      -6.1333
                    ],
                    [
                      22.2886,
                      -6.1306
                    ],
                    [
                      22.2833,
                      -6.129
                    ],
                    [
                      22.2776,
                      -6.1284
                    ],
                    [
                      22.272,
                      -6.129
                    ],
                    [
                      22.2667,
                      -6.1306
                    ],
                    [
                      22.262,
                      -6.1333
                    ],
                    [
                      22.2578,
                      -6.1368
                    ],
                    [
                      22.2544,
                      -6.141
                    ],
                    [
                      22.2518,
                      -6.1459
                    ],
                    [
                      22.2502,
                      -6.1512
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      21.5971,
                      -6.7588
                    ],
                    [
                      21.5987,
                      -6.7748
                    ],
                    [
                      21.6033,
                      -6.7897
                    ],
                    [
                      21.6105,
                      -6.8032
                    ],
                    [
                      21.62,
                      -6.8149
                    ],
                    [
                      21.6316,
                      -6.8246
                    ],
                    [
                      21.6449,
                      -6.8319
                    ],
                    [
                      21.6595,
                      -6.8365
                    ],
                    [
                      21.6753,
                      -6.8381
                    ],
                    [
                      22.2951,
                      -6.8381
                    ],
                    [
                      22.3109,
                      -6.8365
                    ],
                    [
                      22.3256,
                      -6.8319
                    ],
                    [
                      22.3389,
                      -6.8246
                    ],
                    [
                      22.3505,
                      -6.8149
                    ],
                    [
                      22.36,
                      -6.8032
                    ],
                    [
                      22.3672,
                      -6.7897
                    ],
                    [
                      22.3718,
                      -6.7748
                    ],
                    [
                      22.3734,
                      -6.7588
                    ],
                    [
                      22.3734,
                      -6.1401
                    ],
                    [
                      22.3718,
                      -6.1243
                    ],
                    [
                      22.3672,
                      -6.1096
                    ],
                    [
                      22.36,
                      -6.0963
                    ],
                    [
                      22.3505,
                      -6.0848
                    ],
                    [
                      22.3389,
                      -6.0752
                    ],
                    [
                      22.3256,
                      -6.068
                    ],
                    [
                      22.3109,
                      -6.0635
                    ],
                    [
                      22.2951,
                      -6.0619
                    ],
                    [
                      21.6753,
                      -6.0619
                    ],
                    [
                      21.6595,
                      -6.0635
                    ],
                    [
                      21.6449,
                      -6.068
                    ],
                    [
                      21.6316,
                      -6.0752
                    ],
                    [
                      21.62,
                      -6.0848
                    ],
                    [
                      21.6105,
                      -6.0963
                    ],
                    [
                      21.6033,
                      -6.1096
                    ],
                    [
                      21.5987,
                      -6.1243
                    ],
                    [
                      21.5971,
                      -6.1401
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Bathroom_Sinc",
      apartmentType: 2,
      category: "Bathroom",
      furnitureName: "Sinc",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 2,
          category: "Bathroom",
          furnitureName: "Sinc",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.9151
                ],
                width: 0.9,
                height: 1.15,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.9151
                  ],
                  [
                    42.89,
                    -70.9151
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Bathroom_Sinc112",
      apartmentType: 2,
      category: "Bathroom",
      furnitureName: "Sinc112",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 2,
          category: "Bathroom",
          furnitureName: "Sinc112",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.8851
                ],
                width: 0.9,
                height: 1.12,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.8851
                  ],
                  [
                    42.89,
                    -70.8851
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Bathroom_Toilet",
      apartmentType: 2,
      category: "Bathroom",
      furnitureName: "Toilet",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 2,
          category: "Bathroom",
          furnitureName: "Toilet",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -68.9666
                ],
                width: 0.9,
                height: 1.2015,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -68.9666
                  ],
                  [
                    42.89,
                    -68.9666
                  ],
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.24,
                  -68.3651
                ],
                width: 0.4,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    42.24,
                    -68.3651
                  ],
                  [
                    42.64,
                    -68.3651
                  ],
                  [
                    42.64,
                    -67.7651
                  ],
                  [
                    42.24,
                    -67.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.2394,
                      -68.1647
                    ],
                    [
                      42.2504,
                      -67.9869
                    ],
                    [
                      42.2832,
                      -67.8541
                    ],
                    [
                      42.5968,
                      -67.8541
                    ],
                    [
                      42.6292,
                      -67.9869
                    ],
                    [
                      42.64,
                      -68.1647
                    ],
                    [
                      42.6362,
                      -68.2038
                    ],
                    [
                      42.6248,
                      -68.2414
                    ],
                    [
                      42.6063,
                      -68.276
                    ],
                    [
                      42.5813,
                      -68.3064
                    ],
                    [
                      42.551,
                      -68.3313
                    ],
                    [
                      42.5164,
                      -68.3498
                    ],
                    [
                      42.4788,
                      -68.3612
                    ],
                    [
                      42.4397,
                      -68.3651
                    ],
                    [
                      42.4006,
                      -68.3612
                    ],
                    [
                      42.3631,
                      -68.3498
                    ],
                    [
                      42.3284,
                      -68.3313
                    ],
                    [
                      42.2981,
                      -68.3064
                    ],
                    [
                      42.2732,
                      -68.276
                    ],
                    [
                      42.2547,
                      -68.2414
                    ],
                    [
                      42.2433,
                      -68.2038
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.63,
                      -67.9929
                    ],
                    [
                      42.63,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.994
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Bedroom_Bed",
      apartmentType: 2,
      category: "Bedroom",
      furnitureName: "Bed",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 2,
          category: "Bedroom",
          furnitureName: "Bed",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -70.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  5.6438,
                  -67.863
                ],
                width: 3,
                height: 3.7,
                rotation: -90,
                points: [
                  [
                    5.6438,
                    -67.863
                  ],
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -67.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  4.7938,
                  -68.763
                ],
                width: 2,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    4.7938,
                    -68.763
                  ],
                  [
                    2.7938,
                    -68.763
                  ],
                  [
                    2.7938,
                    -70.863
                  ],
                  [
                    4.7938,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      3.8938,
                      -70.3229
                    ],
                    [
                      4.6738,
                      -70.3229
                    ],
                    [
                      4.6738,
                      -70.743
                    ],
                    [
                      3.8938,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.6938,
                      -70.3229
                    ],
                    [
                      2.9138,
                      -70.3229
                    ],
                    [
                      2.9138,
                      -70.743
                    ],
                    [
                      3.6938,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      2.7369,
                      -70.4442
                    ],
                    [
                      2.3182,
                      -70.4442
                    ],
                    [
                      2.3182,
                      -70.863
                    ],
                    [
                      2.7369,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.2695,
                      -70.4442
                    ],
                    [
                      4.8507,
                      -70.4442
                    ],
                    [
                      4.8507,
                      -70.863
                    ],
                    [
                      5.2695,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.7938,
                      -68.763
                    ],
                    [
                      2.7938,
                      -68.763
                    ],
                    [
                      2.7938,
                      -70.863
                    ],
                    [
                      4.7938,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.7337,
                      -68.8231
                    ],
                    [
                      2.854,
                      -68.8231
                    ],
                    [
                      2.854,
                      -70.2729
                    ],
                    [
                      4.7337,
                      -70.2729
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -67.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  8.9438,
                  -67.863
                ],
                width: 2.9,
                height: 3,
                rotation: 180,
                points: [
                  [
                    8.9438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -70.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  8.8438,
                  -68.763
                ],
                width: 2,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    8.8438,
                    -68.763
                  ],
                  [
                    6.8438,
                    -68.763
                  ],
                  [
                    6.8438,
                    -70.863
                  ],
                  [
                    8.8438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      8.7837,
                      -68.8231
                    ],
                    [
                      6.904,
                      -68.8231
                    ],
                    [
                      6.904,
                      -70.2729
                    ],
                    [
                      8.7837,
                      -70.2729
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      8.8438,
                      -68.763
                    ],
                    [
                      6.8438,
                      -68.763
                    ],
                    [
                      6.8438,
                      -70.863
                    ],
                    [
                      8.8438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.7869,
                      -70.4442
                    ],
                    [
                      6.3682,
                      -70.4442
                    ],
                    [
                      6.3682,
                      -70.863
                    ],
                    [
                      6.7869,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.7438,
                      -70.3229
                    ],
                    [
                      6.9638,
                      -70.3229
                    ],
                    [
                      6.9638,
                      -70.743
                    ],
                    [
                      7.7438,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.9438,
                      -70.3229
                    ],
                    [
                      8.7238,
                      -70.3229
                    ],
                    [
                      8.7238,
                      -70.743
                    ],
                    [
                      7.9438,
                      -70.743
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Bedroom_Bed160",
      apartmentType: 2,
      category: "Bedroom",
      furnitureName: "Bed160",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 2,
          category: "Bedroom",
          furnitureName: "Bed160",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -70.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  5.6438,
                  -67.863
                ],
                width: 3,
                height: 3.7,
                rotation: -90,
                points: [
                  [
                    5.6438,
                    -67.863
                  ],
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -67.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  5.0438,
                  -68.763
                ],
                width: 1.6,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    5.0438,
                    -68.763
                  ],
                  [
                    3.4438,
                    -68.763
                  ],
                  [
                    3.4438,
                    -70.863
                  ],
                  [
                    5.0438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      4.3238,
                      -70.3229
                    ],
                    [
                      4.9478,
                      -70.3229
                    ],
                    [
                      4.9478,
                      -70.743
                    ],
                    [
                      4.3238,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.1638,
                      -70.3229
                    ],
                    [
                      3.5398,
                      -70.3229
                    ],
                    [
                      3.5398,
                      -70.743
                    ],
                    [
                      4.1638,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.403635,
                      -70.4442
                    ],
                    [
                      3.108082,
                      -70.4442
                    ],
                    [
                      3.108082,
                      -70.863
                    ],
                    [
                      3.403635,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.379588,
                      -70.4442
                    ],
                    [
                      5.083965,
                      -70.4442
                    ],
                    [
                      5.083965,
                      -70.863
                    ],
                    [
                      5.379588,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.0438,
                      -68.763
                    ],
                    [
                      3.4438,
                      -68.763
                    ],
                    [
                      3.4438,
                      -70.863
                    ],
                    [
                      5.0438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.99572,
                      -68.8231
                    ],
                    [
                      3.49196,
                      -68.8231
                    ],
                    [
                      3.49196,
                      -70.2729
                    ],
                    [
                      4.99572,
                      -70.2729
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -67.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  8.3438,
                  -67.863
                ],
                width: 2.3,
                height: 3,
                rotation: 180,
                points: [
                  [
                    8.3438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -70.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  8.2438,
                  -68.763
                ],
                width: 1.6,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    8.2438,
                    -68.763
                  ],
                  [
                    6.6438,
                    -68.763
                  ],
                  [
                    6.6438,
                    -70.863
                  ],
                  [
                    8.2438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      8.19572,
                      -68.8231
                    ],
                    [
                      6.69196,
                      -68.8231
                    ],
                    [
                      6.69196,
                      -70.2729
                    ],
                    [
                      8.19572,
                      -70.2729
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      8.2438,
                      -68.763
                    ],
                    [
                      6.6438,
                      -68.763
                    ],
                    [
                      6.6438,
                      -70.863
                    ],
                    [
                      8.2438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.601125,
                      -70.4442
                    ],
                    [
                      6.2871,
                      -70.4442
                    ],
                    [
                      6.2871,
                      -70.863
                    ],
                    [
                      6.601125,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.3638,
                      -70.3229
                    ],
                    [
                      6.7398,
                      -70.3229
                    ],
                    [
                      6.7398,
                      -70.743
                    ],
                    [
                      7.3638,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.5238,
                      -70.3229
                    ],
                    [
                      8.1478,
                      -70.3229
                    ],
                    [
                      8.1478,
                      -70.743
                    ],
                    [
                      7.5238,
                      -70.743
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Bedroom_Wardrobe",
      apartmentType: 2,
      category: "Bedroom",
      furnitureName: "Wardrobe",
      pieces: [
        {
          id: "bed_storagethree",
          name: "Bed_StorageThree",
          apartmentType: 2,
          category: "Bedroom",
          furnitureName: "Wardrobe",
          importance: 2,
          score: 3,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    4.9776,
                    -74.2908
                  ],
                  [
                    2.1776,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  2.1776,
                  -75.4908
                ],
                width: 2.8,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    2.1776,
                    -75.4908
                  ],
                  [
                    4.9776,
                    -75.4908
                  ],
                  [
                    4.9776,
                    -74.2908
                  ],
                  [
                    2.1776,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  2.2276,
                  -74.8908
                ],
                width: 2.7,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    2.2276,
                    -74.8908
                  ],
                  [
                    4.9276,
                    -74.8908
                  ],
                  [
                    4.9276,
                    -74.2908
                  ],
                  [
                    2.2276,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      2.2276,
                      -74.8908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      2.2276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.1276,
                      -74.8908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      2.2276,
                      -74.2908
                    ],
                    [
                      2.2276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      3.1276,
                      -74.8908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.0276,
                      -74.8908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      4.0276,
                      -74.8908
                    ],
                    [
                      4.9276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      4.9276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.9276,
                      -74.8908
                    ],
                    [
                      4.9276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.8908
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    7.923,
                    -74.2908
                  ],
                  [
                    6.023,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  6.023,
                  -75.4908
                ],
                width: 1.9,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    6.023,
                    -75.4908
                  ],
                  [
                    7.923,
                    -75.4908
                  ],
                  [
                    7.923,
                    -74.2908
                  ],
                  [
                    6.023,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  6.073,
                  -74.8908
                ],
                width: 1.8,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    6.073,
                    -74.8908
                  ],
                  [
                    7.873,
                    -74.8908
                  ],
                  [
                    7.873,
                    -74.2908
                  ],
                  [
                    6.073,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      6.073,
                      -74.8908
                    ],
                    [
                      6.973,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.073,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.973,
                      -74.8908
                    ],
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      6.073,
                      -74.2908
                    ],
                    [
                      6.073,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.973,
                      -74.8908
                    ],
                    [
                      7.873,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      7.873,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.873,
                      -74.8908
                    ],
                    [
                      7.873,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.8908
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    10.1776,
                    -74.2908
                  ],
                  [
                    9.1776,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  9.1776,
                  -75.4908
                ],
                width: 1,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    9.1776,
                    -75.4908
                  ],
                  [
                    10.1776,
                    -75.4908
                  ],
                  [
                    10.1776,
                    -74.2908
                  ],
                  [
                    9.1776,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  9.2276,
                  -74.8908
                ],
                width: 0.9,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    9.2276,
                    -74.8908
                  ],
                  [
                    10.1276,
                    -74.8908
                  ],
                  [
                    10.1276,
                    -74.2908
                  ],
                  [
                    9.2276,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      10.1276,
                      -74.8908
                    ],
                    [
                      10.1276,
                      -74.2908
                    ],
                    [
                      9.2276,
                      -74.2908
                    ],
                    [
                      9.2276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      9.2276,
                      -74.2908
                    ],
                    [
                      10.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      9.2276,
                      -74.8908
                    ],
                    [
                      10.1276,
                      -74.2908
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Kitchen_Kitchen",
      apartmentType: 2,
      category: "Kitchen",
      furnitureName: "Kitchen",
      pieces: [
        {
          id: "kitchen",
          name: "Kitchen",
          apartmentType: 2,
          category: "Kitchen",
          furnitureName: "Kitchen",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    22.8058,
                    -22.9416
                  ],
                  [
                    22.8058,
                    -20.5416
                  ],
                  [
                    21.0058,
                    -20.5416
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  22.8058,
                  -22.9416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    22.8058,
                    -22.9416
                  ],
                  [
                    22.8058,
                    -20.5416
                  ],
                  [
                    21.0058,
                    -20.5416
                  ],
                  [
                    21.0058,
                    -22.9416
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  22.8058,
                  -22.9416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    22.8058,
                    -22.9416
                  ],
                  [
                    22.8058,
                    -20.5416
                  ],
                  [
                    21.0058,
                    -20.5416
                  ],
                  [
                    21.0058,
                    -22.9416
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      22.4558,
                      -21.5916
                    ],
                    [
                      22.4482,
                      -21.6298
                    ],
                    [
                      22.4265,
                      -21.6623
                    ],
                    [
                      22.3941,
                      -21.684
                    ],
                    [
                      22.3558,
                      -21.6916
                    ],
                    [
                      22.3175,
                      -21.684
                    ],
                    [
                      22.2851,
                      -21.6623
                    ],
                    [
                      22.2634,
                      -21.6298
                    ],
                    [
                      22.2558,
                      -21.5916
                    ],
                    [
                      22.2634,
                      -21.5533
                    ],
                    [
                      22.2851,
                      -21.5209
                    ],
                    [
                      22.3175,
                      -21.4992
                    ],
                    [
                      22.3558,
                      -21.4916
                    ],
                    [
                      22.3941,
                      -21.4992
                    ],
                    [
                      22.4265,
                      -21.5209
                    ],
                    [
                      22.4482,
                      -21.5533
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.5558,
                      -21.5916
                    ],
                    [
                      22.5634,
                      -21.6298
                    ],
                    [
                      22.5851,
                      -21.6623
                    ],
                    [
                      22.6175,
                      -21.684
                    ],
                    [
                      22.6558,
                      -21.6916
                    ],
                    [
                      22.6941,
                      -21.684
                    ],
                    [
                      22.7265,
                      -21.6623
                    ],
                    [
                      22.7482,
                      -21.6298
                    ],
                    [
                      22.7558,
                      -21.5916
                    ],
                    [
                      22.7482,
                      -21.5533
                    ],
                    [
                      22.7265,
                      -21.5209
                    ],
                    [
                      22.6941,
                      -21.4992
                    ],
                    [
                      22.6558,
                      -21.4916
                    ],
                    [
                      22.6175,
                      -21.4992
                    ],
                    [
                      22.5851,
                      -21.5209
                    ],
                    [
                      22.5634,
                      -21.5533
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.4558,
                      -21.2916
                    ],
                    [
                      22.4482,
                      -21.2533
                    ],
                    [
                      22.4265,
                      -21.2209
                    ],
                    [
                      22.3941,
                      -21.1992
                    ],
                    [
                      22.3558,
                      -21.1916
                    ],
                    [
                      22.3175,
                      -21.1992
                    ],
                    [
                      22.2851,
                      -21.2209
                    ],
                    [
                      22.2634,
                      -21.2533
                    ],
                    [
                      22.2558,
                      -21.2916
                    ],
                    [
                      22.2634,
                      -21.3298
                    ],
                    [
                      22.2851,
                      -21.3623
                    ],
                    [
                      22.3175,
                      -21.384
                    ],
                    [
                      22.3558,
                      -21.3916
                    ],
                    [
                      22.3941,
                      -21.384
                    ],
                    [
                      22.4265,
                      -21.3623
                    ],
                    [
                      22.4482,
                      -21.3298
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.5558,
                      -21.2916
                    ],
                    [
                      22.5634,
                      -21.2533
                    ],
                    [
                      22.5851,
                      -21.2209
                    ],
                    [
                      22.6175,
                      -21.1992
                    ],
                    [
                      22.6558,
                      -21.1916
                    ],
                    [
                      22.6941,
                      -21.1992
                    ],
                    [
                      22.7265,
                      -21.2209
                    ],
                    [
                      22.7482,
                      -21.2533
                    ],
                    [
                      22.7558,
                      -21.2916
                    ],
                    [
                      22.7482,
                      -21.3298
                    ],
                    [
                      22.7265,
                      -21.3623
                    ],
                    [
                      22.6941,
                      -21.384
                    ],
                    [
                      22.6558,
                      -21.3916
                    ],
                    [
                      22.6175,
                      -21.384
                    ],
                    [
                      22.5851,
                      -21.3623
                    ],
                    [
                      22.5634,
                      -21.3298
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.7233,
                      -22.0218
                    ],
                    [
                      22.7233,
                      -21.8319
                    ],
                    [
                      22.7209,
                      -21.8202
                    ],
                    [
                      22.7145,
                      -21.8106
                    ],
                    [
                      22.7049,
                      -21.8042
                    ],
                    [
                      22.6932,
                      -21.8018
                    ],
                    [
                      22.3822,
                      -21.8018
                    ],
                    [
                      22.3327,
                      -21.8018
                    ],
                    [
                      22.321,
                      -21.8042
                    ],
                    [
                      22.3114,
                      -21.8106
                    ],
                    [
                      22.305,
                      -21.8202
                    ],
                    [
                      22.3026,
                      -21.8319
                    ],
                    [
                      22.3026,
                      -22.2513
                    ],
                    [
                      22.305,
                      -22.263
                    ],
                    [
                      22.3114,
                      -22.2725
                    ],
                    [
                      22.321,
                      -22.279
                    ],
                    [
                      22.3327,
                      -22.2814
                    ],
                    [
                      22.3822,
                      -22.2814
                    ],
                    [
                      22.6932,
                      -22.2814
                    ],
                    [
                      22.7049,
                      -22.279
                    ],
                    [
                      22.7145,
                      -22.2725
                    ],
                    [
                      22.7209,
                      -22.263
                    ],
                    [
                      22.7233,
                      -22.2513
                    ],
                    [
                      22.7233,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8058,
                      -21.1416
                    ],
                    [
                      22.2058,
                      -21.1416
                    ],
                    [
                      22.2058,
                      -20.5416
                    ],
                    [
                      22.8058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8058,
                      -22.9416
                    ],
                    [
                      22.2058,
                      -22.9416
                    ],
                    [
                      22.2058,
                      -22.3416
                    ],
                    [
                      22.8058,
                      -22.3416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.2058,
                      -22.3416
                    ],
                    [
                      22.2058,
                      -21.7416
                    ],
                    [
                      22.8058,
                      -21.7416
                    ],
                    [
                      22.8058,
                      -22.3416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.5653,
                      -22.0218
                    ],
                    [
                      22.8058,
                      -22.0218
                    ],
                    [
                      22.8058,
                      -22.0613
                    ],
                    [
                      22.5653,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8058,
                      -21.7416
                    ],
                    [
                      22.2058,
                      -21.7416
                    ],
                    [
                      22.2058,
                      -21.1416
                    ],
                    [
                      22.8058,
                      -21.1416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.2058,
                      -21.1416
                    ],
                    [
                      21.6058,
                      -21.1416
                    ],
                    [
                      21.6058,
                      -20.5416
                    ],
                    [
                      22.2058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      21.6058,
                      -21.1416
                    ],
                    [
                      21.0058,
                      -21.1416
                    ],
                    [
                      21.0058,
                      -20.5416
                    ],
                    [
                      21.6058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.3924,
                      -20.8916
                    ],
                    [
                      21.2192,
                      -20.7916
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.2192,
                      -20.8916
                    ],
                    [
                      21.3924,
                      -20.7916
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.3058,
                      -20.9416
                    ],
                    [
                      21.3058,
                      -20.7416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.6058,
                      -21.0666
                    ],
                    [
                      21.0058,
                      -21.0666
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.2058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -22.9416
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.2058,
                  -22.9416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    25.2058,
                    -22.9416
                  ],
                  [
                    25.2058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -22.9416
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  25.2058,
                  -22.9416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    25.2058,
                    -22.9416
                  ],
                  [
                    25.2058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -22.9416
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      23.7558,
                      -21.5916
                    ],
                    [
                      23.7634,
                      -21.6298
                    ],
                    [
                      23.7851,
                      -21.6623
                    ],
                    [
                      23.8175,
                      -21.684
                    ],
                    [
                      23.8558,
                      -21.6916
                    ],
                    [
                      23.8941,
                      -21.684
                    ],
                    [
                      23.9265,
                      -21.6623
                    ],
                    [
                      23.9482,
                      -21.6298
                    ],
                    [
                      23.9558,
                      -21.5916
                    ],
                    [
                      23.9482,
                      -21.5533
                    ],
                    [
                      23.9265,
                      -21.5209
                    ],
                    [
                      23.8941,
                      -21.4992
                    ],
                    [
                      23.8558,
                      -21.4916
                    ],
                    [
                      23.8175,
                      -21.4992
                    ],
                    [
                      23.7851,
                      -21.5209
                    ],
                    [
                      23.7634,
                      -21.5533
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6558,
                      -21.5916
                    ],
                    [
                      23.6482,
                      -21.6298
                    ],
                    [
                      23.6265,
                      -21.6623
                    ],
                    [
                      23.5941,
                      -21.684
                    ],
                    [
                      23.5558,
                      -21.6916
                    ],
                    [
                      23.5175,
                      -21.684
                    ],
                    [
                      23.4851,
                      -21.6623
                    ],
                    [
                      23.4634,
                      -21.6298
                    ],
                    [
                      23.4558,
                      -21.5916
                    ],
                    [
                      23.4634,
                      -21.5533
                    ],
                    [
                      23.4851,
                      -21.5209
                    ],
                    [
                      23.5175,
                      -21.4992
                    ],
                    [
                      23.5558,
                      -21.4916
                    ],
                    [
                      23.5941,
                      -21.4992
                    ],
                    [
                      23.6265,
                      -21.5209
                    ],
                    [
                      23.6482,
                      -21.5533
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.7558,
                      -21.2916
                    ],
                    [
                      23.7634,
                      -21.2533
                    ],
                    [
                      23.7851,
                      -21.2209
                    ],
                    [
                      23.8175,
                      -21.1992
                    ],
                    [
                      23.8558,
                      -21.1916
                    ],
                    [
                      23.8941,
                      -21.1992
                    ],
                    [
                      23.9265,
                      -21.2209
                    ],
                    [
                      23.9482,
                      -21.2533
                    ],
                    [
                      23.9558,
                      -21.2916
                    ],
                    [
                      23.9482,
                      -21.3298
                    ],
                    [
                      23.9265,
                      -21.3623
                    ],
                    [
                      23.8941,
                      -21.384
                    ],
                    [
                      23.8558,
                      -21.3916
                    ],
                    [
                      23.8175,
                      -21.384
                    ],
                    [
                      23.7851,
                      -21.3623
                    ],
                    [
                      23.7634,
                      -21.3298
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6558,
                      -21.2916
                    ],
                    [
                      23.6482,
                      -21.2533
                    ],
                    [
                      23.6265,
                      -21.2209
                    ],
                    [
                      23.5941,
                      -21.1992
                    ],
                    [
                      23.5558,
                      -21.1916
                    ],
                    [
                      23.5175,
                      -21.1992
                    ],
                    [
                      23.4851,
                      -21.2209
                    ],
                    [
                      23.4634,
                      -21.2533
                    ],
                    [
                      23.4558,
                      -21.2916
                    ],
                    [
                      23.4634,
                      -21.3298
                    ],
                    [
                      23.4851,
                      -21.3623
                    ],
                    [
                      23.5175,
                      -21.384
                    ],
                    [
                      23.5558,
                      -21.3916
                    ],
                    [
                      23.5941,
                      -21.384
                    ],
                    [
                      23.6265,
                      -21.3623
                    ],
                    [
                      23.6482,
                      -21.3298
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.4883,
                      -22.0218
                    ],
                    [
                      23.4883,
                      -21.8319
                    ],
                    [
                      23.4907,
                      -21.8202
                    ],
                    [
                      23.4971,
                      -21.8106
                    ],
                    [
                      23.5067,
                      -21.8042
                    ],
                    [
                      23.5184,
                      -21.8018
                    ],
                    [
                      23.8294,
                      -21.8018
                    ],
                    [
                      23.8789,
                      -21.8018
                    ],
                    [
                      23.8906,
                      -21.8042
                    ],
                    [
                      23.9002,
                      -21.8106
                    ],
                    [
                      23.9067,
                      -21.8202
                    ],
                    [
                      23.909,
                      -21.8319
                    ],
                    [
                      23.909,
                      -22.2513
                    ],
                    [
                      23.9067,
                      -22.263
                    ],
                    [
                      23.9002,
                      -22.2725
                    ],
                    [
                      23.8906,
                      -22.279
                    ],
                    [
                      23.8789,
                      -22.2814
                    ],
                    [
                      23.8294,
                      -22.2814
                    ],
                    [
                      23.5184,
                      -22.2814
                    ],
                    [
                      23.5067,
                      -22.279
                    ],
                    [
                      23.4971,
                      -22.2725
                    ],
                    [
                      23.4907,
                      -22.263
                    ],
                    [
                      23.4883,
                      -22.2513
                    ],
                    [
                      23.4883,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.4058,
                      -21.1416
                    ],
                    [
                      24.0058,
                      -21.1416
                    ],
                    [
                      24.0058,
                      -20.5416
                    ],
                    [
                      23.4058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.4058,
                      -22.9416
                    ],
                    [
                      24.0058,
                      -22.9416
                    ],
                    [
                      24.0058,
                      -22.3416
                    ],
                    [
                      23.4058,
                      -22.3416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.0058,
                      -22.3416
                    ],
                    [
                      24.0058,
                      -21.7416
                    ],
                    [
                      23.4058,
                      -21.7416
                    ],
                    [
                      23.4058,
                      -22.3416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6463,
                      -22.0218
                    ],
                    [
                      23.4058,
                      -22.0218
                    ],
                    [
                      23.4058,
                      -22.0613
                    ],
                    [
                      23.6463,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.4058,
                      -21.7416
                    ],
                    [
                      24.0058,
                      -21.7416
                    ],
                    [
                      24.0058,
                      -21.1416
                    ],
                    [
                      23.4058,
                      -21.1416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.0058,
                      -21.1416
                    ],
                    [
                      24.6058,
                      -21.1416
                    ],
                    [
                      24.6058,
                      -20.5416
                    ],
                    [
                      24.0058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.6058,
                      -21.1416
                    ],
                    [
                      25.2058,
                      -21.1416
                    ],
                    [
                      25.2058,
                      -20.5416
                    ],
                    [
                      24.6058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.8192,
                      -20.8916
                    ],
                    [
                      24.9924,
                      -20.7916
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9924,
                      -20.8916
                    ],
                    [
                      24.8192,
                      -20.7916
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9058,
                      -20.9416
                    ],
                    [
                      24.9058,
                      -20.7416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6058,
                      -21.0666
                    ],
                    [
                      25.2058,
                      -21.0666
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    26.4808,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -24.1416
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.8808,
                  -24.1416
                ],
                width: 1.35,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    25.8808,
                    -24.1416
                  ],
                  [
                    27.2308,
                    -24.1416
                  ],
                  [
                    27.2308,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -20.5416
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  25.8808,
                  -24.1416
                ],
                width: 0.6,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    25.8808,
                    -24.1416
                  ],
                  [
                    26.4808,
                    -24.1416
                  ],
                  [
                    26.4808,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -20.5416
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      26.4808,
                      -21.1416
                    ],
                    [
                      26.4808,
                      -20.5416
                    ],
                    [
                      25.8808,
                      -20.5416
                    ],
                    [
                      25.8808,
                      -21.1416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.2308,
                      -20.9282
                    ],
                    [
                      26.1308,
                      -20.755
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.2308,
                      -20.755
                    ],
                    [
                      26.1308,
                      -20.9282
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.2808,
                      -20.8416
                    ],
                    [
                      26.0808,
                      -20.8416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.4058,
                      -21.1416
                    ],
                    [
                      26.4058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -22.9416
                    ],
                    [
                      26.4808,
                      -22.9416
                    ],
                    [
                      26.4808,
                      -22.3416
                    ],
                    [
                      25.8808,
                      -22.3416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.4808,
                      -23.5416
                    ],
                    [
                      26.4808,
                      -22.9416
                    ],
                    [
                      25.8808,
                      -22.9416
                    ],
                    [
                      25.8808,
                      -23.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -24.1416
                    ],
                    [
                      26.4808,
                      -24.1416
                    ],
                    [
                      26.4808,
                      -23.5416
                    ],
                    [
                      25.8808,
                      -23.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -22.3416
                    ],
                    [
                      26.4808,
                      -22.3416
                    ],
                    [
                      26.4808,
                      -21.7416
                    ],
                    [
                      25.8808,
                      -21.7416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -21.7416
                    ],
                    [
                      26.4808,
                      -21.7416
                    ],
                    [
                      26.4808,
                      -21.1416
                    ],
                    [
                      25.8808,
                      -21.1416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.1213,
                      -22.0218
                    ],
                    [
                      25.8808,
                      -22.0218
                    ],
                    [
                      25.8808,
                      -22.0613
                    ],
                    [
                      26.1213,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.9633,
                      -22.0218
                    ],
                    [
                      25.9633,
                      -21.8319
                    ],
                    [
                      25.9657,
                      -21.8202
                    ],
                    [
                      25.9721,
                      -21.8106
                    ],
                    [
                      25.9817,
                      -21.8042
                    ],
                    [
                      25.9934,
                      -21.8018
                    ],
                    [
                      26.3044,
                      -21.8018
                    ],
                    [
                      26.3539,
                      -21.8018
                    ],
                    [
                      26.3656,
                      -21.8042
                    ],
                    [
                      26.3752,
                      -21.8106
                    ],
                    [
                      26.3817,
                      -21.8202
                    ],
                    [
                      26.384,
                      -21.8319
                    ],
                    [
                      26.384,
                      -22.2513
                    ],
                    [
                      26.3817,
                      -22.263
                    ],
                    [
                      26.3752,
                      -22.2725
                    ],
                    [
                      26.3656,
                      -22.279
                    ],
                    [
                      26.3539,
                      -22.2814
                    ],
                    [
                      26.3044,
                      -22.2814
                    ],
                    [
                      25.9934,
                      -22.2814
                    ],
                    [
                      25.9817,
                      -22.279
                    ],
                    [
                      25.9721,
                      -22.2725
                    ],
                    [
                      25.9657,
                      -22.263
                    ],
                    [
                      25.9633,
                      -22.2513
                    ],
                    [
                      25.9633,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.2308,
                      -23.6916
                    ],
                    [
                      26.2384,
                      -23.6533
                    ],
                    [
                      26.2601,
                      -23.6209
                    ],
                    [
                      26.2925,
                      -23.5992
                    ],
                    [
                      26.3308,
                      -23.5916
                    ],
                    [
                      26.3691,
                      -23.5992
                    ],
                    [
                      26.4015,
                      -23.6209
                    ],
                    [
                      26.4232,
                      -23.6533
                    ],
                    [
                      26.4308,
                      -23.6916
                    ],
                    [
                      26.4232,
                      -23.7298
                    ],
                    [
                      26.4015,
                      -23.7623
                    ],
                    [
                      26.3691,
                      -23.784
                    ],
                    [
                      26.3308,
                      -23.7916
                    ],
                    [
                      26.2925,
                      -23.784
                    ],
                    [
                      26.2601,
                      -23.7623
                    ],
                    [
                      26.2384,
                      -23.7298
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.1308,
                      -23.6916
                    ],
                    [
                      26.1232,
                      -23.6533
                    ],
                    [
                      26.1015,
                      -23.6209
                    ],
                    [
                      26.0691,
                      -23.5992
                    ],
                    [
                      26.0308,
                      -23.5916
                    ],
                    [
                      25.9925,
                      -23.5992
                    ],
                    [
                      25.9601,
                      -23.6209
                    ],
                    [
                      25.9384,
                      -23.6533
                    ],
                    [
                      25.9308,
                      -23.6916
                    ],
                    [
                      25.9384,
                      -23.7298
                    ],
                    [
                      25.9601,
                      -23.7623
                    ],
                    [
                      25.9925,
                      -23.784
                    ],
                    [
                      26.0308,
                      -23.7916
                    ],
                    [
                      26.0691,
                      -23.784
                    ],
                    [
                      26.1015,
                      -23.7623
                    ],
                    [
                      26.1232,
                      -23.7298
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.1308,
                      -23.9916
                    ],
                    [
                      26.1232,
                      -24.0298
                    ],
                    [
                      26.1015,
                      -24.0623
                    ],
                    [
                      26.0691,
                      -24.084
                    ],
                    [
                      26.0308,
                      -24.0916
                    ],
                    [
                      25.9925,
                      -24.084
                    ],
                    [
                      25.9601,
                      -24.0623
                    ],
                    [
                      25.9384,
                      -24.0298
                    ],
                    [
                      25.9308,
                      -23.9916
                    ],
                    [
                      25.9384,
                      -23.9533
                    ],
                    [
                      25.9601,
                      -23.9209
                    ],
                    [
                      25.9925,
                      -23.8992
                    ],
                    [
                      26.0308,
                      -23.8916
                    ],
                    [
                      26.0691,
                      -23.8992
                    ],
                    [
                      26.1015,
                      -23.9209
                    ],
                    [
                      26.1232,
                      -23.9533
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.2308,
                      -23.9916
                    ],
                    [
                      26.2384,
                      -24.0298
                    ],
                    [
                      26.2601,
                      -24.0623
                    ],
                    [
                      26.2925,
                      -24.084
                    ],
                    [
                      26.3308,
                      -24.0916
                    ],
                    [
                      26.3691,
                      -24.084
                    ],
                    [
                      26.4015,
                      -24.0623
                    ],
                    [
                      26.4232,
                      -24.0298
                    ],
                    [
                      26.4308,
                      -23.9916
                    ],
                    [
                      26.4232,
                      -23.9533
                    ],
                    [
                      26.4015,
                      -23.9209
                    ],
                    [
                      26.3691,
                      -23.8992
                    ],
                    [
                      26.3308,
                      -23.8916
                    ],
                    [
                      26.2925,
                      -23.8992
                    ],
                    [
                      26.2601,
                      -23.9209
                    ],
                    [
                      26.2384,
                      -23.9533
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Kitchen_Kitchen230",
      apartmentType: 2,
      category: "Kitchen",
      furnitureName: "Kitchen230",
      pieces: [
        {
          id: "kitchen",
          name: "Kitchen",
          apartmentType: 2,
          category: "Kitchen",
          furnitureName: "Kitchen230",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    22.8058,
                    -22.9416
                  ],
                  [
                    22.8058,
                    -20.6416
                  ],
                  [
                    21.0058,
                    -20.6416
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  22.8058,
                  -22.9416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    22.8058,
                    -22.9416
                  ],
                  [
                    22.8058,
                    -20.6416
                  ],
                  [
                    21.0058,
                    -20.6416
                  ],
                  [
                    21.0058,
                    -22.9416
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  22.8058,
                  -22.9416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    22.8058,
                    -22.9416
                  ],
                  [
                    22.8058,
                    -20.6416
                  ],
                  [
                    21.0058,
                    -20.6416
                  ],
                  [
                    21.0058,
                    -22.9416
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      22.4558,
                      -21.64785
                    ],
                    [
                      22.4482,
                      -21.684458
                    ],
                    [
                      22.4265,
                      -21.715604
                    ],
                    [
                      22.3941,
                      -21.7364
                    ],
                    [
                      22.3558,
                      -21.743683
                    ],
                    [
                      22.3175,
                      -21.7364
                    ],
                    [
                      22.2851,
                      -21.715604
                    ],
                    [
                      22.2634,
                      -21.684458
                    ],
                    [
                      22.2558,
                      -21.64785
                    ],
                    [
                      22.2634,
                      -21.611146
                    ],
                    [
                      22.2851,
                      -21.580096
                    ],
                    [
                      22.3175,
                      -21.5593
                    ],
                    [
                      22.3558,
                      -21.552017
                    ],
                    [
                      22.3941,
                      -21.5593
                    ],
                    [
                      22.4265,
                      -21.580096
                    ],
                    [
                      22.4482,
                      -21.611146
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.5558,
                      -21.64785
                    ],
                    [
                      22.5634,
                      -21.684458
                    ],
                    [
                      22.5851,
                      -21.715604
                    ],
                    [
                      22.6175,
                      -21.7364
                    ],
                    [
                      22.6558,
                      -21.743683
                    ],
                    [
                      22.6941,
                      -21.7364
                    ],
                    [
                      22.7265,
                      -21.715604
                    ],
                    [
                      22.7482,
                      -21.684458
                    ],
                    [
                      22.7558,
                      -21.64785
                    ],
                    [
                      22.7482,
                      -21.611146
                    ],
                    [
                      22.7265,
                      -21.580096
                    ],
                    [
                      22.6941,
                      -21.5593
                    ],
                    [
                      22.6558,
                      -21.552017
                    ],
                    [
                      22.6175,
                      -21.5593
                    ],
                    [
                      22.5851,
                      -21.580096
                    ],
                    [
                      22.5634,
                      -21.611146
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.4558,
                      -21.36035
                    ],
                    [
                      22.4482,
                      -21.323646
                    ],
                    [
                      22.4265,
                      -21.292596
                    ],
                    [
                      22.3941,
                      -21.2718
                    ],
                    [
                      22.3558,
                      -21.264517
                    ],
                    [
                      22.3175,
                      -21.2718
                    ],
                    [
                      22.2851,
                      -21.292596
                    ],
                    [
                      22.2634,
                      -21.323646
                    ],
                    [
                      22.2558,
                      -21.36035
                    ],
                    [
                      22.2634,
                      -21.396958
                    ],
                    [
                      22.2851,
                      -21.428104
                    ],
                    [
                      22.3175,
                      -21.4489
                    ],
                    [
                      22.3558,
                      -21.456183
                    ],
                    [
                      22.3941,
                      -21.4489
                    ],
                    [
                      22.4265,
                      -21.428104
                    ],
                    [
                      22.4482,
                      -21.396958
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.5558,
                      -21.36035
                    ],
                    [
                      22.5634,
                      -21.323646
                    ],
                    [
                      22.5851,
                      -21.292596
                    ],
                    [
                      22.6175,
                      -21.2718
                    ],
                    [
                      22.6558,
                      -21.264517
                    ],
                    [
                      22.6941,
                      -21.2718
                    ],
                    [
                      22.7265,
                      -21.292596
                    ],
                    [
                      22.7482,
                      -21.323646
                    ],
                    [
                      22.7558,
                      -21.36035
                    ],
                    [
                      22.7482,
                      -21.396958
                    ],
                    [
                      22.7265,
                      -21.428104
                    ],
                    [
                      22.6941,
                      -21.4489
                    ],
                    [
                      22.6558,
                      -21.456183
                    ],
                    [
                      22.6175,
                      -21.4489
                    ],
                    [
                      22.5851,
                      -21.428104
                    ],
                    [
                      22.5634,
                      -21.396958
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.7233,
                      -22.060125
                    ],
                    [
                      22.7233,
                      -21.878138
                    ],
                    [
                      22.7209,
                      -21.866925
                    ],
                    [
                      22.7145,
                      -21.857725
                    ],
                    [
                      22.7049,
                      -21.851592
                    ],
                    [
                      22.6932,
                      -21.849292
                    ],
                    [
                      22.3822,
                      -21.849292
                    ],
                    [
                      22.3327,
                      -21.849292
                    ],
                    [
                      22.321,
                      -21.851592
                    ],
                    [
                      22.3114,
                      -21.857725
                    ],
                    [
                      22.305,
                      -21.866925
                    ],
                    [
                      22.3026,
                      -21.878138
                    ],
                    [
                      22.3026,
                      -22.280062
                    ],
                    [
                      22.305,
                      -22.291275
                    ],
                    [
                      22.3114,
                      -22.300379
                    ],
                    [
                      22.321,
                      -22.306608
                    ],
                    [
                      22.3327,
                      -22.308908
                    ],
                    [
                      22.3822,
                      -22.308908
                    ],
                    [
                      22.6932,
                      -22.308908
                    ],
                    [
                      22.7049,
                      -22.306608
                    ],
                    [
                      22.7145,
                      -22.300379
                    ],
                    [
                      22.7209,
                      -22.291275
                    ],
                    [
                      22.7233,
                      -22.280062
                    ],
                    [
                      22.7233,
                      -22.097979
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8058,
                      -21.2166
                    ],
                    [
                      22.2058,
                      -21.2166
                    ],
                    [
                      22.2058,
                      -20.6416
                    ],
                    [
                      22.8058,
                      -20.6416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8058,
                      -22.9416
                    ],
                    [
                      22.2058,
                      -22.9416
                    ],
                    [
                      22.2058,
                      -22.3666
                    ],
                    [
                      22.8058,
                      -22.3666
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.2058,
                      -22.3666
                    ],
                    [
                      22.2058,
                      -21.7916
                    ],
                    [
                      22.8058,
                      -21.7916
                    ],
                    [
                      22.8058,
                      -22.3666
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.5653,
                      -22.060125
                    ],
                    [
                      22.8058,
                      -22.060125
                    ],
                    [
                      22.8058,
                      -22.097979
                    ],
                    [
                      22.5653,
                      -22.097979
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8058,
                      -21.7916
                    ],
                    [
                      22.2058,
                      -21.7916
                    ],
                    [
                      22.2058,
                      -21.2166
                    ],
                    [
                      22.8058,
                      -21.2166
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.2058,
                      -21.2166
                    ],
                    [
                      21.6058,
                      -21.2166
                    ],
                    [
                      21.6058,
                      -20.6416
                    ],
                    [
                      22.2058,
                      -20.6416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      21.6058,
                      -21.2166
                    ],
                    [
                      21.0058,
                      -21.2166
                    ],
                    [
                      21.0058,
                      -20.6416
                    ],
                    [
                      21.6058,
                      -20.6416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.3924,
                      -20.977017
                    ],
                    [
                      21.2192,
                      -20.881183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.2192,
                      -20.977017
                    ],
                    [
                      21.3924,
                      -20.881183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.3058,
                      -21.024933
                    ],
                    [
                      21.3058,
                      -20.833267
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.6058,
                      -21.144725
                    ],
                    [
                      21.0058,
                      -21.144725
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.2058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -22.8416
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.2058,
                  -22.8416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    25.2058,
                    -22.8416
                  ],
                  [
                    25.2058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -22.8416
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  25.2058,
                  -22.8416
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    25.2058,
                    -22.8416
                  ],
                  [
                    25.2058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -20.5416
                  ],
                  [
                    23.4058,
                    -22.8416
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      23.7558,
                      -21.54785
                    ],
                    [
                      23.7634,
                      -21.584458
                    ],
                    [
                      23.7851,
                      -21.615604
                    ],
                    [
                      23.8175,
                      -21.6364
                    ],
                    [
                      23.8558,
                      -21.643683
                    ],
                    [
                      23.8941,
                      -21.6364
                    ],
                    [
                      23.9265,
                      -21.615604
                    ],
                    [
                      23.9482,
                      -21.584458
                    ],
                    [
                      23.9558,
                      -21.54785
                    ],
                    [
                      23.9482,
                      -21.511146
                    ],
                    [
                      23.9265,
                      -21.480096
                    ],
                    [
                      23.8941,
                      -21.4593
                    ],
                    [
                      23.8558,
                      -21.452017
                    ],
                    [
                      23.8175,
                      -21.4593
                    ],
                    [
                      23.7851,
                      -21.480096
                    ],
                    [
                      23.7634,
                      -21.511146
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6558,
                      -21.54785
                    ],
                    [
                      23.6482,
                      -21.584458
                    ],
                    [
                      23.6265,
                      -21.615604
                    ],
                    [
                      23.5941,
                      -21.6364
                    ],
                    [
                      23.5558,
                      -21.643683
                    ],
                    [
                      23.5175,
                      -21.6364
                    ],
                    [
                      23.4851,
                      -21.615604
                    ],
                    [
                      23.4634,
                      -21.584458
                    ],
                    [
                      23.4558,
                      -21.54785
                    ],
                    [
                      23.4634,
                      -21.511146
                    ],
                    [
                      23.4851,
                      -21.480096
                    ],
                    [
                      23.5175,
                      -21.4593
                    ],
                    [
                      23.5558,
                      -21.452017
                    ],
                    [
                      23.5941,
                      -21.4593
                    ],
                    [
                      23.6265,
                      -21.480096
                    ],
                    [
                      23.6482,
                      -21.511146
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.7558,
                      -21.26035
                    ],
                    [
                      23.7634,
                      -21.223646
                    ],
                    [
                      23.7851,
                      -21.192596
                    ],
                    [
                      23.8175,
                      -21.1718
                    ],
                    [
                      23.8558,
                      -21.164517
                    ],
                    [
                      23.8941,
                      -21.1718
                    ],
                    [
                      23.9265,
                      -21.192596
                    ],
                    [
                      23.9482,
                      -21.223646
                    ],
                    [
                      23.9558,
                      -21.26035
                    ],
                    [
                      23.9482,
                      -21.296958
                    ],
                    [
                      23.9265,
                      -21.328104
                    ],
                    [
                      23.8941,
                      -21.3489
                    ],
                    [
                      23.8558,
                      -21.356183
                    ],
                    [
                      23.8175,
                      -21.3489
                    ],
                    [
                      23.7851,
                      -21.328104
                    ],
                    [
                      23.7634,
                      -21.296958
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6558,
                      -21.26035
                    ],
                    [
                      23.6482,
                      -21.223646
                    ],
                    [
                      23.6265,
                      -21.192596
                    ],
                    [
                      23.5941,
                      -21.1718
                    ],
                    [
                      23.5558,
                      -21.164517
                    ],
                    [
                      23.5175,
                      -21.1718
                    ],
                    [
                      23.4851,
                      -21.192596
                    ],
                    [
                      23.4634,
                      -21.223646
                    ],
                    [
                      23.4558,
                      -21.26035
                    ],
                    [
                      23.4634,
                      -21.296958
                    ],
                    [
                      23.4851,
                      -21.328104
                    ],
                    [
                      23.5175,
                      -21.3489
                    ],
                    [
                      23.5558,
                      -21.356183
                    ],
                    [
                      23.5941,
                      -21.3489
                    ],
                    [
                      23.6265,
                      -21.328104
                    ],
                    [
                      23.6482,
                      -21.296958
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.4883,
                      -21.960125
                    ],
                    [
                      23.4883,
                      -21.778137
                    ],
                    [
                      23.4907,
                      -21.766925
                    ],
                    [
                      23.4971,
                      -21.757725
                    ],
                    [
                      23.5067,
                      -21.751592
                    ],
                    [
                      23.5184,
                      -21.749292
                    ],
                    [
                      23.8294,
                      -21.749292
                    ],
                    [
                      23.8789,
                      -21.749292
                    ],
                    [
                      23.8906,
                      -21.751592
                    ],
                    [
                      23.9002,
                      -21.757725
                    ],
                    [
                      23.9067,
                      -21.766925
                    ],
                    [
                      23.909,
                      -21.778137
                    ],
                    [
                      23.909,
                      -22.180063
                    ],
                    [
                      23.9067,
                      -22.191275
                    ],
                    [
                      23.9002,
                      -22.200379
                    ],
                    [
                      23.8906,
                      -22.206608
                    ],
                    [
                      23.8789,
                      -22.208908
                    ],
                    [
                      23.8294,
                      -22.208908
                    ],
                    [
                      23.5184,
                      -22.208908
                    ],
                    [
                      23.5067,
                      -22.206608
                    ],
                    [
                      23.4971,
                      -22.200379
                    ],
                    [
                      23.4907,
                      -22.191275
                    ],
                    [
                      23.4883,
                      -22.180063
                    ],
                    [
                      23.4883,
                      -21.997979
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.4058,
                      -21.1166
                    ],
                    [
                      24.0058,
                      -21.1166
                    ],
                    [
                      24.0058,
                      -20.5416
                    ],
                    [
                      23.4058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.4058,
                      -22.8416
                    ],
                    [
                      24.0058,
                      -22.8416
                    ],
                    [
                      24.0058,
                      -22.2666
                    ],
                    [
                      23.4058,
                      -22.2666
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.0058,
                      -22.2666
                    ],
                    [
                      24.0058,
                      -21.6916
                    ],
                    [
                      23.4058,
                      -21.6916
                    ],
                    [
                      23.4058,
                      -22.2666
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6463,
                      -21.960125
                    ],
                    [
                      23.4058,
                      -21.960125
                    ],
                    [
                      23.4058,
                      -21.997979
                    ],
                    [
                      23.6463,
                      -21.997979
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.4058,
                      -21.6916
                    ],
                    [
                      24.0058,
                      -21.6916
                    ],
                    [
                      24.0058,
                      -21.1166
                    ],
                    [
                      23.4058,
                      -21.1166
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.0058,
                      -21.1166
                    ],
                    [
                      24.6058,
                      -21.1166
                    ],
                    [
                      24.6058,
                      -20.5416
                    ],
                    [
                      24.0058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.6058,
                      -21.1166
                    ],
                    [
                      25.2058,
                      -21.1166
                    ],
                    [
                      25.2058,
                      -20.5416
                    ],
                    [
                      24.6058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.8192,
                      -20.877017
                    ],
                    [
                      24.9924,
                      -20.781183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9924,
                      -20.877017
                    ],
                    [
                      24.8192,
                      -20.781183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9058,
                      -20.924933
                    ],
                    [
                      24.9058,
                      -20.733267
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6058,
                      -21.044725
                    ],
                    [
                      25.2058,
                      -21.044725
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    26.4808,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -24.1416
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.8808,
                  -24.1416
                ],
                width: 1.35,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    25.8808,
                    -24.1416
                  ],
                  [
                    27.2308,
                    -24.1416
                  ],
                  [
                    27.2308,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -20.5416
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  25.8808,
                  -24.1416
                ],
                width: 0.6,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    25.8808,
                    -24.1416
                  ],
                  [
                    26.4808,
                    -24.1416
                  ],
                  [
                    26.4808,
                    -20.5416
                  ],
                  [
                    25.8808,
                    -20.5416
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      26.4808,
                      -21.1416
                    ],
                    [
                      26.4808,
                      -20.5416
                    ],
                    [
                      25.8808,
                      -20.5416
                    ],
                    [
                      25.8808,
                      -21.1416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.2308,
                      -20.9282
                    ],
                    [
                      26.1308,
                      -20.755
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.2308,
                      -20.755
                    ],
                    [
                      26.1308,
                      -20.9282
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.2808,
                      -20.8416
                    ],
                    [
                      26.0808,
                      -20.8416
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      26.4058,
                      -21.1416
                    ],
                    [
                      26.4058,
                      -20.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -22.9416
                    ],
                    [
                      26.4808,
                      -22.9416
                    ],
                    [
                      26.4808,
                      -22.3416
                    ],
                    [
                      25.8808,
                      -22.3416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.4808,
                      -23.5416
                    ],
                    [
                      26.4808,
                      -22.9416
                    ],
                    [
                      25.8808,
                      -22.9416
                    ],
                    [
                      25.8808,
                      -23.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -24.1416
                    ],
                    [
                      26.4808,
                      -24.1416
                    ],
                    [
                      26.4808,
                      -23.5416
                    ],
                    [
                      25.8808,
                      -23.5416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -22.3416
                    ],
                    [
                      26.4808,
                      -22.3416
                    ],
                    [
                      26.4808,
                      -21.7416
                    ],
                    [
                      25.8808,
                      -21.7416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      25.8808,
                      -21.7416
                    ],
                    [
                      26.4808,
                      -21.7416
                    ],
                    [
                      26.4808,
                      -21.1416
                    ],
                    [
                      25.8808,
                      -21.1416
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.1213,
                      -22.0218
                    ],
                    [
                      25.8808,
                      -22.0218
                    ],
                    [
                      25.8808,
                      -22.0613
                    ],
                    [
                      26.1213,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.9633,
                      -22.0218
                    ],
                    [
                      25.9633,
                      -21.8319
                    ],
                    [
                      25.9657,
                      -21.8202
                    ],
                    [
                      25.9721,
                      -21.8106
                    ],
                    [
                      25.9817,
                      -21.8042
                    ],
                    [
                      25.9934,
                      -21.8018
                    ],
                    [
                      26.3044,
                      -21.8018
                    ],
                    [
                      26.3539,
                      -21.8018
                    ],
                    [
                      26.3656,
                      -21.8042
                    ],
                    [
                      26.3752,
                      -21.8106
                    ],
                    [
                      26.3817,
                      -21.8202
                    ],
                    [
                      26.384,
                      -21.8319
                    ],
                    [
                      26.384,
                      -22.2513
                    ],
                    [
                      26.3817,
                      -22.263
                    ],
                    [
                      26.3752,
                      -22.2725
                    ],
                    [
                      26.3656,
                      -22.279
                    ],
                    [
                      26.3539,
                      -22.2814
                    ],
                    [
                      26.3044,
                      -22.2814
                    ],
                    [
                      25.9934,
                      -22.2814
                    ],
                    [
                      25.9817,
                      -22.279
                    ],
                    [
                      25.9721,
                      -22.2725
                    ],
                    [
                      25.9657,
                      -22.263
                    ],
                    [
                      25.9633,
                      -22.2513
                    ],
                    [
                      25.9633,
                      -22.0613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.2308,
                      -23.6916
                    ],
                    [
                      26.2384,
                      -23.6533
                    ],
                    [
                      26.2601,
                      -23.6209
                    ],
                    [
                      26.2925,
                      -23.5992
                    ],
                    [
                      26.3308,
                      -23.5916
                    ],
                    [
                      26.3691,
                      -23.5992
                    ],
                    [
                      26.4015,
                      -23.6209
                    ],
                    [
                      26.4232,
                      -23.6533
                    ],
                    [
                      26.4308,
                      -23.6916
                    ],
                    [
                      26.4232,
                      -23.7298
                    ],
                    [
                      26.4015,
                      -23.7623
                    ],
                    [
                      26.3691,
                      -23.784
                    ],
                    [
                      26.3308,
                      -23.7916
                    ],
                    [
                      26.2925,
                      -23.784
                    ],
                    [
                      26.2601,
                      -23.7623
                    ],
                    [
                      26.2384,
                      -23.7298
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.1308,
                      -23.6916
                    ],
                    [
                      26.1232,
                      -23.6533
                    ],
                    [
                      26.1015,
                      -23.6209
                    ],
                    [
                      26.0691,
                      -23.5992
                    ],
                    [
                      26.0308,
                      -23.5916
                    ],
                    [
                      25.9925,
                      -23.5992
                    ],
                    [
                      25.9601,
                      -23.6209
                    ],
                    [
                      25.9384,
                      -23.6533
                    ],
                    [
                      25.9308,
                      -23.6916
                    ],
                    [
                      25.9384,
                      -23.7298
                    ],
                    [
                      25.9601,
                      -23.7623
                    ],
                    [
                      25.9925,
                      -23.784
                    ],
                    [
                      26.0308,
                      -23.7916
                    ],
                    [
                      26.0691,
                      -23.784
                    ],
                    [
                      26.1015,
                      -23.7623
                    ],
                    [
                      26.1232,
                      -23.7298
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.1308,
                      -23.9916
                    ],
                    [
                      26.1232,
                      -24.0298
                    ],
                    [
                      26.1015,
                      -24.0623
                    ],
                    [
                      26.0691,
                      -24.084
                    ],
                    [
                      26.0308,
                      -24.0916
                    ],
                    [
                      25.9925,
                      -24.084
                    ],
                    [
                      25.9601,
                      -24.0623
                    ],
                    [
                      25.9384,
                      -24.0298
                    ],
                    [
                      25.9308,
                      -23.9916
                    ],
                    [
                      25.9384,
                      -23.9533
                    ],
                    [
                      25.9601,
                      -23.9209
                    ],
                    [
                      25.9925,
                      -23.8992
                    ],
                    [
                      26.0308,
                      -23.8916
                    ],
                    [
                      26.0691,
                      -23.8992
                    ],
                    [
                      26.1015,
                      -23.9209
                    ],
                    [
                      26.1232,
                      -23.9533
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      26.2308,
                      -23.9916
                    ],
                    [
                      26.2384,
                      -24.0298
                    ],
                    [
                      26.2601,
                      -24.0623
                    ],
                    [
                      26.2925,
                      -24.084
                    ],
                    [
                      26.3308,
                      -24.0916
                    ],
                    [
                      26.3691,
                      -24.084
                    ],
                    [
                      26.4015,
                      -24.0623
                    ],
                    [
                      26.4232,
                      -24.0298
                    ],
                    [
                      26.4308,
                      -23.9916
                    ],
                    [
                      26.4232,
                      -23.9533
                    ],
                    [
                      26.4015,
                      -23.9209
                    ],
                    [
                      26.3691,
                      -23.8992
                    ],
                    [
                      26.3308,
                      -23.8916
                    ],
                    [
                      26.2925,
                      -23.8992
                    ],
                    [
                      26.2601,
                      -23.9209
                    ],
                    [
                      26.2384,
                      -23.9533
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Livingroom_Dining",
      apartmentType: 2,
      category: "Livingroom",
      furnitureName: "Dining",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 2,
          category: "Livingroom",
          furnitureName: "Dining",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.7861,
                    -8.8168
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  10.7861,
                  -10.2168
                ],
                width: 2.4,
                height: 1.4,
                rotation: 0,
                points: [
                  [
                    10.7861,
                    -10.2168
                  ],
                  [
                    13.1861,
                    -10.2168
                  ],
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.7861,
                    -8.8168
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  11.2861,
                  -9.6168
                ],
                width: 1.4,
                height: 0.8,
                rotation: 0,
                points: [
                  [
                    11.2861,
                    -9.6168
                  ],
                  [
                    12.6861,
                    -9.6168
                  ],
                  [
                    12.6861,
                    -8.8168
                  ],
                  [
                    11.2861,
                    -8.8168
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      11.5861,
                      -9.6168
                    ],
                    [
                      12.3861,
                      -9.6168
                    ],
                    [
                      12.3861,
                      -8.8168
                    ],
                    [
                      11.5861,
                      -8.8168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      11.3361,
                      -9.0168
                    ],
                    [
                      11.3361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      11.5861,
                      -9.0168
                    ],
                    [
                      11.5861,
                      -9.4168
                    ],
                    [
                      11.2861,
                      -9.4168
                    ],
                    [
                      11.2861,
                      -9.0168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      12.6361,
                      -9.0168
                    ],
                    [
                      12.6361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      12.3861,
                      -9.0168
                    ],
                    [
                      12.3861,
                      -9.4168
                    ],
                    [
                      12.6861,
                      -9.4168
                    ],
                    [
                      12.6861,
                      -9.0168
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Livingroom_DiningC",
      apartmentType: 2,
      category: "Livingroom",
      furnitureName: "DiningC",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 2,
          category: "Livingroom",
          furnitureName: "DiningC",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.9861,
                    -8.8168
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  10.9861,
                  -10.1168
                ],
                width: 2.2,
                height: 1.3,
                rotation: 0,
                points: [
                  [
                    10.9861,
                    -10.1168
                  ],
                  [
                    13.1861,
                    -10.1168
                  ],
                  [
                    13.1861,
                    -8.8168
                  ],
                  [
                    10.9861,
                    -8.8168
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  11.3861,
                  -9.6168
                ],
                width: 1.4,
                height: 0.8,
                rotation: 0,
                points: [
                  [
                    11.3861,
                    -9.6168
                  ],
                  [
                    12.7861,
                    -9.6168
                  ],
                  [
                    12.7861,
                    -8.8168
                  ],
                  [
                    11.3861,
                    -8.8168
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      11.6861,
                      -9.6168
                    ],
                    [
                      12.4861,
                      -9.6168
                    ],
                    [
                      12.4861,
                      -8.8168
                    ],
                    [
                      11.6861,
                      -8.8168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      11.4361,
                      -9.0168
                    ],
                    [
                      11.4361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      11.6861,
                      -9.0168
                    ],
                    [
                      11.6861,
                      -9.4168
                    ],
                    [
                      11.3861,
                      -9.4168
                    ],
                    [
                      11.3861,
                      -9.0168
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      12.7361,
                      -9.0168
                    ],
                    [
                      12.7361,
                      -9.4168
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      12.4861,
                      -9.0168
                    ],
                    [
                      12.4861,
                      -9.4168
                    ],
                    [
                      12.7861,
                      -9.4168
                    ],
                    [
                      12.7861,
                      -9.0168
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Livingroom_Sofa",
      apartmentType: 2,
      category: "Livingroom",
      furnitureName: "Sofa",
      pieces: [
        {
          id: "living",
          name: "Living",
          apartmentType: 2,
          category: "Livingroom",
          furnitureName: "Sofa",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    17.3149,
                    -21.451
                  ],
                  [
                    14.4149,
                    -21.451
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  17.3149,
                  -21.451
                ],
                width: 2.9,
                height: 2.8,
                rotation: -180,
                points: [
                  [
                    17.3149,
                    -21.451
                  ],
                  [
                    14.4149,
                    -21.451
                  ],
                  [
                    14.4149,
                    -24.251
                  ],
                  [
                    17.3149,
                    -24.251
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  16.9149,
                  -21.451
                ],
                width: 2.1,
                height: 1.8,
                rotation: -180,
                points: [
                  [
                    16.9149,
                    -21.451
                  ],
                  [
                    14.8149,
                    -21.451
                  ],
                  [
                    14.8149,
                    -23.251
                  ],
                  [
                    16.9149,
                    -23.251
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      14.8149,
                      -22.251
                    ],
                    [
                      16.9149,
                      -22.251
                    ],
                    [
                      16.9149,
                      -21.451
                    ],
                    [
                      14.8149,
                      -21.451
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      16.7149,
                      -21.651
                    ],
                    [
                      16.7149,
                      -22.251
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      16.7149,
                      -21.451
                    ],
                    [
                      16.7149,
                      -21.651
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.0149,
                      -21.651
                    ],
                    [
                      15.0149,
                      -21.451
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.0149,
                      -22.251
                    ],
                    [
                      15.0149,
                      -21.651
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      16.1482,
                      -21.651
                    ],
                    [
                      16.1482,
                      -22.251
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.5815,
                      -21.651
                    ],
                    [
                      15.5815,
                      -22.251
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.0149,
                      -21.651
                    ],
                    [
                      16.7149,
                      -21.651
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      15.3149,
                      -23.251
                    ],
                    [
                      16.4149,
                      -23.251
                    ],
                    [
                      16.4149,
                      -22.751
                    ],
                    [
                      15.3149,
                      -22.751
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "2_Livingroom_SofaC",
      apartmentType: 2,
      category: "Livingroom",
      furnitureName: "SofaC",
      pieces: [
        {
          id: "living",
          name: "Living",
          apartmentType: 2,
          category: "Livingroom",
          furnitureName: "SofaC",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    17.3149,
                    -21.451
                  ],
                  [
                    14.6149,
                    -21.451
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  17.3149,
                  -21.451
                ],
                width: 2.7,
                height: 2.5,
                rotation: -180,
                points: [
                  [
                    17.3149,
                    -21.451
                  ],
                  [
                    14.6149,
                    -21.451
                  ],
                  [
                    14.6149,
                    -23.951
                  ],
                  [
                    17.3149,
                    -23.951
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  17.0149,
                  -21.451
                ],
                width: 2.1,
                height: 1.8,
                rotation: -180,
                points: [
                  [
                    17.0149,
                    -21.451
                  ],
                  [
                    14.9149,
                    -21.451
                  ],
                  [
                    14.9149,
                    -23.251
                  ],
                  [
                    17.0149,
                    -23.251
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      14.9149,
                      -22.251
                    ],
                    [
                      17.0149,
                      -22.251
                    ],
                    [
                      17.0149,
                      -21.451
                    ],
                    [
                      14.9149,
                      -21.451
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      16.8149,
                      -21.651
                    ],
                    [
                      16.8149,
                      -22.251
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      16.8149,
                      -21.451
                    ],
                    [
                      16.8149,
                      -21.651
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.1149,
                      -21.651
                    ],
                    [
                      15.1149,
                      -21.451
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.1149,
                      -22.251
                    ],
                    [
                      15.1149,
                      -21.651
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      16.2482,
                      -21.651
                    ],
                    [
                      16.2482,
                      -22.251
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.6815,
                      -21.651
                    ],
                    [
                      15.6815,
                      -22.251
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      15.1149,
                      -21.651
                    ],
                    [
                      16.8149,
                      -21.651
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      15.4149,
                      -23.251
                    ],
                    [
                      16.5149,
                      -23.251
                    ],
                    [
                      16.5149,
                      -22.751
                    ],
                    [
                      15.4149,
                      -22.751
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bathroom_Bathtube",
      apartmentType: 3,
      category: "Bathroom",
      furnitureName: "Bathtube",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 3,
          category: "Bathroom",
          furnitureName: "Bathtube",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.69,
                    -72.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  43.69,
                  -73.6651
                ],
                width: 1.7,
                height: 0.9,
                rotation: 180,
                points: [
                  [
                    43.69,
                    -73.6651
                  ],
                  [
                    41.99,
                    -73.6651
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.69,
                    -72.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  43.69,
                  -73.5151
                ],
                width: 1.7,
                height: 0.75,
                rotation: 180,
                points: [
                  [
                    43.69,
                    -73.5151
                  ],
                  [
                    41.99,
                    -73.5151
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.69,
                    -72.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      43.359,
                      -73.1394
                    ],
                    [
                      43.3614,
                      -73.1512
                    ],
                    [
                      43.3677,
                      -73.1607
                    ],
                    [
                      43.3771,
                      -73.1672
                    ],
                    [
                      43.3886,
                      -73.1695
                    ],
                    [
                      43.4001,
                      -73.1672
                    ],
                    [
                      43.4095,
                      -73.1607
                    ],
                    [
                      43.4159,
                      -73.1512
                    ],
                    [
                      43.4182,
                      -73.1394
                    ],
                    [
                      43.4159,
                      -73.1277
                    ],
                    [
                      43.4095,
                      -73.1182
                    ],
                    [
                      43.4001,
                      -73.1117
                    ],
                    [
                      43.3886,
                      -73.1094
                    ],
                    [
                      43.3771,
                      -73.1117
                    ],
                    [
                      43.3677,
                      -73.1182
                    ],
                    [
                      43.3614,
                      -73.1277
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.6654,
                      -73.5151
                    ],
                    [
                      42.0146,
                      -73.5151
                    ],
                    [
                      42.0098,
                      -73.5146
                    ],
                    [
                      42.0052,
                      -73.5132
                    ],
                    [
                      42.001,
                      -73.5109
                    ],
                    [
                      41.9972,
                      -73.5078
                    ],
                    [
                      41.9942,
                      -73.5041
                    ],
                    [
                      41.9919,
                      -73.4998
                    ],
                    [
                      41.9905,
                      -73.4952
                    ],
                    [
                      41.99,
                      -73.4904
                    ],
                    [
                      41.99,
                      -72.7897
                    ],
                    [
                      41.9905,
                      -72.7849
                    ],
                    [
                      41.9919,
                      -72.7803
                    ],
                    [
                      41.9942,
                      -72.776
                    ],
                    [
                      41.9972,
                      -72.7723
                    ],
                    [
                      42.001,
                      -72.7692
                    ],
                    [
                      42.0052,
                      -72.7669
                    ],
                    [
                      42.0098,
                      -72.7655
                    ],
                    [
                      42.0146,
                      -72.7651
                    ],
                    [
                      43.6654,
                      -72.7651
                    ],
                    [
                      43.6702,
                      -72.7655
                    ],
                    [
                      43.6748,
                      -72.7669
                    ],
                    [
                      43.6791,
                      -72.7692
                    ],
                    [
                      43.6828,
                      -72.7723
                    ],
                    [
                      43.6859,
                      -72.776
                    ],
                    [
                      43.6881,
                      -72.7803
                    ],
                    [
                      43.6895,
                      -72.7849
                    ],
                    [
                      43.69,
                      -72.7897
                    ],
                    [
                      43.69,
                      -73.4904
                    ],
                    [
                      43.6895,
                      -73.4952
                    ],
                    [
                      43.6881,
                      -73.4998
                    ],
                    [
                      43.6859,
                      -73.5041
                    ],
                    [
                      43.6828,
                      -73.5078
                    ],
                    [
                      43.6791,
                      -73.5109
                    ],
                    [
                      43.6748,
                      -73.5132
                    ],
                    [
                      43.6702,
                      -73.5146
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.6267,
                      -73.1197
                    ],
                    [
                      43.6267,
                      -72.9745
                    ],
                    [
                      43.6239,
                      -72.9462
                    ],
                    [
                      43.6157,
                      -72.92
                    ],
                    [
                      43.6028,
                      -72.8962
                    ],
                    [
                      43.5857,
                      -72.8754
                    ],
                    [
                      43.565,
                      -72.8583
                    ],
                    [
                      43.5412,
                      -72.8454
                    ],
                    [
                      43.5149,
                      -72.8372
                    ],
                    [
                      43.4866,
                      -72.8344
                    ],
                    [
                      42.2052,
                      -72.8344
                    ],
                    [
                      42.177,
                      -72.8372
                    ],
                    [
                      42.1507,
                      -72.8454
                    ],
                    [
                      42.1269,
                      -72.8583
                    ],
                    [
                      42.1062,
                      -72.8754
                    ],
                    [
                      42.0891,
                      -72.8962
                    ],
                    [
                      42.0762,
                      -72.92
                    ],
                    [
                      42.068,
                      -72.9462
                    ],
                    [
                      42.0652,
                      -72.9745
                    ],
                    [
                      42.0652,
                      -73.3055
                    ],
                    [
                      42.068,
                      -73.3337
                    ],
                    [
                      42.0762,
                      -73.36
                    ],
                    [
                      42.0891,
                      -73.3838
                    ],
                    [
                      42.1062,
                      -73.4045
                    ],
                    [
                      42.1269,
                      -73.4216
                    ],
                    [
                      42.1507,
                      -73.4345
                    ],
                    [
                      42.177,
                      -73.4427
                    ],
                    [
                      42.2052,
                      -73.4455
                    ],
                    [
                      43.4866,
                      -73.4455
                    ],
                    [
                      43.5149,
                      -73.4427
                    ],
                    [
                      43.5412,
                      -73.4345
                    ],
                    [
                      43.565,
                      -73.4216
                    ],
                    [
                      43.5857,
                      -73.4045
                    ],
                    [
                      43.6028,
                      -73.3838
                    ],
                    [
                      43.6157,
                      -73.36
                    ],
                    [
                      43.6239,
                      -73.3337
                    ],
                    [
                      43.6267,
                      -73.3055
                    ],
                    [
                      43.6267,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.4887,
                      -73.1197
                    ],
                    [
                      43.4887,
                      -73.0471
                    ],
                    [
                      43.4867,
                      -73.0268
                    ],
                    [
                      43.4809,
                      -73.0079
                    ],
                    [
                      43.4717,
                      -72.9908
                    ],
                    [
                      43.4595,
                      -72.9759
                    ],
                    [
                      43.4448,
                      -72.9636
                    ],
                    [
                      43.4279,
                      -72.9544
                    ],
                    [
                      43.4092,
                      -72.9485
                    ],
                    [
                      43.3891,
                      -72.9465
                    ],
                    [
                      42.42,
                      -72.9465
                    ],
                    [
                      42.3997,
                      -72.9485
                    ],
                    [
                      42.3808,
                      -72.9544
                    ],
                    [
                      42.3637,
                      -72.9636
                    ],
                    [
                      42.3488,
                      -72.9759
                    ],
                    [
                      42.3365,
                      -72.9908
                    ],
                    [
                      42.3273,
                      -73.0079
                    ],
                    [
                      42.3214,
                      -73.0268
                    ],
                    [
                      42.3193,
                      -73.0471
                    ],
                    [
                      42.3193,
                      -73.2214
                    ],
                    [
                      42.3214,
                      -73.2417
                    ],
                    [
                      42.3273,
                      -73.2606
                    ],
                    [
                      42.3365,
                      -73.2777
                    ],
                    [
                      42.3488,
                      -73.2926
                    ],
                    [
                      42.3637,
                      -73.3049
                    ],
                    [
                      42.3808,
                      -73.3142
                    ],
                    [
                      42.3997,
                      -73.32
                    ],
                    [
                      42.42,
                      -73.3221
                    ],
                    [
                      43.3891,
                      -73.3221
                    ],
                    [
                      43.4092,
                      -73.32
                    ],
                    [
                      43.4279,
                      -73.3142
                    ],
                    [
                      43.4448,
                      -73.3049
                    ],
                    [
                      43.4595,
                      -73.2926
                    ],
                    [
                      43.4717,
                      -73.2777
                    ],
                    [
                      43.4809,
                      -73.2606
                    ],
                    [
                      43.4867,
                      -73.2417
                    ],
                    [
                      43.4887,
                      -73.2214
                    ],
                    [
                      43.4887,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.4607,
                      -73.1592
                    ],
                    [
                      43.4607,
                      -73.1197
                    ],
                    [
                      43.661,
                      -73.1197
                    ],
                    [
                      43.661,
                      -73.1592
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bathroom_Bathtube160",
      apartmentType: 3,
      category: "Bathroom",
      furnitureName: "Bathtube160",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 3,
          category: "Bathroom",
          furnitureName: "Bathtube160",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.59,
                    -72.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  43.59,
                  -73.6651
                ],
                width: 1.6,
                height: 0.9,
                rotation: 180,
                points: [
                  [
                    43.59,
                    -73.6651
                  ],
                  [
                    41.99,
                    -73.6651
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.59,
                    -72.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  43.59,
                  -73.5151
                ],
                width: 1.6,
                height: 0.75,
                rotation: 180,
                points: [
                  [
                    43.59,
                    -73.5151
                  ],
                  [
                    41.99,
                    -73.5151
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.59,
                    -72.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      43.278471,
                      -73.1394
                    ],
                    [
                      43.280729,
                      -73.1512
                    ],
                    [
                      43.286659,
                      -73.1607
                    ],
                    [
                      43.295506,
                      -73.1672
                    ],
                    [
                      43.306329,
                      -73.1695
                    ],
                    [
                      43.317153,
                      -73.1672
                    ],
                    [
                      43.326,
                      -73.1607
                    ],
                    [
                      43.332024,
                      -73.1512
                    ],
                    [
                      43.334188,
                      -73.1394
                    ],
                    [
                      43.332024,
                      -73.1277
                    ],
                    [
                      43.326,
                      -73.1182
                    ],
                    [
                      43.317153,
                      -73.1117
                    ],
                    [
                      43.306329,
                      -73.1094
                    ],
                    [
                      43.295506,
                      -73.1117
                    ],
                    [
                      43.286659,
                      -73.1182
                    ],
                    [
                      43.280729,
                      -73.1277
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.566847,
                      -73.5151
                    ],
                    [
                      42.013153,
                      -73.5151
                    ],
                    [
                      42.008635,
                      -73.5146
                    ],
                    [
                      42.004306,
                      -73.5132
                    ],
                    [
                      42.000353,
                      -73.5109
                    ],
                    [
                      41.996776,
                      -73.5078
                    ],
                    [
                      41.993953,
                      -73.5041
                    ],
                    [
                      41.991788,
                      -73.4998
                    ],
                    [
                      41.990471,
                      -73.4952
                    ],
                    [
                      41.99,
                      -73.4904
                    ],
                    [
                      41.99,
                      -72.7897
                    ],
                    [
                      41.990471,
                      -72.7849
                    ],
                    [
                      41.991788,
                      -72.7803
                    ],
                    [
                      41.993953,
                      -72.776
                    ],
                    [
                      41.996776,
                      -72.7723
                    ],
                    [
                      42.000353,
                      -72.7692
                    ],
                    [
                      42.004306,
                      -72.7669
                    ],
                    [
                      42.008635,
                      -72.7655
                    ],
                    [
                      42.013153,
                      -72.7651
                    ],
                    [
                      43.566847,
                      -72.7651
                    ],
                    [
                      43.571365,
                      -72.7655
                    ],
                    [
                      43.575694,
                      -72.7669
                    ],
                    [
                      43.579741,
                      -72.7692
                    ],
                    [
                      43.583224,
                      -72.7723
                    ],
                    [
                      43.586141,
                      -72.776
                    ],
                    [
                      43.588212,
                      -72.7803
                    ],
                    [
                      43.589529,
                      -72.7849
                    ],
                    [
                      43.59,
                      -72.7897
                    ],
                    [
                      43.59,
                      -73.4904
                    ],
                    [
                      43.589529,
                      -73.4952
                    ],
                    [
                      43.588212,
                      -73.4998
                    ],
                    [
                      43.586141,
                      -73.5041
                    ],
                    [
                      43.583224,
                      -73.5078
                    ],
                    [
                      43.579741,
                      -73.5109
                    ],
                    [
                      43.575694,
                      -73.5132
                    ],
                    [
                      43.571365,
                      -73.5146
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.530424,
                      -73.1197
                    ],
                    [
                      43.530424,
                      -72.9745
                    ],
                    [
                      43.527788,
                      -72.9462
                    ],
                    [
                      43.520071,
                      -72.92
                    ],
                    [
                      43.507929,
                      -72.8962
                    ],
                    [
                      43.491835,
                      -72.8754
                    ],
                    [
                      43.472353,
                      -72.8583
                    ],
                    [
                      43.449953,
                      -72.8454
                    ],
                    [
                      43.4252,
                      -72.8372
                    ],
                    [
                      43.398565,
                      -72.8344
                    ],
                    [
                      42.192541,
                      -72.8344
                    ],
                    [
                      42.166,
                      -72.8372
                    ],
                    [
                      42.141247,
                      -72.8454
                    ],
                    [
                      42.118847,
                      -72.8583
                    ],
                    [
                      42.099365,
                      -72.8754
                    ],
                    [
                      42.083271,
                      -72.8962
                    ],
                    [
                      42.071129,
                      -72.92
                    ],
                    [
                      42.063412,
                      -72.9462
                    ],
                    [
                      42.060776,
                      -72.9745
                    ],
                    [
                      42.060776,
                      -73.3055
                    ],
                    [
                      42.063412,
                      -73.3337
                    ],
                    [
                      42.071129,
                      -73.36
                    ],
                    [
                      42.083271,
                      -73.3838
                    ],
                    [
                      42.099365,
                      -73.4045
                    ],
                    [
                      42.118847,
                      -73.4216
                    ],
                    [
                      42.141247,
                      -73.4345
                    ],
                    [
                      42.166,
                      -73.4427
                    ],
                    [
                      42.192541,
                      -73.4455
                    ],
                    [
                      43.398565,
                      -73.4455
                    ],
                    [
                      43.4252,
                      -73.4427
                    ],
                    [
                      43.449953,
                      -73.4345
                    ],
                    [
                      43.472353,
                      -73.4216
                    ],
                    [
                      43.491835,
                      -73.4045
                    ],
                    [
                      43.507929,
                      -73.3838
                    ],
                    [
                      43.520071,
                      -73.36
                    ],
                    [
                      43.527788,
                      -73.3337
                    ],
                    [
                      43.530424,
                      -73.3055
                    ],
                    [
                      43.530424,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.400541,
                      -73.1197
                    ],
                    [
                      43.400541,
                      -73.0471
                    ],
                    [
                      43.398659,
                      -73.0268
                    ],
                    [
                      43.3932,
                      -73.0079
                    ],
                    [
                      43.384541,
                      -72.9908
                    ],
                    [
                      43.373059,
                      -72.9759
                    ],
                    [
                      43.359224,
                      -72.9636
                    ],
                    [
                      43.343318,
                      -72.9544
                    ],
                    [
                      43.325718,
                      -72.9485
                    ],
                    [
                      43.3068,
                      -72.9465
                    ],
                    [
                      42.394706,
                      -72.9465
                    ],
                    [
                      42.3756,
                      -72.9485
                    ],
                    [
                      42.357812,
                      -72.9544
                    ],
                    [
                      42.341718,
                      -72.9636
                    ],
                    [
                      42.327694,
                      -72.9759
                    ],
                    [
                      42.316118,
                      -72.9908
                    ],
                    [
                      42.307459,
                      -73.0079
                    ],
                    [
                      42.301906,
                      -73.0268
                    ],
                    [
                      42.299929,
                      -73.0471
                    ],
                    [
                      42.299929,
                      -73.2214
                    ],
                    [
                      42.301906,
                      -73.2417
                    ],
                    [
                      42.307459,
                      -73.2606
                    ],
                    [
                      42.316118,
                      -73.2777
                    ],
                    [
                      42.327694,
                      -73.2926
                    ],
                    [
                      42.341718,
                      -73.3049
                    ],
                    [
                      42.357812,
                      -73.3142
                    ],
                    [
                      42.3756,
                      -73.32
                    ],
                    [
                      42.394706,
                      -73.3221
                    ],
                    [
                      43.3068,
                      -73.3221
                    ],
                    [
                      43.325718,
                      -73.32
                    ],
                    [
                      43.343318,
                      -73.3142
                    ],
                    [
                      43.359224,
                      -73.3049
                    ],
                    [
                      43.373059,
                      -73.2926
                    ],
                    [
                      43.384541,
                      -73.2777
                    ],
                    [
                      43.3932,
                      -73.2606
                    ],
                    [
                      43.398659,
                      -73.2417
                    ],
                    [
                      43.400541,
                      -73.2214
                    ],
                    [
                      43.400541,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.374188,
                      -73.1592
                    ],
                    [
                      43.374188,
                      -73.1197
                    ],
                    [
                      43.562706,
                      -73.1197
                    ],
                    [
                      43.562706,
                      -73.1592
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bathroom_Sinc",
      apartmentType: 3,
      category: "Bathroom",
      furnitureName: "Sinc",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 3,
          category: "Bathroom",
          furnitureName: "Sinc",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.9151
                ],
                width: 0.9,
                height: 1.15,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.9151
                  ],
                  [
                    42.89,
                    -70.9151
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bathroom_Sinc112",
      apartmentType: 3,
      category: "Bathroom",
      furnitureName: "Sinc112",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 3,
          category: "Bathroom",
          furnitureName: "Sinc112",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.8851
                ],
                width: 0.9,
                height: 1.12,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.8851
                  ],
                  [
                    42.89,
                    -70.8851
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bathroom_Toilet",
      apartmentType: 3,
      category: "Bathroom",
      furnitureName: "Toilet",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 3,
          category: "Bathroom",
          furnitureName: "Toilet",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -68.9666
                ],
                width: 0.9,
                height: 1.2015,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -68.9666
                  ],
                  [
                    42.89,
                    -68.9666
                  ],
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.24,
                  -68.3651
                ],
                width: 0.4,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    42.24,
                    -68.3651
                  ],
                  [
                    42.64,
                    -68.3651
                  ],
                  [
                    42.64,
                    -67.7651
                  ],
                  [
                    42.24,
                    -67.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.2394,
                      -68.1647
                    ],
                    [
                      42.2504,
                      -67.9869
                    ],
                    [
                      42.2832,
                      -67.8541
                    ],
                    [
                      42.5968,
                      -67.8541
                    ],
                    [
                      42.6292,
                      -67.9869
                    ],
                    [
                      42.64,
                      -68.1647
                    ],
                    [
                      42.6362,
                      -68.2038
                    ],
                    [
                      42.6248,
                      -68.2414
                    ],
                    [
                      42.6063,
                      -68.276
                    ],
                    [
                      42.5813,
                      -68.3064
                    ],
                    [
                      42.551,
                      -68.3313
                    ],
                    [
                      42.5164,
                      -68.3498
                    ],
                    [
                      42.4788,
                      -68.3612
                    ],
                    [
                      42.4397,
                      -68.3651
                    ],
                    [
                      42.4006,
                      -68.3612
                    ],
                    [
                      42.3631,
                      -68.3498
                    ],
                    [
                      42.3284,
                      -68.3313
                    ],
                    [
                      42.2981,
                      -68.3064
                    ],
                    [
                      42.2732,
                      -68.276
                    ],
                    [
                      42.2547,
                      -68.2414
                    ],
                    [
                      42.2433,
                      -68.2038
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.63,
                      -67.9929
                    ],
                    [
                      42.63,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.994
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bedroom_Bed",
      apartmentType: 3,
      category: "Bedroom",
      furnitureName: "Bed",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 3,
          category: "Bedroom",
          furnitureName: "Bed",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -70.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  5.6438,
                  -67.863
                ],
                width: 3,
                height: 3.7,
                rotation: -90,
                points: [
                  [
                    5.6438,
                    -67.863
                  ],
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -67.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  4.7938,
                  -68.763
                ],
                width: 2,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    4.7938,
                    -68.763
                  ],
                  [
                    2.7938,
                    -68.763
                  ],
                  [
                    2.7938,
                    -70.863
                  ],
                  [
                    4.7938,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      3.8938,
                      -70.3229
                    ],
                    [
                      4.6738,
                      -70.3229
                    ],
                    [
                      4.6738,
                      -70.743
                    ],
                    [
                      3.8938,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.6938,
                      -70.3229
                    ],
                    [
                      2.9138,
                      -70.3229
                    ],
                    [
                      2.9138,
                      -70.743
                    ],
                    [
                      3.6938,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      2.7369,
                      -70.4442
                    ],
                    [
                      2.3182,
                      -70.4442
                    ],
                    [
                      2.3182,
                      -70.863
                    ],
                    [
                      2.7369,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.2695,
                      -70.4442
                    ],
                    [
                      4.8507,
                      -70.4442
                    ],
                    [
                      4.8507,
                      -70.863
                    ],
                    [
                      5.2695,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.7938,
                      -68.763
                    ],
                    [
                      2.7938,
                      -68.763
                    ],
                    [
                      2.7938,
                      -70.863
                    ],
                    [
                      4.7938,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.7337,
                      -68.8231
                    ],
                    [
                      2.854,
                      -68.8231
                    ],
                    [
                      2.854,
                      -70.2729
                    ],
                    [
                      4.7337,
                      -70.2729
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -67.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  8.9438,
                  -67.863
                ],
                width: 2.9,
                height: 3,
                rotation: 180,
                points: [
                  [
                    8.9438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -70.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  8.8438,
                  -68.763
                ],
                width: 2,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    8.8438,
                    -68.763
                  ],
                  [
                    6.8438,
                    -68.763
                  ],
                  [
                    6.8438,
                    -70.863
                  ],
                  [
                    8.8438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      8.7837,
                      -68.8231
                    ],
                    [
                      6.904,
                      -68.8231
                    ],
                    [
                      6.904,
                      -70.2729
                    ],
                    [
                      8.7837,
                      -70.2729
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      8.8438,
                      -68.763
                    ],
                    [
                      6.8438,
                      -68.763
                    ],
                    [
                      6.8438,
                      -70.863
                    ],
                    [
                      8.8438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.7869,
                      -70.4442
                    ],
                    [
                      6.3682,
                      -70.4442
                    ],
                    [
                      6.3682,
                      -70.863
                    ],
                    [
                      6.7869,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.7438,
                      -70.3229
                    ],
                    [
                      6.9638,
                      -70.3229
                    ],
                    [
                      6.9638,
                      -70.743
                    ],
                    [
                      7.7438,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.9438,
                      -70.3229
                    ],
                    [
                      8.7238,
                      -70.3229
                    ],
                    [
                      8.7238,
                      -70.743
                    ],
                    [
                      7.9438,
                      -70.743
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bedroom_Bed160",
      apartmentType: 3,
      category: "Bedroom",
      furnitureName: "Bed160",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 3,
          category: "Bedroom",
          furnitureName: "Bed160",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -70.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  5.6438,
                  -67.863
                ],
                width: 3,
                height: 3.7,
                rotation: -90,
                points: [
                  [
                    5.6438,
                    -67.863
                  ],
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -67.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  5.0438,
                  -68.763
                ],
                width: 1.6,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    5.0438,
                    -68.763
                  ],
                  [
                    3.4438,
                    -68.763
                  ],
                  [
                    3.4438,
                    -70.863
                  ],
                  [
                    5.0438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      4.3238,
                      -70.3229
                    ],
                    [
                      4.9478,
                      -70.3229
                    ],
                    [
                      4.9478,
                      -70.743
                    ],
                    [
                      4.3238,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.1638,
                      -70.3229
                    ],
                    [
                      3.5398,
                      -70.3229
                    ],
                    [
                      3.5398,
                      -70.743
                    ],
                    [
                      4.1638,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.403635,
                      -70.4442
                    ],
                    [
                      3.108082,
                      -70.4442
                    ],
                    [
                      3.108082,
                      -70.863
                    ],
                    [
                      3.403635,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.379588,
                      -70.4442
                    ],
                    [
                      5.083965,
                      -70.4442
                    ],
                    [
                      5.083965,
                      -70.863
                    ],
                    [
                      5.379588,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.0438,
                      -68.763
                    ],
                    [
                      3.4438,
                      -68.763
                    ],
                    [
                      3.4438,
                      -70.863
                    ],
                    [
                      5.0438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.99572,
                      -68.8231
                    ],
                    [
                      3.49196,
                      -68.8231
                    ],
                    [
                      3.49196,
                      -70.2729
                    ],
                    [
                      4.99572,
                      -70.2729
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -67.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  8.3438,
                  -67.863
                ],
                width: 2.3,
                height: 3,
                rotation: 180,
                points: [
                  [
                    8.3438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -70.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  8.2438,
                  -68.763
                ],
                width: 1.6,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    8.2438,
                    -68.763
                  ],
                  [
                    6.6438,
                    -68.763
                  ],
                  [
                    6.6438,
                    -70.863
                  ],
                  [
                    8.2438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      8.19572,
                      -68.8231
                    ],
                    [
                      6.69196,
                      -68.8231
                    ],
                    [
                      6.69196,
                      -70.2729
                    ],
                    [
                      8.19572,
                      -70.2729
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      8.2438,
                      -68.763
                    ],
                    [
                      6.6438,
                      -68.763
                    ],
                    [
                      6.6438,
                      -70.863
                    ],
                    [
                      8.2438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.601125,
                      -70.4442
                    ],
                    [
                      6.2871,
                      -70.4442
                    ],
                    [
                      6.2871,
                      -70.863
                    ],
                    [
                      6.601125,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.3638,
                      -70.3229
                    ],
                    [
                      6.7398,
                      -70.3229
                    ],
                    [
                      6.7398,
                      -70.743
                    ],
                    [
                      7.3638,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.5238,
                      -70.3229
                    ],
                    [
                      8.1478,
                      -70.3229
                    ],
                    [
                      8.1478,
                      -70.743
                    ],
                    [
                      7.5238,
                      -70.743
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Bedroom_Wardrobe",
      apartmentType: 3,
      category: "Bedroom",
      furnitureName: "Wardrobe",
      pieces: [
        {
          id: "bed_storagethree",
          name: "Bed_StorageThree",
          apartmentType: 3,
          category: "Bedroom",
          furnitureName: "Wardrobe",
          importance: 2,
          score: 3,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    4.9776,
                    -74.2908
                  ],
                  [
                    2.1776,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  2.1776,
                  -75.4908
                ],
                width: 2.8,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    2.1776,
                    -75.4908
                  ],
                  [
                    4.9776,
                    -75.4908
                  ],
                  [
                    4.9776,
                    -74.2908
                  ],
                  [
                    2.1776,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  2.2276,
                  -74.8908
                ],
                width: 2.7,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    2.2276,
                    -74.8908
                  ],
                  [
                    4.9276,
                    -74.8908
                  ],
                  [
                    4.9276,
                    -74.2908
                  ],
                  [
                    2.2276,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      2.2276,
                      -74.8908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      2.2276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.1276,
                      -74.8908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      2.2276,
                      -74.2908
                    ],
                    [
                      2.2276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      3.1276,
                      -74.8908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.0276,
                      -74.8908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      4.0276,
                      -74.8908
                    ],
                    [
                      4.9276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      4.9276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.9276,
                      -74.8908
                    ],
                    [
                      4.9276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.8908
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    7.923,
                    -74.2908
                  ],
                  [
                    6.023,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  6.023,
                  -75.4908
                ],
                width: 1.9,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    6.023,
                    -75.4908
                  ],
                  [
                    7.923,
                    -75.4908
                  ],
                  [
                    7.923,
                    -74.2908
                  ],
                  [
                    6.023,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  6.073,
                  -74.8908
                ],
                width: 1.8,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    6.073,
                    -74.8908
                  ],
                  [
                    7.873,
                    -74.8908
                  ],
                  [
                    7.873,
                    -74.2908
                  ],
                  [
                    6.073,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      6.073,
                      -74.8908
                    ],
                    [
                      6.973,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.073,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.973,
                      -74.8908
                    ],
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      6.073,
                      -74.2908
                    ],
                    [
                      6.073,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.973,
                      -74.8908
                    ],
                    [
                      7.873,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      7.873,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.873,
                      -74.8908
                    ],
                    [
                      7.873,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.8908
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    10.1776,
                    -74.2908
                  ],
                  [
                    9.1776,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  9.1776,
                  -75.4908
                ],
                width: 1,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    9.1776,
                    -75.4908
                  ],
                  [
                    10.1776,
                    -75.4908
                  ],
                  [
                    10.1776,
                    -74.2908
                  ],
                  [
                    9.1776,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  9.2276,
                  -74.8908
                ],
                width: 0.9,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    9.2276,
                    -74.8908
                  ],
                  [
                    10.1276,
                    -74.8908
                  ],
                  [
                    10.1276,
                    -74.2908
                  ],
                  [
                    9.2276,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      10.1276,
                      -74.8908
                    ],
                    [
                      10.1276,
                      -74.2908
                    ],
                    [
                      9.2276,
                      -74.2908
                    ],
                    [
                      9.2276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      9.2276,
                      -74.2908
                    ],
                    [
                      10.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      9.2276,
                      -74.8908
                    ],
                    [
                      10.1276,
                      -74.2908
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Children_Bed",
      apartmentType: 3,
      category: "Children",
      furnitureName: "Bed",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 3,
          category: "Children",
          furnitureName: "Bed",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -71.6113
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.6113
                ],
                width: 1.9,
                height: 3,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5613
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -69.4613
                  ],
                  [
                    13.7067,
                    -69.4613
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -70.9713
                    ],
                    [
                      13.7669,
                      -70.9713
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -71.5613
                    ],
                    [
                      13.7067,
                      -71.5613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.231,
                      -71.1425
                    ],
                    [
                      13.6498,
                      -71.1425
                    ],
                    [
                      13.6498,
                      -71.5613
                    ],
                    [
                      13.231,
                      -71.5613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.4413
                    ],
                    [
                      13.8167,
                      -71.4413
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.6113
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.6113
                ],
                width: 1.9,
                height: 3,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5613
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -69.4613
                  ],
                  [
                    13.7067,
                    -69.4613
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -70.9713
                    ],
                    [
                      13.7669,
                      -70.9713
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -71.5613
                    ],
                    [
                      13.7067,
                      -71.5613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.4413
                    ],
                    [
                      13.8167,
                      -71.4413
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Children_Bed295",
      apartmentType: 3,
      category: "Children",
      furnitureName: "Bed295",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 3,
          category: "Children",
          furnitureName: "Bed295",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -71.5613
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.5613
                ],
                width: 1.9,
                height: 2.95,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5113
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -69.4113
                  ],
                  [
                    13.7067,
                    -69.4113
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -70.9213
                    ],
                    [
                      13.7669,
                      -70.9213
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -71.5113
                    ],
                    [
                      13.7067,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.231,
                      -71.0925
                    ],
                    [
                      13.6498,
                      -71.0925
                    ],
                    [
                      13.6498,
                      -71.5113
                    ],
                    [
                      13.231,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -71.3913
                    ],
                    [
                      13.8167,
                      -71.3913
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.5613
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.5613
                ],
                width: 1.9,
                height: 2.95,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5113
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -69.4113
                  ],
                  [
                    13.7067,
                    -69.4113
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -70.9213
                    ],
                    [
                      13.7669,
                      -70.9213
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -71.5113
                    ],
                    [
                      13.7067,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -71.3913
                    ],
                    [
                      13.8167,
                      -71.3913
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Children_Wardrobe",
      apartmentType: 3,
      category: "Children",
      furnitureName: "Wardrobe",
      pieces: [
        {
          id: "bed_storagetwo",
          name: "Bed_StorageTwo",
          apartmentType: 3,
          category: "Children",
          furnitureName: "Wardrobe",
          importance: 2,
          score: 2,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    15.8394,
                    -74.0043
                  ],
                  [
                    13.9394,
                    -74.0043
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  13.9394,
                  -75.2043
                ],
                width: 1.9,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    13.9394,
                    -75.2043
                  ],
                  [
                    15.8394,
                    -75.2043
                  ],
                  [
                    15.8394,
                    -74.0043
                  ],
                  [
                    13.9394,
                    -74.0043
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.9894,
                  -74.6043
                ],
                width: 1.8,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    13.9894,
                    -74.6043
                  ],
                  [
                    15.7894,
                    -74.6043
                  ],
                  [
                    15.7894,
                    -74.0043
                  ],
                  [
                    13.9894,
                    -74.0043
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      15.7894,
                      -74.6043
                    ],
                    [
                      15.7894,
                      -74.0043
                    ],
                    [
                      14.8894,
                      -74.0043
                    ],
                    [
                      14.8894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      14.8894,
                      -74.0043
                    ],
                    [
                      15.7894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      14.8894,
                      -74.6043
                    ],
                    [
                      15.7894,
                      -74.0043
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      14.8894,
                      -74.6043
                    ],
                    [
                      14.8894,
                      -74.0043
                    ],
                    [
                      13.9894,
                      -74.0043
                    ],
                    [
                      13.9894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.9894,
                      -74.0043
                    ],
                    [
                      14.8894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.9894,
                      -74.6043
                    ],
                    [
                      14.8894,
                      -74.0043
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    18.0939,
                    -74.0043
                  ],
                  [
                    17.0939,
                    -74.0043
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  17.0939,
                  -75.2043
                ],
                width: 1,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    17.0939,
                    -75.2043
                  ],
                  [
                    18.0939,
                    -75.2043
                  ],
                  [
                    18.0939,
                    -74.0043
                  ],
                  [
                    17.0939,
                    -74.0043
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  17.1439,
                  -74.6043
                ],
                width: 0.9,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    17.1439,
                    -74.6043
                  ],
                  [
                    18.0439,
                    -74.6043
                  ],
                  [
                    18.0439,
                    -74.0043
                  ],
                  [
                    17.1439,
                    -74.0043
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      17.1439,
                      -74.6043
                    ],
                    [
                      18.0439,
                      -74.0043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      17.1439,
                      -74.0043
                    ],
                    [
                      18.0439,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      18.0439,
                      -74.6043
                    ],
                    [
                      18.0439,
                      -74.0043
                    ],
                    [
                      17.1439,
                      -74.0043
                    ],
                    [
                      17.1439,
                      -74.6043
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Kitchen_Kitchen",
      apartmentType: 3,
      category: "Kitchen",
      furnitureName: "Kitchen",
      pieces: [
        {
          id: "kitchen",
          name: "Kitchen",
          apartmentType: 3,
          category: "Kitchen",
          furnitureName: "Kitchen",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    31.6455,
                    -45.4183
                  ],
                  [
                    31.6455,
                    -43.0183
                  ],
                  [
                    29.8455,
                    -43.0183
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  31.6455,
                  -45.4183
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    31.6455,
                    -45.4183
                  ],
                  [
                    31.6455,
                    -43.0183
                  ],
                  [
                    29.8455,
                    -43.0183
                  ],
                  [
                    29.8455,
                    -45.4183
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  31.6455,
                  -45.4183
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    31.6455,
                    -45.4183
                  ],
                  [
                    31.6455,
                    -43.0183
                  ],
                  [
                    29.8455,
                    -43.0183
                  ],
                  [
                    29.8455,
                    -45.4183
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      31.2955,
                      -44.0683
                    ],
                    [
                      31.2879,
                      -44.1066
                    ],
                    [
                      31.2663,
                      -44.139
                    ],
                    [
                      31.2338,
                      -44.1607
                    ],
                    [
                      31.1955,
                      -44.1683
                    ],
                    [
                      31.1573,
                      -44.1607
                    ],
                    [
                      31.1248,
                      -44.139
                    ],
                    [
                      31.1032,
                      -44.1066
                    ],
                    [
                      31.0955,
                      -44.0683
                    ],
                    [
                      31.1032,
                      -44.03
                    ],
                    [
                      31.1248,
                      -43.9976
                    ],
                    [
                      31.1573,
                      -43.9759
                    ],
                    [
                      31.1955,
                      -43.9683
                    ],
                    [
                      31.2338,
                      -43.9759
                    ],
                    [
                      31.2663,
                      -43.9976
                    ],
                    [
                      31.2879,
                      -44.03
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.3955,
                      -44.0683
                    ],
                    [
                      31.4032,
                      -44.1066
                    ],
                    [
                      31.4248,
                      -44.139
                    ],
                    [
                      31.4573,
                      -44.1607
                    ],
                    [
                      31.4955,
                      -44.1683
                    ],
                    [
                      31.5338,
                      -44.1607
                    ],
                    [
                      31.5663,
                      -44.139
                    ],
                    [
                      31.5879,
                      -44.1066
                    ],
                    [
                      31.5955,
                      -44.0683
                    ],
                    [
                      31.5879,
                      -44.03
                    ],
                    [
                      31.5663,
                      -43.9976
                    ],
                    [
                      31.5338,
                      -43.9759
                    ],
                    [
                      31.4955,
                      -43.9683
                    ],
                    [
                      31.4573,
                      -43.9759
                    ],
                    [
                      31.4248,
                      -43.9976
                    ],
                    [
                      31.4032,
                      -44.03
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.2955,
                      -43.7683
                    ],
                    [
                      31.2879,
                      -43.73
                    ],
                    [
                      31.2663,
                      -43.6976
                    ],
                    [
                      31.2338,
                      -43.6759
                    ],
                    [
                      31.1955,
                      -43.6683
                    ],
                    [
                      31.1573,
                      -43.6759
                    ],
                    [
                      31.1248,
                      -43.6976
                    ],
                    [
                      31.1032,
                      -43.73
                    ],
                    [
                      31.0955,
                      -43.7683
                    ],
                    [
                      31.1032,
                      -43.8066
                    ],
                    [
                      31.1248,
                      -43.839
                    ],
                    [
                      31.1573,
                      -43.8607
                    ],
                    [
                      31.1955,
                      -43.8683
                    ],
                    [
                      31.2338,
                      -43.8607
                    ],
                    [
                      31.2663,
                      -43.839
                    ],
                    [
                      31.2879,
                      -43.8066
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.3955,
                      -43.7683
                    ],
                    [
                      31.4032,
                      -43.73
                    ],
                    [
                      31.4248,
                      -43.6976
                    ],
                    [
                      31.4573,
                      -43.6759
                    ],
                    [
                      31.4955,
                      -43.6683
                    ],
                    [
                      31.5338,
                      -43.6759
                    ],
                    [
                      31.5663,
                      -43.6976
                    ],
                    [
                      31.5879,
                      -43.73
                    ],
                    [
                      31.5955,
                      -43.7683
                    ],
                    [
                      31.5879,
                      -43.8066
                    ],
                    [
                      31.5663,
                      -43.839
                    ],
                    [
                      31.5338,
                      -43.8607
                    ],
                    [
                      31.4955,
                      -43.8683
                    ],
                    [
                      31.4573,
                      -43.8607
                    ],
                    [
                      31.4248,
                      -43.839
                    ],
                    [
                      31.4032,
                      -43.8066
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      31.563,
                      -44.4986
                    ],
                    [
                      31.563,
                      -44.3086
                    ],
                    [
                      31.5607,
                      -44.2969
                    ],
                    [
                      31.5542,
                      -44.2874
                    ],
                    [
                      31.5447,
                      -44.2809
                    ],
                    [
                      31.5329,
                      -44.2785
                    ],
                    [
                      31.2219,
                      -44.2785
                    ],
                    [
                      31.1724,
                      -44.2785
                    ],
                    [
                      31.1607,
                      -44.2809
                    ],
                    [
                      31.1512,
                      -44.2874
                    ],
                    [
                      31.1447,
                      -44.2969
                    ],
                    [
                      31.1423,
                      -44.3086
                    ],
                    [
                      31.1423,
                      -44.728
                    ],
                    [
                      31.1447,
                      -44.7397
                    ],
                    [
                      31.1512,
                      -44.7493
                    ],
                    [
                      31.1607,
                      -44.7557
                    ],
                    [
                      31.1724,
                      -44.7581
                    ],
                    [
                      31.2219,
                      -44.7581
                    ],
                    [
                      31.5329,
                      -44.7581
                    ],
                    [
                      31.5447,
                      -44.7557
                    ],
                    [
                      31.5542,
                      -44.7493
                    ],
                    [
                      31.5607,
                      -44.7397
                    ],
                    [
                      31.563,
                      -44.728
                    ],
                    [
                      31.563,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.6455,
                      -43.6183
                    ],
                    [
                      31.0455,
                      -43.6183
                    ],
                    [
                      31.0455,
                      -43.0183
                    ],
                    [
                      31.6455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.6455,
                      -45.4183
                    ],
                    [
                      31.0455,
                      -45.4183
                    ],
                    [
                      31.0455,
                      -44.8183
                    ],
                    [
                      31.6455,
                      -44.8183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.0455,
                      -44.8183
                    ],
                    [
                      31.0455,
                      -44.2183
                    ],
                    [
                      31.6455,
                      -44.2183
                    ],
                    [
                      31.6455,
                      -44.8183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.4051,
                      -44.4986
                    ],
                    [
                      31.6455,
                      -44.4986
                    ],
                    [
                      31.6455,
                      -44.538
                    ],
                    [
                      31.4051,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.6455,
                      -44.2183
                    ],
                    [
                      31.0455,
                      -44.2183
                    ],
                    [
                      31.0455,
                      -43.6183
                    ],
                    [
                      31.6455,
                      -43.6183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.0455,
                      -43.6183
                    ],
                    [
                      30.4455,
                      -43.6183
                    ],
                    [
                      30.4455,
                      -43.0183
                    ],
                    [
                      31.0455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.4455,
                      -43.6183
                    ],
                    [
                      29.8455,
                      -43.6183
                    ],
                    [
                      29.8455,
                      -43.0183
                    ],
                    [
                      30.4455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.2322,
                      -43.3683
                    ],
                    [
                      30.0589,
                      -43.2683
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.0589,
                      -43.3683
                    ],
                    [
                      30.2322,
                      -43.2683
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.1455,
                      -43.4183
                    ],
                    [
                      30.1455,
                      -43.2183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.4455,
                      -43.5433
                    ],
                    [
                      29.8455,
                      -43.5433
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    34.0455,
                    -43.0183
                  ],
                  [
                    32.2455,
                    -43.0183
                  ],
                  [
                    32.2455,
                    -45.4183
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  32.2455,
                  -45.4183
                ],
                width: 1.8,
                height: 2.4,
                rotation: 0,
                points: [
                  [
                    32.2455,
                    -45.4183
                  ],
                  [
                    34.0455,
                    -45.4183
                  ],
                  [
                    34.0455,
                    -43.0183
                  ],
                  [
                    32.2455,
                    -43.0183
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  32.2455,
                  -45.4183
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    32.2455,
                    -45.4183
                  ],
                  [
                    32.2455,
                    -43.0183
                  ],
                  [
                    34.0455,
                    -43.0183
                  ],
                  [
                    34.0455,
                    -45.4183
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      32.5955,
                      -44.0683
                    ],
                    [
                      32.6032,
                      -44.1066
                    ],
                    [
                      32.6248,
                      -44.139
                    ],
                    [
                      32.6573,
                      -44.1607
                    ],
                    [
                      32.6955,
                      -44.1683
                    ],
                    [
                      32.7338,
                      -44.1607
                    ],
                    [
                      32.7663,
                      -44.139
                    ],
                    [
                      32.7879,
                      -44.1066
                    ],
                    [
                      32.7955,
                      -44.0683
                    ],
                    [
                      32.7879,
                      -44.03
                    ],
                    [
                      32.7663,
                      -43.9976
                    ],
                    [
                      32.7338,
                      -43.9759
                    ],
                    [
                      32.6955,
                      -43.9683
                    ],
                    [
                      32.6573,
                      -43.9759
                    ],
                    [
                      32.6248,
                      -43.9976
                    ],
                    [
                      32.6032,
                      -44.03
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.4955,
                      -44.0683
                    ],
                    [
                      32.4879,
                      -44.1066
                    ],
                    [
                      32.4663,
                      -44.139
                    ],
                    [
                      32.4338,
                      -44.1607
                    ],
                    [
                      32.3955,
                      -44.1683
                    ],
                    [
                      32.3573,
                      -44.1607
                    ],
                    [
                      32.3248,
                      -44.139
                    ],
                    [
                      32.3032,
                      -44.1066
                    ],
                    [
                      32.2955,
                      -44.0683
                    ],
                    [
                      32.3032,
                      -44.03
                    ],
                    [
                      32.3248,
                      -43.9976
                    ],
                    [
                      32.3573,
                      -43.9759
                    ],
                    [
                      32.3955,
                      -43.9683
                    ],
                    [
                      32.4338,
                      -43.9759
                    ],
                    [
                      32.4663,
                      -43.9976
                    ],
                    [
                      32.4879,
                      -44.03
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.5955,
                      -43.7683
                    ],
                    [
                      32.6032,
                      -43.73
                    ],
                    [
                      32.6248,
                      -43.6976
                    ],
                    [
                      32.6573,
                      -43.6759
                    ],
                    [
                      32.6955,
                      -43.6683
                    ],
                    [
                      32.7338,
                      -43.6759
                    ],
                    [
                      32.7663,
                      -43.6976
                    ],
                    [
                      32.7879,
                      -43.73
                    ],
                    [
                      32.7955,
                      -43.7683
                    ],
                    [
                      32.7879,
                      -43.8066
                    ],
                    [
                      32.7663,
                      -43.839
                    ],
                    [
                      32.7338,
                      -43.8607
                    ],
                    [
                      32.6955,
                      -43.8683
                    ],
                    [
                      32.6573,
                      -43.8607
                    ],
                    [
                      32.6248,
                      -43.839
                    ],
                    [
                      32.6032,
                      -43.8066
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.4955,
                      -43.7683
                    ],
                    [
                      32.4879,
                      -43.73
                    ],
                    [
                      32.4663,
                      -43.6976
                    ],
                    [
                      32.4338,
                      -43.6759
                    ],
                    [
                      32.3955,
                      -43.6683
                    ],
                    [
                      32.3573,
                      -43.6759
                    ],
                    [
                      32.3248,
                      -43.6976
                    ],
                    [
                      32.3032,
                      -43.73
                    ],
                    [
                      32.2955,
                      -43.7683
                    ],
                    [
                      32.3032,
                      -43.8066
                    ],
                    [
                      32.3248,
                      -43.839
                    ],
                    [
                      32.3573,
                      -43.8607
                    ],
                    [
                      32.3955,
                      -43.8683
                    ],
                    [
                      32.4338,
                      -43.8607
                    ],
                    [
                      32.4663,
                      -43.839
                    ],
                    [
                      32.4879,
                      -43.8066
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      32.3281,
                      -44.4986
                    ],
                    [
                      32.3281,
                      -44.3086
                    ],
                    [
                      32.3304,
                      -44.2969
                    ],
                    [
                      32.3369,
                      -44.2874
                    ],
                    [
                      32.3464,
                      -44.2809
                    ],
                    [
                      32.3582,
                      -44.2785
                    ],
                    [
                      32.6692,
                      -44.2785
                    ],
                    [
                      32.7187,
                      -44.2785
                    ],
                    [
                      32.7304,
                      -44.2809
                    ],
                    [
                      32.7399,
                      -44.2874
                    ],
                    [
                      32.7464,
                      -44.2969
                    ],
                    [
                      32.7488,
                      -44.3086
                    ],
                    [
                      32.7488,
                      -44.728
                    ],
                    [
                      32.7464,
                      -44.7397
                    ],
                    [
                      32.7399,
                      -44.7493
                    ],
                    [
                      32.7304,
                      -44.7557
                    ],
                    [
                      32.7187,
                      -44.7581
                    ],
                    [
                      32.6692,
                      -44.7581
                    ],
                    [
                      32.3582,
                      -44.7581
                    ],
                    [
                      32.3464,
                      -44.7557
                    ],
                    [
                      32.3369,
                      -44.7493
                    ],
                    [
                      32.3304,
                      -44.7397
                    ],
                    [
                      32.3281,
                      -44.728
                    ],
                    [
                      32.3281,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.2455,
                      -43.6183
                    ],
                    [
                      32.8455,
                      -43.6183
                    ],
                    [
                      32.8455,
                      -43.0183
                    ],
                    [
                      32.2455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.2455,
                      -45.4183
                    ],
                    [
                      32.8455,
                      -45.4183
                    ],
                    [
                      32.8455,
                      -44.8183
                    ],
                    [
                      32.2455,
                      -44.8183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.8455,
                      -44.8183
                    ],
                    [
                      32.8455,
                      -44.2183
                    ],
                    [
                      32.2455,
                      -44.2183
                    ],
                    [
                      32.2455,
                      -44.8183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.486,
                      -44.4986
                    ],
                    [
                      32.2455,
                      -44.4986
                    ],
                    [
                      32.2455,
                      -44.538
                    ],
                    [
                      32.486,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.2455,
                      -44.2183
                    ],
                    [
                      32.8455,
                      -44.2183
                    ],
                    [
                      32.8455,
                      -43.6183
                    ],
                    [
                      32.2455,
                      -43.6183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.8455,
                      -43.6183
                    ],
                    [
                      33.4455,
                      -43.6183
                    ],
                    [
                      33.4455,
                      -43.0183
                    ],
                    [
                      32.8455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      33.4455,
                      -43.6183
                    ],
                    [
                      34.0455,
                      -43.6183
                    ],
                    [
                      34.0455,
                      -43.0183
                    ],
                    [
                      33.4455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.6589,
                      -43.3683
                    ],
                    [
                      33.8322,
                      -43.2683
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.8322,
                      -43.3683
                    ],
                    [
                      33.6589,
                      -43.2683
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.7455,
                      -43.4183
                    ],
                    [
                      33.7455,
                      -43.2183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.4455,
                      -43.5433
                    ],
                    [
                      34.0455,
                      -43.5433
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    35.3205,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -46.6183
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  34.7205,
                  -46.6183
                ],
                width: 1.35,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    34.7205,
                    -46.6183
                  ],
                  [
                    36.0705,
                    -46.6183
                  ],
                  [
                    36.0705,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -43.0183
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  34.7205,
                  -46.6183
                ],
                width: 0.6,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    34.7205,
                    -46.6183
                  ],
                  [
                    35.3205,
                    -46.6183
                  ],
                  [
                    35.3205,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -43.0183
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      35.3205,
                      -43.6183
                    ],
                    [
                      35.3205,
                      -43.0183
                    ],
                    [
                      34.7205,
                      -43.0183
                    ],
                    [
                      34.7205,
                      -43.6183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.0705,
                      -43.4049
                    ],
                    [
                      34.9705,
                      -43.2317
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.0705,
                      -43.2317
                    ],
                    [
                      34.9705,
                      -43.4049
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.1205,
                      -43.3183
                    ],
                    [
                      34.9205,
                      -43.3183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.2455,
                      -43.6183
                    ],
                    [
                      35.2455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -45.4183
                    ],
                    [
                      35.3205,
                      -45.4183
                    ],
                    [
                      35.3205,
                      -44.8183
                    ],
                    [
                      34.7205,
                      -44.8183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      35.3205,
                      -46.0183
                    ],
                    [
                      35.3205,
                      -45.4183
                    ],
                    [
                      34.7205,
                      -45.4183
                    ],
                    [
                      34.7205,
                      -46.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -46.6183
                    ],
                    [
                      35.3205,
                      -46.6183
                    ],
                    [
                      35.3205,
                      -46.0183
                    ],
                    [
                      34.7205,
                      -46.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -44.8183
                    ],
                    [
                      35.3205,
                      -44.8183
                    ],
                    [
                      35.3205,
                      -44.2183
                    ],
                    [
                      34.7205,
                      -44.2183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -44.2183
                    ],
                    [
                      35.3205,
                      -44.2183
                    ],
                    [
                      35.3205,
                      -43.6183
                    ],
                    [
                      34.7205,
                      -43.6183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.961,
                      -44.4986
                    ],
                    [
                      34.7205,
                      -44.4986
                    ],
                    [
                      34.7205,
                      -44.538
                    ],
                    [
                      34.961,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      34.8031,
                      -44.4986
                    ],
                    [
                      34.8031,
                      -44.3086
                    ],
                    [
                      34.8054,
                      -44.2969
                    ],
                    [
                      34.8119,
                      -44.2874
                    ],
                    [
                      34.8214,
                      -44.2809
                    ],
                    [
                      34.8332,
                      -44.2785
                    ],
                    [
                      35.1442,
                      -44.2785
                    ],
                    [
                      35.1937,
                      -44.2785
                    ],
                    [
                      35.2054,
                      -44.2809
                    ],
                    [
                      35.2149,
                      -44.2874
                    ],
                    [
                      35.2214,
                      -44.2969
                    ],
                    [
                      35.2238,
                      -44.3086
                    ],
                    [
                      35.2238,
                      -44.728
                    ],
                    [
                      35.2214,
                      -44.7397
                    ],
                    [
                      35.2149,
                      -44.7493
                    ],
                    [
                      35.2054,
                      -44.7557
                    ],
                    [
                      35.1937,
                      -44.7581
                    ],
                    [
                      35.1442,
                      -44.7581
                    ],
                    [
                      34.8332,
                      -44.7581
                    ],
                    [
                      34.8214,
                      -44.7557
                    ],
                    [
                      34.8119,
                      -44.7493
                    ],
                    [
                      34.8054,
                      -44.7397
                    ],
                    [
                      34.8031,
                      -44.728
                    ],
                    [
                      34.8031,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      35.0705,
                      -46.1683
                    ],
                    [
                      35.0782,
                      -46.13
                    ],
                    [
                      35.0998,
                      -46.0976
                    ],
                    [
                      35.1323,
                      -46.0759
                    ],
                    [
                      35.1705,
                      -46.0683
                    ],
                    [
                      35.2088,
                      -46.0759
                    ],
                    [
                      35.2413,
                      -46.0976
                    ],
                    [
                      35.2629,
                      -46.13
                    ],
                    [
                      35.2705,
                      -46.1683
                    ],
                    [
                      35.2629,
                      -46.2066
                    ],
                    [
                      35.2413,
                      -46.239
                    ],
                    [
                      35.2088,
                      -46.2607
                    ],
                    [
                      35.1705,
                      -46.2683
                    ],
                    [
                      35.1323,
                      -46.2607
                    ],
                    [
                      35.0998,
                      -46.239
                    ],
                    [
                      35.0782,
                      -46.2066
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.9705,
                      -46.1683
                    ],
                    [
                      34.9629,
                      -46.13
                    ],
                    [
                      34.9413,
                      -46.0976
                    ],
                    [
                      34.9088,
                      -46.0759
                    ],
                    [
                      34.8705,
                      -46.0683
                    ],
                    [
                      34.8323,
                      -46.0759
                    ],
                    [
                      34.7998,
                      -46.0976
                    ],
                    [
                      34.7782,
                      -46.13
                    ],
                    [
                      34.7705,
                      -46.1683
                    ],
                    [
                      34.7782,
                      -46.2066
                    ],
                    [
                      34.7998,
                      -46.239
                    ],
                    [
                      34.8323,
                      -46.2607
                    ],
                    [
                      34.8705,
                      -46.2683
                    ],
                    [
                      34.9088,
                      -46.2607
                    ],
                    [
                      34.9413,
                      -46.239
                    ],
                    [
                      34.9629,
                      -46.2066
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.9705,
                      -46.4683
                    ],
                    [
                      34.9629,
                      -46.5066
                    ],
                    [
                      34.9413,
                      -46.539
                    ],
                    [
                      34.9088,
                      -46.5607
                    ],
                    [
                      34.8705,
                      -46.5683
                    ],
                    [
                      34.8323,
                      -46.5607
                    ],
                    [
                      34.7998,
                      -46.539
                    ],
                    [
                      34.7782,
                      -46.5066
                    ],
                    [
                      34.7705,
                      -46.4683
                    ],
                    [
                      34.7782,
                      -46.43
                    ],
                    [
                      34.7998,
                      -46.3976
                    ],
                    [
                      34.8323,
                      -46.3759
                    ],
                    [
                      34.8705,
                      -46.3683
                    ],
                    [
                      34.9088,
                      -46.3759
                    ],
                    [
                      34.9413,
                      -46.3976
                    ],
                    [
                      34.9629,
                      -46.43
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      35.0705,
                      -46.4683
                    ],
                    [
                      35.0782,
                      -46.5066
                    ],
                    [
                      35.0998,
                      -46.539
                    ],
                    [
                      35.1323,
                      -46.5607
                    ],
                    [
                      35.1705,
                      -46.5683
                    ],
                    [
                      35.2088,
                      -46.5607
                    ],
                    [
                      35.2413,
                      -46.539
                    ],
                    [
                      35.2629,
                      -46.5066
                    ],
                    [
                      35.2705,
                      -46.4683
                    ],
                    [
                      35.2629,
                      -46.43
                    ],
                    [
                      35.2413,
                      -46.3976
                    ],
                    [
                      35.2088,
                      -46.3759
                    ],
                    [
                      35.1705,
                      -46.3683
                    ],
                    [
                      35.1323,
                      -46.3759
                    ],
                    [
                      35.0998,
                      -46.3976
                    ],
                    [
                      35.0782,
                      -46.43
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Kitchen_Kitchen230",
      apartmentType: 3,
      category: "Kitchen",
      furnitureName: "Kitchen230",
      pieces: [
        {
          id: "kitchen",
          name: "Kitchen",
          apartmentType: 3,
          category: "Kitchen",
          furnitureName: "Kitchen230",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    31.6455,
                    -45.4183
                  ],
                  [
                    31.6455,
                    -43.1183
                  ],
                  [
                    29.8455,
                    -43.1183
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  31.6455,
                  -45.4183
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    31.6455,
                    -45.4183
                  ],
                  [
                    31.6455,
                    -43.1183
                  ],
                  [
                    29.8455,
                    -43.1183
                  ],
                  [
                    29.8455,
                    -45.4183
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  31.6455,
                  -45.4183
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    31.6455,
                    -45.4183
                  ],
                  [
                    31.6455,
                    -43.1183
                  ],
                  [
                    29.8455,
                    -43.1183
                  ],
                  [
                    29.8455,
                    -45.4183
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      31.2955,
                      -44.12455
                    ],
                    [
                      31.2879,
                      -44.161254
                    ],
                    [
                      31.2663,
                      -44.192304
                    ],
                    [
                      31.2338,
                      -44.2131
                    ],
                    [
                      31.1955,
                      -44.220383
                    ],
                    [
                      31.1573,
                      -44.2131
                    ],
                    [
                      31.1248,
                      -44.192304
                    ],
                    [
                      31.1032,
                      -44.161254
                    ],
                    [
                      31.0955,
                      -44.12455
                    ],
                    [
                      31.1032,
                      -44.087846
                    ],
                    [
                      31.1248,
                      -44.056796
                    ],
                    [
                      31.1573,
                      -44.036
                    ],
                    [
                      31.1955,
                      -44.028717
                    ],
                    [
                      31.2338,
                      -44.036
                    ],
                    [
                      31.2663,
                      -44.056796
                    ],
                    [
                      31.2879,
                      -44.087846
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.3955,
                      -44.12455
                    ],
                    [
                      31.4032,
                      -44.161254
                    ],
                    [
                      31.4248,
                      -44.192304
                    ],
                    [
                      31.4573,
                      -44.2131
                    ],
                    [
                      31.4955,
                      -44.220383
                    ],
                    [
                      31.5338,
                      -44.2131
                    ],
                    [
                      31.5663,
                      -44.192304
                    ],
                    [
                      31.5879,
                      -44.161254
                    ],
                    [
                      31.5955,
                      -44.12455
                    ],
                    [
                      31.5879,
                      -44.087846
                    ],
                    [
                      31.5663,
                      -44.056796
                    ],
                    [
                      31.5338,
                      -44.036
                    ],
                    [
                      31.4955,
                      -44.028717
                    ],
                    [
                      31.4573,
                      -44.036
                    ],
                    [
                      31.4248,
                      -44.056796
                    ],
                    [
                      31.4032,
                      -44.087846
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.2955,
                      -43.83705
                    ],
                    [
                      31.2879,
                      -43.800346
                    ],
                    [
                      31.2663,
                      -43.769296
                    ],
                    [
                      31.2338,
                      -43.7485
                    ],
                    [
                      31.1955,
                      -43.741217
                    ],
                    [
                      31.1573,
                      -43.7485
                    ],
                    [
                      31.1248,
                      -43.769296
                    ],
                    [
                      31.1032,
                      -43.800346
                    ],
                    [
                      31.0955,
                      -43.83705
                    ],
                    [
                      31.1032,
                      -43.873754
                    ],
                    [
                      31.1248,
                      -43.904804
                    ],
                    [
                      31.1573,
                      -43.9256
                    ],
                    [
                      31.1955,
                      -43.932883
                    ],
                    [
                      31.2338,
                      -43.9256
                    ],
                    [
                      31.2663,
                      -43.904804
                    ],
                    [
                      31.2879,
                      -43.873754
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.3955,
                      -43.83705
                    ],
                    [
                      31.4032,
                      -43.800346
                    ],
                    [
                      31.4248,
                      -43.769296
                    ],
                    [
                      31.4573,
                      -43.7485
                    ],
                    [
                      31.4955,
                      -43.741217
                    ],
                    [
                      31.5338,
                      -43.7485
                    ],
                    [
                      31.5663,
                      -43.769296
                    ],
                    [
                      31.5879,
                      -43.800346
                    ],
                    [
                      31.5955,
                      -43.83705
                    ],
                    [
                      31.5879,
                      -43.873754
                    ],
                    [
                      31.5663,
                      -43.904804
                    ],
                    [
                      31.5338,
                      -43.9256
                    ],
                    [
                      31.4955,
                      -43.932883
                    ],
                    [
                      31.4573,
                      -43.9256
                    ],
                    [
                      31.4248,
                      -43.904804
                    ],
                    [
                      31.4032,
                      -43.873754
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      31.563,
                      -44.536921
                    ],
                    [
                      31.563,
                      -44.354838
                    ],
                    [
                      31.5607,
                      -44.343625
                    ],
                    [
                      31.5542,
                      -44.334521
                    ],
                    [
                      31.5447,
                      -44.328292
                    ],
                    [
                      31.5329,
                      -44.325992
                    ],
                    [
                      31.2219,
                      -44.325992
                    ],
                    [
                      31.1724,
                      -44.325992
                    ],
                    [
                      31.1607,
                      -44.328292
                    ],
                    [
                      31.1512,
                      -44.334521
                    ],
                    [
                      31.1447,
                      -44.343625
                    ],
                    [
                      31.1423,
                      -44.354838
                    ],
                    [
                      31.1423,
                      -44.756763
                    ],
                    [
                      31.1447,
                      -44.767975
                    ],
                    [
                      31.1512,
                      -44.777175
                    ],
                    [
                      31.1607,
                      -44.783308
                    ],
                    [
                      31.1724,
                      -44.785608
                    ],
                    [
                      31.2219,
                      -44.785608
                    ],
                    [
                      31.5329,
                      -44.785608
                    ],
                    [
                      31.5447,
                      -44.783308
                    ],
                    [
                      31.5542,
                      -44.777175
                    ],
                    [
                      31.5607,
                      -44.767975
                    ],
                    [
                      31.563,
                      -44.756763
                    ],
                    [
                      31.563,
                      -44.574679
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.6455,
                      -43.6933
                    ],
                    [
                      31.0455,
                      -43.6933
                    ],
                    [
                      31.0455,
                      -43.1183
                    ],
                    [
                      31.6455,
                      -43.1183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.6455,
                      -45.4183
                    ],
                    [
                      31.0455,
                      -45.4183
                    ],
                    [
                      31.0455,
                      -44.8433
                    ],
                    [
                      31.6455,
                      -44.8433
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.0455,
                      -44.8433
                    ],
                    [
                      31.0455,
                      -44.2683
                    ],
                    [
                      31.6455,
                      -44.2683
                    ],
                    [
                      31.6455,
                      -44.8433
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.4051,
                      -44.536921
                    ],
                    [
                      31.6455,
                      -44.536921
                    ],
                    [
                      31.6455,
                      -44.574679
                    ],
                    [
                      31.4051,
                      -44.574679
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.6455,
                      -44.2683
                    ],
                    [
                      31.0455,
                      -44.2683
                    ],
                    [
                      31.0455,
                      -43.6933
                    ],
                    [
                      31.6455,
                      -43.6933
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.0455,
                      -43.6933
                    ],
                    [
                      30.4455,
                      -43.6933
                    ],
                    [
                      30.4455,
                      -43.1183
                    ],
                    [
                      31.0455,
                      -43.1183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.4455,
                      -43.6933
                    ],
                    [
                      29.8455,
                      -43.6933
                    ],
                    [
                      29.8455,
                      -43.1183
                    ],
                    [
                      30.4455,
                      -43.1183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.2322,
                      -43.453717
                    ],
                    [
                      30.0589,
                      -43.357883
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.0589,
                      -43.453717
                    ],
                    [
                      30.2322,
                      -43.357883
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.1455,
                      -43.501633
                    ],
                    [
                      30.1455,
                      -43.309967
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.4455,
                      -43.621425
                    ],
                    [
                      29.8455,
                      -43.621425
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    34.0455,
                    -43.0183
                  ],
                  [
                    32.2455,
                    -43.0183
                  ],
                  [
                    32.2455,
                    -45.3183
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  32.2455,
                  -45.3183
                ],
                width: 1.8,
                height: 2.3,
                rotation: 0,
                points: [
                  [
                    32.2455,
                    -45.3183
                  ],
                  [
                    34.0455,
                    -45.3183
                  ],
                  [
                    34.0455,
                    -43.0183
                  ],
                  [
                    32.2455,
                    -43.0183
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  32.2455,
                  -45.3183
                ],
                width: 2.4,
                height: 1.8,
                rotation: 90,
                points: [
                  [
                    32.2455,
                    -45.3183
                  ],
                  [
                    32.2455,
                    -43.0183
                  ],
                  [
                    34.0455,
                    -43.0183
                  ],
                  [
                    34.0455,
                    -45.3183
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      32.5955,
                      -44.02455
                    ],
                    [
                      32.6032,
                      -44.061254
                    ],
                    [
                      32.6248,
                      -44.092304
                    ],
                    [
                      32.6573,
                      -44.1131
                    ],
                    [
                      32.6955,
                      -44.120383
                    ],
                    [
                      32.7338,
                      -44.1131
                    ],
                    [
                      32.7663,
                      -44.092304
                    ],
                    [
                      32.7879,
                      -44.061254
                    ],
                    [
                      32.7955,
                      -44.02455
                    ],
                    [
                      32.7879,
                      -43.987846
                    ],
                    [
                      32.7663,
                      -43.956796
                    ],
                    [
                      32.7338,
                      -43.936
                    ],
                    [
                      32.6955,
                      -43.928717
                    ],
                    [
                      32.6573,
                      -43.936
                    ],
                    [
                      32.6248,
                      -43.956796
                    ],
                    [
                      32.6032,
                      -43.987846
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.4955,
                      -44.02455
                    ],
                    [
                      32.4879,
                      -44.061254
                    ],
                    [
                      32.4663,
                      -44.092304
                    ],
                    [
                      32.4338,
                      -44.1131
                    ],
                    [
                      32.3955,
                      -44.120383
                    ],
                    [
                      32.3573,
                      -44.1131
                    ],
                    [
                      32.3248,
                      -44.092304
                    ],
                    [
                      32.3032,
                      -44.061254
                    ],
                    [
                      32.2955,
                      -44.02455
                    ],
                    [
                      32.3032,
                      -43.987846
                    ],
                    [
                      32.3248,
                      -43.956796
                    ],
                    [
                      32.3573,
                      -43.936
                    ],
                    [
                      32.3955,
                      -43.928717
                    ],
                    [
                      32.4338,
                      -43.936
                    ],
                    [
                      32.4663,
                      -43.956796
                    ],
                    [
                      32.4879,
                      -43.987846
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.5955,
                      -43.73705
                    ],
                    [
                      32.6032,
                      -43.700346
                    ],
                    [
                      32.6248,
                      -43.669296
                    ],
                    [
                      32.6573,
                      -43.6485
                    ],
                    [
                      32.6955,
                      -43.641217
                    ],
                    [
                      32.7338,
                      -43.6485
                    ],
                    [
                      32.7663,
                      -43.669296
                    ],
                    [
                      32.7879,
                      -43.700346
                    ],
                    [
                      32.7955,
                      -43.73705
                    ],
                    [
                      32.7879,
                      -43.773754
                    ],
                    [
                      32.7663,
                      -43.804804
                    ],
                    [
                      32.7338,
                      -43.8256
                    ],
                    [
                      32.6955,
                      -43.832883
                    ],
                    [
                      32.6573,
                      -43.8256
                    ],
                    [
                      32.6248,
                      -43.804804
                    ],
                    [
                      32.6032,
                      -43.773754
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.4955,
                      -43.73705
                    ],
                    [
                      32.4879,
                      -43.700346
                    ],
                    [
                      32.4663,
                      -43.669296
                    ],
                    [
                      32.4338,
                      -43.6485
                    ],
                    [
                      32.3955,
                      -43.641217
                    ],
                    [
                      32.3573,
                      -43.6485
                    ],
                    [
                      32.3248,
                      -43.669296
                    ],
                    [
                      32.3032,
                      -43.700346
                    ],
                    [
                      32.2955,
                      -43.73705
                    ],
                    [
                      32.3032,
                      -43.773754
                    ],
                    [
                      32.3248,
                      -43.804804
                    ],
                    [
                      32.3573,
                      -43.8256
                    ],
                    [
                      32.3955,
                      -43.832883
                    ],
                    [
                      32.4338,
                      -43.8256
                    ],
                    [
                      32.4663,
                      -43.804804
                    ],
                    [
                      32.4879,
                      -43.773754
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      32.3281,
                      -44.436921
                    ],
                    [
                      32.3281,
                      -44.254838
                    ],
                    [
                      32.3304,
                      -44.243625
                    ],
                    [
                      32.3369,
                      -44.234521
                    ],
                    [
                      32.3464,
                      -44.228292
                    ],
                    [
                      32.3582,
                      -44.225992
                    ],
                    [
                      32.6692,
                      -44.225992
                    ],
                    [
                      32.7187,
                      -44.225992
                    ],
                    [
                      32.7304,
                      -44.228292
                    ],
                    [
                      32.7399,
                      -44.234521
                    ],
                    [
                      32.7464,
                      -44.243625
                    ],
                    [
                      32.7488,
                      -44.254838
                    ],
                    [
                      32.7488,
                      -44.656762
                    ],
                    [
                      32.7464,
                      -44.667975
                    ],
                    [
                      32.7399,
                      -44.677175
                    ],
                    [
                      32.7304,
                      -44.683308
                    ],
                    [
                      32.7187,
                      -44.685608
                    ],
                    [
                      32.6692,
                      -44.685608
                    ],
                    [
                      32.3582,
                      -44.685608
                    ],
                    [
                      32.3464,
                      -44.683308
                    ],
                    [
                      32.3369,
                      -44.677175
                    ],
                    [
                      32.3304,
                      -44.667975
                    ],
                    [
                      32.3281,
                      -44.656762
                    ],
                    [
                      32.3281,
                      -44.474679
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.2455,
                      -43.5933
                    ],
                    [
                      32.8455,
                      -43.5933
                    ],
                    [
                      32.8455,
                      -43.0183
                    ],
                    [
                      32.2455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.2455,
                      -45.3183
                    ],
                    [
                      32.8455,
                      -45.3183
                    ],
                    [
                      32.8455,
                      -44.7433
                    ],
                    [
                      32.2455,
                      -44.7433
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.8455,
                      -44.7433
                    ],
                    [
                      32.8455,
                      -44.1683
                    ],
                    [
                      32.2455,
                      -44.1683
                    ],
                    [
                      32.2455,
                      -44.7433
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.486,
                      -44.436921
                    ],
                    [
                      32.2455,
                      -44.436921
                    ],
                    [
                      32.2455,
                      -44.474679
                    ],
                    [
                      32.486,
                      -44.474679
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.2455,
                      -44.1683
                    ],
                    [
                      32.8455,
                      -44.1683
                    ],
                    [
                      32.8455,
                      -43.5933
                    ],
                    [
                      32.2455,
                      -43.5933
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.8455,
                      -43.5933
                    ],
                    [
                      33.4455,
                      -43.5933
                    ],
                    [
                      33.4455,
                      -43.0183
                    ],
                    [
                      32.8455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      33.4455,
                      -43.5933
                    ],
                    [
                      34.0455,
                      -43.5933
                    ],
                    [
                      34.0455,
                      -43.0183
                    ],
                    [
                      33.4455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.6589,
                      -43.353717
                    ],
                    [
                      33.8322,
                      -43.257883
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.8322,
                      -43.353717
                    ],
                    [
                      33.6589,
                      -43.257883
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.7455,
                      -43.401633
                    ],
                    [
                      33.7455,
                      -43.209967
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      33.4455,
                      -43.521425
                    ],
                    [
                      34.0455,
                      -43.521425
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    35.3205,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -46.6183
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  34.7205,
                  -46.6183
                ],
                width: 1.35,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    34.7205,
                    -46.6183
                  ],
                  [
                    36.0705,
                    -46.6183
                  ],
                  [
                    36.0705,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -43.0183
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  34.7205,
                  -46.6183
                ],
                width: 0.6,
                height: 3.6,
                rotation: -0,
                points: [
                  [
                    34.7205,
                    -46.6183
                  ],
                  [
                    35.3205,
                    -46.6183
                  ],
                  [
                    35.3205,
                    -43.0183
                  ],
                  [
                    34.7205,
                    -43.0183
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      35.3205,
                      -43.6183
                    ],
                    [
                      35.3205,
                      -43.0183
                    ],
                    [
                      34.7205,
                      -43.0183
                    ],
                    [
                      34.7205,
                      -43.6183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.0705,
                      -43.4049
                    ],
                    [
                      34.9705,
                      -43.2317
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.0705,
                      -43.2317
                    ],
                    [
                      34.9705,
                      -43.4049
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.1205,
                      -43.3183
                    ],
                    [
                      34.9205,
                      -43.3183
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      35.2455,
                      -43.6183
                    ],
                    [
                      35.2455,
                      -43.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -45.4183
                    ],
                    [
                      35.3205,
                      -45.4183
                    ],
                    [
                      35.3205,
                      -44.8183
                    ],
                    [
                      34.7205,
                      -44.8183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      35.3205,
                      -46.0183
                    ],
                    [
                      35.3205,
                      -45.4183
                    ],
                    [
                      34.7205,
                      -45.4183
                    ],
                    [
                      34.7205,
                      -46.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -46.6183
                    ],
                    [
                      35.3205,
                      -46.6183
                    ],
                    [
                      35.3205,
                      -46.0183
                    ],
                    [
                      34.7205,
                      -46.0183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -44.8183
                    ],
                    [
                      35.3205,
                      -44.8183
                    ],
                    [
                      35.3205,
                      -44.2183
                    ],
                    [
                      34.7205,
                      -44.2183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.7205,
                      -44.2183
                    ],
                    [
                      35.3205,
                      -44.2183
                    ],
                    [
                      35.3205,
                      -43.6183
                    ],
                    [
                      34.7205,
                      -43.6183
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.961,
                      -44.4986
                    ],
                    [
                      34.7205,
                      -44.4986
                    ],
                    [
                      34.7205,
                      -44.538
                    ],
                    [
                      34.961,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      34.8031,
                      -44.4986
                    ],
                    [
                      34.8031,
                      -44.3086
                    ],
                    [
                      34.8054,
                      -44.2969
                    ],
                    [
                      34.8119,
                      -44.2874
                    ],
                    [
                      34.8214,
                      -44.2809
                    ],
                    [
                      34.8332,
                      -44.2785
                    ],
                    [
                      35.1442,
                      -44.2785
                    ],
                    [
                      35.1937,
                      -44.2785
                    ],
                    [
                      35.2054,
                      -44.2809
                    ],
                    [
                      35.2149,
                      -44.2874
                    ],
                    [
                      35.2214,
                      -44.2969
                    ],
                    [
                      35.2238,
                      -44.3086
                    ],
                    [
                      35.2238,
                      -44.728
                    ],
                    [
                      35.2214,
                      -44.7397
                    ],
                    [
                      35.2149,
                      -44.7493
                    ],
                    [
                      35.2054,
                      -44.7557
                    ],
                    [
                      35.1937,
                      -44.7581
                    ],
                    [
                      35.1442,
                      -44.7581
                    ],
                    [
                      34.8332,
                      -44.7581
                    ],
                    [
                      34.8214,
                      -44.7557
                    ],
                    [
                      34.8119,
                      -44.7493
                    ],
                    [
                      34.8054,
                      -44.7397
                    ],
                    [
                      34.8031,
                      -44.728
                    ],
                    [
                      34.8031,
                      -44.538
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      35.0705,
                      -46.1683
                    ],
                    [
                      35.0782,
                      -46.13
                    ],
                    [
                      35.0998,
                      -46.0976
                    ],
                    [
                      35.1323,
                      -46.0759
                    ],
                    [
                      35.1705,
                      -46.0683
                    ],
                    [
                      35.2088,
                      -46.0759
                    ],
                    [
                      35.2413,
                      -46.0976
                    ],
                    [
                      35.2629,
                      -46.13
                    ],
                    [
                      35.2705,
                      -46.1683
                    ],
                    [
                      35.2629,
                      -46.2066
                    ],
                    [
                      35.2413,
                      -46.239
                    ],
                    [
                      35.2088,
                      -46.2607
                    ],
                    [
                      35.1705,
                      -46.2683
                    ],
                    [
                      35.1323,
                      -46.2607
                    ],
                    [
                      35.0998,
                      -46.239
                    ],
                    [
                      35.0782,
                      -46.2066
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.9705,
                      -46.1683
                    ],
                    [
                      34.9629,
                      -46.13
                    ],
                    [
                      34.9413,
                      -46.0976
                    ],
                    [
                      34.9088,
                      -46.0759
                    ],
                    [
                      34.8705,
                      -46.0683
                    ],
                    [
                      34.8323,
                      -46.0759
                    ],
                    [
                      34.7998,
                      -46.0976
                    ],
                    [
                      34.7782,
                      -46.13
                    ],
                    [
                      34.7705,
                      -46.1683
                    ],
                    [
                      34.7782,
                      -46.2066
                    ],
                    [
                      34.7998,
                      -46.239
                    ],
                    [
                      34.8323,
                      -46.2607
                    ],
                    [
                      34.8705,
                      -46.2683
                    ],
                    [
                      34.9088,
                      -46.2607
                    ],
                    [
                      34.9413,
                      -46.239
                    ],
                    [
                      34.9629,
                      -46.2066
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      34.9705,
                      -46.4683
                    ],
                    [
                      34.9629,
                      -46.5066
                    ],
                    [
                      34.9413,
                      -46.539
                    ],
                    [
                      34.9088,
                      -46.5607
                    ],
                    [
                      34.8705,
                      -46.5683
                    ],
                    [
                      34.8323,
                      -46.5607
                    ],
                    [
                      34.7998,
                      -46.539
                    ],
                    [
                      34.7782,
                      -46.5066
                    ],
                    [
                      34.7705,
                      -46.4683
                    ],
                    [
                      34.7782,
                      -46.43
                    ],
                    [
                      34.7998,
                      -46.3976
                    ],
                    [
                      34.8323,
                      -46.3759
                    ],
                    [
                      34.8705,
                      -46.3683
                    ],
                    [
                      34.9088,
                      -46.3759
                    ],
                    [
                      34.9413,
                      -46.3976
                    ],
                    [
                      34.9629,
                      -46.43
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      35.0705,
                      -46.4683
                    ],
                    [
                      35.0782,
                      -46.5066
                    ],
                    [
                      35.0998,
                      -46.539
                    ],
                    [
                      35.1323,
                      -46.5607
                    ],
                    [
                      35.1705,
                      -46.5683
                    ],
                    [
                      35.2088,
                      -46.5607
                    ],
                    [
                      35.2413,
                      -46.539
                    ],
                    [
                      35.2629,
                      -46.5066
                    ],
                    [
                      35.2705,
                      -46.4683
                    ],
                    [
                      35.2629,
                      -46.43
                    ],
                    [
                      35.2413,
                      -46.3976
                    ],
                    [
                      35.2088,
                      -46.3759
                    ],
                    [
                      35.1705,
                      -46.3683
                    ],
                    [
                      35.1323,
                      -46.3759
                    ],
                    [
                      35.0998,
                      -46.3976
                    ],
                    [
                      35.0782,
                      -46.43
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Livingroom_Dining",
      apartmentType: 3,
      category: "Livingroom",
      furnitureName: "Dining",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 3,
          category: "Livingroom",
          furnitureName: "Dining",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    30.0388,
                    -50.7076
                  ],
                  [
                    27.6388,
                    -50.7076
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  27.6388,
                  -52.8076
                ],
                width: 2.4,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    27.6388,
                    -52.8076
                  ],
                  [
                    30.0388,
                    -52.8076
                  ],
                  [
                    30.0388,
                    -50.7076
                  ],
                  [
                    27.6388,
                    -50.7076
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  28.1388,
                  -52.3076
                ],
                width: 1.4,
                height: 1.6,
                rotation: -0,
                points: [
                  [
                    28.1388,
                    -52.3076
                  ],
                  [
                    29.5388,
                    -52.3076
                  ],
                  [
                    29.5388,
                    -50.7076
                  ],
                  [
                    28.1388,
                    -50.7076
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      29.2388,
                      -50.9076
                    ],
                    [
                      29.2388,
                      -51.3076
                    ],
                    [
                      29.5388,
                      -51.3076
                    ],
                    [
                      29.5388,
                      -50.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.4888,
                      -50.9076
                    ],
                    [
                      29.4888,
                      -51.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.4388,
                      -50.9076
                    ],
                    [
                      28.4388,
                      -51.3076
                    ],
                    [
                      28.1388,
                      -51.3076
                    ],
                    [
                      28.1388,
                      -50.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.1888,
                      -50.9076
                    ],
                    [
                      28.1888,
                      -51.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.2388,
                      -51.5076
                    ],
                    [
                      29.2388,
                      -51.9076
                    ],
                    [
                      29.5388,
                      -51.9076
                    ],
                    [
                      29.5388,
                      -51.5076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.4888,
                      -51.5076
                    ],
                    [
                      29.4888,
                      -51.9076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.4388,
                      -51.5076
                    ],
                    [
                      28.4388,
                      -51.9076
                    ],
                    [
                      28.1388,
                      -51.9076
                    ],
                    [
                      28.1388,
                      -51.5076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.1888,
                      -51.5076
                    ],
                    [
                      28.1888,
                      -51.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.0388,
                      -52.2576
                    ],
                    [
                      28.6388,
                      -52.2576
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.0388,
                      -52.0076
                    ],
                    [
                      28.6388,
                      -52.0076
                    ],
                    [
                      28.6388,
                      -52.3076
                    ],
                    [
                      29.0388,
                      -52.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.4388,
                      -52.0076
                    ],
                    [
                      29.2388,
                      -52.0076
                    ],
                    [
                      29.2388,
                      -50.7076
                    ],
                    [
                      28.4388,
                      -50.7076
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Livingroom_Dining4",
      apartmentType: 3,
      category: "Livingroom",
      furnitureName: "Dining4",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 3,
          category: "Livingroom",
          furnitureName: "Dining4",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    30.0388,
                    -50.7076
                  ],
                  [
                    27.6388,
                    -50.7076
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  27.6388,
                  -52.5076
                ],
                width: 2.4,
                height: 1.8,
                rotation: 0,
                points: [
                  [
                    27.6388,
                    -52.5076
                  ],
                  [
                    30.0388,
                    -52.5076
                  ],
                  [
                    30.0388,
                    -50.7076
                  ],
                  [
                    27.6388,
                    -50.7076
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  28.1388,
                  -52.0076
                ],
                width: 1.4,
                height: 1.3,
                rotation: -0,
                points: [
                  [
                    28.1388,
                    -52.0076
                  ],
                  [
                    29.5388,
                    -52.0076
                  ],
                  [
                    29.5388,
                    -50.7076
                  ],
                  [
                    28.1388,
                    -50.7076
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      29.2388,
                      -50.9076
                    ],
                    [
                      29.2388,
                      -51.3076
                    ],
                    [
                      29.5388,
                      -51.3076
                    ],
                    [
                      29.5388,
                      -50.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.4888,
                      -50.9076
                    ],
                    [
                      29.4888,
                      -51.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.4388,
                      -50.9076
                    ],
                    [
                      28.4388,
                      -51.3076
                    ],
                    [
                      28.1388,
                      -51.3076
                    ],
                    [
                      28.1388,
                      -50.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.1888,
                      -50.9076
                    ],
                    [
                      28.1888,
                      -51.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.2388,
                      -51.5076
                    ],
                    [
                      29.2388,
                      -51.9076
                    ],
                    [
                      29.5388,
                      -51.9076
                    ],
                    [
                      29.5388,
                      -51.5076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.4888,
                      -51.5076
                    ],
                    [
                      29.4888,
                      -51.9076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.4388,
                      -51.5076
                    ],
                    [
                      28.4388,
                      -51.9076
                    ],
                    [
                      28.1388,
                      -51.9076
                    ],
                    [
                      28.1388,
                      -51.5076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.1888,
                      -51.5076
                    ],
                    [
                      28.1888,
                      -51.9076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.4388,
                      -52.0076
                    ],
                    [
                      29.2388,
                      -52.0076
                    ],
                    [
                      29.2388,
                      -50.7076
                    ],
                    [
                      28.4388,
                      -50.7076
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Livingroom_DiningC",
      apartmentType: 3,
      category: "Livingroom",
      furnitureName: "DiningC",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 3,
          category: "Livingroom",
          furnitureName: "DiningC",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    30.0388,
                    -50.7076
                  ],
                  [
                    27.8388,
                    -50.7076
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  27.8388,
                  -52.7076
                ],
                width: 2.2,
                height: 2,
                rotation: 0,
                points: [
                  [
                    27.8388,
                    -52.7076
                  ],
                  [
                    30.0388,
                    -52.7076
                  ],
                  [
                    30.0388,
                    -50.7076
                  ],
                  [
                    27.8388,
                    -50.7076
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  28.2388,
                  -52.3076
                ],
                width: 1.4,
                height: 1.6,
                rotation: -0,
                points: [
                  [
                    28.2388,
                    -52.3076
                  ],
                  [
                    29.6388,
                    -52.3076
                  ],
                  [
                    29.6388,
                    -50.7076
                  ],
                  [
                    28.2388,
                    -50.7076
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      29.3388,
                      -50.9076
                    ],
                    [
                      29.3388,
                      -51.3076
                    ],
                    [
                      29.6388,
                      -51.3076
                    ],
                    [
                      29.6388,
                      -50.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.5888,
                      -50.9076
                    ],
                    [
                      29.5888,
                      -51.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.5388,
                      -50.9076
                    ],
                    [
                      28.5388,
                      -51.3076
                    ],
                    [
                      28.2388,
                      -51.3076
                    ],
                    [
                      28.2388,
                      -50.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.2888,
                      -50.9076
                    ],
                    [
                      28.2888,
                      -51.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.3388,
                      -51.5076
                    ],
                    [
                      29.3388,
                      -51.9076
                    ],
                    [
                      29.6388,
                      -51.9076
                    ],
                    [
                      29.6388,
                      -51.5076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.5888,
                      -51.5076
                    ],
                    [
                      29.5888,
                      -51.9076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.5388,
                      -51.5076
                    ],
                    [
                      28.5388,
                      -51.9076
                    ],
                    [
                      28.2388,
                      -51.9076
                    ],
                    [
                      28.2388,
                      -51.5076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.2888,
                      -51.5076
                    ],
                    [
                      28.2888,
                      -51.9076
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.1388,
                      -52.2576
                    ],
                    [
                      28.7388,
                      -52.2576
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.1388,
                      -52.0076
                    ],
                    [
                      28.7388,
                      -52.0076
                    ],
                    [
                      28.7388,
                      -52.3076
                    ],
                    [
                      29.1388,
                      -52.3076
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.5388,
                      -52.0076
                    ],
                    [
                      29.3388,
                      -52.0076
                    ],
                    [
                      29.3388,
                      -50.7076
                    ],
                    [
                      28.5388,
                      -50.7076
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Livingroom_Sofa",
      apartmentType: 3,
      category: "Livingroom",
      furnitureName: "Sofa",
      pieces: [
        {
          id: "living",
          name: "Living",
          apartmentType: 3,
          category: "Livingroom",
          furnitureName: "Sofa",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    25.3532,
                    -42.9405
                  ],
                  [
                    21.2532,
                    -42.9405
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.3532,
                  -42.9405
                ],
                width: 4.1,
                height: 2.8,
                rotation: -180,
                points: [
                  [
                    25.3532,
                    -42.9405
                  ],
                  [
                    21.2532,
                    -42.9405
                  ],
                  [
                    21.2532,
                    -45.7405
                  ],
                  [
                    25.3532,
                    -45.7405
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  24.3532,
                  -42.9405
                ],
                width: 3.1,
                height: 1.8,
                rotation: -180,
                points: [
                  [
                    24.3532,
                    -42.9405
                  ],
                  [
                    21.2532,
                    -42.9405
                  ],
                  [
                    21.2532,
                    -44.7405
                  ],
                  [
                    24.3532,
                    -44.7405
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      22.7532,
                      -44.7405
                    ],
                    [
                      23.8532,
                      -44.7405
                    ],
                    [
                      23.8532,
                      -44.2405
                    ],
                    [
                      22.7532,
                      -44.2405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.4532,
                      -43.1405
                    ],
                    [
                      24.1532,
                      -43.1405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0198,
                      -43.1405
                    ],
                    [
                      23.0198,
                      -43.7405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.5865,
                      -43.1405
                    ],
                    [
                      23.5865,
                      -43.7405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.4532,
                      -43.7405
                    ],
                    [
                      22.4532,
                      -43.1405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.4532,
                      -43.1405
                    ],
                    [
                      22.4532,
                      -42.9405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.1532,
                      -42.9405
                    ],
                    [
                      24.1532,
                      -43.1405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.1532,
                      -43.1405
                    ],
                    [
                      24.1532,
                      -43.7405
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.2532,
                      -43.7405
                    ],
                    [
                      24.3532,
                      -43.7405
                    ],
                    [
                      24.3532,
                      -42.9405
                    ],
                    [
                      22.2532,
                      -42.9405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.2532,
                      -44.0905
                    ],
                    [
                      21.4532,
                      -44.0905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.4532,
                      -44.0905
                    ],
                    [
                      22.0532,
                      -44.0905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.4532,
                      -44.5905
                    ],
                    [
                      21.4532,
                      -44.0905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.0532,
                      -44.5905
                    ],
                    [
                      21.4532,
                      -44.5905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.4532,
                      -44.5905
                    ],
                    [
                      21.2532,
                      -44.5905
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.0532,
                      -44.7405
                    ],
                    [
                      22.0532,
                      -43.9405
                    ],
                    [
                      21.2532,
                      -43.9405
                    ],
                    [
                      21.2532,
                      -44.7405
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.4029,
                    -46.6327
                  ],
                  [
                    21.3029,
                    -46.6327
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  21.3029,
                  -46.6327
                ],
                width: 2.8,
                height: 4.1,
                rotation: -90,
                points: [
                  [
                    21.3029,
                    -46.6327
                  ],
                  [
                    21.3029,
                    -49.4327
                  ],
                  [
                    25.4029,
                    -49.4327
                  ],
                  [
                    25.4029,
                    -46.6327
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  22.3029,
                  -46.6327
                ],
                width: 1.8,
                height: 3.1,
                rotation: -90,
                points: [
                  [
                    22.3029,
                    -46.6327
                  ],
                  [
                    22.3029,
                    -48.4327
                  ],
                  [
                    25.4029,
                    -48.4327
                  ],
                  [
                    25.4029,
                    -46.6327
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      24.6029,
                      -48.4327
                    ],
                    [
                      24.6029,
                      -47.6327
                    ],
                    [
                      25.4029,
                      -47.6327
                    ],
                    [
                      25.4029,
                      -48.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2029,
                      -48.2827
                    ],
                    [
                      25.4029,
                      -48.2827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6029,
                      -48.2827
                    ],
                    [
                      25.2029,
                      -48.2827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2029,
                      -48.2827
                    ],
                    [
                      25.2029,
                      -47.7827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2029,
                      -47.7827
                    ],
                    [
                      24.6029,
                      -47.7827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.4029,
                      -47.7827
                    ],
                    [
                      25.2029,
                      -47.7827
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.4029,
                      -47.4327
                    ],
                    [
                      22.3029,
                      -47.4327
                    ],
                    [
                      22.3029,
                      -46.6327
                    ],
                    [
                      24.4029,
                      -46.6327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5029,
                      -46.8327
                    ],
                    [
                      22.5029,
                      -47.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5029,
                      -46.6327
                    ],
                    [
                      22.5029,
                      -46.8327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2029,
                      -46.8327
                    ],
                    [
                      24.2029,
                      -46.6327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2029,
                      -47.4327
                    ],
                    [
                      24.2029,
                      -46.8327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0695,
                      -46.8327
                    ],
                    [
                      23.0695,
                      -47.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.6362,
                      -46.8327
                    ],
                    [
                      23.6362,
                      -47.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2029,
                      -46.8327
                    ],
                    [
                      22.5029,
                      -46.8327
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.9029,
                      -48.4327
                    ],
                    [
                      22.8029,
                      -48.4327
                    ],
                    [
                      22.8029,
                      -47.9327
                    ],
                    [
                      23.9029,
                      -47.9327
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.4029,
                    -50.5752
                  ],
                  [
                    21.3029,
                    -50.5752
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  21.3029,
                  -50.5752
                ],
                width: 2.8,
                height: 4.1,
                rotation: -90,
                points: [
                  [
                    21.3029,
                    -50.5752
                  ],
                  [
                    21.3029,
                    -53.3752
                  ],
                  [
                    25.4029,
                    -53.3752
                  ],
                  [
                    25.4029,
                    -50.5752
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  21.8029,
                  -50.5752
                ],
                width: 1.8,
                height: 3.1,
                rotation: -90,
                points: [
                  [
                    21.8029,
                    -50.5752
                  ],
                  [
                    21.8029,
                    -52.3752
                  ],
                  [
                    24.9029,
                    -52.3752
                  ],
                  [
                    24.9029,
                    -50.5752
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      23.4029,
                      -52.3752
                    ],
                    [
                      22.3029,
                      -52.3752
                    ],
                    [
                      22.3029,
                      -51.8752
                    ],
                    [
                      23.4029,
                      -51.8752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.7029,
                      -50.7752
                    ],
                    [
                      22.0029,
                      -50.7752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.1362,
                      -50.7752
                    ],
                    [
                      23.1362,
                      -51.3752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5695,
                      -50.7752
                    ],
                    [
                      22.5695,
                      -51.3752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.7029,
                      -51.3752
                    ],
                    [
                      23.7029,
                      -50.7752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.7029,
                      -50.7752
                    ],
                    [
                      23.7029,
                      -50.5752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.0029,
                      -50.5752
                    ],
                    [
                      22.0029,
                      -50.7752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.0029,
                      -50.7752
                    ],
                    [
                      22.0029,
                      -51.3752
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.9029,
                      -51.3752
                    ],
                    [
                      21.8029,
                      -51.3752
                    ],
                    [
                      21.8029,
                      -50.5752
                    ],
                    [
                      23.9029,
                      -50.5752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9029,
                      -51.7252
                    ],
                    [
                      24.7029,
                      -51.7252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.7029,
                      -51.7252
                    ],
                    [
                      24.1029,
                      -51.7252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.7029,
                      -52.2252
                    ],
                    [
                      24.7029,
                      -51.7252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.1029,
                      -52.2252
                    ],
                    [
                      24.7029,
                      -52.2252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.7029,
                      -52.2252
                    ],
                    [
                      24.9029,
                      -52.2252
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.1029,
                      -52.3752
                    ],
                    [
                      24.1029,
                      -51.5752
                    ],
                    [
                      24.9029,
                      -51.5752
                    ],
                    [
                      24.9029,
                      -52.3752
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "3_Livingroom_SofaC",
      apartmentType: 3,
      category: "Livingroom",
      furnitureName: "SofaC",
      pieces: [
        {
          id: "living",
          name: "Living",
          apartmentType: 3,
          category: "Livingroom",
          furnitureName: "SofaC",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    25.3532,
                    -42.9405
                  ],
                  [
                    21.7532,
                    -42.9405
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.3532,
                  -42.9405
                ],
                width: 3.6,
                height: 2.5,
                rotation: -180,
                points: [
                  [
                    25.3532,
                    -42.9405
                  ],
                  [
                    21.7532,
                    -42.9405
                  ],
                  [
                    21.7532,
                    -45.4405
                  ],
                  [
                    25.3532,
                    -45.4405
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  24.8532,
                  -42.9405
                ],
                width: 3.1,
                height: 1.8,
                rotation: -180,
                points: [
                  [
                    24.8532,
                    -42.9405
                  ],
                  [
                    21.7532,
                    -42.9405
                  ],
                  [
                    21.7532,
                    -44.7405
                  ],
                  [
                    24.8532,
                    -44.7405
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      23.2532,
                      -44.7405
                    ],
                    [
                      24.3532,
                      -44.7405
                    ],
                    [
                      24.3532,
                      -44.2405
                    ],
                    [
                      23.2532,
                      -44.2405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.9532,
                      -43.1405
                    ],
                    [
                      24.6532,
                      -43.1405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.5198,
                      -43.1405
                    ],
                    [
                      23.5198,
                      -43.7405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.0865,
                      -43.1405
                    ],
                    [
                      24.0865,
                      -43.7405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.9532,
                      -43.7405
                    ],
                    [
                      22.9532,
                      -43.1405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.9532,
                      -43.1405
                    ],
                    [
                      22.9532,
                      -42.9405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6532,
                      -42.9405
                    ],
                    [
                      24.6532,
                      -43.1405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6532,
                      -43.1405
                    ],
                    [
                      24.6532,
                      -43.7405
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.7532,
                      -43.7405
                    ],
                    [
                      24.8532,
                      -43.7405
                    ],
                    [
                      24.8532,
                      -42.9405
                    ],
                    [
                      22.7532,
                      -42.9405
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.7532,
                      -44.0905
                    ],
                    [
                      21.9532,
                      -44.0905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.9532,
                      -44.0905
                    ],
                    [
                      22.5532,
                      -44.0905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.9532,
                      -44.5905
                    ],
                    [
                      21.9532,
                      -44.0905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5532,
                      -44.5905
                    ],
                    [
                      21.9532,
                      -44.5905
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.9532,
                      -44.5905
                    ],
                    [
                      21.7532,
                      -44.5905
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.5532,
                      -44.7405
                    ],
                    [
                      22.5532,
                      -43.9405
                    ],
                    [
                      21.7532,
                      -43.9405
                    ],
                    [
                      21.7532,
                      -44.7405
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.4029,
                    -46.6327
                  ],
                  [
                    21.8029,
                    -46.6327
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  21.8029,
                  -46.6327
                ],
                width: 2.8,
                height: 4.1,
                rotation: -90,
                points: [
                  [
                    21.8029,
                    -46.6327
                  ],
                  [
                    21.8029,
                    -49.1327
                  ],
                  [
                    25.4029,
                    -49.1327
                  ],
                  [
                    25.4029,
                    -46.6327
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  22.3029,
                  -46.6327
                ],
                width: 1.8,
                height: 3.1,
                rotation: -90,
                points: [
                  [
                    22.3029,
                    -46.6327
                  ],
                  [
                    22.3029,
                    -48.4327
                  ],
                  [
                    25.4029,
                    -48.4327
                  ],
                  [
                    25.4029,
                    -46.6327
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      24.6029,
                      -48.4327
                    ],
                    [
                      24.6029,
                      -47.6327
                    ],
                    [
                      25.4029,
                      -47.6327
                    ],
                    [
                      25.4029,
                      -48.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2029,
                      -48.2827
                    ],
                    [
                      25.4029,
                      -48.2827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6029,
                      -48.2827
                    ],
                    [
                      25.2029,
                      -48.2827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2029,
                      -48.2827
                    ],
                    [
                      25.2029,
                      -47.7827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2029,
                      -47.7827
                    ],
                    [
                      24.6029,
                      -47.7827
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.4029,
                      -47.7827
                    ],
                    [
                      25.2029,
                      -47.7827
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.4029,
                      -47.4327
                    ],
                    [
                      22.3029,
                      -47.4327
                    ],
                    [
                      22.3029,
                      -46.6327
                    ],
                    [
                      24.4029,
                      -46.6327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5029,
                      -46.8327
                    ],
                    [
                      22.5029,
                      -47.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5029,
                      -46.6327
                    ],
                    [
                      22.5029,
                      -46.8327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2029,
                      -46.8327
                    ],
                    [
                      24.2029,
                      -46.6327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2029,
                      -47.4327
                    ],
                    [
                      24.2029,
                      -46.8327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0695,
                      -46.8327
                    ],
                    [
                      23.0695,
                      -47.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.6362,
                      -46.8327
                    ],
                    [
                      23.6362,
                      -47.4327
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2029,
                      -46.8327
                    ],
                    [
                      22.5029,
                      -46.8327
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.9029,
                      -48.4327
                    ],
                    [
                      22.8029,
                      -48.4327
                    ],
                    [
                      22.8029,
                      -47.9327
                    ],
                    [
                      23.9029,
                      -47.9327
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.4029,
                    -50.5752
                  ],
                  [
                    21.8029,
                    -50.5752
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  21.8029,
                  -50.5752
                ],
                width: 2.8,
                height: 4.1,
                rotation: -90,
                points: [
                  [
                    21.8029,
                    -50.5752
                  ],
                  [
                    21.8029,
                    -53.0752
                  ],
                  [
                    25.4029,
                    -53.0752
                  ],
                  [
                    25.4029,
                    -50.5752
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  22.0529,
                  -50.5752
                ],
                width: 1.8,
                height: 3.1,
                rotation: -90,
                points: [
                  [
                    22.0529,
                    -50.5752
                  ],
                  [
                    22.0529,
                    -52.3752
                  ],
                  [
                    25.1529,
                    -52.3752
                  ],
                  [
                    25.1529,
                    -50.5752
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      23.6529,
                      -52.3752
                    ],
                    [
                      22.5529,
                      -52.3752
                    ],
                    [
                      22.5529,
                      -51.8752
                    ],
                    [
                      23.6529,
                      -51.8752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.9529,
                      -50.7752
                    ],
                    [
                      22.2529,
                      -50.7752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.3862,
                      -50.7752
                    ],
                    [
                      23.3862,
                      -51.3752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.8195,
                      -50.7752
                    ],
                    [
                      22.8195,
                      -51.3752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.9529,
                      -51.3752
                    ],
                    [
                      23.9529,
                      -50.7752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.9529,
                      -50.7752
                    ],
                    [
                      23.9529,
                      -50.5752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.2529,
                      -50.5752
                    ],
                    [
                      22.2529,
                      -50.7752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.2529,
                      -50.7752
                    ],
                    [
                      22.2529,
                      -51.3752
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.1529,
                      -51.3752
                    ],
                    [
                      22.0529,
                      -51.3752
                    ],
                    [
                      22.0529,
                      -50.5752
                    ],
                    [
                      24.1529,
                      -50.5752
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.1529,
                      -51.7252
                    ],
                    [
                      24.9529,
                      -51.7252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9529,
                      -51.7252
                    ],
                    [
                      24.3529,
                      -51.7252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9529,
                      -52.2252
                    ],
                    [
                      24.9529,
                      -51.7252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.3529,
                      -52.2252
                    ],
                    [
                      24.9529,
                      -52.2252
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.9529,
                      -52.2252
                    ],
                    [
                      25.1529,
                      -52.2252
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.3529,
                      -52.3752
                    ],
                    [
                      24.3529,
                      -51.5752
                    ],
                    [
                      25.1529,
                      -51.5752
                    ],
                    [
                      25.1529,
                      -52.3752
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bathroom_Bathtube",
      apartmentType: 4,
      category: "Bathroom",
      furnitureName: "Bathtube",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 4,
          category: "Bathroom",
          furnitureName: "Bathtube",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.69,
                    -72.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  43.69,
                  -73.6651
                ],
                width: 1.7,
                height: 0.9,
                rotation: 180,
                points: [
                  [
                    43.69,
                    -73.6651
                  ],
                  [
                    41.99,
                    -73.6651
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.69,
                    -72.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  43.69,
                  -73.5151
                ],
                width: 1.7,
                height: 0.75,
                rotation: 180,
                points: [
                  [
                    43.69,
                    -73.5151
                  ],
                  [
                    41.99,
                    -73.5151
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.69,
                    -72.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      43.359,
                      -73.1394
                    ],
                    [
                      43.3614,
                      -73.1512
                    ],
                    [
                      43.3677,
                      -73.1607
                    ],
                    [
                      43.3771,
                      -73.1672
                    ],
                    [
                      43.3886,
                      -73.1695
                    ],
                    [
                      43.4001,
                      -73.1672
                    ],
                    [
                      43.4095,
                      -73.1607
                    ],
                    [
                      43.4159,
                      -73.1512
                    ],
                    [
                      43.4182,
                      -73.1394
                    ],
                    [
                      43.4159,
                      -73.1277
                    ],
                    [
                      43.4095,
                      -73.1182
                    ],
                    [
                      43.4001,
                      -73.1117
                    ],
                    [
                      43.3886,
                      -73.1094
                    ],
                    [
                      43.3771,
                      -73.1117
                    ],
                    [
                      43.3677,
                      -73.1182
                    ],
                    [
                      43.3614,
                      -73.1277
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.6654,
                      -73.5151
                    ],
                    [
                      42.0146,
                      -73.5151
                    ],
                    [
                      42.0098,
                      -73.5146
                    ],
                    [
                      42.0052,
                      -73.5132
                    ],
                    [
                      42.001,
                      -73.5109
                    ],
                    [
                      41.9972,
                      -73.5078
                    ],
                    [
                      41.9942,
                      -73.5041
                    ],
                    [
                      41.9919,
                      -73.4998
                    ],
                    [
                      41.9905,
                      -73.4952
                    ],
                    [
                      41.99,
                      -73.4904
                    ],
                    [
                      41.99,
                      -72.7897
                    ],
                    [
                      41.9905,
                      -72.7849
                    ],
                    [
                      41.9919,
                      -72.7803
                    ],
                    [
                      41.9942,
                      -72.776
                    ],
                    [
                      41.9972,
                      -72.7723
                    ],
                    [
                      42.001,
                      -72.7692
                    ],
                    [
                      42.0052,
                      -72.7669
                    ],
                    [
                      42.0098,
                      -72.7655
                    ],
                    [
                      42.0146,
                      -72.7651
                    ],
                    [
                      43.6654,
                      -72.7651
                    ],
                    [
                      43.6702,
                      -72.7655
                    ],
                    [
                      43.6748,
                      -72.7669
                    ],
                    [
                      43.6791,
                      -72.7692
                    ],
                    [
                      43.6828,
                      -72.7723
                    ],
                    [
                      43.6859,
                      -72.776
                    ],
                    [
                      43.6881,
                      -72.7803
                    ],
                    [
                      43.6895,
                      -72.7849
                    ],
                    [
                      43.69,
                      -72.7897
                    ],
                    [
                      43.69,
                      -73.4904
                    ],
                    [
                      43.6895,
                      -73.4952
                    ],
                    [
                      43.6881,
                      -73.4998
                    ],
                    [
                      43.6859,
                      -73.5041
                    ],
                    [
                      43.6828,
                      -73.5078
                    ],
                    [
                      43.6791,
                      -73.5109
                    ],
                    [
                      43.6748,
                      -73.5132
                    ],
                    [
                      43.6702,
                      -73.5146
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.6267,
                      -73.1197
                    ],
                    [
                      43.6267,
                      -72.9745
                    ],
                    [
                      43.6239,
                      -72.9462
                    ],
                    [
                      43.6157,
                      -72.92
                    ],
                    [
                      43.6028,
                      -72.8962
                    ],
                    [
                      43.5857,
                      -72.8754
                    ],
                    [
                      43.565,
                      -72.8583
                    ],
                    [
                      43.5412,
                      -72.8454
                    ],
                    [
                      43.5149,
                      -72.8372
                    ],
                    [
                      43.4866,
                      -72.8344
                    ],
                    [
                      42.2052,
                      -72.8344
                    ],
                    [
                      42.177,
                      -72.8372
                    ],
                    [
                      42.1507,
                      -72.8454
                    ],
                    [
                      42.1269,
                      -72.8583
                    ],
                    [
                      42.1062,
                      -72.8754
                    ],
                    [
                      42.0891,
                      -72.8962
                    ],
                    [
                      42.0762,
                      -72.92
                    ],
                    [
                      42.068,
                      -72.9462
                    ],
                    [
                      42.0652,
                      -72.9745
                    ],
                    [
                      42.0652,
                      -73.3055
                    ],
                    [
                      42.068,
                      -73.3337
                    ],
                    [
                      42.0762,
                      -73.36
                    ],
                    [
                      42.0891,
                      -73.3838
                    ],
                    [
                      42.1062,
                      -73.4045
                    ],
                    [
                      42.1269,
                      -73.4216
                    ],
                    [
                      42.1507,
                      -73.4345
                    ],
                    [
                      42.177,
                      -73.4427
                    ],
                    [
                      42.2052,
                      -73.4455
                    ],
                    [
                      43.4866,
                      -73.4455
                    ],
                    [
                      43.5149,
                      -73.4427
                    ],
                    [
                      43.5412,
                      -73.4345
                    ],
                    [
                      43.565,
                      -73.4216
                    ],
                    [
                      43.5857,
                      -73.4045
                    ],
                    [
                      43.6028,
                      -73.3838
                    ],
                    [
                      43.6157,
                      -73.36
                    ],
                    [
                      43.6239,
                      -73.3337
                    ],
                    [
                      43.6267,
                      -73.3055
                    ],
                    [
                      43.6267,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.4887,
                      -73.1197
                    ],
                    [
                      43.4887,
                      -73.0471
                    ],
                    [
                      43.4867,
                      -73.0268
                    ],
                    [
                      43.4809,
                      -73.0079
                    ],
                    [
                      43.4717,
                      -72.9908
                    ],
                    [
                      43.4595,
                      -72.9759
                    ],
                    [
                      43.4448,
                      -72.9636
                    ],
                    [
                      43.4279,
                      -72.9544
                    ],
                    [
                      43.4092,
                      -72.9485
                    ],
                    [
                      43.3891,
                      -72.9465
                    ],
                    [
                      42.42,
                      -72.9465
                    ],
                    [
                      42.3997,
                      -72.9485
                    ],
                    [
                      42.3808,
                      -72.9544
                    ],
                    [
                      42.3637,
                      -72.9636
                    ],
                    [
                      42.3488,
                      -72.9759
                    ],
                    [
                      42.3365,
                      -72.9908
                    ],
                    [
                      42.3273,
                      -73.0079
                    ],
                    [
                      42.3214,
                      -73.0268
                    ],
                    [
                      42.3193,
                      -73.0471
                    ],
                    [
                      42.3193,
                      -73.2214
                    ],
                    [
                      42.3214,
                      -73.2417
                    ],
                    [
                      42.3273,
                      -73.2606
                    ],
                    [
                      42.3365,
                      -73.2777
                    ],
                    [
                      42.3488,
                      -73.2926
                    ],
                    [
                      42.3637,
                      -73.3049
                    ],
                    [
                      42.3808,
                      -73.3142
                    ],
                    [
                      42.3997,
                      -73.32
                    ],
                    [
                      42.42,
                      -73.3221
                    ],
                    [
                      43.3891,
                      -73.3221
                    ],
                    [
                      43.4092,
                      -73.32
                    ],
                    [
                      43.4279,
                      -73.3142
                    ],
                    [
                      43.4448,
                      -73.3049
                    ],
                    [
                      43.4595,
                      -73.2926
                    ],
                    [
                      43.4717,
                      -73.2777
                    ],
                    [
                      43.4809,
                      -73.2606
                    ],
                    [
                      43.4867,
                      -73.2417
                    ],
                    [
                      43.4887,
                      -73.2214
                    ],
                    [
                      43.4887,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.4607,
                      -73.1592
                    ],
                    [
                      43.4607,
                      -73.1197
                    ],
                    [
                      43.661,
                      -73.1197
                    ],
                    [
                      43.661,
                      -73.1592
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bathroom_Bathtube160",
      apartmentType: 4,
      category: "Bathroom",
      furnitureName: "Bathtube160",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 4,
          category: "Bathroom",
          furnitureName: "Bathtube160",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.59,
                    -72.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  43.59,
                  -73.6651
                ],
                width: 1.6,
                height: 0.9,
                rotation: 180,
                points: [
                  [
                    43.59,
                    -73.6651
                  ],
                  [
                    41.99,
                    -73.6651
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.59,
                    -72.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  43.59,
                  -73.5151
                ],
                width: 1.6,
                height: 0.75,
                rotation: 180,
                points: [
                  [
                    43.59,
                    -73.5151
                  ],
                  [
                    41.99,
                    -73.5151
                  ],
                  [
                    41.99,
                    -72.7651
                  ],
                  [
                    43.59,
                    -72.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      43.278471,
                      -73.1394
                    ],
                    [
                      43.280729,
                      -73.1512
                    ],
                    [
                      43.286659,
                      -73.1607
                    ],
                    [
                      43.295506,
                      -73.1672
                    ],
                    [
                      43.306329,
                      -73.1695
                    ],
                    [
                      43.317153,
                      -73.1672
                    ],
                    [
                      43.326,
                      -73.1607
                    ],
                    [
                      43.332024,
                      -73.1512
                    ],
                    [
                      43.334188,
                      -73.1394
                    ],
                    [
                      43.332024,
                      -73.1277
                    ],
                    [
                      43.326,
                      -73.1182
                    ],
                    [
                      43.317153,
                      -73.1117
                    ],
                    [
                      43.306329,
                      -73.1094
                    ],
                    [
                      43.295506,
                      -73.1117
                    ],
                    [
                      43.286659,
                      -73.1182
                    ],
                    [
                      43.280729,
                      -73.1277
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.566847,
                      -73.5151
                    ],
                    [
                      42.013153,
                      -73.5151
                    ],
                    [
                      42.008635,
                      -73.5146
                    ],
                    [
                      42.004306,
                      -73.5132
                    ],
                    [
                      42.000353,
                      -73.5109
                    ],
                    [
                      41.996776,
                      -73.5078
                    ],
                    [
                      41.993953,
                      -73.5041
                    ],
                    [
                      41.991788,
                      -73.4998
                    ],
                    [
                      41.990471,
                      -73.4952
                    ],
                    [
                      41.99,
                      -73.4904
                    ],
                    [
                      41.99,
                      -72.7897
                    ],
                    [
                      41.990471,
                      -72.7849
                    ],
                    [
                      41.991788,
                      -72.7803
                    ],
                    [
                      41.993953,
                      -72.776
                    ],
                    [
                      41.996776,
                      -72.7723
                    ],
                    [
                      42.000353,
                      -72.7692
                    ],
                    [
                      42.004306,
                      -72.7669
                    ],
                    [
                      42.008635,
                      -72.7655
                    ],
                    [
                      42.013153,
                      -72.7651
                    ],
                    [
                      43.566847,
                      -72.7651
                    ],
                    [
                      43.571365,
                      -72.7655
                    ],
                    [
                      43.575694,
                      -72.7669
                    ],
                    [
                      43.579741,
                      -72.7692
                    ],
                    [
                      43.583224,
                      -72.7723
                    ],
                    [
                      43.586141,
                      -72.776
                    ],
                    [
                      43.588212,
                      -72.7803
                    ],
                    [
                      43.589529,
                      -72.7849
                    ],
                    [
                      43.59,
                      -72.7897
                    ],
                    [
                      43.59,
                      -73.4904
                    ],
                    [
                      43.589529,
                      -73.4952
                    ],
                    [
                      43.588212,
                      -73.4998
                    ],
                    [
                      43.586141,
                      -73.5041
                    ],
                    [
                      43.583224,
                      -73.5078
                    ],
                    [
                      43.579741,
                      -73.5109
                    ],
                    [
                      43.575694,
                      -73.5132
                    ],
                    [
                      43.571365,
                      -73.5146
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.530424,
                      -73.1197
                    ],
                    [
                      43.530424,
                      -72.9745
                    ],
                    [
                      43.527788,
                      -72.9462
                    ],
                    [
                      43.520071,
                      -72.92
                    ],
                    [
                      43.507929,
                      -72.8962
                    ],
                    [
                      43.491835,
                      -72.8754
                    ],
                    [
                      43.472353,
                      -72.8583
                    ],
                    [
                      43.449953,
                      -72.8454
                    ],
                    [
                      43.4252,
                      -72.8372
                    ],
                    [
                      43.398565,
                      -72.8344
                    ],
                    [
                      42.192541,
                      -72.8344
                    ],
                    [
                      42.166,
                      -72.8372
                    ],
                    [
                      42.141247,
                      -72.8454
                    ],
                    [
                      42.118847,
                      -72.8583
                    ],
                    [
                      42.099365,
                      -72.8754
                    ],
                    [
                      42.083271,
                      -72.8962
                    ],
                    [
                      42.071129,
                      -72.92
                    ],
                    [
                      42.063412,
                      -72.9462
                    ],
                    [
                      42.060776,
                      -72.9745
                    ],
                    [
                      42.060776,
                      -73.3055
                    ],
                    [
                      42.063412,
                      -73.3337
                    ],
                    [
                      42.071129,
                      -73.36
                    ],
                    [
                      42.083271,
                      -73.3838
                    ],
                    [
                      42.099365,
                      -73.4045
                    ],
                    [
                      42.118847,
                      -73.4216
                    ],
                    [
                      42.141247,
                      -73.4345
                    ],
                    [
                      42.166,
                      -73.4427
                    ],
                    [
                      42.192541,
                      -73.4455
                    ],
                    [
                      43.398565,
                      -73.4455
                    ],
                    [
                      43.4252,
                      -73.4427
                    ],
                    [
                      43.449953,
                      -73.4345
                    ],
                    [
                      43.472353,
                      -73.4216
                    ],
                    [
                      43.491835,
                      -73.4045
                    ],
                    [
                      43.507929,
                      -73.3838
                    ],
                    [
                      43.520071,
                      -73.36
                    ],
                    [
                      43.527788,
                      -73.3337
                    ],
                    [
                      43.530424,
                      -73.3055
                    ],
                    [
                      43.530424,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      43.400541,
                      -73.1197
                    ],
                    [
                      43.400541,
                      -73.0471
                    ],
                    [
                      43.398659,
                      -73.0268
                    ],
                    [
                      43.3932,
                      -73.0079
                    ],
                    [
                      43.384541,
                      -72.9908
                    ],
                    [
                      43.373059,
                      -72.9759
                    ],
                    [
                      43.359224,
                      -72.9636
                    ],
                    [
                      43.343318,
                      -72.9544
                    ],
                    [
                      43.325718,
                      -72.9485
                    ],
                    [
                      43.3068,
                      -72.9465
                    ],
                    [
                      42.394706,
                      -72.9465
                    ],
                    [
                      42.3756,
                      -72.9485
                    ],
                    [
                      42.357812,
                      -72.9544
                    ],
                    [
                      42.341718,
                      -72.9636
                    ],
                    [
                      42.327694,
                      -72.9759
                    ],
                    [
                      42.316118,
                      -72.9908
                    ],
                    [
                      42.307459,
                      -73.0079
                    ],
                    [
                      42.301906,
                      -73.0268
                    ],
                    [
                      42.299929,
                      -73.0471
                    ],
                    [
                      42.299929,
                      -73.2214
                    ],
                    [
                      42.301906,
                      -73.2417
                    ],
                    [
                      42.307459,
                      -73.2606
                    ],
                    [
                      42.316118,
                      -73.2777
                    ],
                    [
                      42.327694,
                      -73.2926
                    ],
                    [
                      42.341718,
                      -73.3049
                    ],
                    [
                      42.357812,
                      -73.3142
                    ],
                    [
                      42.3756,
                      -73.32
                    ],
                    [
                      42.394706,
                      -73.3221
                    ],
                    [
                      43.3068,
                      -73.3221
                    ],
                    [
                      43.325718,
                      -73.32
                    ],
                    [
                      43.343318,
                      -73.3142
                    ],
                    [
                      43.359224,
                      -73.3049
                    ],
                    [
                      43.373059,
                      -73.2926
                    ],
                    [
                      43.384541,
                      -73.2777
                    ],
                    [
                      43.3932,
                      -73.2606
                    ],
                    [
                      43.398659,
                      -73.2417
                    ],
                    [
                      43.400541,
                      -73.2214
                    ],
                    [
                      43.400541,
                      -73.1592
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      43.374188,
                      -73.1592
                    ],
                    [
                      43.374188,
                      -73.1197
                    ],
                    [
                      43.562706,
                      -73.1197
                    ],
                    [
                      43.562706,
                      -73.1592
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bathroom_Sinc",
      apartmentType: 4,
      category: "Bathroom",
      furnitureName: "Sinc",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 4,
          category: "Bathroom",
          furnitureName: "Sinc",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.9151
                ],
                width: 0.9,
                height: 1.15,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.9151
                  ],
                  [
                    42.89,
                    -70.9151
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bathroom_Sinc112",
      apartmentType: 4,
      category: "Bathroom",
      furnitureName: "Sinc112",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 4,
          category: "Bathroom",
          furnitureName: "Sinc112",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.8851
                ],
                width: 0.9,
                height: 1.12,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.8851
                  ],
                  [
                    42.89,
                    -70.8851
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bathroom_Toilet",
      apartmentType: 4,
      category: "Bathroom",
      furnitureName: "Toilet",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 4,
          category: "Bathroom",
          furnitureName: "Toilet",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -68.9666
                ],
                width: 0.9,
                height: 1.2015,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -68.9666
                  ],
                  [
                    42.89,
                    -68.9666
                  ],
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.24,
                  -68.3651
                ],
                width: 0.4,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    42.24,
                    -68.3651
                  ],
                  [
                    42.64,
                    -68.3651
                  ],
                  [
                    42.64,
                    -67.7651
                  ],
                  [
                    42.24,
                    -67.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.2394,
                      -68.1647
                    ],
                    [
                      42.2504,
                      -67.9869
                    ],
                    [
                      42.2832,
                      -67.8541
                    ],
                    [
                      42.5968,
                      -67.8541
                    ],
                    [
                      42.6292,
                      -67.9869
                    ],
                    [
                      42.64,
                      -68.1647
                    ],
                    [
                      42.6362,
                      -68.2038
                    ],
                    [
                      42.6248,
                      -68.2414
                    ],
                    [
                      42.6063,
                      -68.276
                    ],
                    [
                      42.5813,
                      -68.3064
                    ],
                    [
                      42.551,
                      -68.3313
                    ],
                    [
                      42.5164,
                      -68.3498
                    ],
                    [
                      42.4788,
                      -68.3612
                    ],
                    [
                      42.4397,
                      -68.3651
                    ],
                    [
                      42.4006,
                      -68.3612
                    ],
                    [
                      42.3631,
                      -68.3498
                    ],
                    [
                      42.3284,
                      -68.3313
                    ],
                    [
                      42.2981,
                      -68.3064
                    ],
                    [
                      42.2732,
                      -68.276
                    ],
                    [
                      42.2547,
                      -68.2414
                    ],
                    [
                      42.2433,
                      -68.2038
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.63,
                      -67.9929
                    ],
                    [
                      42.63,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.994
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bedroom_Bed",
      apartmentType: 4,
      category: "Bedroom",
      furnitureName: "Bed",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 4,
          category: "Bedroom",
          furnitureName: "Bed",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -70.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  5.6438,
                  -67.863
                ],
                width: 3,
                height: 3.7,
                rotation: -90,
                points: [
                  [
                    5.6438,
                    -67.863
                  ],
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -70.863
                  ],
                  [
                    1.9438,
                    -67.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  4.7938,
                  -68.763
                ],
                width: 2,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    4.7938,
                    -68.763
                  ],
                  [
                    2.7938,
                    -68.763
                  ],
                  [
                    2.7938,
                    -70.863
                  ],
                  [
                    4.7938,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      3.8938,
                      -70.3229
                    ],
                    [
                      4.6738,
                      -70.3229
                    ],
                    [
                      4.6738,
                      -70.743
                    ],
                    [
                      3.8938,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.6938,
                      -70.3229
                    ],
                    [
                      2.9138,
                      -70.3229
                    ],
                    [
                      2.9138,
                      -70.743
                    ],
                    [
                      3.6938,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      2.7369,
                      -70.4442
                    ],
                    [
                      2.3182,
                      -70.4442
                    ],
                    [
                      2.3182,
                      -70.863
                    ],
                    [
                      2.7369,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.2695,
                      -70.4442
                    ],
                    [
                      4.8507,
                      -70.4442
                    ],
                    [
                      4.8507,
                      -70.863
                    ],
                    [
                      5.2695,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.7938,
                      -68.763
                    ],
                    [
                      2.7938,
                      -68.763
                    ],
                    [
                      2.7938,
                      -70.863
                    ],
                    [
                      4.7938,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.7337,
                      -68.8231
                    ],
                    [
                      2.854,
                      -68.8231
                    ],
                    [
                      2.854,
                      -70.2729
                    ],
                    [
                      4.7337,
                      -70.2729
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -67.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  8.9438,
                  -67.863
                ],
                width: 2.9,
                height: 3,
                rotation: 180,
                points: [
                  [
                    8.9438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.9438,
                    -70.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  8.8438,
                  -68.763
                ],
                width: 2,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    8.8438,
                    -68.763
                  ],
                  [
                    6.8438,
                    -68.763
                  ],
                  [
                    6.8438,
                    -70.863
                  ],
                  [
                    8.8438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      8.7837,
                      -68.8231
                    ],
                    [
                      6.904,
                      -68.8231
                    ],
                    [
                      6.904,
                      -70.2729
                    ],
                    [
                      8.7837,
                      -70.2729
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      8.8438,
                      -68.763
                    ],
                    [
                      6.8438,
                      -68.763
                    ],
                    [
                      6.8438,
                      -70.863
                    ],
                    [
                      8.8438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.7869,
                      -70.4442
                    ],
                    [
                      6.3682,
                      -70.4442
                    ],
                    [
                      6.3682,
                      -70.863
                    ],
                    [
                      6.7869,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.7438,
                      -70.3229
                    ],
                    [
                      6.9638,
                      -70.3229
                    ],
                    [
                      6.9638,
                      -70.743
                    ],
                    [
                      7.7438,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.9438,
                      -70.3229
                    ],
                    [
                      8.7238,
                      -70.3229
                    ],
                    [
                      8.7238,
                      -70.743
                    ],
                    [
                      7.9438,
                      -70.743
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bedroom_Bed160",
      apartmentType: 4,
      category: "Bedroom",
      furnitureName: "Bed160",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 4,
          category: "Bedroom",
          furnitureName: "Bed160",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -70.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  5.6438,
                  -67.863
                ],
                width: 3,
                height: 3.7,
                rotation: -90,
                points: [
                  [
                    5.6438,
                    -67.863
                  ],
                  [
                    5.6438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -70.863
                  ],
                  [
                    2.8438,
                    -67.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  5.0438,
                  -68.763
                ],
                width: 1.6,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    5.0438,
                    -68.763
                  ],
                  [
                    3.4438,
                    -68.763
                  ],
                  [
                    3.4438,
                    -70.863
                  ],
                  [
                    5.0438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      4.3238,
                      -70.3229
                    ],
                    [
                      4.9478,
                      -70.3229
                    ],
                    [
                      4.9478,
                      -70.743
                    ],
                    [
                      4.3238,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.1638,
                      -70.3229
                    ],
                    [
                      3.5398,
                      -70.3229
                    ],
                    [
                      3.5398,
                      -70.743
                    ],
                    [
                      4.1638,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.403635,
                      -70.4442
                    ],
                    [
                      3.108082,
                      -70.4442
                    ],
                    [
                      3.108082,
                      -70.863
                    ],
                    [
                      3.403635,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.379588,
                      -70.4442
                    ],
                    [
                      5.083965,
                      -70.4442
                    ],
                    [
                      5.083965,
                      -70.863
                    ],
                    [
                      5.379588,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      5.0438,
                      -68.763
                    ],
                    [
                      3.4438,
                      -68.763
                    ],
                    [
                      3.4438,
                      -70.863
                    ],
                    [
                      5.0438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.99572,
                      -68.8231
                    ],
                    [
                      3.49196,
                      -68.8231
                    ],
                    [
                      3.49196,
                      -70.2729
                    ],
                    [
                      4.99572,
                      -70.2729
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -67.863
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  8.3438,
                  -67.863
                ],
                width: 2.3,
                height: 3,
                rotation: 180,
                points: [
                  [
                    8.3438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -67.863
                  ],
                  [
                    6.0438,
                    -70.863
                  ],
                  [
                    8.3438,
                    -70.863
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  8.2438,
                  -68.763
                ],
                width: 1.6,
                height: 2.1,
                rotation: 180,
                points: [
                  [
                    8.2438,
                    -68.763
                  ],
                  [
                    6.6438,
                    -68.763
                  ],
                  [
                    6.6438,
                    -70.863
                  ],
                  [
                    8.2438,
                    -70.863
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      8.19572,
                      -68.8231
                    ],
                    [
                      6.69196,
                      -68.8231
                    ],
                    [
                      6.69196,
                      -70.2729
                    ],
                    [
                      8.19572,
                      -70.2729
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      8.2438,
                      -68.763
                    ],
                    [
                      6.6438,
                      -68.763
                    ],
                    [
                      6.6438,
                      -70.863
                    ],
                    [
                      8.2438,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.601125,
                      -70.4442
                    ],
                    [
                      6.2871,
                      -70.4442
                    ],
                    [
                      6.2871,
                      -70.863
                    ],
                    [
                      6.601125,
                      -70.863
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.3638,
                      -70.3229
                    ],
                    [
                      6.7398,
                      -70.3229
                    ],
                    [
                      6.7398,
                      -70.743
                    ],
                    [
                      7.3638,
                      -70.743
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.5238,
                      -70.3229
                    ],
                    [
                      8.1478,
                      -70.3229
                    ],
                    [
                      8.1478,
                      -70.743
                    ],
                    [
                      7.5238,
                      -70.743
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Bedroom_Wardrobe",
      apartmentType: 4,
      category: "Bedroom",
      furnitureName: "Wardrobe",
      pieces: [
        {
          id: "bed_storagethree",
          name: "Bed_StorageThree",
          apartmentType: 4,
          category: "Bedroom",
          furnitureName: "Wardrobe",
          importance: 2,
          score: 3,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    4.9776,
                    -74.2908
                  ],
                  [
                    2.1776,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  2.1776,
                  -75.4908
                ],
                width: 2.8,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    2.1776,
                    -75.4908
                  ],
                  [
                    4.9776,
                    -75.4908
                  ],
                  [
                    4.9776,
                    -74.2908
                  ],
                  [
                    2.1776,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  2.2276,
                  -74.8908
                ],
                width: 2.7,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    2.2276,
                    -74.8908
                  ],
                  [
                    4.9276,
                    -74.8908
                  ],
                  [
                    4.9276,
                    -74.2908
                  ],
                  [
                    2.2276,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      2.2276,
                      -74.8908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      2.2276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      3.1276,
                      -74.8908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      2.2276,
                      -74.2908
                    ],
                    [
                      2.2276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      3.1276,
                      -74.8908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.0276,
                      -74.8908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.2908
                    ],
                    [
                      3.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      4.0276,
                      -74.8908
                    ],
                    [
                      4.9276,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      4.9276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      4.9276,
                      -74.8908
                    ],
                    [
                      4.9276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.2908
                    ],
                    [
                      4.0276,
                      -74.8908
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    7.923,
                    -74.2908
                  ],
                  [
                    6.023,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  6.023,
                  -75.4908
                ],
                width: 1.9,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    6.023,
                    -75.4908
                  ],
                  [
                    7.923,
                    -75.4908
                  ],
                  [
                    7.923,
                    -74.2908
                  ],
                  [
                    6.023,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  6.073,
                  -74.8908
                ],
                width: 1.8,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    6.073,
                    -74.8908
                  ],
                  [
                    7.873,
                    -74.8908
                  ],
                  [
                    7.873,
                    -74.2908
                  ],
                  [
                    6.073,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      6.073,
                      -74.8908
                    ],
                    [
                      6.973,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.073,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      6.973,
                      -74.8908
                    ],
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      6.073,
                      -74.2908
                    ],
                    [
                      6.073,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.973,
                      -74.8908
                    ],
                    [
                      7.873,
                      -74.2908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      7.873,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      7.873,
                      -74.8908
                    ],
                    [
                      7.873,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.2908
                    ],
                    [
                      6.973,
                      -74.8908
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    10.1776,
                    -74.2908
                  ],
                  [
                    9.1776,
                    -74.2908
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  9.1776,
                  -75.4908
                ],
                width: 1,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    9.1776,
                    -75.4908
                  ],
                  [
                    10.1776,
                    -75.4908
                  ],
                  [
                    10.1776,
                    -74.2908
                  ],
                  [
                    9.1776,
                    -74.2908
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  9.2276,
                  -74.8908
                ],
                width: 0.9,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    9.2276,
                    -74.8908
                  ],
                  [
                    10.1276,
                    -74.8908
                  ],
                  [
                    10.1276,
                    -74.2908
                  ],
                  [
                    9.2276,
                    -74.2908
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      10.1276,
                      -74.8908
                    ],
                    [
                      10.1276,
                      -74.2908
                    ],
                    [
                      9.2276,
                      -74.2908
                    ],
                    [
                      9.2276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      9.2276,
                      -74.2908
                    ],
                    [
                      10.1276,
                      -74.8908
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      9.2276,
                      -74.8908
                    ],
                    [
                      10.1276,
                      -74.2908
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Children_Bed",
      apartmentType: 4,
      category: "Children",
      furnitureName: "Bed",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 4,
          category: "Children",
          furnitureName: "Bed",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -71.6113
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.6113
                ],
                width: 1.9,
                height: 3,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5613
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -69.4613
                  ],
                  [
                    13.7067,
                    -69.4613
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -70.9713
                    ],
                    [
                      13.7669,
                      -70.9713
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -71.5613
                    ],
                    [
                      13.7067,
                      -71.5613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.231,
                      -71.1425
                    ],
                    [
                      13.6498,
                      -71.1425
                    ],
                    [
                      13.6498,
                      -71.5613
                    ],
                    [
                      13.231,
                      -71.5613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.4413
                    ],
                    [
                      13.8167,
                      -71.4413
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.6113
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.6113
                ],
                width: 1.9,
                height: 3,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -71.6113
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5613
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -71.5613
                  ],
                  [
                    14.7067,
                    -69.4613
                  ],
                  [
                    13.7067,
                    -69.4613
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -69.5215
                    ],
                    [
                      14.6465,
                      -70.9713
                    ],
                    [
                      13.7669,
                      -70.9713
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -69.4613
                    ],
                    [
                      14.7067,
                      -71.5613
                    ],
                    [
                      13.7067,
                      -71.5613
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.0213
                    ],
                    [
                      14.5967,
                      -71.4413
                    ],
                    [
                      13.8167,
                      -71.4413
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Children_Bed295",
      apartmentType: 4,
      category: "Children",
      furnitureName: "Bed295",
      pieces: [
        {
          id: "bed",
          name: "Bed",
          apartmentType: 4,
          category: "Children",
          furnitureName: "Bed295",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -71.5613
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.5613
                ],
                width: 1.9,
                height: 2.95,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5113
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -69.4113
                  ],
                  [
                    13.7067,
                    -69.4113
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -70.9213
                    ],
                    [
                      13.7669,
                      -70.9213
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -71.5113
                    ],
                    [
                      13.7067,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.231,
                      -71.0925
                    ],
                    [
                      13.6498,
                      -71.0925
                    ],
                    [
                      13.6498,
                      -71.5113
                    ],
                    [
                      13.231,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -71.3913
                    ],
                    [
                      13.8167,
                      -71.3913
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    14.7567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -71.5613
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  14.7567,
                  -71.5613
                ],
                width: 1.9,
                height: 2.95,
                rotation: -180,
                points: [
                  [
                    14.7567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -71.5613
                  ],
                  [
                    12.8567,
                    -68.6113
                  ],
                  [
                    14.7567,
                    -68.6113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.7067,
                  -71.5113
                ],
                width: 1,
                height: 2.1,
                rotation: 0,
                points: [
                  [
                    13.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -71.5113
                  ],
                  [
                    14.7067,
                    -69.4113
                  ],
                  [
                    13.7067,
                    -69.4113
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      13.7669,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -69.4715
                    ],
                    [
                      14.6465,
                      -70.9213
                    ],
                    [
                      13.7669,
                      -70.9213
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -69.4113
                    ],
                    [
                      14.7067,
                      -71.5113
                    ],
                    [
                      13.7067,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      13.8167,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -70.9713
                    ],
                    [
                      14.5967,
                      -71.3913
                    ],
                    [
                      13.8167,
                      -71.3913
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Children_Wardrobe",
      apartmentType: 4,
      category: "Children",
      furnitureName: "Wardrobe",
      pieces: [
        {
          id: "bed_storagetwo",
          name: "Bed_StorageTwo",
          apartmentType: 4,
          category: "Children",
          furnitureName: "Wardrobe",
          importance: 2,
          score: 2,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    15.8394,
                    -74.0043
                  ],
                  [
                    13.9394,
                    -74.0043
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  13.9394,
                  -75.2043
                ],
                width: 1.9,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    13.9394,
                    -75.2043
                  ],
                  [
                    15.8394,
                    -75.2043
                  ],
                  [
                    15.8394,
                    -74.0043
                  ],
                  [
                    13.9394,
                    -74.0043
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  13.9894,
                  -74.6043
                ],
                width: 1.8,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    13.9894,
                    -74.6043
                  ],
                  [
                    15.7894,
                    -74.6043
                  ],
                  [
                    15.7894,
                    -74.0043
                  ],
                  [
                    13.9894,
                    -74.0043
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      15.7894,
                      -74.6043
                    ],
                    [
                      15.7894,
                      -74.0043
                    ],
                    [
                      14.8894,
                      -74.0043
                    ],
                    [
                      14.8894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      14.8894,
                      -74.0043
                    ],
                    [
                      15.7894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      14.8894,
                      -74.6043
                    ],
                    [
                      15.7894,
                      -74.0043
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      14.8894,
                      -74.6043
                    ],
                    [
                      14.8894,
                      -74.0043
                    ],
                    [
                      13.9894,
                      -74.0043
                    ],
                    [
                      13.9894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.9894,
                      -74.0043
                    ],
                    [
                      14.8894,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      13.9894,
                      -74.6043
                    ],
                    [
                      14.8894,
                      -74.0043
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    18.0939,
                    -74.0043
                  ],
                  [
                    17.0939,
                    -74.0043
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  17.0939,
                  -75.2043
                ],
                width: 1,
                height: 1.2,
                rotation: 0,
                points: [
                  [
                    17.0939,
                    -75.2043
                  ],
                  [
                    18.0939,
                    -75.2043
                  ],
                  [
                    18.0939,
                    -74.0043
                  ],
                  [
                    17.0939,
                    -74.0043
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  17.1439,
                  -74.6043
                ],
                width: 0.9,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    17.1439,
                    -74.6043
                  ],
                  [
                    18.0439,
                    -74.6043
                  ],
                  [
                    18.0439,
                    -74.0043
                  ],
                  [
                    17.1439,
                    -74.0043
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      17.1439,
                      -74.6043
                    ],
                    [
                      18.0439,
                      -74.0043
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      17.1439,
                      -74.0043
                    ],
                    [
                      18.0439,
                      -74.6043
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      18.0439,
                      -74.6043
                    ],
                    [
                      18.0439,
                      -74.0043
                    ],
                    [
                      17.1439,
                      -74.0043
                    ],
                    [
                      17.1439,
                      -74.6043
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Kitchen_Kitchen",
      apartmentType: 4,
      category: "Kitchen",
      furnitureName: "Kitchen",
      pieces: [
        {
          id: "kitchen",
          name: "Kitchen",
          apartmentType: 4,
          category: "Kitchen",
          furnitureName: "Kitchen",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    32.3397,
                    -68.211
                  ],
                  [
                    29.8897,
                    -68.211
                  ],
                  [
                    29.8897,
                    -71.261
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  29.8897,
                  -71.261
                ],
                width: 2.45,
                height: 3.05,
                rotation: 0,
                points: [
                  [
                    29.8897,
                    -71.261
                  ],
                  [
                    32.3397,
                    -71.261
                  ],
                  [
                    32.3397,
                    -68.211
                  ],
                  [
                    29.8897,
                    -68.211
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  29.8897,
                  -71.211
                ],
                width: 2.4,
                height: 3,
                rotation: 0,
                points: [
                  [
                    29.8897,
                    -71.211
                  ],
                  [
                    32.2897,
                    -71.211
                  ],
                  [
                    32.2897,
                    -68.211
                  ],
                  [
                    29.8897,
                    -68.211
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      31.6897,
                      -68.211
                    ],
                    [
                      31.6897,
                      -68.811
                    ],
                    [
                      32.2897,
                      -68.811
                    ],
                    [
                      32.2897,
                      -68.211
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      31.6897,
                      -70.011
                    ],
                    [
                      31.6897,
                      -69.411
                    ],
                    [
                      32.2897,
                      -69.411
                    ],
                    [
                      32.2897,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      32.2897,
                      -68.811
                    ],
                    [
                      31.6897,
                      -68.811
                    ],
                    [
                      31.6897,
                      -69.411
                    ],
                    [
                      32.2897,
                      -69.411
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      31.9397,
                      -69.7976
                    ],
                    [
                      32.0397,
                      -69.6244
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      31.9397,
                      -69.6244
                    ],
                    [
                      32.0397,
                      -69.7976
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      31.8897,
                      -69.711
                    ],
                    [
                      32.0897,
                      -69.711
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      31.7647,
                      -70.011
                    ],
                    [
                      31.7647,
                      -69.411
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.8897,
                      -68.211
                    ],
                    [
                      30.4897,
                      -68.211
                    ],
                    [
                      30.4897,
                      -68.811
                    ],
                    [
                      29.8897,
                      -68.811
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.2397,
                      -68.961
                    ],
                    [
                      30.2473,
                      -68.9227
                    ],
                    [
                      30.2689,
                      -68.8903
                    ],
                    [
                      30.3014,
                      -68.8686
                    ],
                    [
                      30.3397,
                      -68.861
                    ],
                    [
                      30.3779,
                      -68.8686
                    ],
                    [
                      30.4104,
                      -68.8903
                    ],
                    [
                      30.432,
                      -68.9227
                    ],
                    [
                      30.4397,
                      -68.961
                    ],
                    [
                      30.432,
                      -68.9992
                    ],
                    [
                      30.4104,
                      -69.0317
                    ],
                    [
                      30.3779,
                      -69.0534
                    ],
                    [
                      30.3397,
                      -69.061
                    ],
                    [
                      30.3014,
                      -69.0534
                    ],
                    [
                      30.2689,
                      -69.0317
                    ],
                    [
                      30.2473,
                      -68.9992
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.1897,
                      -70.461
                    ],
                    [
                      30.2189,
                      -70.4581
                    ],
                    [
                      30.2471,
                      -70.4495
                    ],
                    [
                      30.273,
                      -70.4357
                    ],
                    [
                      30.2957,
                      -70.417
                    ],
                    [
                      30.3144,
                      -70.3943
                    ],
                    [
                      30.3282,
                      -70.3684
                    ],
                    [
                      30.3368,
                      -70.3402
                    ],
                    [
                      30.3397,
                      -70.311
                    ],
                    [
                      30.3368,
                      -70.2817
                    ],
                    [
                      30.3282,
                      -70.2536
                    ],
                    [
                      30.3144,
                      -70.2276
                    ],
                    [
                      30.2957,
                      -70.2049
                    ],
                    [
                      30.273,
                      -70.1862
                    ],
                    [
                      30.2471,
                      -70.1724
                    ],
                    [
                      30.2189,
                      -70.1638
                    ],
                    [
                      30.1897,
                      -70.161
                    ],
                    [
                      30.1604,
                      -70.1638
                    ],
                    [
                      30.1322,
                      -70.1724
                    ],
                    [
                      30.1063,
                      -70.1862
                    ],
                    [
                      30.0836,
                      -70.2049
                    ],
                    [
                      30.0649,
                      -70.2276
                    ],
                    [
                      30.0511,
                      -70.2536
                    ],
                    [
                      30.0425,
                      -70.2817
                    ],
                    [
                      30.0397,
                      -70.311
                    ],
                    [
                      30.0425,
                      -70.3402
                    ],
                    [
                      30.0511,
                      -70.3684
                    ],
                    [
                      30.0649,
                      -70.3943
                    ],
                    [
                      30.0836,
                      -70.417
                    ],
                    [
                      30.1063,
                      -70.4357
                    ],
                    [
                      30.1322,
                      -70.4495
                    ],
                    [
                      30.1604,
                      -70.4581
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.9647,
                      -70.061
                    ],
                    [
                      29.9647,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.0397,
                      -70.061
                    ],
                    [
                      30.0397,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.1147,
                      -70.061
                    ],
                    [
                      30.1147,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.1897,
                      -70.061
                    ],
                    [
                      30.1897,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.2647,
                      -70.061
                    ],
                    [
                      30.2647,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.3397,
                      -70.061
                    ],
                    [
                      30.3397,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.9647,
                      -70.561
                    ],
                    [
                      29.9647,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.0397,
                      -70.561
                    ],
                    [
                      30.0397,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.1147,
                      -70.561
                    ],
                    [
                      30.1147,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.1897,
                      -70.561
                    ],
                    [
                      30.1897,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.2647,
                      -70.561
                    ],
                    [
                      30.2647,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.3397,
                      -70.561
                    ],
                    [
                      30.3397,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.8897,
                      -70.011
                    ],
                    [
                      30.4147,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      30.4147,
                      -70.611
                    ],
                    [
                      30.4147,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.8897,
                      -70.611
                    ],
                    [
                      29.8897,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.8897,
                      -71.211
                    ],
                    [
                      30.4897,
                      -71.211
                    ],
                    [
                      30.4897,
                      -70.611
                    ],
                    [
                      29.8897,
                      -70.611
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.8897,
                      -70.611
                    ],
                    [
                      30.4897,
                      -70.611
                    ],
                    [
                      30.4897,
                      -70.011
                    ],
                    [
                      29.8897,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.4897,
                      -70.011
                    ],
                    [
                      30.4897,
                      -69.411
                    ],
                    [
                      29.8897,
                      -69.411
                    ],
                    [
                      29.8897,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.1301,
                      -69.6912
                    ],
                    [
                      29.8897,
                      -69.6912
                    ],
                    [
                      29.8897,
                      -69.7307
                    ],
                    [
                      30.1301,
                      -69.7307
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.8897,
                      -69.411
                    ],
                    [
                      30.4897,
                      -69.411
                    ],
                    [
                      30.4897,
                      -68.811
                    ],
                    [
                      29.8897,
                      -68.811
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.2397,
                      -69.261
                    ],
                    [
                      30.2473,
                      -69.2992
                    ],
                    [
                      30.2689,
                      -69.3317
                    ],
                    [
                      30.3014,
                      -69.3534
                    ],
                    [
                      30.3397,
                      -69.361
                    ],
                    [
                      30.3779,
                      -69.3534
                    ],
                    [
                      30.4104,
                      -69.3317
                    ],
                    [
                      30.432,
                      -69.2992
                    ],
                    [
                      30.4397,
                      -69.261
                    ],
                    [
                      30.432,
                      -69.2227
                    ],
                    [
                      30.4104,
                      -69.1903
                    ],
                    [
                      30.3779,
                      -69.1686
                    ],
                    [
                      30.3397,
                      -69.161
                    ],
                    [
                      30.3014,
                      -69.1686
                    ],
                    [
                      30.2689,
                      -69.1903
                    ],
                    [
                      30.2473,
                      -69.2227
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.1397,
                      -69.261
                    ],
                    [
                      30.132,
                      -69.2992
                    ],
                    [
                      30.1104,
                      -69.3317
                    ],
                    [
                      30.0779,
                      -69.3534
                    ],
                    [
                      30.0397,
                      -69.361
                    ],
                    [
                      30.0014,
                      -69.3534
                    ],
                    [
                      29.9689,
                      -69.3317
                    ],
                    [
                      29.9473,
                      -69.2992
                    ],
                    [
                      29.9397,
                      -69.261
                    ],
                    [
                      29.9473,
                      -69.2227
                    ],
                    [
                      29.9689,
                      -69.1903
                    ],
                    [
                      30.0014,
                      -69.1686
                    ],
                    [
                      30.0397,
                      -69.161
                    ],
                    [
                      30.0779,
                      -69.1686
                    ],
                    [
                      30.1104,
                      -69.1903
                    ],
                    [
                      30.132,
                      -69.2227
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      30.1397,
                      -68.961
                    ],
                    [
                      30.132,
                      -68.9227
                    ],
                    [
                      30.1104,
                      -68.8903
                    ],
                    [
                      30.0779,
                      -68.8686
                    ],
                    [
                      30.0397,
                      -68.861
                    ],
                    [
                      30.0014,
                      -68.8686
                    ],
                    [
                      29.9689,
                      -68.8903
                    ],
                    [
                      29.9473,
                      -68.9227
                    ],
                    [
                      29.9397,
                      -68.961
                    ],
                    [
                      29.9473,
                      -68.9992
                    ],
                    [
                      29.9689,
                      -69.0317
                    ],
                    [
                      30.0014,
                      -69.0534
                    ],
                    [
                      30.0397,
                      -69.061
                    ],
                    [
                      30.0779,
                      -69.0534
                    ],
                    [
                      30.1104,
                      -69.0317
                    ],
                    [
                      30.132,
                      -68.9992
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.9722,
                      -69.6912
                    ],
                    [
                      29.9722,
                      -69.5013
                    ],
                    [
                      29.9745,
                      -69.4896
                    ],
                    [
                      29.981,
                      -69.48
                    ],
                    [
                      29.9905,
                      -69.4736
                    ],
                    [
                      30.0023,
                      -69.4712
                    ],
                    [
                      30.3133,
                      -69.4712
                    ],
                    [
                      30.3628,
                      -69.4712
                    ],
                    [
                      30.3745,
                      -69.4736
                    ],
                    [
                      30.384,
                      -69.48
                    ],
                    [
                      30.3905,
                      -69.4896
                    ],
                    [
                      30.3929,
                      -69.5013
                    ],
                    [
                      30.3929,
                      -69.9206
                    ],
                    [
                      30.3905,
                      -69.9324
                    ],
                    [
                      30.384,
                      -69.9419
                    ],
                    [
                      30.3745,
                      -69.9484
                    ],
                    [
                      30.3628,
                      -69.9508
                    ],
                    [
                      30.3133,
                      -69.9508
                    ],
                    [
                      30.0023,
                      -69.9508
                    ],
                    [
                      29.9905,
                      -69.9484
                    ],
                    [
                      29.981,
                      -69.9419
                    ],
                    [
                      29.9745,
                      -69.9324
                    ],
                    [
                      29.9722,
                      -69.9206
                    ],
                    [
                      29.9722,
                      -69.7307
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    38.5472,
                    -73.011
                  ],
                  [
                    39.1472,
                    -73.011
                  ],
                  [
                    39.1472,
                    -68.211
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  37.2597,
                  -73.061
                ],
                width: 1.8875,
                height: 4.85,
                rotation: 0,
                points: [
                  [
                    37.2597,
                    -73.061
                  ],
                  [
                    39.1472,
                    -73.061
                  ],
                  [
                    39.1472,
                    -68.211
                  ],
                  [
                    37.2597,
                    -68.211
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  38.5472,
                  -73.011
                ],
                width: 0.6,
                height: 4.8,
                rotation: 0,
                points: [
                  [
                    38.5472,
                    -73.011
                  ],
                  [
                    39.1472,
                    -73.011
                  ],
                  [
                    39.1472,
                    -68.211
                  ],
                  [
                    38.5472,
                    -68.211
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      38.5472,
                      -71.211
                    ],
                    [
                      38.5472,
                      -71.811
                    ],
                    [
                      39.1472,
                      -71.811
                    ],
                    [
                      39.1472,
                      -71.211
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.5472,
                      -73.011
                    ],
                    [
                      38.5472,
                      -72.411
                    ],
                    [
                      39.1472,
                      -72.411
                    ],
                    [
                      39.1472,
                      -73.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      39.1472,
                      -71.811
                    ],
                    [
                      38.5472,
                      -71.811
                    ],
                    [
                      38.5472,
                      -72.411
                    ],
                    [
                      39.1472,
                      -72.411
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.7972,
                      -72.7976
                    ],
                    [
                      38.8972,
                      -72.6244
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.7972,
                      -72.6244
                    ],
                    [
                      38.8972,
                      -72.7976
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.7472,
                      -72.711
                    ],
                    [
                      38.9472,
                      -72.711
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.6222,
                      -73.011
                    ],
                    [
                      38.6222,
                      -72.411
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      39.1472,
                      -68.211
                    ],
                    [
                      38.5472,
                      -68.211
                    ],
                    [
                      38.5472,
                      -68.811
                    ],
                    [
                      39.1472,
                      -68.811
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.7972,
                      -68.961
                    ],
                    [
                      38.7896,
                      -68.9227
                    ],
                    [
                      38.7679,
                      -68.8903
                    ],
                    [
                      38.7355,
                      -68.8686
                    ],
                    [
                      38.6972,
                      -68.861
                    ],
                    [
                      38.659,
                      -68.8686
                    ],
                    [
                      38.6265,
                      -68.8903
                    ],
                    [
                      38.6048,
                      -68.9227
                    ],
                    [
                      38.5972,
                      -68.961
                    ],
                    [
                      38.6048,
                      -68.9992
                    ],
                    [
                      38.6265,
                      -69.0317
                    ],
                    [
                      38.659,
                      -69.0534
                    ],
                    [
                      38.6972,
                      -69.061
                    ],
                    [
                      38.7355,
                      -69.0534
                    ],
                    [
                      38.7679,
                      -69.0317
                    ],
                    [
                      38.7896,
                      -68.9992
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.8472,
                      -70.461
                    ],
                    [
                      38.818,
                      -70.4581
                    ],
                    [
                      38.7898,
                      -70.4495
                    ],
                    [
                      38.7639,
                      -70.4357
                    ],
                    [
                      38.7412,
                      -70.417
                    ],
                    [
                      38.7225,
                      -70.3943
                    ],
                    [
                      38.7087,
                      -70.3684
                    ],
                    [
                      38.7001,
                      -70.3402
                    ],
                    [
                      38.6972,
                      -70.311
                    ],
                    [
                      38.7001,
                      -70.2817
                    ],
                    [
                      38.7087,
                      -70.2536
                    ],
                    [
                      38.7225,
                      -70.2276
                    ],
                    [
                      38.7412,
                      -70.2049
                    ],
                    [
                      38.7639,
                      -70.1862
                    ],
                    [
                      38.7898,
                      -70.1724
                    ],
                    [
                      38.818,
                      -70.1638
                    ],
                    [
                      38.8472,
                      -70.161
                    ],
                    [
                      38.8765,
                      -70.1638
                    ],
                    [
                      38.9046,
                      -70.1724
                    ],
                    [
                      38.9306,
                      -70.1862
                    ],
                    [
                      38.9533,
                      -70.2049
                    ],
                    [
                      38.972,
                      -70.2276
                    ],
                    [
                      38.9858,
                      -70.2536
                    ],
                    [
                      38.9944,
                      -70.2817
                    ],
                    [
                      38.9972,
                      -70.311
                    ],
                    [
                      38.9944,
                      -70.3402
                    ],
                    [
                      38.9858,
                      -70.3684
                    ],
                    [
                      38.972,
                      -70.3943
                    ],
                    [
                      38.9533,
                      -70.417
                    ],
                    [
                      38.9306,
                      -70.4357
                    ],
                    [
                      38.9046,
                      -70.4495
                    ],
                    [
                      38.8765,
                      -70.4581
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      39.0722,
                      -70.061
                    ],
                    [
                      39.0722,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.9972,
                      -70.061
                    ],
                    [
                      38.9972,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.9222,
                      -70.061
                    ],
                    [
                      38.9222,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.8472,
                      -70.061
                    ],
                    [
                      38.8472,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.7722,
                      -70.061
                    ],
                    [
                      38.7722,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.6972,
                      -70.061
                    ],
                    [
                      38.6972,
                      -70.261
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      39.0722,
                      -70.561
                    ],
                    [
                      39.0722,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.9972,
                      -70.561
                    ],
                    [
                      38.9972,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.9222,
                      -70.561
                    ],
                    [
                      38.9222,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.8472,
                      -70.561
                    ],
                    [
                      38.8472,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.7722,
                      -70.561
                    ],
                    [
                      38.7722,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.6972,
                      -70.561
                    ],
                    [
                      38.6972,
                      -70.361
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      39.1472,
                      -70.011
                    ],
                    [
                      38.6222,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      38.6222,
                      -70.611
                    ],
                    [
                      38.6222,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      39.1472,
                      -70.611
                    ],
                    [
                      39.1472,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      39.1472,
                      -71.211
                    ],
                    [
                      38.5472,
                      -71.211
                    ],
                    [
                      38.5472,
                      -70.611
                    ],
                    [
                      39.1472,
                      -70.611
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      39.1472,
                      -70.611
                    ],
                    [
                      38.5472,
                      -70.611
                    ],
                    [
                      38.5472,
                      -70.011
                    ],
                    [
                      39.1472,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.5472,
                      -70.011
                    ],
                    [
                      38.5472,
                      -69.411
                    ],
                    [
                      39.1472,
                      -69.411
                    ],
                    [
                      39.1472,
                      -70.011
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.9067,
                      -69.6912
                    ],
                    [
                      39.1472,
                      -69.6912
                    ],
                    [
                      39.1472,
                      -69.7307
                    ],
                    [
                      38.9067,
                      -69.7307
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      39.1472,
                      -69.411
                    ],
                    [
                      38.5472,
                      -69.411
                    ],
                    [
                      38.5472,
                      -68.811
                    ],
                    [
                      39.1472,
                      -68.811
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.7972,
                      -69.261
                    ],
                    [
                      38.7896,
                      -69.2992
                    ],
                    [
                      38.7679,
                      -69.3317
                    ],
                    [
                      38.7355,
                      -69.3534
                    ],
                    [
                      38.6972,
                      -69.361
                    ],
                    [
                      38.659,
                      -69.3534
                    ],
                    [
                      38.6265,
                      -69.3317
                    ],
                    [
                      38.6048,
                      -69.2992
                    ],
                    [
                      38.5972,
                      -69.261
                    ],
                    [
                      38.6048,
                      -69.2227
                    ],
                    [
                      38.6265,
                      -69.1903
                    ],
                    [
                      38.659,
                      -69.1686
                    ],
                    [
                      38.6972,
                      -69.161
                    ],
                    [
                      38.7355,
                      -69.1686
                    ],
                    [
                      38.7679,
                      -69.1903
                    ],
                    [
                      38.7896,
                      -69.2227
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.8972,
                      -69.261
                    ],
                    [
                      38.9048,
                      -69.2992
                    ],
                    [
                      38.9265,
                      -69.3317
                    ],
                    [
                      38.959,
                      -69.3534
                    ],
                    [
                      38.9972,
                      -69.361
                    ],
                    [
                      39.0355,
                      -69.3534
                    ],
                    [
                      39.0679,
                      -69.3317
                    ],
                    [
                      39.0896,
                      -69.2992
                    ],
                    [
                      39.0972,
                      -69.261
                    ],
                    [
                      39.0896,
                      -69.2227
                    ],
                    [
                      39.0679,
                      -69.1903
                    ],
                    [
                      39.0355,
                      -69.1686
                    ],
                    [
                      38.9972,
                      -69.161
                    ],
                    [
                      38.959,
                      -69.1686
                    ],
                    [
                      38.9265,
                      -69.1903
                    ],
                    [
                      38.9048,
                      -69.2227
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      38.8972,
                      -68.961
                    ],
                    [
                      38.9048,
                      -68.9227
                    ],
                    [
                      38.9265,
                      -68.8903
                    ],
                    [
                      38.959,
                      -68.8686
                    ],
                    [
                      38.9972,
                      -68.861
                    ],
                    [
                      39.0355,
                      -68.8686
                    ],
                    [
                      39.0679,
                      -68.8903
                    ],
                    [
                      39.0896,
                      -68.9227
                    ],
                    [
                      39.0972,
                      -68.961
                    ],
                    [
                      39.0896,
                      -68.9992
                    ],
                    [
                      39.0679,
                      -69.0317
                    ],
                    [
                      39.0355,
                      -69.0534
                    ],
                    [
                      38.9972,
                      -69.061
                    ],
                    [
                      38.959,
                      -69.0534
                    ],
                    [
                      38.9265,
                      -69.0317
                    ],
                    [
                      38.9048,
                      -68.9992
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      39.0647,
                      -69.6912
                    ],
                    [
                      39.0647,
                      -69.5013
                    ],
                    [
                      39.0624,
                      -69.4896
                    ],
                    [
                      39.0559,
                      -69.48
                    ],
                    [
                      39.0463,
                      -69.4736
                    ],
                    [
                      39.0346,
                      -69.4712
                    ],
                    [
                      38.7236,
                      -69.4712
                    ],
                    [
                      38.6741,
                      -69.4712
                    ],
                    [
                      38.6624,
                      -69.4736
                    ],
                    [
                      38.6528,
                      -69.48
                    ],
                    [
                      38.6464,
                      -69.4896
                    ],
                    [
                      38.644,
                      -69.5013
                    ],
                    [
                      38.644,
                      -69.9206
                    ],
                    [
                      38.6464,
                      -69.9324
                    ],
                    [
                      38.6528,
                      -69.9419
                    ],
                    [
                      38.6624,
                      -69.9484
                    ],
                    [
                      38.6741,
                      -69.9508
                    ],
                    [
                      38.7236,
                      -69.9508
                    ],
                    [
                      39.0346,
                      -69.9508
                    ],
                    [
                      39.0463,
                      -69.9484
                    ],
                    [
                      39.0559,
                      -69.9419
                    ],
                    [
                      39.0624,
                      -69.9324
                    ],
                    [
                      39.0647,
                      -69.9206
                    ],
                    [
                      39.0647,
                      -69.7307
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Livingroom_Dining",
      apartmentType: 4,
      category: "Livingroom",
      furnitureName: "Dining",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 4,
          category: "Livingroom",
          furnitureName: "Dining",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    27.996,
                    -78.2195
                  ],
                  [
                    30.324,
                    -78.2195
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  27.996,
                  -78.2195
                ],
                width: 2.328,
                height: 2.716,
                rotation: 0,
                points: [
                  [
                    27.996,
                    -78.2195
                  ],
                  [
                    30.324,
                    -78.2195
                  ],
                  [
                    30.324,
                    -75.5035
                  ],
                  [
                    27.996,
                    -75.5035
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  28.46,
                  -77.7615
                ],
                width: 1.4,
                height: 1.9,
                rotation: 0,
                points: [
                  [
                    28.46,
                    -77.7615
                  ],
                  [
                    29.86,
                    -77.7615
                  ],
                  [
                    29.86,
                    -75.8615
                  ],
                  [
                    28.46,
                    -75.8615
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      28.76,
                      -77.4615
                    ],
                    [
                      29.56,
                      -77.4615
                    ],
                    [
                      29.56,
                      -76.1615
                    ],
                    [
                      28.76,
                      -76.1615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.36,
                      -77.4615
                    ],
                    [
                      28.96,
                      -77.4615
                    ],
                    [
                      28.96,
                      -77.7615
                    ],
                    [
                      29.36,
                      -77.7615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.36,
                      -77.7115
                    ],
                    [
                      28.96,
                      -77.7115
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.51,
                      -76.9615
                    ],
                    [
                      28.51,
                      -77.3615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.76,
                      -76.9615
                    ],
                    [
                      28.76,
                      -77.3615
                    ],
                    [
                      28.46,
                      -77.3615
                    ],
                    [
                      28.46,
                      -76.9615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.81,
                      -76.9615
                    ],
                    [
                      29.81,
                      -77.3615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.56,
                      -76.9615
                    ],
                    [
                      29.56,
                      -77.3615
                    ],
                    [
                      29.86,
                      -77.3615
                    ],
                    [
                      29.86,
                      -76.9615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.51,
                      -76.3615
                    ],
                    [
                      28.51,
                      -76.7615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.76,
                      -76.3615
                    ],
                    [
                      28.76,
                      -76.7615
                    ],
                    [
                      28.46,
                      -76.7615
                    ],
                    [
                      28.46,
                      -76.3615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.81,
                      -76.3615
                    ],
                    [
                      29.81,
                      -76.7615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.56,
                      -76.3615
                    ],
                    [
                      29.56,
                      -76.7615
                    ],
                    [
                      29.86,
                      -76.7615
                    ],
                    [
                      29.86,
                      -76.3615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.96,
                      -75.9115
                    ],
                    [
                      29.36,
                      -75.9115
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.96,
                      -76.1615
                    ],
                    [
                      29.36,
                      -76.1615
                    ],
                    [
                      29.36,
                      -75.8615
                    ],
                    [
                      28.96,
                      -75.8615
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Livingroom_DiningC",
      apartmentType: 4,
      category: "Livingroom",
      furnitureName: "DiningC",
      pieces: [
        {
          id: "dining",
          name: "Dining",
          apartmentType: 4,
          category: "Livingroom",
          furnitureName: "DiningC",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    27.996,
                    -78.2195
                  ],
                  [
                    30.124,
                    -78.2195
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  27.996,
                  -78.2195
                ],
                width: 2.128,
                height: 2.516,
                rotation: 0,
                points: [
                  [
                    27.996,
                    -78.2195
                  ],
                  [
                    30.124,
                    -78.2195
                  ],
                  [
                    30.124,
                    -75.7035
                  ],
                  [
                    27.996,
                    -75.7035
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  28.36,
                  -77.8615
                ],
                width: 1.4,
                height: 1.9,
                rotation: 0,
                points: [
                  [
                    28.36,
                    -77.8615
                  ],
                  [
                    29.76,
                    -77.8615
                  ],
                  [
                    29.76,
                    -75.9615
                  ],
                  [
                    28.36,
                    -75.9615
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      28.66,
                      -77.5615
                    ],
                    [
                      29.46,
                      -77.5615
                    ],
                    [
                      29.46,
                      -76.2615
                    ],
                    [
                      28.66,
                      -76.2615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.26,
                      -77.5615
                    ],
                    [
                      28.86,
                      -77.5615
                    ],
                    [
                      28.86,
                      -77.8615
                    ],
                    [
                      29.26,
                      -77.8615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.26,
                      -77.8115
                    ],
                    [
                      28.86,
                      -77.8115
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.41,
                      -77.0615
                    ],
                    [
                      28.41,
                      -77.4615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.66,
                      -77.0615
                    ],
                    [
                      28.66,
                      -77.4615
                    ],
                    [
                      28.36,
                      -77.4615
                    ],
                    [
                      28.36,
                      -77.0615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.71,
                      -77.0615
                    ],
                    [
                      29.71,
                      -77.4615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.46,
                      -77.0615
                    ],
                    [
                      29.46,
                      -77.4615
                    ],
                    [
                      29.76,
                      -77.4615
                    ],
                    [
                      29.76,
                      -77.0615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.41,
                      -76.4615
                    ],
                    [
                      28.41,
                      -76.8615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.66,
                      -76.4615
                    ],
                    [
                      28.66,
                      -76.8615
                    ],
                    [
                      28.36,
                      -76.8615
                    ],
                    [
                      28.36,
                      -76.4615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      29.71,
                      -76.4615
                    ],
                    [
                      29.71,
                      -76.8615
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      29.46,
                      -76.4615
                    ],
                    [
                      29.46,
                      -76.8615
                    ],
                    [
                      29.76,
                      -76.8615
                    ],
                    [
                      29.76,
                      -76.4615
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      28.86,
                      -76.0115
                    ],
                    [
                      29.26,
                      -76.0115
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      28.86,
                      -76.2615
                    ],
                    [
                      29.26,
                      -76.2615
                    ],
                    [
                      29.26,
                      -75.9615
                    ],
                    [
                      28.86,
                      -75.9615
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Livingroom_Sofa",
      apartmentType: 4,
      category: "Livingroom",
      furnitureName: "Sofa",
      pieces: [
        {
          id: "living",
          name: "Living",
          apartmentType: 4,
          category: "Livingroom",
          furnitureName: "Sofa",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    25.4886,
                    -68.6113
                  ],
                  [
                    21.3886,
                    -68.6113
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.4886,
                  -68.6113
                ],
                width: 4.1,
                height: 4.1,
                rotation: -180,
                points: [
                  [
                    25.4886,
                    -68.6113
                  ],
                  [
                    21.3886,
                    -68.6113
                  ],
                  [
                    21.3886,
                    -72.7113
                  ],
                  [
                    25.4886,
                    -72.7113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  24.4886,
                  -68.6113
                ],
                width: 2.1,
                height: 3.1,
                rotation: -180,
                points: [
                  [
                    24.4886,
                    -68.6113
                  ],
                  [
                    22.3886,
                    -68.6113
                  ],
                  [
                    22.3886,
                    -71.7113
                  ],
                  [
                    24.4886,
                    -71.7113
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      22.8886,
                      -70.4113
                    ],
                    [
                      23.9886,
                      -70.4113
                    ],
                    [
                      23.9886,
                      -69.9113
                    ],
                    [
                      22.8886,
                      -69.9113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5886,
                      -68.8113
                    ],
                    [
                      24.2886,
                      -68.8113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.1553,
                      -68.8113
                    ],
                    [
                      23.1553,
                      -69.4113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.722,
                      -68.8113
                    ],
                    [
                      23.722,
                      -69.4113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5886,
                      -69.4113
                    ],
                    [
                      22.5886,
                      -68.8113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5886,
                      -68.8113
                    ],
                    [
                      22.5886,
                      -68.6113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2886,
                      -68.6113
                    ],
                    [
                      24.2886,
                      -68.8113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2886,
                      -68.8113
                    ],
                    [
                      24.2886,
                      -69.4113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.3886,
                      -69.4113
                    ],
                    [
                      24.4886,
                      -69.4113
                    ],
                    [
                      24.4886,
                      -68.6113
                    ],
                    [
                      22.3886,
                      -68.6113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.1886,
                      -70.9113
                    ],
                    [
                      22.3886,
                      -70.9113
                    ],
                    [
                      22.3886,
                      -71.7113
                    ],
                    [
                      23.1886,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0386,
                      -71.5113
                    ],
                    [
                      23.0386,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0386,
                      -70.9113
                    ],
                    [
                      23.0386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0386,
                      -71.5113
                    ],
                    [
                      22.5386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5386,
                      -71.5113
                    ],
                    [
                      22.5386,
                      -70.9113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5386,
                      -71.7113
                    ],
                    [
                      22.5386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6886,
                      -70.9113
                    ],
                    [
                      24.4886,
                      -70.9113
                    ],
                    [
                      24.4886,
                      -71.7113
                    ],
                    [
                      23.6886,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.8386,
                      -71.5113
                    ],
                    [
                      23.8386,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.8386,
                      -70.9113
                    ],
                    [
                      23.8386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.8386,
                      -71.5113
                    ],
                    [
                      24.3386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.3386,
                      -71.5113
                    ],
                    [
                      24.3386,
                      -70.9113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.3386,
                      -71.7113
                    ],
                    [
                      24.3386,
                      -71.5113
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.4997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -74.2843
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.4997,
                  -74.2843
                ],
                width: 4.1,
                height: 2.8,
                rotation: -180,
                points: [
                  [
                    25.4997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -77.0843
                  ],
                  [
                    25.4997,
                    -77.0843
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  25.4997,
                  -74.2843
                ],
                width: 4.1,
                height: 1.8,
                rotation: 180,
                points: [
                  [
                    25.4997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -76.0843
                  ],
                  [
                    25.4997,
                    -76.0843
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      25.4997,
                      -75.4343
                    ],
                    [
                      25.2997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2997,
                      -75.4343
                    ],
                    [
                      24.6997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2997,
                      -75.9343
                    ],
                    [
                      25.2997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6997,
                      -75.9343
                    ],
                    [
                      25.2997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2997,
                      -75.9343
                    ],
                    [
                      25.4997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.6997,
                      -76.0843
                    ],
                    [
                      24.6997,
                      -75.2843
                    ],
                    [
                      25.4997,
                      -75.2843
                    ],
                    [
                      25.4997,
                      -76.0843
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8997,
                      -76.0843
                    ],
                    [
                      23.9997,
                      -76.0843
                    ],
                    [
                      23.9997,
                      -75.5843
                    ],
                    [
                      22.8997,
                      -75.5843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5997,
                      -74.4843
                    ],
                    [
                      24.2997,
                      -74.4843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.1664,
                      -74.4843
                    ],
                    [
                      23.1664,
                      -75.0843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.7331,
                      -74.4843
                    ],
                    [
                      23.7331,
                      -75.0843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5997,
                      -75.0843
                    ],
                    [
                      22.5997,
                      -74.4843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5997,
                      -74.4843
                    ],
                    [
                      22.5997,
                      -74.2843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2997,
                      -74.2843
                    ],
                    [
                      24.2997,
                      -74.4843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2997,
                      -74.4843
                    ],
                    [
                      24.2997,
                      -75.0843
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.3997,
                      -75.0843
                    ],
                    [
                      24.4997,
                      -75.0843
                    ],
                    [
                      24.4997,
                      -74.2843
                    ],
                    [
                      22.3997,
                      -74.2843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.3997,
                      -75.4343
                    ],
                    [
                      21.5997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.5997,
                      -75.4343
                    ],
                    [
                      22.1997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.5997,
                      -75.9343
                    ],
                    [
                      21.5997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.1997,
                      -75.9343
                    ],
                    [
                      21.5997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.5997,
                      -75.9343
                    ],
                    [
                      21.3997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.1997,
                      -76.0843
                    ],
                    [
                      22.1997,
                      -75.2843
                    ],
                    [
                      21.3997,
                      -75.2843
                    ],
                    [
                      21.3997,
                      -76.0843
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_Livingroom_SofaC",
      apartmentType: 4,
      category: "Livingroom",
      furnitureName: "SofaC",
      pieces: [
        {
          id: "living",
          name: "Living",
          apartmentType: 4,
          category: "Livingroom",
          furnitureName: "SofaC",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    25.4886,
                    -68.6113
                  ],
                  [
                    22.3886,
                    -68.6113
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.4886,
                  -68.6113
                ],
                width: 3.1,
                height: 3.6,
                rotation: -180,
                points: [
                  [
                    25.4886,
                    -68.6113
                  ],
                  [
                    22.3886,
                    -68.6113
                  ],
                  [
                    22.3886,
                    -72.2113
                  ],
                  [
                    25.4886,
                    -72.2113
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  24.9886,
                  -68.6113
                ],
                width: 2.1,
                height: 3.1,
                rotation: -180,
                points: [
                  [
                    24.9886,
                    -68.6113
                  ],
                  [
                    22.8886,
                    -68.6113
                  ],
                  [
                    22.8886,
                    -71.7113
                  ],
                  [
                    24.9886,
                    -71.7113
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      23.3886,
                      -70.4113
                    ],
                    [
                      24.4886,
                      -70.4113
                    ],
                    [
                      24.4886,
                      -69.9113
                    ],
                    [
                      23.3886,
                      -69.9113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0886,
                      -68.8113
                    ],
                    [
                      24.7886,
                      -68.8113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.6553,
                      -68.8113
                    ],
                    [
                      23.6553,
                      -69.4113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.222,
                      -68.8113
                    ],
                    [
                      24.222,
                      -69.4113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0886,
                      -69.4113
                    ],
                    [
                      23.0886,
                      -68.8113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0886,
                      -68.8113
                    ],
                    [
                      23.0886,
                      -68.6113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.7886,
                      -68.6113
                    ],
                    [
                      24.7886,
                      -68.8113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.7886,
                      -68.8113
                    ],
                    [
                      24.7886,
                      -69.4113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8886,
                      -69.4113
                    ],
                    [
                      24.9886,
                      -69.4113
                    ],
                    [
                      24.9886,
                      -68.6113
                    ],
                    [
                      22.8886,
                      -68.6113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      23.6886,
                      -70.9113
                    ],
                    [
                      22.8886,
                      -70.9113
                    ],
                    [
                      22.8886,
                      -71.7113
                    ],
                    [
                      23.6886,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.5386,
                      -71.5113
                    ],
                    [
                      23.5386,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.5386,
                      -70.9113
                    ],
                    [
                      23.5386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.5386,
                      -71.5113
                    ],
                    [
                      23.0386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0386,
                      -71.5113
                    ],
                    [
                      23.0386,
                      -70.9113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.0386,
                      -71.7113
                    ],
                    [
                      23.0386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.1886,
                      -70.9113
                    ],
                    [
                      24.9886,
                      -70.9113
                    ],
                    [
                      24.9886,
                      -71.7113
                    ],
                    [
                      24.1886,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.3386,
                      -71.5113
                    ],
                    [
                      24.3386,
                      -71.7113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.3386,
                      -70.9113
                    ],
                    [
                      24.3386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.3386,
                      -71.5113
                    ],
                    [
                      24.8386,
                      -71.5113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.8386,
                      -71.5113
                    ],
                    [
                      24.8386,
                      -70.9113
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.8386,
                      -71.7113
                    ],
                    [
                      24.8386,
                      -71.5113
                    ]
                  ]
                }
              ]
            },
            {
              linePlacement: {
                points: [
                  [
                    25.4997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -74.2843
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  25.4997,
                  -74.2843
                ],
                width: 4.1,
                height: 2.5,
                rotation: -180,
                points: [
                  [
                    25.4997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -76.7843
                  ],
                  [
                    25.4997,
                    -76.7843
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  25.4997,
                  -74.2843
                ],
                width: 4.1,
                height: 1.8,
                rotation: 180,
                points: [
                  [
                    25.4997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -74.2843
                  ],
                  [
                    21.3997,
                    -76.0843
                  ],
                  [
                    25.4997,
                    -76.0843
                  ]
                ]
              },
              geometry: [
                {
                  closed: false,
                  points: [
                    [
                      25.4997,
                      -75.4343
                    ],
                    [
                      25.2997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2997,
                      -75.4343
                    ],
                    [
                      24.6997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2997,
                      -75.9343
                    ],
                    [
                      25.2997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.6997,
                      -75.9343
                    ],
                    [
                      25.2997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      25.2997,
                      -75.9343
                    ],
                    [
                      25.4997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      24.6997,
                      -76.0843
                    ],
                    [
                      24.6997,
                      -75.2843
                    ],
                    [
                      25.4997,
                      -75.2843
                    ],
                    [
                      25.4997,
                      -76.0843
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.8997,
                      -76.0843
                    ],
                    [
                      23.9997,
                      -76.0843
                    ],
                    [
                      23.9997,
                      -75.5843
                    ],
                    [
                      22.8997,
                      -75.5843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5997,
                      -74.4843
                    ],
                    [
                      24.2997,
                      -74.4843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.1664,
                      -74.4843
                    ],
                    [
                      23.1664,
                      -75.0843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      23.7331,
                      -74.4843
                    ],
                    [
                      23.7331,
                      -75.0843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5997,
                      -75.0843
                    ],
                    [
                      22.5997,
                      -74.4843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.5997,
                      -74.4843
                    ],
                    [
                      22.5997,
                      -74.2843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2997,
                      -74.2843
                    ],
                    [
                      24.2997,
                      -74.4843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      24.2997,
                      -74.4843
                    ],
                    [
                      24.2997,
                      -75.0843
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.3997,
                      -75.0843
                    ],
                    [
                      24.4997,
                      -75.0843
                    ],
                    [
                      24.4997,
                      -74.2843
                    ],
                    [
                      22.3997,
                      -74.2843
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.3997,
                      -75.4343
                    ],
                    [
                      21.5997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.5997,
                      -75.4343
                    ],
                    [
                      22.1997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.5997,
                      -75.9343
                    ],
                    [
                      21.5997,
                      -75.4343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      22.1997,
                      -75.9343
                    ],
                    [
                      21.5997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      21.5997,
                      -75.9343
                    ],
                    [
                      21.3997,
                      -75.9343
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      22.1997,
                      -76.0843
                    ],
                    [
                      22.1997,
                      -75.2843
                    ],
                    [
                      21.3997,
                      -75.2843
                    ],
                    [
                      21.3997,
                      -76.0843
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_WC_Sinc",
      apartmentType: 4,
      category: "WC",
      furnitureName: "Sinc",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 4,
          category: "WC",
          furnitureName: "Sinc",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -70.9151
                ],
                width: 0.9,
                height: 1.15,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -70.9151
                  ],
                  [
                    42.89,
                    -70.9151
                  ],
                  [
                    42.89,
                    -69.7651
                  ],
                  [
                    41.99,
                    -69.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.19,
                  -70.2051
                ],
                width: 0.5,
                height: 0.44,
                rotation: 0,
                points: [
                  [
                    42.19,
                    -70.2051
                  ],
                  [
                    42.69,
                    -70.2051
                  ],
                  [
                    42.69,
                    -69.7651
                  ],
                  [
                    42.19,
                    -69.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.4597,
                      -69.9943
                    ],
                    [
                      42.4597,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.7951
                    ],
                    [
                      42.4203,
                      -69.9943
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.4597,
                      -69.8776
                    ],
                    [
                      42.6298,
                      -69.8776
                    ],
                    [
                      42.6415,
                      -69.88
                    ],
                    [
                      42.6511,
                      -69.8864
                    ],
                    [
                      42.6575,
                      -69.896
                    ],
                    [
                      42.6599,
                      -69.9077
                    ],
                    [
                      42.6599,
                      -70.1366
                    ],
                    [
                      42.6575,
                      -70.1483
                    ],
                    [
                      42.6511,
                      -70.1578
                    ],
                    [
                      42.6415,
                      -70.1643
                    ],
                    [
                      42.6298,
                      -70.1667
                    ],
                    [
                      42.2502,
                      -70.1667
                    ],
                    [
                      42.2385,
                      -70.1643
                    ],
                    [
                      42.2289,
                      -70.1578
                    ],
                    [
                      42.2225,
                      -70.1483
                    ],
                    [
                      42.2201,
                      -70.1366
                    ],
                    [
                      42.2201,
                      -69.9077
                    ],
                    [
                      42.2225,
                      -69.896
                    ],
                    [
                      42.2289,
                      -69.8864
                    ],
                    [
                      42.2385,
                      -69.88
                    ],
                    [
                      42.2502,
                      -69.8776
                    ],
                    [
                      42.4203,
                      -69.8776
                    ]
                  ]
                },
                {
                  closed: true,
                  points: [
                    [
                      42.69,
                      -70.1448
                    ],
                    [
                      42.6853,
                      -70.1683
                    ],
                    [
                      42.6724,
                      -70.1874
                    ],
                    [
                      42.6532,
                      -70.2003
                    ],
                    [
                      42.6298,
                      -70.2051
                    ],
                    [
                      42.2502,
                      -70.2051
                    ],
                    [
                      42.2268,
                      -70.2003
                    ],
                    [
                      42.2076,
                      -70.1874
                    ],
                    [
                      42.1947,
                      -70.1683
                    ],
                    [
                      42.19,
                      -70.1448
                    ],
                    [
                      42.19,
                      -69.7651
                    ],
                    [
                      42.69,
                      -69.7651
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: "4_WC_Toilet",
      apartmentType: 4,
      category: "WC",
      furnitureName: "Toilet",
      pieces: [
        {
          id: "bath",
          name: "Bath",
          apartmentType: 4,
          category: "WC",
          furnitureName: "Toilet",
          importance: 1,
          score: 20,
          variants: [
            {
              linePlacement: {
                points: [
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxBig: {
                origin: [
                  41.99,
                  -68.9666
                ],
                width: 0.9,
                height: 1.2015,
                rotation: 0,
                points: [
                  [
                    41.99,
                    -68.9666
                  ],
                  [
                    42.89,
                    -68.9666
                  ],
                  [
                    42.89,
                    -67.7651
                  ],
                  [
                    41.99,
                    -67.7651
                  ]
                ]
              },
              bboxSmall: {
                origin: [
                  42.24,
                  -68.3651
                ],
                width: 0.4,
                height: 0.6,
                rotation: 0,
                points: [
                  [
                    42.24,
                    -68.3651
                  ],
                  [
                    42.64,
                    -68.3651
                  ],
                  [
                    42.64,
                    -67.7651
                  ],
                  [
                    42.24,
                    -67.7651
                  ]
                ]
              },
              geometry: [
                {
                  closed: true,
                  points: [
                    [
                      42.2394,
                      -68.1647
                    ],
                    [
                      42.2504,
                      -67.9869
                    ],
                    [
                      42.2832,
                      -67.8541
                    ],
                    [
                      42.5968,
                      -67.8541
                    ],
                    [
                      42.6292,
                      -67.9869
                    ],
                    [
                      42.64,
                      -68.1647
                    ],
                    [
                      42.6362,
                      -68.2038
                    ],
                    [
                      42.6248,
                      -68.2414
                    ],
                    [
                      42.6063,
                      -68.276
                    ],
                    [
                      42.5813,
                      -68.3064
                    ],
                    [
                      42.551,
                      -68.3313
                    ],
                    [
                      42.5164,
                      -68.3498
                    ],
                    [
                      42.4788,
                      -68.3612
                    ],
                    [
                      42.4397,
                      -68.3651
                    ],
                    [
                      42.4006,
                      -68.3612
                    ],
                    [
                      42.3631,
                      -68.3498
                    ],
                    [
                      42.3284,
                      -68.3313
                    ],
                    [
                      42.2981,
                      -68.3064
                    ],
                    [
                      42.2732,
                      -68.276
                    ],
                    [
                      42.2547,
                      -68.2414
                    ],
                    [
                      42.2433,
                      -68.2038
                    ]
                  ]
                },
                {
                  closed: false,
                  points: [
                    [
                      42.63,
                      -67.9929
                    ],
                    [
                      42.63,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.7651
                    ],
                    [
                      42.2494,
                      -67.994
                    ]
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ]
};

// ../../furnisher-engine/src/library/default/fallbacks.json
var fallbacks_default = {
  about: "Smaller fallback pieces. A room is first furnished with the regular pieces of placement_order.md. Only when that leaves a step without any valid placement, the rules below are tried in this order, each on its own; the first rule that furnishes the room completely is used, and the room's score is reduced by the rule's own penaltyPoints, or by the file's penaltyPoints when the rule names none (points of the 0 to 100 room score). When no rule completes the room, the regular result stands. The pieces are made by furn_library/make_fallback_pieces.py and furn_library/make_living_fallbacks.py.",
  penaltyPoints: 2,
  rules: [
    {
      id: "bathtub-160",
      room: "Bathroom",
      aptTypes: [1, 2, 3, 4],
      replace: { Bathtube: "Bathtube160", Sinc: "Sinc112" },
      label: "bathtub 1.60 m and washbasin free area 1.12 m deep (instead of 1.70 m and 1.15 m)"
    },
    {
      id: "children-bed-end-80",
      room: "Children",
      aptTypes: [1, 2, 3, 4],
      replace: { Bed: "Bed295" },
      label: "children's bed with a free strip of 0.80 m at its end (instead of 0.85 m)"
    },
    {
      id: "kitchen-220",
      room: "Kitchen",
      aptTypes: [1],
      replace: { Kitchen: "Kitchen220" },
      label: "kitchen counter 2.20 m (instead of 2.40 m)"
    },
    {
      id: "kitchen-L-230",
      room: "Kitchen",
      aptTypes: [2, 3],
      replace: { Kitchen: "Kitchen230" },
      label: "L kitchen with a long leg of 2.30 m (instead of 2.40 m)"
    },
    {
      id: "kitchen-of-3-rooms",
      room: "Kitchen",
      aptTypes: [4],
      replace: { Kitchen: { name: "Kitchen", aptType: 3 } },
      label: "kitchen of a 3-room apartment: L of 2.40 + 1.80 m or a 3.60 m line (instead of 2.45 + 3.05 m or 4.80 m)"
    },
    {
      id: "kitchen-of-3-rooms-L-230",
      room: "Kitchen",
      aptTypes: [4],
      replace: { Kitchen: { name: "Kitchen230", aptType: 3 } },
      label: "kitchen of a 3-room apartment with a long leg of 2.30 m: L of 2.30 + 1.80 m or a 3.60 m line"
    },
    {
      id: "double-bed-160",
      room: "Bedroom",
      aptTypes: [1, 2, 3, 4],
      replace: { Bed: "Bed160" },
      label: "double bed 1.60 m wide with 0.60 m beside it (instead of 2.00 m with 0.80 m)"
    },
    {
      id: "living-sofa-compact",
      room: "Living room",
      aptTypes: [2, 3, 4],
      penaltyPoints: 2,
      replace: { Sofa: "SofaC" },
      label: "sofa group with less free floor in front of it and beside it (0.70 m in front instead of 1.00 m)"
    },
    {
      id: "living-compact",
      room: "Living room",
      aptTypes: [2, 3, 4],
      penaltyPoints: 4,
      replace: { Sofa: "SofaC", Dining: "DiningC" },
      label: "sofa group with less free floor (0.70 m in front instead of 1.00 m) and dining table with 0.40 m free around it (instead of 0.50 m)"
    },
    {
      id: "living-sofa-alone",
      room: "Living room",
      aptTypes: [2],
      penaltyPoints: 5,
      replace: { Sofa: { name: "Sofa", aptType: 1 } },
      label: "two-seat sofa of a 1-room apartment, 2.00 x 1.30 m (instead of the sofa with coffee table, 2.90 x 2.80 m)"
    },
    {
      id: "living-sofa-no-armchair",
      room: "Living room",
      aptTypes: [3, 4],
      penaltyPoints: 5,
      replace: { Sofa: { name: "Sofa", aptType: 2 } },
      label: "sofa and coffee table of a 2-room apartment, 2.90 x 2.80 m, without armchairs (instead of 4.10 x 2.80 m)"
    },
    {
      id: "living-table-4-sofa-compact",
      room: "Living room",
      aptTypes: [3],
      penaltyPoints: 7,
      replace: { Dining: "Dining4", Sofa: "SofaC" },
      label: "dining table for 4 (instead of 5) and sofa group with less free floor"
    },
    {
      id: "living-table-5-sofa-compact",
      room: "Living room",
      aptTypes: [4],
      penaltyPoints: 7,
      replace: { Dining: { name: "Dining", aptType: 3 }, Sofa: "SofaC" },
      label: "dining table for 5 of a 3-room apartment (instead of 6) and sofa group with less free floor"
    },
    {
      id: "living-table-4-sofa-no-armchair",
      room: "Living room",
      aptTypes: [3],
      penaltyPoints: 10,
      replace: { Dining: "Dining4", Sofa: { name: "Sofa", aptType: 2 } },
      label: "dining table for 4 (instead of 5) and sofa with coffee table, without the armchair"
    },
    {
      id: "living-table-5-sofa-no-armchair",
      room: "Living room",
      aptTypes: [4],
      penaltyPoints: 10,
      replace: { Dining: { name: "Dining", aptType: 3 }, Sofa: { name: "Sofa", aptType: 2 } },
      label: "dining table for 5 of a 3-room apartment (instead of 6) and sofa with coffee table, without armchairs"
    },
    {
      id: "living-smallest",
      room: "Living room",
      aptTypes: [4],
      penaltyPoints: 15,
      replace: { Dining: { name: "Dining4", aptType: 3 }, Sofa: { name: "Sofa", aptType: 2 } },
      label: "dining table for 4 (instead of 6) and sofa with coffee table, without armchairs"
    }
  ]
};

// raw-md:<furnisher>\furnisher-engine\src\library\default\placement_order.md
var placement_order_default = "# Room Furnishing Pipelines\r\n\r\nDefines the order in which furniture is placed per room type.\r\n\r\n## Editing rules\r\n- Section headings (`##`) must match the `RoomName` values in `types.ts`.\r\n  Children rooms (`Children 1` through `Children 4`) all share the `## Children` section below.\r\n- Each numbered list item is one placement step. Order matters \u2014 earlier pieces are placed first and their footprint is subtracted before the next step runs.\r\n- Furniture names must match the `furnitureName` field in the furniture library exactly (case-sensitive).\r\n  Valid names: `Bed`, `Wardrobe`, `Sofa`, `Dining`, `Kitchen`, `Sinc`, `Toilet`, `Bathtube`, `Shower`\r\n- Use ` | ` to list alternatives for steps where the furniture type depends on apartment size\r\n  (e.g. `Bathtube | Shower`). The pipeline picks whichever name the library has for the current apartment type, in left-to-right order.\r\n- The pipeline validates all names against the library before running. Missing names log a warning and the step is skipped \u2014 they do not crash the run.\r\n- To reorder: change the numbering. To add a piece: insert a new numbered line. No code changes needed.\r\n\r\n---\r\n\r\n## Bedroom\r\n1. Bed\r\n2. Wardrobe\r\n\r\n## Children\r\n1. Bed\r\n2. Wardrobe\r\n\r\n## Living room\r\n1. Sofa\r\n2. Dining\r\n\r\n## Kitchen\r\n1. Kitchen\r\n\r\n## Bathroom\r\n1. Bathtube | Shower\r\n2. Toilet\r\n3. Sinc\r\n\r\n## WC\r\n1. Toilet\r\n2. Sinc\r\n";

// ../../furnisher-engine/src/library/pipelineParser.ts
function parsePipelineMd(md) {
  const result = {};
  let currentSection = null;
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("## ")) {
      currentSection = line.slice(3).trim();
      result[currentSection] = [];
      continue;
    }
    const listMatch = line.match(/^\d+\.\s+(.+)$/);
    if (listMatch && currentSection !== null) {
      const alternatives = listMatch[1].split("|").map((s) => s.trim()).filter(Boolean);
      if (alternatives.length > 0) {
        result[currentSection].push(alternatives);
      }
    }
  }
  return result;
}

// ../../furnisher-engine/src/library/loader.ts
var defaultLibrary = furniture_library_default;
var defaultPipeline = parsePipelineMd(placement_order_default);
var defaultFallbacks = fallbacks_default;

// ../../furnisher-engine/src/library/lookup.ts
var ROOM_TO_CATEGORY = {
  "Bedroom": "Bedroom",
  "Living room": "Livingroom",
  "Bathroom": "Bathroom",
  "WC": "WC",
  "Kitchen": "Kitchen",
  "Children 1": "Children",
  "Children 2": "Children",
  "Children 3": "Children",
  "Children 4": "Children"
};
function roomNameToCategory(name) {
  return ROOM_TO_CATEGORY[name];
}
function findFurnitureByName(library, aptType, category, name) {
  const exact = library.furniture.find(
    (f) => f.apartmentType === aptType && f.category === category && f.furnitureName === name
  );
  if (exact) return exact;
  const candidates = library.furniture.filter((f) => f.category === category && f.furnitureName === name).sort((a, b) => a.apartmentType - b.apartmentType);
  if (!candidates.length) return null;
  return candidates.find((f) => f.apartmentType >= aptType) ?? candidates[candidates.length - 1];
}
function resolveStepNearestType(library, aptType, category, alternatives) {
  for (const name of alternatives) {
    const entry = findFurnitureByName(library, aptType, category, name);
    if (entry) return { entry, name };
  }
  return null;
}
function resolveStep(library, aptType, category, alternatives) {
  for (const name of alternatives) {
    const entry = library.furniture.find(
      (f) => f.apartmentType === aptType && f.category === category && f.furnitureName === name
    );
    if (entry) return { entry, name };
  }
  return resolveStepNearestType(library, aptType, category, alternatives);
}

// ../../furnisher-engine/src/engine/scorer.ts
function nodeScore(count) {
  if (count <= 0) return 0;
  if (count === 1) return 0.75;
  return 1;
}
function getLevelWeights(roomName, stepCount) {
  if (stepCount === 0) return [];
  if (roomName === "Bedroom" && stepCount >= 2) {
    const tail = stepCount - 2;
    return [0.6, 0.4, ...Array(tail).fill(0)].slice(0, stepCount);
  }
  if (roomName.startsWith("Children") && stepCount >= 2) {
    const tail = stepCount - 2;
    return [0.7, 0.3, ...Array(tail).fill(0)].slice(0, stepCount);
  }
  const w = 1 / stepCount;
  return Array(stepCount).fill(w);
}
function scoreRoom(roomName, result) {
  const { steps } = result;
  const weights = getLevelWeights(roomName, steps.length);
  const stepScores = steps.map((step, i) => {
    const preferredCount = step.allOptions.filter((o) => o.variantIndex === 0).length;
    const fallbackCount = step.allOptions.filter((o) => o.variantIndex > 0).length;
    const usedFallbackVariant = preferredCount === 0 && fallbackCount > 0;
    const effectiveCount = preferredCount > 0 ? preferredCount : fallbackCount;
    const ns = usedFallbackVariant ? nodeScore(effectiveCount) * 0.85 : nodeScore(effectiveCount);
    return {
      furnitureName: step.furnitureName,
      preferredCount,
      fallbackCount,
      usedFallbackVariant,
      nodeScore: ns,
      levelWeight: weights[i] ?? 0
    };
  });
  const raw = stepScores.reduce((sum, s) => sum + s.nodeScore * s.levelWeight, 0);
  const score = Math.round(raw * 1e3) / 10;
  return { roomName, score, steps: stepScores };
}

// src/core.ts
var ADJACENT_DOOR_THRESHOLD = 0.4;
function polygonSignedArea(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}
function simplifyPolygon2(pts, minEdge = 5e-3, collinearTol = 2e-3) {
  if (pts.length <= 3) return pts;
  let out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1];
    const curr = pts[i];
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) >= minEdge) out.push(curr);
  }
  while (out.length > 3) {
    const first = out[0], last = out[out.length - 1];
    if (Math.hypot(last[0] - first[0], last[1] - first[1]) < minEdge) out.pop();
    else break;
  }
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const prev = out[(i - 1 + out.length) % out.length];
      const curr = out[i];
      const nxt = out[(i + 1) % out.length];
      const cross = Math.abs(
        (curr[0] - prev[0]) * (nxt[1] - prev[1]) - (nxt[0] - prev[0]) * (curr[1] - prev[1])
      );
      if (cross > collinearTol) {
        next.push(curr);
      } else {
        changed = true;
      }
    }
    if (next.length >= 3) out = next;
  }
  return out.length >= 3 ? out : pts;
}
function normalizePolygon(pts) {
  const s = simplifyPolygon(simplifyPolygon2(pts));
  return polygonSignedArea(s) < 0 ? [...s].reverse() : s;
}
function distPointToSegment(p, a, b) {
  const [px, py] = p, [ax, ay] = a, [bx, by] = b;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function distPointToPolygon(p, poly) {
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = distPointToSegment(p, poly[i], poly[(i + 1) % poly.length]);
    if (d < min) min = d;
  }
  return min;
}
var VALID_ROOM_NAMES = /* @__PURE__ */ new Set([
  "Bedroom",
  "Living room",
  "Bathroom",
  "WC",
  "Kitchen",
  "Children 1",
  "Children 2",
  "Children 3",
  "Children 4"
]);
function resolveRoomName(raw, childCounter) {
  const name = (raw ?? "").replace(/^\s*\d+[\s._-]*/, "").trim();
  if (/^children$/i.test(name)) {
    childCounter.n++;
    return `Children ${Math.min(4, childCounter.n)}`;
  }
  for (const valid of VALID_ROOM_NAMES) {
    if (valid.toLowerCase() === name.toLowerCase()) return valid;
  }
  if (/^children\s*\d+$/i.test(name)) {
    const n = parseInt(name.replace(/\D+/g, ""), 10) || 1;
    return `Children ${Math.min(4, n)}`;
  }
  return name;
}
function inferApartmentType(names) {
  const hasSleeping = names.some((n) => n === "Bedroom" || n.startsWith("Children"));
  const qualifying = names.filter(
    (n) => n === "Living room" || n === "Bedroom" || n.startsWith("Children")
  ).length;
  const min = hasSleeping ? 2 : 1;
  return Math.min(4, Math.max(min, qualifying || min));
}
function buildVariantGroups(allOptions) {
  const groups = [];
  for (let i = 0; i < allOptions.length; i++) {
    const vi = allOptions[i].variantIndex;
    const last = groups[groups.length - 1];
    if (last && last.variantIndex === vi) {
      last.count++;
    } else {
      groups.push({ variantIndex: vi, startFlatIndex: i, count: 1 });
    }
  }
  return groups;
}
var FREESTANDING = /* @__PURE__ */ new Set(["Dining"]);
function sectionName(name) {
  return name.startsWith("Children") ? "Children" : name;
}
function aabbOverlap(pts1, pts2) {
  if (!pts1.length || !pts2.length) return false;
  const xs1 = pts1.map((p) => p[0]), ys1 = pts1.map((p) => p[1]);
  const xs2 = pts2.map((p) => p[0]), ys2 = pts2.map((p) => p[1]);
  const eps = 1e-3;
  return Math.max(...xs1) > Math.min(...xs2) + eps && Math.max(...xs2) > Math.min(...xs1) + eps && Math.max(...ys1) > Math.min(...ys2) + eps && Math.max(...ys2) > Math.min(...ys1) + eps;
}
function runStrictPipelineAt(room, aptType, selectedIndices, opts) {
  const lib = opts?.library ?? defaultLibrary;
  const pipeline = opts?.pipeline ?? defaultPipeline;
  const steps = pipeline[sectionName(room.name)] ?? [];
  const category = roomNameToCategory(room.name);
  const choose = opts?.choose ?? ((alts) => resolveStepNearestType(lib, aptType, category, alts));
  const originalWalls = room.polygon.map(
    (a, i) => [a, room.polygon[(i + 1) % room.polygon.length]]
  );
  const doorRects = getDoorRectangles(room);
  let roomFullChain = room.polygon;
  let roomRdcChain = room.polygon;
  for (const rect of doorRects) roomRdcChain = subtractPolygon(roomRdcChain, rect);
  const placedSmallBboxes = [];
  const resultSteps = [];
  const warnings = [];
  for (let i = 0; i < steps.length; i++) {
    const alternatives = steps[i];
    const chosen = choose(alternatives, i);
    const entry = chosen ? chosen.entry : null;
    const resolvedName = chosen ? chosen.name : "";
    if (!entry) {
      warnings.push(`No library entry for [${alternatives.join(" | ")}] in ${category} apt ${aptType} \u2014 skipped`);
      resultSteps.push({ furnitureName: alternatives.join(" | "), allOptions: [], selectedIndex: -1, selected: null });
      continue;
    }
    const placementOpts = {
      referenceWalls: FREESTANDING.has(resolvedName) ? void 0 : originalWalls,
      collisionPolygon: roomFullChain,
      edgePolygon: roomRdcChain
    };
    const allRaw = getAllPlacements(room, entry, placementOpts);
    if (allRaw.length === 0) {
      warnings.push(`No valid placement found for "${resolvedName}" \u2014 skipped`);
      resultSteps.push({ furnitureName: resolvedName, allOptions: [], selectedIndex: -1, selected: null });
      continue;
    }
    const strictOptions = allRaw.filter(
      (opt) => !placedSmallBboxes.some(
        (prev) => aabbOverlap(opt.placed.transformedBbox, prev)
      )
    );
    const useOptions = strictOptions.length > 0 ? strictOptions : allRaw;
    if (strictOptions.length === 0) {
      warnings.push(`"${resolvedName}": all placements interfere with clearance zones \u2014 using best available`);
    }
    const raw = selectedIndices[i] ?? 0;
    const selectedIndex = Math.min(Math.max(raw, 0), useOptions.length - 1);
    const selected = useOptions[selectedIndex];
    resultSteps.push({ furnitureName: resolvedName, allOptions: useOptions, selectedIndex, selected });
    placedSmallBboxes.push(selected.placed.transformedSmallBbox);
    roomFullChain = subtractPolygon(roomFullChain, selected.placed.smallCutout);
    roomRdcChain = subtractPolygon(roomRdcChain, selected.placed.largeCutout);
  }
  return { steps: resultSteps, warnings };
}
function sortOptionsByScore(room, aptType, steps, opts) {
  const bestGenIdxPrev = [];
  const bestGenIndices = [];
  const sortedToGen = [];
  for (let si = 0; si < steps.length; si++) {
    const step = steps[si];
    if (step.allOptions.length <= 1) {
      bestGenIdxPrev.push(0);
      bestGenIndices.push(0);
      sortedToGen.push([0]);
      continue;
    }
    const scored = [];
    for (let oi = 0; oi < step.allOptions.length; oi++) {
      const sels = [
        ...bestGenIdxPrev,
        oi,
        ...new Array(steps.length - si - 1).fill(0)
      ];
      const r = runStrictPipelineAt(room, aptType, sels, opts);
      const rs = scoreRoom(room.name, r);
      scored.push({ origIdx: oi, score: rs.score });
    }
    scored.sort((a, b) => b.score - a.score || a.origIdx - b.origIdx);
    const bestGenIdx = scored[0].origIdx;
    bestGenIdxPrev.push(bestGenIdx);
    bestGenIndices.push(bestGenIdx);
    sortedToGen.push(scored.map((s) => s.origIdx));
    const oldToNew = new Map(scored.map((s, ni) => [s.origIdx, ni]));
    step.allOptions = scored.map((s) => step.allOptions[s.origIdx]);
    if (step.selectedIndex >= 0) {
      step.selectedIndex = oldToNew.get(step.selectedIndex) ?? 0;
    }
    step.selected = step.allOptions[step.selectedIndex] ?? step.selected;
  }
  return { bestGenIndices, sortedToGen };
}
function pickHingeIndex(c0, c1, polygon) {
  const nearestCornerDist = (p) => Math.min(...polygon.map((v) => Math.hypot(v[0] - p[0], v[1] - p[1])));
  return nearestCornerDist(c0) <= nearestCornerDist(c1) ? 0 : 1;
}
function buildRungs(roomName, aptType, lib, pipeline, fallbacks) {
  const section = sectionName(roomName);
  const steps = pipeline[section] ?? [];
  const category = roomNameToCategory(roomName);
  const regular = (alts) => resolveStep(lib, aptType, category, alts);
  const nearest = (alts) => resolveStepNearestType(lib, aptType, category, alts);
  const rungs = [{ choose: regular, fallback: null }];
  const swapped = [];
  for (const alts of steps) {
    const a = regular(alts), b = nearest(alts);
    if (a && b && a.entry !== b.entry) swapped.push({ furnitureName: b.name, replaces: a.name });
  }
  if (swapped.length) {
    rungs.push({
      choose: nearest,
      fallback: {
        id: "next-alternative",
        label: swapped.map((p) => `${p.furnitureName} instead of ${p.replaces}`).join(", "),
        penaltyPoints: 0,
        pieces: swapped
      }
    });
  }
  for (const rule of fallbacks.rules) {
    if (rule.room !== section || !rule.aptTypes.includes(aptType)) continue;
    const pieces = [];
    const byStep = /* @__PURE__ */ new Map();
    let missing = false;
    steps.forEach((alts, i) => {
      const from = alts.find((n) => n in rule.replace);
      if (!from) return;
      const ref = rule.replace[from];
      const name = typeof ref === "string" ? ref : ref.name;
      const type = typeof ref === "string" ? aptType : ref.aptType;
      const entry = findFurnitureByName(lib, type, category, name);
      if (!entry) {
        missing = true;
        return;
      }
      byStep.set(i, { entry, name });
      pieces.push({ furnitureName: name, replaces: from });
    });
    if (missing || !pieces.length) continue;
    const choose = (alts, i) => byStep.get(i) ?? nearest(alts);
    rungs.push({
      choose,
      fallback: { id: rule.id, label: rule.label, penaltyPoints: rule.penaltyPoints ?? fallbacks.penaltyPoints, pieces }
    });
  }
  return rungs;
}
function isComplete(result) {
  return result.steps.length > 0 && result.steps.every((s) => s.allOptions.length > 0);
}
function processRequest(req) {
  const childCounter = { n: 0 };
  const allDoors = req.doors ?? [];
  const engineRooms = req.rooms.map((r) => {
    const name = resolveRoomName(r.name, childCounter);
    const polygon = normalizePolygon(r.polygon);
    const doors = allDoors.filter((d) => distPointToPolygon(d, polygon) <= ADJACENT_DOOR_THRESHOLD);
    return { name, polygon, doors, windows: r.windows ?? [] };
  });
  const aptType = req.aptType ?? inferApartmentType(engineRooms.map((r) => r.name));
  const computeRoom = (er, roomIdx) => {
    const room = {
      name: er.name,
      polygon: er.polygon,
      ...er.doors.length ? { doors: er.doors } : {},
      ...er.windows.length ? { windows: er.windows } : {}
    };
    const rawSel = req.selections?.[roomIdx] ?? [];
    const hasUserSel = rawSel.some((v) => v !== 0);
    const furnishWith = (opts2) => {
      let r = runStrictPipelineAt(room, aptType, [], opts2);
      const { bestGenIndices } = sortOptionsByScore(room, aptType, r.steps, opts2);
      r = runStrictPipelineAt(room, aptType, bestGenIndices, opts2);
      const sorted = sortOptionsByScore(room, aptType, r.steps, opts2);
      return { result: r, bestGenIdx2: sorted.bestGenIndices, maps2: sorted.sortedToGen };
    };
    const rungs = buildRungs(er.name, aptType, defaultLibrary, defaultPipeline, defaultFallbacks);
    let rung = rungs[0];
    let opts = { choose: rung.choose };
    let run = furnishWith(opts);
    if (!isComplete(run.result)) {
      let second = null;
      let found = false;
      for (const next of rungs.slice(1)) {
        const nextOpts = { choose: next.choose };
        const nextRun = furnishWith(nextOpts);
        if (!isComplete(nextRun.result)) continue;
        if (nextRun.result.warnings.some((w) => w.includes("interfere with clearance zones"))) {
          if (!second) second = { rung: next, opts: nextOpts, run: nextRun };
          continue;
        }
        rung = next;
        opts = nextOpts;
        run = nextRun;
        found = true;
        break;
      }
      if (!found && second) {
        rung = second.rung;
        opts = second.opts;
        run = second.run;
      }
    }
    let result = run.result;
    const { bestGenIdx2, maps2 } = run;
    if (hasUserSel) {
      const userSortedIdx = result.steps.map((s, i) => {
        let k;
        if (req.selectionMode === "variant-position") {
          const vi = rawSel[i * 2] ?? 0;
          const pos = rawSel[i * 2 + 1] ?? 0;
          const groups = buildVariantGroups(s.allOptions);
          const group = groups.find((g) => g.variantIndex === vi) ?? groups[0];
          k = group ? Math.min(group.startFlatIndex + pos, group.startFlatIndex + group.count - 1) : 0;
        } else {
          k = rawSel[i] ?? 0;
        }
        return Math.min(Math.max(k, 0), Math.max(0, s.allOptions.length - 1));
      });
      let resolvedGenIdx = [...bestGenIdx2];
      let currentResult = result;
      let currentMaps = maps2;
      for (let i = 0; i < result.steps.length; i++) {
        const k = userSortedIdx[i];
        if (k === 0) continue;
        const genIdx = currentMaps[i]?.[k] ?? resolvedGenIdx[i];
        resolvedGenIdx[i] = genIdx;
        const runSels = [
          ...resolvedGenIdx.slice(0, i + 1),
          ...new Array(result.steps.length - i - 1).fill(0)
        ];
        currentResult = runStrictPipelineAt(room, aptType, runSels, opts);
        const { bestGenIndices: newBest, sortedToGen: newMaps } = sortOptionsByScore(room, aptType, currentResult.steps, opts);
        currentMaps = newMaps;
        for (let j = i + 1; j < result.steps.length; j++) {
          resolvedGenIdx[j] = newBest[j];
        }
      }
      result = currentResult;
    }
    const roomScore = scoreRoom(er.name, result);
    const fb = rung.fallback;
    const score = fb && fb.penaltyPoints ? Math.max(0, Math.round((roomScore.score - fb.penaltyPoints) * 10) / 10) : roomScore.score;
    const replacedBy = new Map((fb?.pieces ?? []).map((p) => [p.furnitureName, p.replaces]));
    const stepScores = roomScore.steps.map((s) => ({
      furnitureName: s.furnitureName,
      preferredCount: s.preferredCount,
      fallbackCount: s.fallbackCount,
      usedFallback: s.usedFallbackVariant,
      nodeScore: s.nodeScore,
      levelWeight: s.levelWeight
    }));
    const steps = result.steps.map((s) => {
      const groups = buildVariantGroups(s.allOptions);
      let selVariant = -1, selPos = -1;
      if (s.selectedIndex >= 0) {
        const g = groups.find(
          (g2) => s.selectedIndex >= g2.startFlatIndex && s.selectedIndex < g2.startFlatIndex + g2.count
        );
        if (g) {
          selVariant = g.variantIndex;
          selPos = s.selectedIndex - g.startFlatIndex;
        }
      }
      return {
        furnitureName: s.furnitureName,
        optionCount: s.allOptions.length,
        selectedIndex: s.selectedIndex,
        variantGroups: groups,
        selectedVariant: selVariant,
        selectedPosition: selPos,
        geometry: s.selected ? s.selected.placed.transformedGeometry : [],
        bbox: s.selected ? s.selected.placed.transformedBbox : [],
        smallBbox: s.selected ? s.selected.placed.transformedSmallBbox : [],
        ...replacedBy.has(s.furnitureName) ? { replaces: replacedBy.get(s.furnitureName) } : {}
      };
    });
    const dw = doorWidth(er.name);
    const doorRects = getDoorRectangles(room);
    const doors = doorRects.map((rect) => ({
      rect,
      width: dw,
      hingeAtIndex: pickHingeIndex(rect[0], rect[1], er.polygon)
    }));
    return {
      name: er.name,
      score,
      stepScores,
      steps,
      doors,
      warnings: result.warnings,
      ...fb ? { fallback: { ...fb, scoreBeforePenalty: roomScore.score } } : {}
    };
  };
  const roomsOut = engineRooms.map((er, roomIdx) => {
    try {
      return computeRoom(er, roomIdx);
    } catch (err) {
      return {
        name: er.name,
        score: null,
        stepScores: [],
        steps: [],
        doors: [],
        warnings: [],
        error: String(err && err.message || err)
      };
    }
  });
  return { aptType, rooms: roomsOut };
}

// src/cli.ts
console.log = () => {
};
console.debug = () => {
};
console.info = () => {
};
function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => data += chunk);
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}
(async () => {
  try {
    const raw = await readStdin();
    const req = JSON.parse(raw.replace(/^﻿/, ""));
    const out = processRequest(req);
    process.stdout.write(JSON.stringify(out));
  } catch (err) {
    process.stdout.write(
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) })
    );
    process.exitCode = 1;
  }
})();
