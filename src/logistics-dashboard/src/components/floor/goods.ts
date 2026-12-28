/**
 * What a piece of each product looks like, drawn from its description in the catalogue. A piece is what lies on the
 * floor: one gasket sheet, one hard hat, or a carton of 100 bolts. Plain SVG strings, because a full floor has several
 * hundred pieces, and because nothing in them comes from users.
 */
export type Draw = (w: number, h: number, n: number) => string;

const INK = 'var(--ink)';
const KRAFT = 'var(--g-kraft)';
const KRAFT_DARK = 'var(--g-kraft-dark)';
const WHITE = 'var(--g-white)';
const STEEL = 'var(--g-steel)';
const STEEL_DARK = 'var(--g-steel-dark)';
const BLACK = 'var(--g-black)';
const COPPER = 'var(--g-copper)';
const BLUE = 'var(--g-blue)';
const GREEN = 'var(--g-green)';
const RED = 'var(--g-red)';
const LINE = `stroke="${INK}" stroke-width=".9"`;

const n1 = (n: number) => Math.round(n * 10) / 10;
const box = (x: number, y: number, w: number, h: number, fill: string, rx = 0, line = LINE) =>
  `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(w, 0.1))}" height="${n1(Math.max(h, 0.1))}" fill="${fill}" rx="${n1(rx)}" ${line}/>`;
const flat = (x: number, y: number, w: number, h: number, fill: string, rx = 0) => box(x, y, w, h, fill, rx, '');
const dot = (x: number, y: number, r: number, fill: string, line = LINE) =>
  `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(Math.max(r, 0.1))}" fill="${fill}" ${line}/>`;
const path = (d: string, fill = 'none', line = LINE) => `<path d="${d}" fill="${fill}" ${line}/>`;
const thin = (color = INK, width = 0.7) => `stroke="${color}" stroke-width="${width}"`;

/** A closed carton with its tape seam, and what is printed on it. */
const carton = (print: (cx: number, cy: number, r: number) => string, fill = KRAFT): Draw => (w, h) =>
  box(0.5, 0.5, w - 1, h - 0.5, fill, 0.8) +
  flat(1, 1, w - 2, Math.min(h * 0.16, 2.4), KRAFT_DARK) +
  (h > 6 ? print(w * 0.5, h * 0.56, Math.min(h * 0.28, 7)) + flat(3, h - 3, w * 0.16, 1, INK) + flat(3, h - 5, w * 0.1, 1, INK) : '');

/** A stack of thin sheets seen from the side. */
const sheet = (fill: string, edge: string, inset = 0): Draw => (w, h) =>
  box(0.5 + inset, h * 0.12, w - 1 - inset * 2, h * 0.88, fill, 0.6) + flat(1.2 + inset, h * 0.62, w - 2.4 - inset * 2, Math.max(h * 0.22, 0.8), edge);

/** Something wound up and lying on its side: cable, tape, wire. */
const coil = (fill: string, wind: string, turns = 5): Draw => (w, h) => {
  let lines = '';
  for (let i = 1; i < turns; i++) {
    const y = n1((h * i) / turns);
    lines += path(`M2.4 ${y}H${n1(w - 2.4)}`, 'none', thin(wind, Math.min(h / turns / 2, 1)));
  }
  return box(1, 0.5, w - 2, h - 0.5, fill, Math.min(h / 2, 4)) + lines;
};

/** Pipes or bars side by side, seen from their ends. */
const ends = (count: number, fill: string, hollow: string | null): Draw => (w, h) => {
  const r = Math.min(w / count / 2, h / 2) - 0.3;
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = (w / count) * (i + 0.5);
    out += dot(x, h - r - 0.2, r, fill) + (hollow ? dot(x, h - r - 0.2, r * 0.66, hollow, thin()) : dot(x - r * 0.3, h - r * 1.3, r * 0.22, WHITE, ''));
  }
  return out;
};

