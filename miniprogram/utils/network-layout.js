/**
 * 关系视图布局（移植自 Web 端 frontend/src/atlas/layout.ts）。
 *
 * 与网页版一致：
 * - 以谱心为原点，按世代分行（上一代在上、同辈居中、下一代在下）；
 * - 初始只排谱心的一度关系；
 * - 点某个人物后，把它的一跳亲缘按「父母 / 子女 / 配偶 / 兄弟 / 社会」分组落在它周围；
 * - 连线用三次贝塞尔曲线，同辈之间从上方拱起，婚姻线在中点打结。
 */

const NODE_W = 110; // 节点可视宽度（肖像 + 称谓 + 姓名）
const NODE_H = 128; // 节点可视高度
const PORTRAIT_R = 32; // 肖像半径，连线从边缘出发
const ROW_H = 168;
const X_GAP = 136;
const SAME_ROW_GAP = 138;

const KIND_ORDER = ["parent", "child", "spouse", "sibling", "social", "other"];

function relationKind(edge, center) {
  if (edge.type_code === "spouse") return "spouse";
  if (edge.type_code === "parent" || edge.type_code === "adoptive" || edge.type_code === "step") {
    return edge.target === center ? "parent" : "child";
  }
  if (edge.type_code === "sibling") return "sibling";
  if (edge.category === "social") return "social";
  return "other";
}

function neighborKind(edges, center, other) {
  const kinds = {};
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if ((e.source === center && e.target === other) || (e.source === other && e.target === center)) {
      kinds[relationKind(e, center)] = true;
    }
  }
  for (let i = 0; i < KIND_ORDER.length; i++) {
    if (kinds[KIND_ORDER[i]]) return KIND_ORDER[i];
  }
  return "other";
}

function kindDelta(kind) {
  return kind === "parent" ? -1 : kind === "child" ? 1 : 0;
}

function generationOffset(node, centerGen, kind) {
  if (node.generation !== null && node.generation !== undefined && centerGen !== null) {
    return node.generation - centerGen;
  }
  return kindDelta(kind);
}

function birthKey(n) {
  return n.birth_year || "9999";
}

function sortFor(kind) {
  return function (a, b) {
    if (kind === "child" || kind === "sibling" || kind === "spouse") {
      return String(birthKey(a)).localeCompare(String(birthKey(b))) || a.id - b.id;
    }
    return String(a.name || "").localeCompare(String(b.name || ""), "zh-CN") || a.id - b.id;
  };
}

/** 在同一行里找一个不与已有节点重叠的横坐标 */
function findFreeX(rowY, desiredX, placed, minSep) {
  const gap = minSep || X_GAP;
  const sameRow = placed.filter(function (p) {
    return Math.abs(p.y - rowY) < ROW_H * 0.42;
  });
  for (let step = 0; step < 200; step++) {
    const sign = step === 0 ? 1 : step % 2 === 1 ? 1 : -1;
    const distance = step === 0 ? 0 : Math.ceil(step / 2) * gap;
    const x = desiredX + sign * distance;
    let free = true;
    for (let i = 0; i < sameRow.length; i++) {
      if (Math.abs(sameRow[i].x - x) < gap) {
        free = false;
        break;
      }
    }
    if (free) return x;
  }
  let maxX = desiredX;
  for (let i = 0; i < sameRow.length; i++) {
    if (sameRow[i].x > maxX) maxX = sameRow[i].x;
  }
  return maxX + gap;
}

