import { drawing } from './drawing'

/** Paint only changed artwork. Moving a cutout does not repaint the shelves behind it. */
export function layers(root: HTMLElement) {
  const main = document.createElement('canvas')
  root.append(main)
  const brush = drawing(main.getContext('2d')!)
  function create() {
    const el = document.createElement('canvas')
    root.append(el)
    return {
      el,
      ctx: el.getContext('2d')!,
      signature: '',
      transform: '',
      alpha: -1,
      used: true,
      fixed: false,
    }
  }
  let d = Math.min(2, devicePixelRatio)
  let fixed = false
  const cache = new Map<string, ReturnType<typeof create>>()
  function tile(
    name: string,
    key: string,
    w: number,
    h: number,
    x: number,
    y: number,
    draw: () => void,
    angle = 0,
    sx = 1,
    sy = sx,
    alpha = 1,
  ) {
    let a = cache.get(name)
    if (!a) {
      a = create()
      a.el.dataset.layer = name
      cache.set(name, a)
    }
    const { el, ctx } = a
    const signature = [key, w, h, d].join('/')
    if (signature !== a.signature) {
      if (el.width !== Math.ceil(w * d) || el.height !== Math.ceil(h * d)) {
        el.width = Math.ceil(w * d)
        el.height = Math.ceil(h * d)
      }
      // A line drag can change the CSS height without changing the rounded bitmap size.
      el.style.width = w + 'px'
      el.style.height = h + 'px'
      ctx.setTransform(el.width / w, 0, 0, el.height / h, 0, 0)
      ctx.clearRect(0, 0, w, h)
      brush.use(ctx)
      ctx.save()
      draw()
      ctx.restore()
      a.signature = signature
    }
    if (!angle && sx === 1 && sy === 1) {
      x = Math.round(x * d) / d
      y = Math.round(y * d) / d
    }
    const transform =
      'translate3d(' +
      x +
      'px,' +
      y +
      'px,0)' +
      (angle ? ' rotate(' + angle + 'rad)' : '') +
      (sx !== 1 || sy !== 1 ? ' scale(' + sx + ',' + sy + ')' : '')
    if (a.transform !== transform) {
      el.style.transform = transform
      a.transform = transform
    }
    if (a.alpha !== alpha) {
      el.style.opacity = String(alpha)
      a.alpha = alpha
    }
    if (el.hidden) el.hidden = false
    a.used = true
    a.fixed = fixed
    return ctx
  }
  function finish(keep = false) {
    for (const a of cache.values()) {
      if (!a.used && (!keep || !a.fixed) && !a.el.hidden) a.el.hidden = true
      a.used = false
    }
  }
  return {
    tile,
    finish,
    stationary: (on: boolean) => {
      fixed = on
    },
    ...brush,
    refresh() {
      d = Math.min(2, devicePixelRatio)
      cache.forEach((a) => {
        a.signature = ''
      })
    },
  }
}
export type Layers = ReturnType<typeof layers>
