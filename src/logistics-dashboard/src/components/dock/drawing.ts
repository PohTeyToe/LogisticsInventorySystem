import type { Load } from './stock'

/** All stamps use a 56-unit square. Large stock drawings sit on y=0. */
export function drawing(context: CanvasRenderingContext2D) {
  const style = getComputedStyle(context.canvas)
  const paint = (name: string) => style.getPropertyValue('--dock-' + name).trim()
  const swatch = {
    ink: paint('ink'),
    sky: paint('sky'),
    ice: paint('ice'),
    snow: paint('snow'),
    sea: paint('sea'),
    blue: paint('blue'),
    red: paint('red'),
    berry: paint('berry'),
    yellow: paint('yellow'),
    gold: paint('gold'),
    grey: paint('grey'),
    steel: paint('steel'),
    light: paint('light'),
    mint: paint('mint'),
    forest: paint('forest'),
    far: paint('far'),
    near: paint('near'),
    pale: paint('pale'),
    cyan: paint('cyan'),
    metal: paint('metal'),
    tan: paint('tan'),
    shade: paint('shade'),
    boxBlue: paint('boxBlue'),
    wireEnd: paint('wireEnd'),
    copper: paint('copper'),
    wire: paint('wire'),
    wireShade: paint('wireShade'),
    wireLight: paint('wireLight'),
    strand: paint('strand'),
    rubber: paint('rubber'),
    edge: paint('edge'),
    hole: paint('hole'),
    rim: paint('rim'),
    switch: paint('switch'),
    sun: paint('sun'),
    turquoise: paint('turquoise'),
    cloud: paint('cloud'),
    window: paint('window'),
    tower: paint('tower'),
    glass: paint('glass'),
    sheet: paint('sheet'),
    flap: paint('flap'),
    shine: paint('shine'),
    enamel: paint('enamel'),
    creamPaper: paint('creamPaper'),
    sand: paint('sand'),
    porcelain: paint('porcelain'),
    deck: paint('deck'),
    smoke: paint('smoke'),
    floorShadow: paint('floorShadow'),
    limit: paint('limit'),
    tick: paint('tick'),
    bin: paint('bin'),
    insert: paint('insert'),
    cream: paint('cream'),
  }
  const { ink, ice, snow, sea, blue, red, yellow, gold, grey, steel, light, mint } = swatch
  const TAU = Math.PI * 2
  let c = context
  function use(next: CanvasRenderingContext2D) {
    c = next
    c.lineJoin = 'round'
    c.lineCap = 'round'
  }
  function at(x: number, y: number, s = 1, r = 0, sy = s) {
    c.save()
    c.translate(x, y)
    if (r) c.rotate(r)
    c.scale(s, sy)
  }
  function end() {
    c.restore()
  }
  function fill(f: string | null, l = 0, b = ink) {
    if (f) {
      c.fillStyle = f
      c.fill()
    }
    if (l) {
      c.strokeStyle = b
      c.lineWidth = l
      c.stroke()
    }
  }
  function box(x: number, y: number, w: number, h: number, f: string | null, l = 0, r = 0, b = ink) {
    c.beginPath()
    if (r) c.roundRect(x, y, w, h, r)
    else c.rect(x, y, w, h)
    fill(f, l, b)
  }
  function oval(x: number, y: number, w: number, h: number, f: string | null, l = 0, b = ink) {
    c.beginPath()
    c.ellipse(x, y, w, h, 0, 0, TAU)
    fill(f, l, b)
  }
  function dot(x: number, y: number, r: number, f: string | null, l = 0, b = ink) {
    oval(x, y, r, r, f, l, b)
  }
  function path(p: string, f: string | null, l = 0, b = ink) {
    const obj = new Path2D(p)
    if (f) {
      c.fillStyle = f
      c.fill(obj)
    }
    if (l) {
      c.lineWidth = l
      c.strokeStyle = b
      c.stroke(obj)
    }
  }
  function line(x1: number, y1: number, x2: number, y2: number, b: string, w = 2) {
    c.beginPath()
    c.moveTo(x1, y1)
    c.lineTo(x2, y2)
    fill(null, w, b)
  }
  function label(
    str: string | number,
    x: number,
    y: number,
    size: number,
    color = ink,
    align: CanvasTextAlign = 'center',
    weight = 750,
    max = 1200,
    track = 0.007,
  ) {
    c.fillStyle = color
    c.textAlign = align
    c.textBaseline = 'middle'
    c.font = weight + ' ' + size + 'px Dock, sans-serif'
    c.letterSpacing = track * size + 'px'
    c.fillText(String(str), x, y, max)
  }
  function bolt(x: number, y: number, r = 3) {
    dot(x, y, r, ink)
    dot(x - 0.15 * r, y - 0.28 * r, r * 0.63, light)
  }
  function stripe(x: number, y: number, w: number, h: number, f = ink) {
    c.save()
    box(x, y, w, h, null)
    c.clip()
    for (let p = x - h; p < x + w + h; p += h * 1.6) {
      c.beginPath()
      c.moveTo(p, y + h)
      c.lineTo(p + h * 0.76, y)
      c.lineTo(p + h * 1.54, y)
      c.lineTo(p + h * 0.78, y + h)
      c.closePath()
      fill(f)
    }
    end()
  }
  function arrow(x: number, y: number, s: number, color = ink, r = 0) {
    at(x, y, s, r)
    path('M-8 -4 L0 4 L8 -4', null, 4, color)
    end()
  }
  function paperPlane(x: number, y: number, s: number, col = snow) {
    at(x, y, s)
    path('M-15 -3 L14 -13 L5 15 L-2 4 Z', col, 2, col)
    path('M-3 4 L9 -8', null, 2.6, red)
    end()
  }
  // The four large goods are drawn front-on, in the same coordinates as the small stock stamps.
  function mask(x: number, y: number, s: number) {
    at(x, y, s)
    path('M-26 -14 C-58 -36 -62 9 -26 14 M29 -15 C60 -37 58 12 26 15', null, 7, ink)
    path('M-26 -14 C-58 -36 -62 9 -26 14 M29 -15 C60 -37 58 12 26 15', null, 3, snow)
    path(
      'M-32 -14 Q-30 -21 -16 -22 L-5 -27 Q0 -30 5 -27 L16 -22 Q31 -21 32 -14 L28 12 Q0 43 -28 12 Z',
      snow,
      4,
    )
    path('M0 -23 Q-6 -4 0 22 Q-13 19 -24 9 L-28 -13Z', light)
    path('M-24 -12 Q0 -25 24 -12 M0 -19 L0 18', null, 2.4, grey)
    for (const a of [-1, 1]) {
      dot(22 * a, -5, 2, steel)
      dot(21 * a, 3, 2, steel)
    }
    end()
  }
  function maskBox() {
    box(-82, -53, 164, 52, swatch.boxBlue, 4, 6)
    box(-82, -53, 164, 12, ice, 4, 4)
    box(44, -39, 35, 35, sea)
    line(43, -40, 43, -2, ink, 3)
    line(43, -51, 43, -43, ink, 3)
    line(-73, -46, 5, -46, snow, 3)
    for (const y of [-30, -24, -18]) line(52, y, 71, y, ice, 2)
    box(53, -12, 14, 4, snow)
    mask(-18, -22, 0.6)
  }
  function wire() {
    path('M46 -15 Q54 0 74 -5 C101 -12 96 -48 80 -49 Q74 -50 72 -45', null, 7, ink)
    path('M46 -15 Q54 0 74 -5 C101 -12 96 -48 80 -49 Q74 -50 72 -45', null, 3, swatch.wireEnd)
    box(-76, -18, 150, 17, steel, 4, 5)
    box(-73, -16, 108, 12, grey, 0, 3)
    line(-64, -12, -45, -12, snow, 3)
    box(-63, -111, 126, 93, swatch.copper, 4, 8)
    for (let i = 0; i < 9; i++) {
      const y = -109 + 10 * i
      box(-65, y, 130, 10, swatch.wire, 2.8, 5)
      box(27, y + 1.3, 34, 7.4, swatch.wireShade, 0, 4)
      line(-51, y + 4, -32, y + 4, swatch.wireLight, 3.6)
      line(-22, y + 4, -18, y + 4, swatch.wireLight, 3.6)
    }
    path('M-52 -107 Q-43 -47 55 -19', null, 8, ink)
    path('M-52 -107 Q-43 -47 55 -19', null, 4, swatch.strand)
    box(-76, -126, 150, 17, steel, 4, 5)
    box(-73, -124, 108, 12, light, 0, 3)
    line(-64, -119, -45, -119, snow, 3)
    box(-31, -135, 61, 9, grey, 4, 3)
  }
  function gasket() {
    path('M-87 -21 L-73 -34 H64 L87 -20 V-4 Q87 0 81 0 H-81 Q-87 0 -87 -5Z', swatch.rubber, 4)
    path('M-87 -21 L-70 -38 H67 L87 -21 Q86 -15 80 -15 H-80 Q-86 -15 -87 -21Z', swatch.edge, 4)
    oval(0, -26, 47, 6, ink)
    oval(0, -24, 35, 2.8, swatch.hole)
    for (const x of [-65, 65]) oval(x, -25, 7, 3, ink)
    line(-78, -9, -51, -9, swatch.rim, 2.5)
    line(-43, -9, -38, -9, swatch.rim, 2.5)
  }
  function relay() {
    box(-66, -107, 132, 106, grey, 4, 8)
    box(-52, -107, 102, 106, light, 4, 6)
    for (const x of [-57, 58]) {
      box(x - 3, -97, 6, 21, ink, 0, 3)
      box(x - 3, -34, 6, 21, ink, 0, 3)
    }
    box(-46, -102, 91, 95, swatch.switch, 4, 4)
    box(-44, -74, 87, 39, snow, 3, 3)
    box(-39, -66, 37, 8, red)
    line(-38, -50, 1, -50, steel, 3)
    line(-38, -45, -9, -45, steel, 2)
    dot(31, -51, 5, red, 2)
    for (const x of [-23, 23])
      for (const y of [-88, -21]) {
        box(x - 15, y - 10, 30, 20, steel, 2.5, 2)
        dot(x, y, 8, light, 2)
        line(x - 4, y - 4, x + 4, y + 4, ink, 2.5)
        line(x + 4, y - 4, x - 4, y + 4, ink, 2.5)
      }
  }
  function big(key: string, count: number) {
    if (!count) return
    if (key === 'CPR') wire()
    if (key === 'PPE-RSP') {
      for (let i = 0; i < Math.min(4, Math.ceil(count / 3)); i++) {
        at(i % 2 ? -3 : 2, -i * 54)
        maskBox()
        end()
      }
    }
    if (key === 'RBR') {
      for (let i = 0; i < Math.min(8, count); i++) {
        at(i % 2 ? 3 : -3, -i * 27)
        gasket()
        end()
      }
    }
    if (key === 'RLY') {
      for (let i = 0; i < Math.min(3, Math.ceil(count / 8)); i++) {
        at(0, -i * 110)
        relay()
        end()
      }
    }
  }
  function trolley() {
    for (const x of [-58, 58]) {
      dot(x, 19, 16, steel, 4)
      bolt(x, 19, 7)
    }
    box(-86, 27, 172, 18, steel, 4, 4)
    box(-78, 37, 156, 17, yellow, 4, 3)
    stripe(-65, 39, 130, 13)
    box(-40, 8, 80, 56, gold, 4, 7)
    box(-40, 8, 80, 46, yellow, 4, 7)
    box(-35, 14, 70, 5, swatch.sun, 0, 2)
    for (const x of [-26, 26]) bolt(x, 36, 5)
    box(-12, 25, 24, 20, ink, 0, 3)
    for (const y of [29, 35, 41]) line(-7, y, 7, y, grey, 2)
  }
  function crate(o: Load) {
    path('M-99 3 L-14 -58 M99 3 L14 -58', null, 5)
    box(-22, -91, 44, 34, yellow, 4, 9)
    dot(0, -74, 9, steel, 4)
    dot(0, -74, 3, ice)
    path('M0 -57 C16 -42 -11 -31 -12 -47', null, 7)
    box(-120, 0, 240, 112, sea, 5, 8)
    box(-115, 8, 230, 92, blue, 0, 5)
    for (let x = -103; x < 115; x += 21) box(x, 12, 10, 87, sea, 0, 4)
    box(-124, -3, 248, 14, swatch.turquoise, 4, 3)
    box(-106, 20, 212, 69, snow, 4, 6)
    const leadLine = o.lines[0]
    if (o.lines.length === 1) {
      if (leadLine.i.key === 'PPE-RSP') mask(-57, 55, 0.78)
      else {
        at(-57, 55, 1.26)
        stamp(leadLine.i.key)
        end()
      }
      label('+' + leadLine.n, 39, 59, 59, ink, 'center', 800, 112, 0.005)
    } else {
      const columns = Math.min(o.lines.length, Math.max(4, Math.ceil(Math.sqrt(o.lines.length * 2))))
      const rows = Math.ceil(o.lines.length / columns)
      const width = 204 / columns,
        height = 68 / rows
      o.lines.forEach(({ i, n }, j) => {
        const x = -102 + ((j % columns) + 0.5) * width
        const top = 21 + Math.floor(j / columns) * height
        at(x, top + height * 0.31, Math.min(width / 56, height / 81))
        stamp(i.key)
        end()
        label(n, x, top + height * 0.81, height * 0.42, ink, 'center', 800, width - 3)
      })
    }
    for (const x of [-108, 109]) bolt(x, 101, 4)
  }
  function cloud(x: number, y: number, s: number) {
    at(x, y, s)
    path('M-144 0 Q-144 -34 -104 -33 Q-92 -74 -43 -62 C-16 -136 83 -101 81 -38 Q133 -54 142 0Z', swatch.cloud)
    box(-163, -1, 321, 8, swatch.cloud, 0, 4)

    end()
  }
  function horizon(w: number, Y: number, u: number) {
    at(0, Y, u)
    const span = w / u
    cloud(-8, -133, 1.3)
    cloud(span - 32, -177, 1.56)
    cloud(span * 0.5, -90, 0.83)
    const far = swatch.far,
      near = swatch.near
    for (let x = -10, i = 1; x < span; i++) {
      const width = 45 + ((i * 19) % 103),
        h = 40 + Math.floor(32 * Math.cos(i * 2)) + ((i * 23) % 33)
      box(x, -h, width + 1, h, far)
      box(x + 10, -h - 11, width * 0.34, 13, far)

      x += width
    }
    for (const x of [span * 0.04, span * 0.92]) {
      box(x, -129, 29, 129, near)
      box(x - 3, -132, 35, 6, near)
      for (const y of [-118, -96]) box(x, y, 29, 10, swatch.window)
    }
    at(span * 0.55, -102, 0.9)
    for (const x of [-26, 26]) {
      line(x, -21, x * 1.4, 123, near, 5)
      line(x, 12, -31 * Math.sign(x), 69, near, 3)
    }
    box(-39, -57, 78, 66, near, 0, 8)
    path('M-46 -54 L0 -80 L46 -54Z', near)
    box(-31, -45, 7, 43, swatch.tower)
    end()
    for (let x = -155; x < span; x += 300) {
      at(x, 0)
      path('M0 0 V-65 L100 -96 V-65 L200 -96 V-65 L300 -96 V0 Z', near)
      for (let i = 0; i < 9; i++) box(10 + i * 32, -47, 22, 24, swatch.glass)
      end()
    }
    end()
  }
  // Individual item stamps. A 56-unit drawing fits a single bin.
  function stamp(key: string) {
    const pale = swatch.pale,
      cyan = swatch.cyan,
      metal = swatch.metal,
      tan = swatch.tan,
      shade = swatch.shade
    switch (key) {
      default:
        box(-20, -17, 40, 34, tan, 3, 2)
        box(-5, -16, 10, 16, pale)
        break
      case 'WRE':
        for (const x of [-5, 0, 5]) {
          oval(x, 0, 16, 19, pale, 3)
          oval(x, 0, 8, 11, steel, 2)
        }
        path('M0 -18 Q-10 -5 -8 16 L0 19 L9 -16Z', yellow, 2)
        path('M10 15 Q22 20 22 9', null, 4)
        break
      case 'PSU':
        box(-19, -19, 38, 38, metal, 3, 4)
        for (const y of [-12, -5, 2]) for (const x of [-12, -4, 4, 12]) dot(x, y, 2.4, ink)
        box(-14, 8, 28, 9, steel, 2)
        for (const x of [-9, 0, 9]) dot(x, 12, 2, yellow)
        break
      case 'DSP':
        box(-3, 6, 6, 11, metal, 3)
        line(-11, 18, 11, 18, ink, 4)
        box(-23, -18, 46, 30, steel, 3, 3)
        box(-18, -13, 36, 20, cyan, 2)
        path('M-15 1 L-5 -9 M-7 2 L4 -9', null, 3, ice)
        break
      case 'MCB':
        box(-22, -17, 44, 34, mint, 3, 3)
        for (let x = -15; x < 20; x += 6) {
          dot(x, -12, 1.6, ink)
          dot(x, 12, 1.6, ink)
        }
        box(-6, -6, 14, 12, ink)
        box(-24, -6, 10, 12, pale, 2)
        dot(15, -3, 2, yellow)
        dot(15, 3, 2, pale)
        break
      case 'ALU':
        for (const y of [8, 0, -8]) {
          at(0, y)
          path('M-23 3 L-9 -8 H22 L9 4 L-23 4Z', light, 3)
          path('M-10 -1 L-4 -6 H5 L-2 0Z', metal)
          end()
        }
        break
      case 'WRP':
      case 'FBR':
        at(0, 0, 1, -0.35)
        box(-18, -17, 36, 34, key === 'WRP' ? ice : swatch.sheet, 3, 4)
        if (key === 'WRP') {
          for (let y = -10; y < 15; y += 7) for (let x = -10; x < 10; x += 7) dot(x, y, 2.4, cyan, 1, steel)
        } else {
          for (let y = -8; y < 15; y += 6) line(-15, y, 3, y, steel, 2)
        }
        oval(13, 0, 7, 17, pale, 3)
        oval(13, 0, 3, 8, steel)
        end()
        break
      case 'CBL':
        path('M-15 -5 V6 C-15 26 14 26 14 7 V-5', null, 8)
        path('M-15 -5 V6 C-15 26 14 26 14 7 V-5', null, 3, blue)
        for (const x of [-15, 14]) {
          box(x - 6, -17, 12, 14, pale, 3, 2)
          box(x - 4, -20, 8, 5, yellow, 2)
          box(x - 5, -5, 10, 7, blue, 2)
        }
        break
      case 'BRK-CIR':
        box(-12, -21, 24, 42, pale, 3, 2)
        box(-7, -10, 14, 21, steel, 2)
        box(-11, -9, 22, 9, red, 2, 2)
        dot(0, 16, 2, ink)
        dot(0, -16, 2, ink)
        break
      case 'BOX':
        box(-18, -7, 36, 26, tan, 3, 2)
        path('M-18 -7 L-25 -17 H-8 L0 -7 L7 -17 H24 L18 -7Z', swatch.flap, 3)
        box(-4, -6, 8, 10, swatch.shine)
        line(7, 12, 13, 12, ink, 2)
        break
      case 'CDT':
      case 'STL-BAR':
      case 'PVC':
        at(0, 0, 1, -0.53)
        for (const y of key === 'PVC' ? [-8, 8] : [-11, 0, 11]) {
          const h = key === 'PVC' ? 15 : 11
          box(-19, y - h / 2, 38, h, key === 'PVC' ? pale : metal, 2.6, 4)
          line(-12, y - 2, 9, y - 2, snow, 2)
          oval(17, y, 4.5, h / 2, key === 'STL-BAR' ? pale : steel, 2.2)
        }
        end()
        break
      case 'SAF-EXT':
        path('M-3 -15 Q-21 -15 -19 4', null, 4)
        box(-9, -11, 21, 32, red, 3, 6)
        box(-9, -3, 21, 13, snow, 2)
        line(-4, -17, 12, -20, ink, 4)
        line(-5, -16, 10, -14, ink, 3)
        dot(0, -13, 4, light, 2)
        line(-4, -7, -4, -5, pale, 2)
        break
      case 'SAF-KIT':
        box(-9, -18, 18, 13, null, 3, 4)
        box(-21, -11, 42, 29, swatch.enamel, 3, 4)
        line(0, -4, 0, 11, red, 6)
        line(-8, 3, 8, 3, red, 6)
        break
      case 'PPE-HLM':
        path('M-20 9 C-20 -26 18 -26 18 9Z', yellow, 3)
        box(-23, 5, 46, 9, gold, 3, 4)
        box(-4, -17, 8, 17, yellow, 2.6, 3)
        line(-12, -4, -12, 0, snow, 3)
        break
      case 'BRK-ANG':
        path('M-13 -20 V9 H18 L10 19 H-22 V-12Z', metal, 3)
        path('M-12 9 H3 V-20 H-12Z', light, 3)
        dot(-5, -12, 3, ink)
        dot(-5, 0, 3, ink)
        oval(2, 14, 4, 1.8, ink)
        break
      case 'LED-HBY':
        path('M-8 -13 V-17 Q0 -25 8 -17 V-13Z', null, 3)
        box(-14, -13, 28, 12, metal, 3, 2)
        path('M-22 8 L-13 -3 H13 L22 8Z', steel, 3)
        oval(0, 8, 22, 6, yellow, 3)
        line(-5, 10, 6, 10, pale, 2)
        break
      case 'LED-PNL':
        box(-17, -17, 34, 34, metal, 3, 2)
        box(-12, -12, 24, 24, swatch.creamPaper, 1.8)
        path('M-9 -1 L-2 -9 M-6 5 L5 -7', null, 3, yellow)
        break
      case 'STL-WSH':
        oval(-6, 6, 16, 12, grey, 3)
        dot(-6, 6, 6, light, 2)
        oval(5, -5, 16, 12, pale, 3)
        oval(5, -5, 7, 5, metal, 2)
        break
      case 'STL-NUT':
        path('M-19 -7 V10 L0 20 L19 10 V-7', steel, 3)
        line(0, 7, 0, 20, ink, 3)
        path('M-19 -10 L0 -20 L19 -10 V-2 L0 8 L-19 -2Z', light, 3)
        oval(0, -6, 10, 6, steel, 3)
        break
      case 'STL-BLT':
      case 'SCR':
        at(0, 0, 1, 0.72)
        path(
          key === 'SCR' ? 'M-11 -18 L-4 -10 V12 L0 24 L4 12 V-10 L11 -18Z' : 'M-6 -12 V18 H6 V-12Z',
          light,
          2.5,
        )
        box(-12, -21, 24, key === 'SCR' ? 5 : 10, metal, 3, 2)
        for (let y = -5; y < 15; y += 6) line(-7, y + 2, 7, y - 1, ink, 2)
        end()
        break
      case 'PPE-GLV':
        path(
          'M-13 20 V9 Q-24 1 -22 -7 Q-20 -14 -14 -5 V-14 Q-10 -22 -6 -14 V-18 Q-2 -25 2 -18 V-15 Q6 -22 10 -15 V-10 Q17 -15 17 -6 V4 L12 12 V20Z',
          blue,
          3,
        )
        path('M-6 -15 V-4 M2 -17 V-4 M10 -12 V-4 M-13 13 H11', null, 2.5)
        break
      case 'TPE':
      case 'LBL':
        box(-19, -15, 29, 31, key === 'TPE' ? tan : pale, 3, 8)
        oval(9, 0, 12, 16, light, 3)
        oval(9, 0, 5, 8, steel, 2)
        if (key === 'LBL') {
          box(-22, 2, 18, 17, pale, 2, 1)
          for (const x of [-18, -14, -9]) line(x, 6, x, 14, ink, 1.9)
        } else line(-13, -9, -6, -9, swatch.sand, 3.5)
        break
      case 'SEN':
        for (const x of [-6, 0, 6]) line(x, -3, x, 20, ink, 3)
        box(-13, -18, 26, 27, cyan, 3, 3)
        for (const x of [-6, 0, 6]) line(x, -11, x, -2, ink, 2)
        break
      case 'PLT':
        for (const y of [-10, 3]) {
          for (const x of [-18, -3, 12]) box(x, y + 3, 7, 8, shade, 2)
          box(-23, y - 4, 46, 8, tan, 2.5, 2)
        }
        break
      case 'PPE-RSP':
        mask(0, 0, 0.47)
        break
      case 'RLY':
        at(0, 17, 0.32)
        relay()
        end()
        break
      case 'RBR':
        at(0, 12, 0.25)
        gasket()
        c.translate(0, -26)
        gasket()
        end()
        break
      case 'CPR':
        at(0, 17, 0.26)
        wire()
        end()
        break
    }
  }
  function gull(x: number, y: number, sz: number, blink = false, bill = 0) {
    at(x, y, sz)
    path('M-19 -12 L-19 1 M-8 -12 L-8 1', null, 4)
    path(
      'M18 -27 Q23 -21 35 -26 L28 -15 Q21 -4 0 -6 C-36 -5 -37 -29 -32 -48 Q-28 -68 -9 -66 C17 -64 4 -35 18 -27Z',
      snow,
      3.3,
    )
    path('M0 -26 Q8 -20 21 -20 Q14 -9 1 -13 Q-11 -17 -10 -29Z', grey, 2.5)
    path('M-31 -36 Q-46 -34 -50 -27 L-32 -26Z', yellow, 2.8)
    if (bill) {
      path('M-32 -26 L-45 -26 L-35 -20Z', gold, 2)
    }
    if (blink) line(-26, -40, -19, -40, ink, 2.8)
    else dot(-22, -40, 3.1, ink)
    at(-14, -65, 1.14, -0.12)
    stamp('PPE-HLM')
    end()
    end()
  }
  function van(wheel: number, blink: boolean) {
    for (const x of [-83, 86]) {
      at(x, -22, 1, wheel)
      dot(0, 0, 27, ink)
      dot(0, 0, 15, light, 3)
      dot(0, 0, 7, steel)
      for (let i = 0; i < 4; i++) {
        c.rotate(TAU / 4)
        dot(10, 0, 2, ink)
      }
      end()
    }
    path('M-138 -27 V-63 L-121 -98 Q-116 -111 -101 -111 H-55 V-26 Z', red, 4)
    path('M-130 -64 L-114 -99 H-65 V-64Z', ice, 4)
    gull(-90, -65, 0.46, blink)
    box(-143, -45, 17, 11, yellow, 3, 3)
    box(-148, -32, 35, 12, steel, 3, 3)
    line(-76, -53, -67, -53, ink, 3)
    box(-54, -39, 192, 12, steel, 4, 3)
    box(-53, -145, 188, 106, snow, 4, 6)
    box(-50, -57, 182, 13, red)
    at(41, -96, 0.72)
    paperPlane(0, 0, 2, red)
    path('M-7 9 L18 -16', null, 3, snow)
    end()
    line(-8, -99, 10, -99, red, 4)
    line(0, -88, 16, -88, red, 4)
    box(132, -51, 9, 15, red, 3, 2)
  }

  return {
    swatch,
    blit: (sprite: HTMLCanvasElement, w: number, h: number) => c.drawImage(sprite, 0, 0, w, h),
    dash: (d: number[]) => c.setLineDash(d),
    use,
    at,
    end,
    box,
    oval,
    dot,
    line,
    path,
    label,
    bolt,
    arrow,
    paperPlane,
    maskBox,
    big,
    trolley,
    crate,
    horizon,
    stamp,
    gull,
    van,
  }
}