const DRAWINGS: Record<string, Draw> = {
  // Electronics
  'MCB-ARM-001': (w, h) =>
    box(0.5, h * 0.55, w - 1, h * 0.42, GREEN, 0.4) + box(w * 0.36, h * 0.16, w * 0.22, h * 0.4, BLACK) +
    box(w * 0.08, h * 0.1, w * 0.13, h * 0.46, STEEL) + box(w * 0.7, h * 0.22, w * 0.2, h * 0.34, 'var(--g-brass)', 0, thin()),
  'SEN-TMP-002': (w, h) =>
    box(0.8, 0.5, w * 0.68, h - 0.5, BLACK, h * 0.45) + path(`M4 ${n1(h * 0.36)}H${n1(w * 0.6)}M4 ${n1(h * 0.68)}H${n1(w * 0.6)}`, 'none', thin('var(--g-grey)', 0.8)) +
    box(w * 0.68, h * 0.36, w * 0.3, h * 0.34, STEEL, h * 0.16),
  'CBL-ETH-003': (w, h) => coil(BLUE, 'var(--g-blue-dark)', 4)(w, h, 0) + box(w * 0.4, h * 0.18, w * 0.2, h * 0.64, WHITE, 0.4),
  'PSU-24V-004': (w, h) => {
    let holes = '';
    for (let i = 0; i < 5; i++) holes += flat(w * 0.32 + i * w * 0.12, h * 0.3, w * 0.05, h * 0.42, STEEL_DARK, 0.6);
    return box(0.5, 0.5, w - 1, h - 0.5, STEEL, 0.6) + box(1.6, h * 0.24, w * 0.18, h * 0.54, GREEN, 0, thin()) + holes;
  },
  'RLY-SSR-005': (w, h) =>
    box(1, 0.4, w - 2, h - 0.4, WHITE, 0.6) + flat(1.5, h * 0.62, w - 3, h * 0.36, STEEL_DARK) + dot(w * 0.18, h * 0.36, h * 0.16, STEEL, thin()) +
    dot(w * 0.82, h * 0.36, h * 0.16, STEEL, thin()) + flat(w * 0.42, h * 0.26, w * 0.16, h * 0.2, RED),
  'DSP-LCD-006': (w, h) =>
    box(0.5, 0.5, w - 1, h - 0.5, BLACK, 1.2) + box(w * 0.09, h * 0.18, w * 0.82, h * 0.64, 'var(--g-sky)', 0.3, thin()) +
    path(`M${n1(w * 0.55)} ${n1(h * 0.8)}L${n1(w * 0.72)} ${n1(h * 0.2)}`, 'none', thin(WHITE, 1.4)),
  // Hardware & Fasteners
  'STL-BLT-010': carton((x, y, r) => box(x - r * 1.5, y - r * 0.8, r, r * 1.6, STEEL, 0.4, thin()) + box(x - r * 0.5, y - r * 0.4, r * 2.2, r * 0.8, STEEL, 0.3, thin())),
  'STL-NUT-011': carton((x, y, r) => path([0, 1, 2, 3, 4, 5].map((i) => `${i ? 'L' : 'M'}${n1(x + r * Math.cos((i * Math.PI) / 3))} ${n1(y + r * Math.sin((i * Math.PI) / 3))}`).join('') + 'Z', STEEL, thin()) + dot(x, y, r * 0.45, INK, '')),
  'STL-WSH-012': carton((x, y, r) => dot(x, y, r, STEEL, thin()) + dot(x, y, r * 0.42, INK, '')),
  'CPR-WRE-002': (w, h) =>
    box(w * 0.14, h * 0.14, w * 0.72, h * 0.8, COPPER) + path(`M${n1(w * 0.18)} ${n1(h * 0.4)}H${n1(w * 0.82)}M${n1(w * 0.18)} ${n1(h * 0.66)}H${n1(w * 0.82)}`, 'none', thin('var(--g-copper-dark)', 0.8)) +
    box(0.8, 0.4, w * 0.13, h - 0.4, KRAFT, 0.4) + box(w * 0.86, 0.4, w * 0.13, h - 0.4, KRAFT, 0.4),
  'BRK-ANG-013': (w, h) =>
    path(`M1 ${n1(h * 0.1)}H${n1(w * 0.16)}V${n1(h * 0.62)}H${n1(w - 1)}V${n1(h - 0.3)}H1Z`, STEEL) + path(`M${n1(w * 0.4)} ${n1(h * 0.8)}h${n1(w * 0.12)}M${n1(w * 0.68)} ${n1(h * 0.8)}h${n1(w * 0.12)}`, 'none', thin(INK, 1)),
  'SCR-WD-014': carton((x, y, r) => path(`M${n1(x - r * 1.8)} ${n1(y - r * 0.8)}V${n1(y + r * 0.8)}L${n1(x - r * 0.9)} ${n1(y + r * 0.3)}H${n1(x + r)}L${n1(x + r * 2)} ${n1(y)}L${n1(x + r)} ${n1(y - r * 0.3)}H${n1(x - r * 0.9)}Z`, 'var(--g-brass)', thin()), WHITE),
  // Packaging Materials
  'BOX-CRG-020': (w, h) => {
    let out = box(0.5, 0.5, w - 1, h - 0.5, KRAFT, 0.3);
    const layers = h > 11 ? 3 : 2;
    for (let k = 0; k < layers; k++) {
      const top = 1.6 + (k * (h - 2)) / layers;
      const deep = (h - 2) / layers - 1.4;
      let d = `M1.5 ${n1(top + deep)}`;
      for (let x = 1.5, up = true; x < w - 4; x += 2.6, up = !up) d += `L${n1(x + 2.6)} ${n1(up ? top : top + deep)}`;
      out += path(d, 'none', thin(KRAFT_DARK, 0.8)) + (k ? path(`M.8 ${n1(top - 0.9)}H${n1(w - 0.8)}`, 'none', thin()) : '');
    }
    return out + flat(w * 0.24, 0.5, 1.8, h - 0.5, INK) + flat(w * 0.7, 0.5, 1.8, h - 0.5, INK);
  },
  'TPE-PKG-021': (w, h) => {
    const r = Math.min(w / 6, h) - 0.4;
    return [0, 1, 2].map((i) => box((w / 3) * i + 0.6, h - r * 1.9 < 0 ? 0.5 : h - r * 1.9, w / 3 - 1.2, Math.min(r * 1.9, h - 0.5), 'var(--g-tape)', 1.6) +
      box((w / 3) * i + w / 9, 0.5 + (h - r * 1.9 < 0 ? 0 : h - r * 1.9), w / 9, 1.6, KRAFT_DARK, 0.5, thin())).join('');
  },
  'WRP-BBL-022': (w, h) => {
    let out = box(1, 0.5, w - 2, h - 0.5, 'var(--g-bubble)', h * 0.45);
    for (let x = 5; x < w - 4; x += 4.4) out += dot(x, h * 0.36, Math.min(h * 0.13, 1.4), WHITE, thin(STEEL_DARK, 0.5)) + dot(x + 1.8, h * 0.7, Math.min(h * 0.13, 1.4), WHITE, thin(STEEL_DARK, 0.5));
    return out;
  },
  'PLT-WD-023': (w, h) =>
    box(0.4, 0.4, w - 0.8, h * 0.28, 'var(--g-pine)') + box(0.4, h * 0.74, w - 0.8, h * 0.24, 'var(--g-pine)') +
    [0.02, 0.42, 0.82].map((x) => box(w * x, h * 0.28, w * 0.16, h * 0.46, KRAFT_DARK, 0, thin())).join(''),
  'LBL-SHP-024': (w, h) =>
    box(1, 0.5, w - 2, h - 0.5, WHITE, 1.4) + box(w * 0.38, 0.5, w * 0.24, 1.8, KRAFT_DARK, 0.4, thin()) +
    [0.12, 0.2, 0.26, 0.36, 0.42, 0.54, 0.6, 0.7, 0.76, 0.84].map((x, i) => flat(w * x, h * 0.42, i % 3 ? 0.9 : 1.8, h * 0.36, INK)).join(''),
  // Raw Materials
  'ALU-SHT-030': sheet('var(--g-bubble)', STEEL),
  'STL-BAR-031': (w, h) =>
    box(0.5, h * 0.14, w - 1, h * 0.8, STEEL_DARK, h * 0.12) + flat(1.6, h * 0.26, w - 3.2, h * 0.18, 'var(--g-white)') + box(w - 4, h * 0.14, 3.5, h * 0.8, RED, 0.5, thin()),
  'PVC-PPE-032': ends(4, WHITE, 'var(--g-steel-dark)'),
  'RBR-GSK-033': sheet(BLACK, 'var(--g-grey)'),
  'FBR-GLS-034': (w, h) => {
    let d = '';
    for (let x = 4; x < w - 3; x += 3) d += `M${x} ${n1(h * 0.2)}V${n1(h * 0.86)}`;
    return box(0.6, 0.4, w - 1.2, h - 0.4, 'var(--g-cloth)', h * 0.4) + path(d, 'none', thin('var(--g-cloth-dark)', 0.7));
  },
  // Safety Equipment
  'PPE-HLM-040': (w, h) =>
    path(`M${n1(w * 0.14)} ${n1(h * 0.86)}C${n1(w * 0.14)} ${n1(-h * 0.24)} ${n1(w * 0.86)} ${n1(-h * 0.24)} ${n1(w * 0.86)} ${n1(h * 0.86)}Z`, 'var(--g-orange)') +
    path(`M${n1(w * 0.42)} ${n1(h * 0.16)}V${n1(h * 0.8)}M${n1(w * 0.58)} ${n1(h * 0.16)}V${n1(h * 0.8)}`, 'none', thin('var(--g-orange-dark)', 0.9)) + box(1.4, h * 0.78, w - 2.8, h * 0.22, 'var(--g-orange)', h * 0.1),
  'PPE-GLV-041': (w, h) =>
    box(0.6, 0.4, w - 1.2, h - 0.4, WHITE, 0.4) + flat(1, h * 0.56, w - 2, h * 0.4, BLUE) + flat(w * 0.34, h * 0.24, w * 0.32, Math.max(h * 0.26, 1), 'var(--g-sky)', 0.8),
  'PPE-RSP-042': (w, h) =>
    box(0.6, 0.4, w - 1.2, h - 0.4, WHITE, 0.4) + path(`M${n1(w * 0.36)} ${n1(h * 0.78)}Q${n1(w * 0.5)} ${n1(-h * 0.1)} ${n1(w * 0.64)} ${n1(h * 0.78)}Z`, 'var(--g-bubble)', thin()) +
    path(`M${n1(w * 0.36)} ${n1(h * 0.6)}H${n1(w * 0.12)}M${n1(w * 0.64)} ${n1(h * 0.6)}H${n1(w * 0.88)}`, 'none', thin(RED, 0.9)),
  'SAF-EXT-043': (w, h) =>
    box(w * 0.2, h * 0.08, w * 0.78, h * 0.86, RED, h * 0.34) + box(w * 0.06, h * 0.32, w * 0.15, h * 0.36, BLACK, 0.4) +
    path(`M${n1(w * 0.12)} ${n1(h * 0.32)}V${n1(h * 0.08)}H${n1(w * 0.02)}`, 'none', thin(INK, 1.2)) + box(w * 0.44, h * 0.22, w * 0.3, h * 0.56, WHITE, 0.3, thin()),
  'SAF-KIT-044': (w, h) => {
    const c = Math.min(h * 0.3, 8);
    return box(0.5, 0.5, w - 1, h - 0.5, WHITE, 1) + box(w / 2 - c, h / 2 - c + 0.4, c * 2, c * 2, GREEN, 0.8, thin()) +
      flat(w / 2 - c * 0.22, h / 2 - c * 0.66 + 0.4, c * 0.44, c * 1.32, WHITE) + flat(w / 2 - c * 0.66, h / 2 - c * 0.22 + 0.4, c * 1.32, c * 0.44, WHITE) + flat(w - 4, h * 0.42, 1.6, h * 0.2, INK);
  },
  // Lighting & Electrical
  'LED-PNL-001': (w, h) =>
    box(0.5, h * 0.12, w - 1, h * 0.86, STEEL, 0.4) + box(w * 0.07, h * 0.36, w * 0.86, h * 0.42, 'var(--g-lamp)', 0.2, thin()),
  'LED-HBY-002': (w, h) =>
    box(w * 0.4, 0.5, w * 0.2, h * 0.2, STEEL, 0.6) + path(`M${n1(w * 0.2)} ${n1(h * 0.2)}H${n1(w * 0.8)}L${n1(w * 0.96)} ${n1(h * 0.7)}H${n1(w * 0.04)}Z`, BLACK) +
    [0.3, 0.4, 0.5, 0.6, 0.7].map((x) => path(`M${n1(w * x)} ${n1(h * 0.24)}V${n1(h * 0.66)}`, 'none', thin('var(--g-grey)', 0.9))).join('') + box(w * 0.1, h * 0.7, w * 0.8, h * 0.28, 'var(--g-lamp)', h * 0.12),
  'WRE-ROM-003': (w, h) => coil(WHITE, 'var(--g-steel-dark)', 6)(w, h, 0) + box(w * 0.42, 0.5, w * 0.12, h - 0.5, RED, 0.2, thin()),
  'CDT-EMT-004': (w, h) =>
    [0.06, 0.52].map((y) => box(0.5, h * y, w - 1, h * 0.44, STEEL, h * 0.1) + flat(2, h * (y + 0.09), w - 4, h * 0.1, WHITE)).join(''),
  'BRK-CIR-005': (w, h) =>
    box(1, 0.5, w - 2, h - 0.5, BLACK, 0.8) + box(w * 0.36, h * 0.22, w * 0.28, h * 0.5, 'var(--g-grey)', 0.6, thin()) + box(w * 0.5, h * 0.3, w * 0.11, h * 0.34, WHITE, 0.3, thin()) +
    flat(w * 0.1, h * 0.36, w * 0.14, h * 0.14, WHITE),
};

