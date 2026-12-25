import Card from '../shared/Card';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from 'recharts';
import { getVar, CHART_COLORS } from './chartUtils';
import ChartLegend from './ChartLegend';
import type { MovementTrend } from './analyticsHelpers';
import styles from './MovementTrends.module.css';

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
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={data} barGap={1} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
            <XAxis
              dataKey="date"
              tick={{ fill: getVar('--text-muted'), fontSize: 10, fontFamily: 'JetBrains Mono' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: getVar('--text-muted'), fontSize: 10, fontFamily: 'JetBrains Mono' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{ background: getVar('--bg-surface'), border: `1px solid ${getVar('--border-muted')}`, borderRadius: 8, fontSize: 12 }}
              labelStyle={{ color: getVar('--text-primary') }}
              cursor={{ fill: getVar('--bg-elevated') }}
              formatter={(value, name) => [
                Number(value).toLocaleString(),
                name === 'inQty' ? 'Units in' : 'Units out',
              ]}
            />
            <Bar dataKey="inQty" fill={CHART_COLORS[3]} radius={[2, 2, 0, 0]} />
            <Bar dataKey="outQty" fill={CHART_COLORS[4]} radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
        <ChartLegend entries={[{ color: CHART_COLORS[3], label: 'Units in per day' }, { color: CHART_COLORS[4], label: 'Units out per day' }]} />
        </>
      ) : (
        <div className={styles.emptyState}>No movement data available</div>
      )}
    </Card>
  );
}
