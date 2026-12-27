import Card from '../shared/Card';
import {
  ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from 'recharts';
import { fmtCurrency, ABC_COLORS, TICK, TOOLTIP } from './chartUtils';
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
          {/* Drawn at once. Growing in, the bars were missing on a slow machine and in every picture that changed the window. */}
          <ResponsiveContainer width="100%" height={330}>
            <ComposedChart data={data.slice(0, MAX_BARS)} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
              {/* Too many items for labels. The name is in the tooltip. */}
              <XAxis
                dataKey="sku"
                tick={false}
                axisLine={false}
                height={24}
                label={{ value: 'Items, highest value first', ...TICK }}
              />
              <YAxis
                yAxisId="value"
                tick={TICK}
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCurrencyAxis}
              />
              <YAxis
                yAxisId="pct"
                orientation="right"
                domain={[0, 100]}
                tick={TICK}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                {...TOOLTIP}
                labelFormatter={(sku, rows) => `${rows?.[0]?.payload?.name ?? ''} (${sku})`}
                formatter={(value, name) => {
                  if (name === 'cumulativePct') return [`${Number(value).toFixed(1)}%`, 'Cumulative'];
                  return [fmtCurrency(Number(value)), 'Value'];
                }}
              />
              <Bar isAnimationActive={false}
                yAxisId="value"
                dataKey="value"
                fill="var(--chart-second)"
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
                      stroke="var(--ink)"
                      strokeWidth={p.width > 5 ? 1 : 0}
                    />
                  );
                }}
              />
              <Line isAnimationActive={false}
                yAxisId="pct"
                dataKey="cumulativePct"
                stroke="var(--text-primary)"
                strokeWidth={2.5}
                dot={false}
                type="monotone"
              />
            </ComposedChart>
          </ResponsiveContainer>
          <ChartLegend entries={[...classes, { color: 'var(--text-primary)', label: 'Running share of value', line: true }]} />
        </>
      ) : (
        <div className={styles.emptyState}>No inventory data for ABC analysis</div>
      )}
    </Card>
  );
}