/** What a visitor adds has no drawing, so it comes in a plain carton. */
const plain = carton((x, y, r) => flat(x - r * 1.6, y - r * 0.6, r * 3.2, r * 1.2, WHITE));

/**
 * The same drawing in another place. Written into the shapes instead of around them: a browser sorts everything that has
 * a place of its own again for each picture, and on a full floor that is several hundred pieces.
 */
export function moved(svg: string, dx: number, dy: number) {
  return svg
    .replace(/ (c?)([xy])="(-?[\d.]+)"/g, (_, c: string, axis: string, at: string) => ` ${c}${axis}="${n1(Number(at) + (axis === 'x' ? dx : dy))}"`)
    .replace(/ d="([^"]+)"/g, (_, d: string) => ` d="${d.replace(/([MLCQHV])([^A-Za-z]+)/g, (_all, letter: string, numbers: string) => letter
      + (numbers.match(/-?[\d.]+/g) ?? []).map((at, i) => n1(Number(at) + (letter === 'H' || (letter !== 'V' && i % 2 === 0) ? dx : dy))).join(' '))}"`);
}

export const drawingOf = (sku: string): Draw => DRAWINGS[sku] ?? plain;

/** The height that a single piece has when it is shown alone, as a share of its width. */
const TALL: Record<string, number> = {
  'PPE-HLM-040': 0.62, 'SAF-KIT-044': 0.8, 'LED-HBY-002': 0.62, 'DSP-LCD-006': 0.62, 'STL-BLT-010': 0.62, 'STL-NUT-011': 0.62,
  'STL-WSH-012': 0.62, 'SCR-WD-014': 0.5, 'WRE-ROM-003': 0.5, 'BOX-CRG-020': 0.42, 'PVC-PPE-032': 0.26, 'ALU-SHT-030': 0.12, 'RBR-GSK-033': 0.14,
  'LED-PNL-001': 0.16, 'TPE-PKG-021': 0.32, 'PLT-WD-023': 0.24, 'STL-BAR-031': 0.2, 'FBR-GLS-034': 0.28,
};
export const shapeOf = (sku: string) => TALL[sku] ?? 0.36;
export const hasDrawing = (sku: string) => sku in DRAWINGS;
