import Card from '../shared/Card';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from 'recharts';
import { TICK, TOOLTIP } from './chartUtils';
import ChartLegend from './ChartLegend';
import type { MovementTrend } from './analyticsHelpers';
import styles from './AbcAnalysis.module.css';

interface MovementTrendsProps {
  data: MovementTrend[];
  scope: string;
  loading: boolean;
}

export default function MovementTrends({ data, scope, loading }: MovementTrendsProps) {
  if (loading) {
    return (
      <Card title="Stock Movement Trends" noPadding>
        <div className={styles.skeletonChartArea}>Loading chart data...</div>
      </Card>
    );
  }

  return (
    <Card title="Stock Movement Trends" count={scope}>
      {data.length > 0 ? (
        <>
        <ResponsiveContainer width="100%" height={330}>
          <BarChart data={data} barGap={1} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
            <XAxis
              dataKey="date"
              tick={TICK}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={TICK}
              axisLine={false}
              tickLine={false}
              tickFormatter={(units: number) => units.toLocaleString()}
            />
            <Tooltip
              {...TOOLTIP}
              cursor={{ fill: 'var(--bg-elevated)' }}
              formatter={(value, name) => [
                Number(value).toLocaleString(),
                name === 'inQty' ? 'Units in' : 'Units out',
              ]}
            />
            <Bar isAnimationActive={false} dataKey="inQty" fill="var(--chart-in)" />
            <Bar isAnimationActive={false} dataKey="outQty" fill="var(--chart-out)" />
          </BarChart>
        </ResponsiveContainer>
        <ChartLegend entries={[{ color: 'var(--chart-in)', label: 'Units in per day' }, { color: 'var(--chart-out)', label: 'Units out per day' }]} />
        </>
      ) : (
        <div className={styles.emptyState}>No movement data available</div>
      )}
    </Card>
  );
}
