/**
 * 族谱树布局（移植自 Web 端 frontend/src/tree/layout.ts）。
 *
 * 与 Web 版唯一的区别：不再输出 SVG path 的 `d`，而是输出直角折线段
 * {x1,y1,x2,y2,kind}，方便在小程序里用 view 画细线（不依赖 canvas）。
 *
 * - 后代树：每个人与配偶组成家庭单元，子女按与哪位配偶所生分组；
 * - 祖先树：父亲在左、母亲在右，逐代向上；
 * - 沙漏：两者以根人物对齐合并；
 * - 血亲：直系 + 三代以内旁系血亲。
 */

const CARD_W = 150;
const CARD_H = 56;
const H_GAP = 10;
const ROW_H = 104;
const GROUP_GAP = 20;

function buildGraph(data) {
  const parentsOf = new Map();
  const childrenOf = new Map();
  const spousesOf = new Map();
  const push = function (map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };
  (data.parents || []).forEach(function (link) {
    push(parentsOf, link.child, { parent: link.parent, kind: link.kind });
    push(childrenOf, link.parent, { child: link.child, kind: link.kind });
  });
  (data.spouses || []).forEach(function (s) {
    push(spousesOf, s.a, { q: s.b, active: s.active, start: s.start });
    push(spousesOf, s.b, { q: s.a, active: s.active, start: s.start });
  });
  return { persons: data.persons, parentsOf: parentsOf, childrenOf: childrenOf, spousesOf: spousesOf };
}

function byBirth(g) {
  return function (a, b) {
    const pa = g.persons[a];
    const pb = g.persons[b];
    const da = (pa && pa.birth_date) || "9999";
    const db = (pb && pb.birth_date) || "9999";
    const cmp = da < db ? -1 : da > db ? 1 : 0;
    const oa = pa && pa.birth_order !== null && pa.birth_order !== undefined ? pa.birth_order : 99;
    const ob = pb && pb.birth_order !== null && pb.birth_order !== undefined ? pb.birth_order : 99;
    return cmp || oa - ob || a - b;
  };
}

function minOf(list) {
  let value = Infinity;
  for (let i = 0; i < list.length; i++) if (list[i] < value) value = list[i];
  return value;
}

function maxOf(list) {
  let value = -Infinity;
  for (let i = 0; i < list.length; i++) if (list[i] > value) value = list[i];
  return value;
}

// ---------------- 后代树 ----------------
function buildDesc(g, pid, depth, collapsed, seen, opts) {
  opts = opts || {};
  seen.add(pid);
  const spouses = (g.spousesOf.get(pid) || []).filter(function (s) {
    return g.persons[s.q];
  });
  // 时间顺序：历史婚姻在前（左），现任在后（右）；单一配偶时男左女右
  const ordered = spouses.slice().sort(function (a, b) {
    return Number(a.active) - Number(b.active) || String(a.start || "").localeCompare(String(b.start || ""));
  });
  let left = [];
  let right = [];
  if (ordered.length === 1) {
    const male = (g.persons[pid] && g.persons[pid].gender === "male") || (g.persons[ordered[0].q] && g.persons[ordered[0].q].gender === "female");
    (male ? right : left).push(ordered[0].q);
  } else if (ordered.length > 1) {
    const ended = ordered.filter(function (s) { return !s.active; }).map(function (s) { return s.q; });
    const current = ordered.filter(function (s) { return s.active; }).map(function (s) { return s.q; });
    if (ended.length && current.length) {
      left = ended;
      right = current;
    } else {
      left = [ordered[0].q];
      right = ordered.slice(1).map(function (s) { return s.q; });
    }
  }
  const kids = (g.childrenOf.get(pid) || [])
    .map(function (c) { return c.child; })
    .filter(function (c) { return g.persons[c] && !seen.has(c); });
  const limited = depth <= 0;
  const showKids = !collapsed.has(pid) && !limited;
  const hidden = collapsed.has(pid) || (limited && !opts.quiet) ? kids.length : 0;
  const groupMap = new Map();
  if (showKids) {
    kids.sort(byBirth(g));
    kids.forEach(function (c) {
      const others = (g.parentsOf.get(c) || [])
        .map(function (p) { return p.parent; })
        .filter(function (p) { return p !== pid; });
      let spouseKey = null;
      for (let i = 0; i < others.length; i++) {
        let matched = false;
        for (let j = 0; j < spouses.length; j++) {
          if (spouses[j].q === others[i]) { matched = true; break; }
        }
        if (matched) { spouseKey = others[i]; break; }
      }
      if (!groupMap.has(spouseKey)) groupMap.set(spouseKey, []);
      groupMap.get(spouseKey).push(c);
    });
  }
  const order = left.concat([null]).concat(right);
  const groups = [];
  order.forEach(function (key) {
    if (!groupMap.has(key)) return;
    const kidsOfGroup = groupMap.get(key).map(function (c) {
      const o = opts.child ? opts.child(c, depth - 1) : { depth: depth - 1, quiet: opts.quiet };
      return buildDesc(g, c, o.depth, collapsed, seen, { quiet: o.quiet });
    });
    groups.push({ spouse: key, kids: kidsOfGroup });
  });
  const rowW = (1 + left.length + right.length) * CARD_W + (left.length + right.length) * H_GAP;
  let kidsW = 0;
  groups.forEach(function (gr) {
    let width = 0;
    gr.kids.forEach(function (k) { width += k.width; });
    kidsW += width + (gr.kids.length - 1) * H_GAP;
  });
  kidsW += Math.max(0, groups.length - 1) * GROUP_GAP;
  return { pid: pid, spouses: spouses, left: left, right: right, groups: groups, width: Math.max(rowW, kidsW), hidden: hidden };
}

