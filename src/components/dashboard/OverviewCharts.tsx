import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Gift, QrCode } from "lucide-react";
import type { ReactNode } from "react";

interface SeriesRow { date: string; scans: number; signups: number }
interface RewardSeriesRow { date: string; issued: number; redeemed: number }

function shortDate(value: string): string {
  return new Date(value + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const tooltipStyle = {
  borderRadius: 8,
  border: "1px solid #E7E5E4",
  boxShadow: "0 4px 16px rgba(28,25,23,0.08)",
  fontSize: 12,
  color: "#1C1917",
} as const;

function ChartPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="rounded-xl border border-stone-200 bg-white p-4">
    <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
    <p className="mt-1 text-xs text-stone-500">{description}</p>
    {children}
  </section>;
}

export default function OverviewCharts({ series, rewardsSeries, accent }: { series: SeriesRow[]; rewardsSeries: RewardSeriesRow[]; accent: string }) {
  const hasScanData = series.some((row) => row.scans > 0 || row.signups > 0);
  const hasRewardData = rewardsSeries.some((row) => row.issued > 0 || row.redeemed > 0);

  return <div className="grid gap-3 xl:grid-cols-2">
    <ChartPanel title="Scans and sign-ups" description="Daily activity across the selected period.">
      {hasScanData ? <div className="mt-3 h-[220px]" role="img" aria-label="Daily scans and sign-ups chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={series} margin={{ top: 8, right: 8, left: -26, bottom: 0 }}>
            <CartesianGrid stroke="#F5F5F4" vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: "#78716C", fontSize: 11 }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "#A8A29E", fontSize: 11 }} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(value) => shortDate(String(value))} />
            <Legend verticalAlign="top" height={28} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "#57534E" }} />
            <Line type="monotone" dataKey="scans" name="Scans" stroke="#1C1917" strokeWidth={2} dot={false} activeDot={{ r: 3 }} />
            <Line type="monotone" dataKey="signups" name="Sign-ups" stroke={accent} strokeWidth={2} dot={false} activeDot={{ r: 3 }} />
          </LineChart>
        </ResponsiveContainer>
      </div> : <div className="mt-3 flex h-[170px] flex-col items-center justify-center border-t border-stone-100 text-center">
        <QrCode className="h-6 w-6 text-stone-300" aria-hidden="true" />
        <p className="mt-2 text-xs font-medium text-stone-600">No activity yet</p>
        <p className="mt-1 max-w-xs text-[11px] leading-5 text-stone-400">Scans and new customer registrations will appear here.</p>
      </div>}
    </ChartPanel>
    <ChartPanel title="Rewards issued and redeemed" description="Daily reward activity across the selected period.">
      {hasRewardData ? <div className="mt-3 h-[220px]" role="img" aria-label="Daily rewards issued and redeemed chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rewardsSeries} margin={{ top: 8, right: 8, left: -26, bottom: 0 }}>
            <CartesianGrid stroke="#F5F5F4" vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: "#78716C", fontSize: 11 }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "#A8A29E", fontSize: 11 }} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(value) => shortDate(String(value))} cursor={{ fill: "#FAFAF9" }} />
            <Legend verticalAlign="top" height={28} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "#57534E" }} />
            <Bar dataKey="issued" name="Issued" fill="#D6D3D1" radius={[3, 3, 0, 0]} />
            <Bar dataKey="redeemed" name="Redeemed" fill={accent} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div> : <div className="mt-3 flex h-[170px] flex-col items-center justify-center border-t border-stone-100 text-center">
        <Gift className="h-6 w-6 text-stone-300" aria-hidden="true" />
        <p className="mt-2 text-xs font-medium text-stone-600">No reward activity yet</p>
        <p className="mt-1 max-w-xs text-[11px] leading-5 text-stone-400">Issued rewards and redemptions will appear here.</p>
      </div>}
    </ChartPanel>
  </div>;
}
