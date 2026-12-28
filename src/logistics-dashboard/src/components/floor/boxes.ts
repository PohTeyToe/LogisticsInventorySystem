import { drawingOf } from './goods';
import { wantsStillness } from './stack';

/** The top box of a stack: its size, where its lower edge is, and how far it tips over, from 0 to 1. */
export interface Box { index: number; width: number; height: number; base: number }

const TIP = 13; // Degrees, just before it goes.
export const tipped = (far: number) => `rotate(${(TIP * far ** 1.4).toFixed(2)}deg)`;
export const boxSvg = (sku: string, { index, width, height }: Box) => drawingOf(sku)(width - 3, height, index);

/** A box hops off its stack and is gone, right where it was. */
export function hopOff(layer: HTMLElement | null, sku: string, box: Box, after: number) {
  if (!layer?.animate || wantsStillness()) return;
  const element = document.createElement('i');
  element.style.cssText = `position:absolute;left:1.5px;top:${box.base - box.height}px;transform-origin:100% 100%;opacity:0`;
  element.innerHTML = `<svg width="${box.width - 3}" height="${box.height}" overflow="visible" style="display:block">${boxSvg(sku, box)}</svg>`;
  layer.append(element);
  element.animate(
    [{ transform: tipped(1), opacity: 1 }, { transform: `translate(5px, -15px) rotate(${TIP + 5}deg)`, opacity: 1, offset: 0.45, easing: 'ease-in' }, { transform: `translate(9px, -7px) rotate(${TIP + 15}deg) scale(.86)`, opacity: 0 }],
    { duration: 230, delay: after, easing: 'cubic-bezier(.1,.7,.4,1)' },
  ).finished.then(() => element.remove(), () => element.remove());
}

/** A box comes down on the ones that are there already. */
export function dropOn(box: Element | null | undefined, after = 0) {
  if (!box?.animate || wantsStillness()) return;
  box.animate(
    [{ transform: 'translateY(-17px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1, offset: 0.55, easing: 'ease-out' }, { transform: 'translateY(-2.5px)', offset: 0.76, easing: 'ease-in' }, { transform: 'translateY(0)' }],
    { duration: 210, delay: after, easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'backwards' },
  );
}