function placeDesc(n, cx, level, out, g, rootCard) {
  const y = level * ROW_H;
  const step = CARD_W + H_GAP;
  const cards = [];
  const pCard = {
    key: "d" + n.pid + "@" + level + ":" + Math.round(cx),
    pid: n.pid,
    x: cx + ((n.left.length - n.right.length) * step) / 2,
    y: y,
    level: level,
    hasHiddenChildren: n.hidden || 0,
    canCollapse: n.groups.length > 0 || n.hidden > 0,
  };
  cards.push(pCard);
  n.left.forEach(function (q, i) {
    cards.push({ key: "s" + q + "@" + pCard.key, pid: q, x: pCard.x - (n.left.length - i) * step, y: y, level: level });
  });
  n.right.forEach(function (q, i) {
    cards.push({ key: "s" + q + "@" + pCard.key, pid: q, x: pCard.x + (i + 1) * step, y: y, level: level });
  });
  for (let i = 0; i < cards.length; i++) out.cards.push(cards[i]);
  if (rootCard) rootCard(pCard);

  // 婚姻连线
  const unionX = new Map();
  unionX.set(null, pCard.x);
  for (let idx = 1; idx < cards.length; idx++) {
    const c = cards[idx];
    let s = null;
    for (let j = 0; j < n.spouses.length; j++) if (n.spouses[j].q === c.pid) { s = n.spouses[j]; break; }
    const x1 = Math.min(c.x, pCard.x) + CARD_W / 2;
    const x2 = Math.max(c.x, pCard.x) - CARD_W / 2;
    const between = Math.abs(c.x - pCard.x) > step + 1;
    const kind = s && s.active === false ? "marriage-ended" : "marriage";
    if (between) {
      // 中间隔着其他配偶时走上方弧线（这里用三段折线近似）
      const top = y - CARD_H / 2 - 20;
      out.segments.push(makeSeg(x1, y, x1, top, kind));
      out.segments.push(makeSeg(x1, top, x2, top, kind));
      out.segments.push(makeSeg(x2, top, x2, y, kind));
    } else {
      out.segments.push(makeSeg(x1, y, x2, y, kind));
    }
    unionX.set(c.pid, between ? c.x : (c.x + pCard.x) / 2);
  }

  // 子女
  let total = 0;
  n.groups.forEach(function (gr) {
    let width = 0;
    gr.kids.forEach(function (k) { width += k.width; });
    total += width + (gr.kids.length - 1) * H_GAP;
  });
  total += Math.max(0, n.groups.length - 1) * GROUP_GAP;
  let x = cx - total / 2;
  n.groups.forEach(function (gr, gi) {
    const ux = unionX.has(gr.spouse) ? unionX.get(gr.spouse) : pCard.x;
    const uy = gr.spouse === null ? y + CARD_H / 2 : y;
    const barY = y + ROW_H / 2 + 4 + gi * 7;
    const centers = [];
    gr.kids.forEach(function (k) {
      const kx = x + k.width / 2;
      centers.push(kx);
      placeDesc(k, kx, level + 1, out, g);
      x += k.width + H_GAP;
    });
    x += GROUP_GAP - H_GAP;
    const xs = [ux].concat(centers);
    const minX = minOf(xs);
    const maxX = maxOf(xs);
    out.segments.push(makeSeg(ux, uy, ux, barY, "child"));
    out.segments.push(makeSeg(minX, barY, maxX, barY, "child"));
    gr.kids.forEach(function (k, i) {
      const adoptive = (g.parentsOf.get(k.pid) || []).some(function (p) {
        return p.parent === n.pid && p.kind === "adoptive";
      });
      out.segments.push(
        makeSeg(centers[i], barY, centers[i], (level + 1) * ROW_H - CARD_H / 2, adoptive ? "adoptive" : "child")
      );
    });
  });
}

