/* openui://FleetStats?machine=mac&runtime=mac */
import { useEffect, useState, useContext } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { OpenUIEnvironment } from "../frontend_core/fcomponent/openui-environment";
import { DocumentIconRenderer } from "../frontend_core/fcomponent/document-icon";
import { ChartView } from "./chart-view";
import { readFleet, type FleetTarget, type FleetSnapshot } from "./fleet-stats";
import "./fleet-stats.css";

export function FleetView({ data, mode, history = true }: { data: FleetSnapshot; mode: string; history?: boolean }) {
    return <>
        {mode !== "card" && <p className="ontology-fleet-heading"><strong>{data.machine}</strong><span role="status">{data.status}</span></p>}
        {mode !== "card" && <p>{data.detail}</p>}
        {mode === "card" ? <div className="ontology-fleet-summary">{[
            ["Memory", "M", "RAM"], ["Disk", "D", "/"], ["GPU", "G", "GPU "], ["CPU", "C", "CPU"],
        ].map(([label, short, title]) => {
            const value = data.panels.find(panel => title === "GPU " ? panel.title.startsWith(title) : panel.title === title)?.value ?? "Unavailable";
            return <span key={label} className="ontology-fleet-reading" role="group" aria-label={`${label}: ${value}`} title={`${data.status} · ${label}: ${value}`}>
                <span>{short}</span><span>{value === "Unavailable" ? "N/A" : value}</span>
            </span>;
        })}</div> : <div className="ontology-fleet-panels">{data.panels.map(panel => <section key={panel.title} className="ontology-fleet-metric" aria-label={panel.title}>
            <div className="ontology-fleet-heading"><strong>{panel.title}</strong><span>{panel.value}</span></div>
            {panel.detail && <p>{panel.detail}</p>}
            {history && <ChartView label={`${panel.title} history`} unit="%"
                points={(panel.values ?? []).map((value, index) => ({ label: panel.labels?.[index] ?? "", value }))} />}
        </section>)}</div>}
        {mode !== "card" && !data.panels.length && <p>No metrics available.</p>}
    </>;
}
export function FleetStatsCard({ mode, runtime, machine, compact, icon }: FleetTarget & {
    mode: string; compact?: boolean; icon?: string;
}) {
    const DocumentIcon = useContext(DocumentIconRenderer);
    const [result, setResult] = useState<{ data?: FleetSnapshot; error?: string }>();
    const [revision, refresh] = useState(0);
    const [history, setHistory] = useState(true);
    useEffect(() => {
        const controller = new AbortController();
        setResult(undefined);
        void readFleet({ runtime, machine }, controller.signal).then(data => {
            if (!controller.signal.aborted) setResult({ data });
        }, error => { if (!controller.signal.aborted) setResult({ error: String(error instanceof Error ? error.message : error) }); });
        return () => controller.abort();
    }, [machine, runtime, revision]);
    return <section className={`ontology-fleet-stats${compact ? " ontology-fleet-icon-view" : ""}`} aria-label="Fleet statistics" aria-busy={!result}>
        {compact && <div className="ontology-fleet-device"><DocumentIcon icon={icon} size={12} /><span>{machine}</span></div>}
        {mode !== "card" && <div className="ontology-fleet-toolbar">
            <button type="button" disabled={!result} onClick={() => refresh(value => value + 1)}>Refresh fleet</button>
            <button type="button" aria-pressed={history} onClick={() => setHistory(!history)}>Show history</button>
        </div>}
        {!result && <p role="status">Loading fleet statistics...</p>}
        {result?.error && <p role="alert">Metrics unavailable: {result.error}</p>}
        {result?.data && <FleetView data={result.data} mode={mode} history={history} />}
    </section>;
}
export const compact = true;
export default defineComponent({ name: "FleetStats", description: "Read-only measured machine metrics and history; requires the existing fleet-stats command.", props: z.object({
    machine: z.string().min(1), runtime: z.string().optional(),
}), component: ({ props }) => {
    const environment = useContext(OpenUIEnvironment)!;
    return <FleetStatsCard {...props} mode={environment.mode} compact={environment.compact} icon={environment.icon} />;
} });
