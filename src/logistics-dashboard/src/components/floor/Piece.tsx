import { drawingOf, shapeOf } from './goods';

/** One piece of a product, drawn large enough to recognise. Its name always stands beside it. */
export default function Piece({ sku, width, className }: { sku: string; width: number; className?: string }) {
  const height = 40 * shapeOf(sku);
  return (
    <svg
      className={className}
      viewBox={`-.5 -.5 41 ${height + 1}`}
      width={width}
      height={(width * (height + 1)) / 41}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: drawingOf(sku)(40, height, 0) }}
    />
  );
}