// ---------------- 祖先树 ----------------
function buildAnc(g, pid, depth, seen) {
  const parents = (g.parentsOf.get(pid) || []).filter(function (p) {
    return g.persons[p.parent] && !seen.has(p.parent);
  });
  const kinds = {};
  parents.forEach(function (p) { kinds[p.parent] = p.kind; });
  let father;
  let mother;
  if (depth > 0) {
    const sorted = parents.slice().sort(function (a, b) {
      const ga = g.persons[a.parent].gender === "male" ? 0 : 1;
      const gb = g.persons[b.parent].gender === "male" ? 0 : 1;
      return ga - gb || Number(a.kind !== "parent") - Number(b.kind !== "parent");
    });
    const next = new Set(seen);
    next.add(pid);
    if (sorted[0]) father = buildAnc(g, sorted[0].parent, depth - 1, next);
    if (sorted[1]) mother = buildAnc(g, sorted[1].parent, depth - 1, next);
  }
  const fw = father ? father.width : 0;
  const mw = mother ? mother.width : 0;
  const pw = fw + mw + (father && mother ? H_GAP : 0);
  return { pid: pid, father: father, mother: mother, width: Math.max(CARD_W, pw), kinds: kinds };
}

function placeAnc(n, cx, level, out, skipSelf) {
  const y = level * ROW_H;
  if (!skipSelf) out.cards.push({ key: "a" + n.pid + "@" + level + ":" + Math.round(cx), pid: n.pid, x: cx, y: y, level: level, hasHiddenChildren: 0, canCollapse: false });
  const ps = [];
  if (n.father) ps.push(n.father);
  if (n.mother) ps.push(n.mother);
  if (!ps.length) return;
  let total = 0;
  ps.forEach(function (p) { total += p.width; });
  total += (ps.length - 1) * H_GAP;
  let x = cx - total / 2;
  const centers = [];
  ps.forEach(function (p) {
    const pcx = x + p.width / 2;
    centers.push(pcx);
    placeAnc(p, pcx, level - 1, out, false);
    x += p.width + H_GAP;
  });
  const py = (level - 1) * ROW_H;
  if (centers.length === 2) {
    out.segments.push(makeSeg(centers[0] + CARD_W / 2, py, centers[1] - CARD_W / 2, py, "marriage"));
  }
  const ux = centers.length === 2 ? (centers[0] + centers[1]) / 2 : centers[0];
  const uy = centers.length === 2 ? py : py + CARD_H / 2;
  const adoptive = ps.some(function (p) { return n.kinds[p.pid] === "adoptive"; });
  const kind = adoptive ? "adoptive" : "child";
  const midY = py + ROW_H / 2;
  out.segments.push(makeSeg(ux, uy, ux, midY, kind));
  out.segments.push(makeSeg(ux, midY, cx, midY, kind));
  out.segments.push(makeSeg(cx, midY, cx, y - CARD_H / 2, kind));
}

// ---------------- 血亲（直系 + 三代以内旁系） ----------------
function blood(kind) {
  return kind !== "step";
}

function sortParents(g, list) {
  return list.slice().sort(function (a, b) {
    const ga = g.persons[a.parent].gender === "male" ? 0 : 1;
    const gb = g.persons[b.parent].gender === "male" ? 0 : 1;
    return ga - gb || Number(a.kind !== "parent") - Number(b.kind !== "parent");
  });
}

