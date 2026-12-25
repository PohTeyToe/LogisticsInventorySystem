import Card from '../shared/Card';
import {
  ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from 'recharts';
import { getVar, fmtCurrency, CHART_COLORS, ABC_COLORS } from './chartUtils';
import { formatCurrencyAxis } from '../../hooks/useSettings';
import ChartLegend from './ChartLegend';
import type { AbcItem } from './analyticsHelpers';
import styles from './AbcAnalysis.module.css';

interface AbcAnalysisProps {
  data: AbcItem[];
  loading: boolean;
}

/** More bars than this would be thinner than a pixel on a phone. */
const MAX_BARS = 100;

export default function AbcAnalysis({ data, loading }: AbcAnalysisProps) {
  if (loading) {
    return (
      <Card title="ABC Analysis (Pareto)" noPadding>
        <div className={styles.skeletonChartArea}>Loading chart data...</div>
      </Card>
    );
  }

  const classes = (['A', 'B', 'C'] as const).map((abcClass) => {
    const items = data.filter((item) => item.abcClass === abcClass);
    const share = items.reduce((sum, item) => sum + item.value, 0) / data.reduce((sum, item) => sum + item.value, 0);
    return { color: ABC_COLORS[abcClass], label: `Class ${abcClass}: ${items.length} ${items.length === 1 ? 'item' : 'items'}, ${Math.round(share * 100)}% of value` };
  });

  return (
    <Card title="ABC Analysis (Pareto)" count={data.length > MAX_BARS ? `Top ${MAX_BARS} of ${data.length} items` : `${data.length} items`}>
      {data.length > 0 ? (
        <>
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={data.slice(0, MAX_BARS)} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
              {/* Too many items for labels. The name is in the tooltip. */}
              <XAxis
                dataKey="sku"
                tick={false}
                axisLine={false}
                height={24}
                label={{ value: 'Items, highest value first', fill: getVar('--text-muted'), fontSize: 11 }}
              />
              <YAxis
                yAxisId="value"
                tick={{ fill: getVar('--text-muted'), fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCurrencyAxis}
              />
              <YAxis
                yAxisId="pct"
                orientation="right"
                domain={[0, 100]}
                tick={{ fill: getVar('--text-muted'), fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={{ background: getVar('--bg-surface'), border: `1px solid ${getVar('--border-muted')}`, borderRadius: 8, fontSize: 12 }}
                labelStyle={{ color: getVar('--text-primary') }}
                labelFormatter={(sku, rows) => `${rows?.[0]?.payload?.name ?? ''} (${sku})`}
                formatter={(value, name) => {
                  if (name === 'cumulativePct') return [`${Number(value).toFixed(1)}%`, 'Cumulative'];
                  return [fmtCurrency(Number(value)), 'Value'];
                }}
              />
              <Bar
                yAxisId="value"
                dataKey="value"
                radius={[3, 3, 0, 0]}
                fill={CHART_COLORS[0]}
                shape={(props) => {
                  const p = props as { x: number; y: number; width: number; height: number; index: number };
                  const item = data[p.index];
                  const color = item ? ABC_COLORS[item.abcClass] : ABC_COLORS.C;
                  return (
                    <rect
                      x={p.x}
                      y={p.y}
                      width={p.width}
                      height={p.height}
                      fill={color}
                      rx={3}
                      ry={3}
                    />
                  );
                }}
              />
              <Line
                yAxisId="pct"
                dataKey="cumulativePct"
                stroke={CHART_COLORS[2]}
                strokeWidth={2}
                dot={false}
                type="monotone"
              />
            </ComposedChart>
          </ResponsiveContainer>
          <ChartLegend entries={[...classes, { color: CHART_COLORS[2], label: 'Running share of value', line: true }]} />
        </>
      ) : (
        <div className={styles.emptyState}>No inventory data for ABC analysis</div>
      )}
    </Card>
  );
}