/** 初始一度关系：谱心居中，父母在上、子女在下、配偶与兄弟姐妹分列两侧 */
function layoutInitial(center, nodes, edges) {
  const centerGen = center.generation !== null && center.generation !== undefined ? center.generation : null;
  const placed = new Map();
  placed.set(center.id, { x: 0, y: 0 });
  const rows = new Map();

  nodes.forEach(function (n) {
    if (n.id === center.id) return;
    const kind = neighborKind(edges, center.id, n.id);
    // 以「与谱心的关系」定行，比全局世代号可靠：
    // 母亲可能在数据库里被算成另一代，但她是 parent，就应该在上一行。
    const gen = kindDelta(kind);
    if (!rows.has(gen)) rows.set(gen, []);
    rows.get(gen).push({ node: n, kind: kind, gen: gen, x: 0 });
  });

  const spouseSide = center.gender === "female" ? -1 : 1;
  Array.from(rows.keys())
    .sort(function (a, b) {
      return a - b;
    })
    .forEach(function (gen) {
      const items = rows.get(gen);
      const rowY = gen * ROW_H;
      if (gen === 0) {
        const spouses = items
          .filter(function (i) {
            return i.kind === "spouse";
          })
          .sort(function (a, b) {
            return sortFor("spouse")(a.node, b.node);
          });
        const siblings = items
          .filter(function (i) {
            return i.kind === "sibling";
          })
          .sort(function (a, b) {
            return sortFor("sibling")(a.node, b.node);
          });
        const rest = items.filter(function (i) {
          return i.kind !== "spouse" && i.kind !== "sibling";
        });
        spouses.forEach(function (it, i) {
          it.x = spouseSide * (SAME_ROW_GAP * 1.02 + i * SAME_ROW_GAP);
        });
        siblings.forEach(function (it, i) {
          it.x = -spouseSide * (SAME_ROW_GAP * 1.02 + i * SAME_ROW_GAP);
        });
        rest.forEach(function (it, i) {
          const side = i % 2 === 0 ? 1 : -1;
          it.x = side * (SAME_ROW_GAP * 1.2 + Math.floor(i / 2) * X_GAP);
        });
      } else {
        const ordered = items.slice().sort(function (a, b) {
          if (a.kind !== b.kind) return KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
          if (gen < 0) {
            const ga = a.node.gender === "male" ? 0 : 1;
            const gb = b.node.gender === "male" ? 0 : 1;
            if (ga !== gb) return ga - gb;
          }
          return sortFor(a.kind)(a.node, b.node);
        });
        ordered.forEach(function (it, i) {
          it.x = (i - (ordered.length - 1) / 2) * X_GAP;
        });
      }
      const current = Array.from(placed.values());
      items.forEach(function (it) {
        const x = findFreeX(rowY, it.x, current);
        placed.set(it.node.id, { x: x, y: rowY });
        current.push({ x: x, y: rowY });
      });
    });
  return placed;
}