function layoutBlood(data, g, collapsed, out) {
  const root = data.root;
  const parents = sortParents(
    g,
    (g.parentsOf.get(root) || []).filter(function (p) { return g.persons[p.parent] && blood(p.kind); })
  );
  if (!parents.length) return false;
  const central = parents[0].parent;
  const other = parents[1] ? parents[1].parent : undefined;
  // 父母未登记为配偶时也并排显示，子女才能挂在两人之间
  if (other !== undefined && other !== null) {
    let paired = false;
    const existing = g.spousesOf.get(central) || [];
    for (let i = 0; i < existing.length; i++) if (existing[i].q === other) paired = true;
    if (!paired) {
      const link = function (a, b) {
        if (!g.spousesOf.has(a)) g.spousesOf.set(a, []);
        g.spousesOf.get(a).push({ q: b, active: true, start: null });
      };
      link(central, other);
      link(other, central);
    }
  }
  const explicit = new Map();
  (data.siblings || []).forEach(function (pair) {
    if (!explicit.has(pair.a)) explicit.set(pair.a, new Set());
    if (!explicit.has(pair.b)) explicit.set(pair.b, new Set());
    explicit.get(pair.a).add(pair.b);
    explicit.get(pair.b).add(pair.a);
  });
  const sideOf = function (p) {
    const gps = sortParents(
      g,
      (g.parentsOf.get(p) || []).filter(function (x) { return g.persons[x.parent] && blood(x.kind); })
    ).map(function (x) { return x.parent; });
    const sibs = new Set();
    gps.forEach(function (gp) {
      (g.childrenOf.get(gp) || []).forEach(function (c) {
        if (blood(c.kind) && c.child !== p && g.persons[c.child]) sibs.add(c.child);
      });
    });
    const extra = explicit.get(p);
    if (extra) extra.forEach(function (s) { if (s !== p && g.persons[s]) sibs.add(s); });
    sibs.delete(central);
    if (other !== undefined && other !== null) sibs.delete(other);
    return { gps: gps, sibs: Array.from(sibs).sort(byBirth(g)) };
  };

  const seen = new Set();
  // 父母这一家：本人按 gen 展开后代；兄弟姐妹只展开到其子女（侄、甥）
  const centralNode = buildDesc(g, central, 2, collapsed, seen, {
    quiet: true,
    child: function (c, d) {
      return c === root ? { depth: data.gen, quiet: false } : { depth: d, quiet: true };
    },
  });
  const paternal = sideOf(central);
  const maternal = other !== undefined && other !== null ? sideOf(other) : { gps: [], sibs: [] };
  // 伯叔姑 / 舅姨：只展开到其子女（堂、表兄弟姐妹）
  const leftNodes = paternal.sibs
    .filter(function (u) { return !seen.has(u); })
    .map(function (u) { return buildDesc(g, u, 1, collapsed, seen, { quiet: true }); });
  const rightNodes = maternal.sibs
    .filter(function (u) { return !seen.has(u); })
    .map(function (u) { return buildDesc(g, u, 1, collapsed, seen, { quiet: true }); });

  // 父母一行：父系兄弟姐妹在左，父母居中，母系兄弟姐妹在右
  const pCards = new Map();
  let leftWidth = 0;
  leftNodes.forEach(function (n) { leftWidth += n.width + GROUP_GAP; });
  let x = -leftWidth - centralNode.width / 2;
  const rowNodes = leftNodes.concat([centralNode]).concat(rightNodes);
  rowNodes.forEach(function (n) {
    placeDesc(n, x + n.width / 2, -1, out, g, function (card) { pCards.set(n.pid, card); });
    x += n.width + GROUP_GAP;
  });
  let otherCard;
  if (other !== undefined && other !== null) {
    for (let i = 0; i < out.cards.length; i++) {
      if (out.cards[i].pid === other && out.cards[i].level === -1) { otherCard = out.cards[i]; break; }
    }
  }

  // 祖父母 / 外祖父母及更早的直系祖先
  const sides = [];
  const mkSide = function (parentPid, parentX, info) {
    if (!info.gps.length || parentX === undefined) return;
    const isKid = function (c) {
      return (g.parentsOf.get(c) || []).some(function (p) {
        return info.gps.indexOf(p.parent) >= 0 && blood(p.kind);
      });
    };
    const kids = [];
    info.sibs.forEach(function (s) {
      if (pCards.has(s) && isKid(s)) kids.push({ pid: s, x: pCards.get(s).x });
    });
    kids.push({ pid: parentPid, x: parentX });
    const anc = info.gps.slice(0, 2).map(function (gp) {
      return buildAnc(g, gp, data.gen - 2, new Set([parentPid]));
    });
    const kidXs = kids.map(function (k) { return k.x; });
    const cx = (minOf(kidXs) + maxOf(kidXs)) / 2;
    sides.push({ gps: anc.map(function (a) { return a.pid; }), anc: anc, kids: kids, cx: cx, xs: [], l: 0, r: 0 });
  };
  const centralCard = pCards.get(central);
  mkSide(central, centralCard ? centralCard.x : undefined, paternal);
  if (other !== undefined && other !== null) mkSide(other, otherCard ? otherCard.x : undefined, maternal);

  const arrange = function (side, cx) {
    side.cx = cx;
    if (side.anc.length === 2) {
      side.xs = [cx - H_GAP / 2 - side.anc[0].width / 2, cx + H_GAP / 2 + side.anc[1].width / 2];
      side.l = side.xs[0] - side.anc[0].width / 2;
      side.r = side.xs[1] + side.anc[1].width / 2;
    } else {
      side.xs = [cx];
      side.l = cx - side.anc[0].width / 2;
      side.r = cx + side.anc[0].width / 2;
    }
  };
  sides.forEach(function (s) { arrange(s, s.cx); });
  if (sides.length === 2 && sides[0].r + GROUP_GAP > sides[1].l) {
    const shift = (sides[0].r + GROUP_GAP - sides[1].l) / 2;
    arrange(sides[0], sides[0].cx - shift);
    arrange(sides[1], sides[1].cx + shift);
  }
  const y = -2 * ROW_H;
  sides.forEach(function (side) {
    side.anc.forEach(function (a, i) {
      out.cards.push({
        key: "g" + a.pid + "@-2:" + Math.round(side.xs[i]),
        pid: a.pid,
        x: side.xs[i],
        y: y,
        level: -2,
        hasHiddenChildren: 0,
        canCollapse: false,
      });
      placeAnc(a, side.xs[i], -2, out, true);
    });
    if (side.xs.length === 2) {
      let ended = false;
      const sp = g.spousesOf.get(side.gps[0]) || [];
      for (let i = 0; i < sp.length; i++) if (sp[i].q === side.gps[1] && sp[i].active === false) ended = true;
      out.segments.push(
        makeSeg(side.xs[0] + CARD_W / 2, y, side.xs[1] - CARD_W / 2, y, ended ? "marriage-ended" : "marriage")
      );
    }
    const ux = side.xs.length === 2 ? (side.xs[0] + side.xs[1]) / 2 : side.xs[0];
    const uy = side.xs.length === 2 ? y : y + CARD_H / 2;
    const barY = y + ROW_H / 2 + 4;
    const kidXs = side.kids.map(function (k) { return k.x; });
    const minX = Math.min.apply(null, [ux].concat(kidXs));
    const maxX = Math.max.apply(null, [ux].concat(kidXs));
    out.segments.push(makeSeg(ux, uy, ux, barY, "child"));
    out.segments.push(makeSeg(minX, barY, maxX, barY, "child"));
    side.kids.forEach(function (k) {
      const adoptive = (g.parentsOf.get(k.pid) || []).some(function (p) {
        return side.gps.indexOf(p.parent) >= 0 && p.kind === "adoptive";
      });
      out.segments.push(makeSeg(k.x, barY, k.x, -ROW_H - CARD_H / 2, adoptive ? "adoptive" : "child"));
    });
  });
  return true;
}

