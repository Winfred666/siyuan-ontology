/* openui://Chart?name=studio&labels=%5B%22Focus%22%2C%22Explore%22%2C%22Rest%22%5D&values=%5B48%2C32%2C20%5D&title=Studio+rhythm&kind=bar */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useContext, useState, useRef } from "react";
import { z } from "zod/v4";
import { OpenUIEnvironment } from "../frontend_core/fcomponent/openui-environment";
import { ChartView, chartColors, type ChartKind } from "./chart-view";

const valuesSchema = z.array(z.number().nonnegative());
const kinds = ["bar", "line", "pie"] as const;
export default defineComponent({ name: "Chart", description: "Editable chart. Values and kind bind to OpenUI state, never machine metrics.", props: z.object({
    name: z.string(), labels: z.array(z.string()), values: reactive(valuesSchema),
    title: z.string().default("Chart"), kind: reactive(z.enum(kinds).optional()),
}), component: ({ props }) => {
    const values = useStateField(props.name, props.values);
    const kind = useStateField(`${props.name}.kind`, props.kind ?? "bar");
    const environment = useContext(OpenUIEnvironment);
    const parsed = valuesSchema.safeParse(values.value);
    const labels = z.array(z.string()).safeParse(props.labels);
    const [selected, select] = useState(0);
    const original = useRef<{ values: number[]; kind: ChartKind } | null>(null);
    if (!parsed.success || !labels.success || parsed.data.length !== labels.data.length) return <p role="alert">Chart needs one nonnegative value per label.</p>;
    const points = labels.data.map((label, index) => ({ label, value: parsed.data[index] }));
    const active: ChartKind = kinds.includes(kind.value as ChartKind) ? kind.value as ChartKind : "bar";
    original.current ??= { values: parsed.data, kind: active };
    const edit = (index: number, value: number) => {
        if (Number.isFinite(value) && value >= 0) {
            select(index);
            values.setValue(parsed.data.map((old, i) => i === index ? value : old));
        }
    };
    const point = points[selected];
    return <section className="ontology-chart nodrag nopan nowheel" aria-label={props.title}>
        <header><div><p className="ontology-chart-eyebrow">Editable chart</p><h3>{props.title}</h3></div>
            <div className="ontology-chart-switch" role="group" aria-label="Chart style">{kinds.map(value => <button key={value} type="button"
                aria-pressed={active === value} disabled={!environment?.interactive} onClick={() => kind.setValue(value)}>{value}</button>)}</div>
            <button type="button" className="ontology-chart-reset" disabled={!environment?.interactive} onClick={() => {
                values.setValue(original.current!.values); kind.setValue(original.current!.kind);
            }}>Reset</button>
        </header>
        <ChartView points={points} kind={active} label={`${props.title} ${active} chart`}
            onEdit={environment?.interactive ? edit : undefined} onSelect={select} />
        <div className="ontology-chart-values" role="group" aria-label="Chart values">{points.map((point, index) => <button key={index} type="button"
            aria-pressed={selected === index} onClick={() => select(index)} className="ontology-chart-value">
            <span className="ontology-chart-dot" style={{ background: chartColors[index % chartColors.length] }} />
            <span>{point.label}</span><strong>{point.value}</strong>
        </button>)}</div>
        {point && <div className="ontology-chart-nudge" aria-label={`Edit ${point.label}`}>
            <span>{point.label}</span><button type="button" aria-label={`Decrease ${point.label}`} disabled={!environment?.interactive || point.value === 0}
                onClick={() => edit(selected, Math.max(0, point.value - 5))}>−5</button>
            <output aria-live="polite">{point.value}</output>
            <button type="button" aria-label={`Increase ${point.label}`} disabled={!environment?.interactive}
                onClick={() => edit(selected, point.value + 5)}>+5</button>
        </div>}
        <footer>{active === "pie" ? "Select a slice or value, then nudge it." : "Drag a bar or point, or select a value to nudge."} Edits stay in OpenUI state.</footer>
    </section>;
} });
