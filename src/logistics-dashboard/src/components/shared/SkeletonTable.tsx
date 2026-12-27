import crud from '../../pages/CrudPage.module.css';
import Skeleton from './Skeleton';

interface SkeletonTableProps {
  rows?: number;
  cols?: number;
  standalone?: boolean;
}

export default function SkeletonTable({ rows = 5, cols = 5, standalone = false }: SkeletonTableProps) {
  const body = (
    <tbody>
      {Array.from({ length: rows }, (_, rowIdx) => (
        <tr key={rowIdx}>
          {Array.from({ length: cols }, (_, colIdx) => (
            <td key={colIdx}>
              <Skeleton
                width={colIdx === 0 ? '70%' : `${40 + ((colIdx + rowIdx) % 4) * 15}%`}
                height={14}
              />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );

  if (standalone) {
    return <table className={crud.table}>{body}</table>;
  }

  return body;
}