function makeSeg(x1, y1, x2, y2, kind) {
  return { x1: x1, y1: y1, x2: x2, y2: y2, kind: kind };
}

/** 入口：data 为 /api/graph/tree 的响应，collapsed 为折叠的人物 id 集合 */
function layoutTree(data, collapsed) {
  const g = buildGraph(data);
  const out = { cards: [], segments: [] };
  const root = data.root;
  let rootX = 0;
  const bloodDone = data.mode === "blood" && layoutBlood(data, g, collapsed, out);
  const mode = data.mode === "blood" ? "hourglass" : data.mode;
  if (!bloodDone && mode !== "ancestors") {
    const desc = buildDesc(g, root, data.gen, collapsed, new Set());
    placeDesc(desc, 0, 0, out, g, function (c) { rootX = c.x; });
  }
  if (!bloodDone && mode !== "descendants") {
    const anc = buildAnc(g, root, data.gen, new Set());
    placeAnc(anc, rootX, 0, out, mode === "hourglass");
  }
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  out.cards.forEach(function (c) {
    x1 = Math.min(x1, c.x - CARD_W / 2);
    x2 = Math.max(x2, c.x + CARD_W / 2);
    y1 = Math.min(y1, c.y - CARD_H / 2 - 30);
    y2 = Math.max(y2, c.y + CARD_H / 2 + 16);
  });
  if (!out.cards.length) {
    x1 = 0; y1 = 0; x2 = CARD_W; y2 = CARD_H;
  }
  const levels = [];
  out.cards.forEach(function (c) { if (levels.indexOf(c.level) < 0) levels.push(c.level); });
  levels.sort(function (a, b) { return a - b; });
  return { cards: out.cards, segments: out.segments, bounds: { x1: x1, y1: y1, x2: x2, y2: y2 }, levels: levels };
}

module.exports = { layoutTree, CARD_W: CARD_W, CARD_H: CARD_H, ROW_H: ROW_H, H_GAP: H_GAP };