/** 展开某个人物的一跳亲缘：新节点落在它周围 */
function layoutAround(parent, neighbors, allNodes, edges, centerGen, minSep) {
  const placed = new Map();
  const existing = [];
  allNodes.forEach(function (n) {
    existing.push({ x: n.x, y: n.y });
  });
  const groups = new Map();
  neighbors.forEach(function (n) {
    if (allNodes.has(n.id)) return;
    const kind = neighborKind(edges, parent.id, n.id);
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(n);
  });
  const parentGen = Math.round(parent.y / ROW_H);
  const spouseSide = parent.gender === "female" ? -1 : 1;

  KIND_ORDER.forEach(function (kind) {
    const group = groups.get(kind);
    if (!group) return;
    group.sort(sortFor(kind));
    group.forEach(function (n, i) {
      // 相对展开者定行：父母上移一代、子女下移一代，其余同辈
      const gen = parentGen + kindDelta(kind);
      const rowY = gen * ROW_H;
      let desiredX;
      if (kind === "child" || kind === "parent") {
        desiredX = parent.x + (i - (group.length - 1) / 2) * (minSep || X_GAP);
      } else if (kind === "spouse") {
        desiredX = parent.x + spouseSide * (SAME_ROW_GAP * 1.02 + i * SAME_ROW_GAP);
      } else if (kind === "sibling") {
        desiredX = parent.x - spouseSide * (SAME_ROW_GAP * 1.02 + i * SAME_ROW_GAP);
      } else {
        const side = i % 2 === 0 ? 1 : -1;
        desiredX = parent.x + side * (SAME_ROW_GAP * 1.2 + Math.floor(i / 2) * (minSep || X_GAP));
      }
      const current = existing.concat(Array.from(placed.values()));
      const x = findFreeX(rowY, desiredX, current, minSep);
      placed.set(n.id, { x: x, y: rowY });
      placed.get(n.id).gen = gen;
    });
  });
  return placed;
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * 连线几何：与网页版一致。
 * - 相邻同辈：横向直线；
 * - 跨代：竖向三次曲线；
 * - 同辈但隔得远：从上方拱起；
 * - 配偶：中点打一个结。
 */
function edgeGeometry(edge, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const vertical = a.gen !== b.gen || Math.abs(dy) > ROW_H * 0.55;
  const knot = edge.type_code === "spouse" ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;

  if (!vertical && Math.abs(dx) <= 168) {
    const sign = dx >= 0 ? 1 : -1;
    return {
      type: "line",
      x1: a.x + sign * PORTRAIT_R,
      y1: a.y,
      x2: b.x - sign * PORTRAIT_R,
      y2: b.y,
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
      length: len,
      knot: knot,
    };
  }
  if (vertical) {
    const sign = dy >= 0 ? 1 : -1;
    const sy = a.y + sign * PORTRAIT_R;
    const ey = b.y - sign * PORTRAIT_R;
    const my = (sy + ey) / 2;
    return {
      type: "curve",
      x1: a.x,
      y1: sy,
      c1x: a.x,
      c1y: my,
      c2x: b.x,
      c2y: my,
      x2: b.x,
      y2: ey,
      mx: (a.x + b.x) / 2,
      my: my,
      length: len,
      knot: knot,
    };
  }
  const sign = dx >= 0 ? 1 : -1;
  const sx = a.x + sign * PORTRAIT_R;
  const ex = b.x - sign * PORTRAIT_R;
  const arc =
    edge.type_code === "spouse"
      ? 46 + (hashString(String(edge.id)) % 3) * 20
      : 58 + (hashString(String(edge.id)) % 4) * 12;
  const c1x = sx + (ex - sx) * 0.24;
  const c2x = sx + (ex - sx) * 0.76;
  return {
    type: "curve",
    x1: sx,
    y1: a.y,
    c1x: c1x,
    c1y: a.y - arc,
    c2x: c2x,
    c2y: b.y - arc,
    x2: ex,
    y2: b.y,
    mx: (a.x + b.x) / 2,
    my: (a.y + b.y) / 2 - arc * 0.75,
    length: len,
    knot: knot,
  };
}

/** 把三次曲线采样成若干小段，供小程序用 view 绘制（不需要 canvas） */
function sampleGeometry(g, steps) {
  if (g.type === "line") {
    return [{ x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 }];
  }
  const n = steps || 8;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const x = u * u * u * g.x1 + 3 * u * u * t * g.c1x + 3 * u * t * t * g.c2x + t * t * t * g.x2;
    const y = u * u * u * g.y1 + 3 * u * u * t * g.c1y + 3 * u * t * t * g.c2y + t * t * t * g.y2;
    pts.push({ x: x, y: y });
  }
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    out.push({ x1: pts[i].x, y1: pts[i].y, x2: pts[i + 1].x, y2: pts[i + 1].y });
  }
  return out;
}

/** 节点上显示的称谓：初始关系优先用 kin_term，展开的节点用与展开者的关系 */
function relationPill(edge, parent, fresh) {
  const code = edge.type_code;
  if (code === "spouse") return "配偶";
  if (code === "sibling") {
    return fresh.gender === "male" ? "兄弟" : fresh.gender === "female" ? "姐妹" : "兄弟姐妹";
  }
  if (code === "parent" || code === "adoptive" || code === "step") {
    const prefix = code === "adoptive" ? "养" : code === "step" ? "继" : "";
    if (edge.source === parent.id) {
      return prefix + (fresh.gender === "male" ? "儿子" : fresh.gender === "female" ? "女儿" : "子女");
    }
    return prefix + (fresh.gender === "male" ? "父亲" : fresh.gender === "female" ? "母亲" : "父母");
  }
  if (edge.category === "social") return edge.type_name || "社会关系";
  return edge.type_name || "亲属";
}

module.exports = {
  NODE_W: NODE_W,
  NODE_H: NODE_H,
  PORTRAIT_R: PORTRAIT_R,
  ROW_H: ROW_H,
  layoutInitial: layoutInitial,
  layoutAround: layoutAround,
  edgeGeometry: edgeGeometry,
  sampleGeometry: sampleGeometry,
  neighborKind: neighborKind,
  kindDelta: kindDelta,
  generationOffset: generationOffset,
  relationPill: relationPill,
};
