import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface SeriesRow {
  date: string;
  scans: number;
  signups: number;
}

interface RewardSeriesRow {
  date: string;
  issued: number;
  redeemed: number;
}

interface QrRow {
  label: string;
  scans: number;
}

function shortDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function tooltipStyle() {
  return {
    borderRadius: 12,
    border: "1px solid #E7E5E4",
    boxShadow: "0 12px 30px -18px rgba(28,25,23,0.35)",
    fontSize: 12,
    color: "#1C1917",
  } as const;
}

export default function OverviewCharts({
  series,
  rewardsSeries,
  qrScans,
  accent,
}: {
  series: SeriesRow[];
  rewardsSeries: RewardSeriesRow[];
  qrScans: QrRow[];
  accent: string;
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="rounded-card border border-stone-200 bg-white p-4 shadow-card sm:p-5">
        <h2 className="text-base font-semibold tracking-tight text-stone-950">
          Scans and sign-ups
        </h2>
        <p className="mt-1 text-xs text-stone-500">Each day in the selected range.</p>
        <div
          className="mt-4 h-[230px]"
          role="img"
          aria-label="Line chart of daily scans and sign-ups"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 8, right: 8, left: -26, bottom: 0 }}>
              <CartesianGrid stroke="#F5F5F4" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tickLine={false}
                axisLine={false}
                minTickGap={24}
                tick={{ fill: "#78716C", fontSize: 11 }}
              />
              <YAxis
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "#A8A29E", fontSize: 11 }}
              />
              <Tooltip
                contentStyle={tooltipStyle()}
                labelFormatter={(value) => shortDate(String(value))}
              />
              <Legend
                verticalAlign="top"
                height={28}
                iconType="circle"
                iconSize={8}
                wrapperStyle={{ fontSize: 12, color: "#57534E" }}
              />
              <Line
                type="monotone"
                dataKey="scans"
                name="Scans"
                stroke="#1C1917"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 3 }}
              />
              <Line
                type="monotone"
                dataKey="signups"
                name="Sign-ups"
                stroke={accent}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-card border border-stone-200 bg-white p-4 shadow-card sm:p-5">
        <h2 className="text-base font-semibold tracking-tight text-stone-950">
          Rewards issued and redeemed
        </h2>
        <p className="mt-1 text-xs text-stone-500">
          Issued rewards compare with redemptions per day.
        </p>
        <div
          className="mt-4 h-[230px]"
          role="img"
          aria-label="Bar chart of rewards issued and redeemed"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rewardsSeries}
              margin={{ top: 8, right: 8, left: -26, bottom: 0 }}
            >
              <CartesianGrid stroke="#F5F5F4" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tickLine={false}
                axisLine={false}
                minTickGap={24}
                tick={{ fill: "#78716C", fontSize: 11 }}
              />
              <YAxis
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "#A8A29E", fontSize: 11 }}
              />
              <Tooltip
                contentStyle={tooltipStyle()}
                labelFormatter={(value) => shortDate(String(value))}
                cursor={{ fill: "#FAFAF9" }}
              />
              <Legend
                verticalAlign="top"
                height={28}
                iconType="circle"
                iconSize={8}
                wrapperStyle={{ fontSize: 12, color: "#57534E" }}
              />
              <Bar dataKey="issued" name="Issued" fill="#D6D3D1" radius={[4, 4, 0, 0]} />
              <Bar
                dataKey="redeemed"
                name="Redeemed"
                fill={accent}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-card border border-stone-200 bg-white p-4 shadow-card sm:p-5 xl:col-span-2">
        <h2 className="text-base font-semibold tracking-tight text-stone-950">
          Scans by QR code
        </h2>
        <p className="mt-1 text-xs text-stone-500">
          Find the table, counter, or display that brings people in.
        </p>
        <div
          className="mt-4"
          style={{ height: Math.max(170, qrScans.length * 38 + 30) }}
          role="img"
          aria-label="Horizontal bar chart of scans by QR label"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={qrScans}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
            >
              <CartesianGrid stroke="#F5F5F4" horizontal={false} />
              <XAxis
                type="number"
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "#A8A29E", fontSize: 11 }}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={92}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "#57534E", fontSize: 11 }}
              />
              <Tooltip contentStyle={tooltipStyle()} cursor={{ fill: "#FAFAF9" }} />
              <Bar dataKey="scans" name="Scans" fill={accent} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
