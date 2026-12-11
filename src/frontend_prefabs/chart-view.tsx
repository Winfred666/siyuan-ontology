import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import "./chart.css";
import { ChartEdit } from "./chart-edit";

export type ChartKind = "bar" | "line" | "pie";
export interface ChartPoint { label: string; value: number | null }
export const chartColors = ["#7775e7", "#38a99a", "#df9d4e", "#d77596", "#589bc8", "#a785c8"];

export function ChartView({ points, kind = "line", label, unit = "", onEdit, onSelect }: {
    points: ChartPoint[]; kind?: ChartKind; label: string; unit?: string;
    onEdit?: (index: number, value: number) => void; onSelect?: (index: number) => void;
}) {
    if (!points.some(point => point.value !== null)) return <p role="status">History unavailable.</p>;
    if (kind === "pie" && !points.some(point => point.value !== null && point.value > 0)) {
        return <p role="status">No positive values to chart.</p>;
    }
    const tooltip = <Tooltip labelFormatter={label => points[Number(label)]?.label ?? label} formatter={value => `${value}${unit}`} contentStyle={{
        background: "var(--openui-foreground, var(--b3-theme-background))", border: "1px solid var(--openui-border-default, #8885)", borderRadius: 10,
    }} />;
    const data = points.map((point, index) => ({ ...point, index }));
    const axes = <><CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.1} />
        <XAxis dataKey="index" tickFormatter={index => points[Number(index)]?.label ?? ""} axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 11 }} minTickGap={24} />
        <YAxis width={38} axisLine={false} tickLine={false} tick={{ fill: "currentColor", fontSize: 10 }} unit={unit} />{tooltip}</>;
    return <div className={`ontology-chart-plot${onEdit ? " ontology-chart-editable nodrag nopan nowheel" : ""}`} role="group" aria-label={label}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            {kind === "pie" ? <PieChart>{tooltip}<Pie data={data} dataKey="value" nameKey="label" innerRadius="55%" outerRadius="85%" paddingAngle={3} isAnimationActive={false} onClick={(_, index) => onSelect?.(index)}>
                {points.map((_, index) => <Cell key={index} fill={chartColors[index % chartColors.length]} stroke="none" />)}
            </Pie></PieChart> : kind === "bar" ? <BarChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>{axes}
                <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={64} isAnimationActive={false}>
                    {points.map((_, index) => <Cell key={index} fill={chartColors[index % chartColors.length]} />)}
                </Bar>
                {onEdit && <ChartEdit onEdit={onEdit} />}
            </BarChart> : <LineChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>{axes}
                <Line dataKey="value" type="linear" stroke={chartColors[0]} strokeWidth={3} dot={{ r: 3, strokeWidth: 0, fill: chartColors[0] }} connectNulls={false} isAnimationActive={false} />
                {onEdit && <ChartEdit onEdit={onEdit} />}
            </LineChart>}
        </ResponsiveContainer>
    </div>;
}
