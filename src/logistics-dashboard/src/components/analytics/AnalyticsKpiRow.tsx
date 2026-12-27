import { memo } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, PackageCheck, DollarSign } from 'lucide-react';
import KpiCard from '../shared/KpiCard';
import SkeletonKpiRow from '../shared/SkeletonKpiRow';
import { useAnimatedCounter } from '../../hooks/useAnimatedCounter';
import { formatCurrencyCounter } from '../../hooks/useSettings';
import styles from '../../styles/shared.module.css';

const fmtUnits = (n: number) => Math.round(n).toLocaleString();
const fmtPercent = (n: number) => `${n.toFixed(1)}%`;

export interface AnalyticsKpiRowProps {
  unitsOut: number;
  unitsIn: number;
  /** Items with more in stock than their reorder level. */
  wellStocked: number;
  itemCount: number;
  inventoryValue: number;
  outScope: string;
  inScope: string;
  loading: boolean;
}

const AnalyticsKpiRow = memo(function AnalyticsKpiRow({
  unitsOut, unitsIn, wellStocked, itemCount, inventoryValue, outScope, inScope, loading,
}: AnalyticsKpiRowProps) {
  const out = useAnimatedCounter({ target: unitsOut, formatter: fmtUnits, enabled: !loading });
  const received = useAnimatedCounter({ target: unitsIn, formatter: fmtUnits, enabled: !loading });
  const stocked = useAnimatedCounter({ target: itemCount ? (wellStocked / itemCount) * 100 : 0, formatter: fmtPercent, enabled: !loading });
  const value = useAnimatedCounter({ target: inventoryValue, formatter: formatCurrencyCounter, enabled: !loading });

  if (loading) return <SkeletonKpiRow />;

  return (
    <div className={styles.kpiRow}>
      <KpiCard label="Units Out" value={out.value} valueRef={out.ref} icon={<ArrowUpFromLine size={18} />} variant="teal" delay={50} note={outScope} />
      <KpiCard label="Units In" value={received.value} valueRef={received.ref} icon={<ArrowDownToLine size={18} />} variant="blue" delay={100} note={inScope} />
      <KpiCard label="Above Reorder Level" value={stocked.value} valueRef={stocked.ref} icon={<PackageCheck size={18} />} variant="green" delay={150} note={`${wellStocked} of ${itemCount} items`} />
      <KpiCard label="Inventory Value" value={value.value} valueRef={value.ref} icon={<DollarSign size={18} />} variant="blue" delay={200} note="Quantity in stock × unit price" />
    </div>
  );
});

export default AnalyticsKpiRow;
