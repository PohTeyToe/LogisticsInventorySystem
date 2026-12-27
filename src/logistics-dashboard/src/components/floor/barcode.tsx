/** Code 128, set B: the bar and space widths of every symbol, in order. */
const WIDTHS = (
  '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'
).match(/.{6}/g)!;
const START_B = 104;
const STOP = '2331112';

/** The SKU as a barcode that a scanner can read. */
export default function Barcode({ text, height = 30, className }: { text: string; height?: number; className?: string }) {
  if (!/^[ -~]+$/.test(text)) return null;
  const codes = [...text].map((c) => c.charCodeAt(0) - 32);
  const check = codes.reduce((sum, code, i) => sum + code * (i + 1), START_B) % 103;
  const widths = [START_B, ...codes, check].map((code) => WIDTHS[code]).join('') + STOP;
  let x = 0;
  let d = '';
  [...widths].forEach((width, i) => {
    if (i % 2 === 0) d += `M${x} 0h${width}v1h-${width}z`;
    x += Number(width);
  });
  return (
    <svg className={className} viewBox={`0 0 ${x} 1`} height={height} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={`Barcode of ${text}`}>
      <path d={d} fill="currentColor" />
    </svg>
  );
}
