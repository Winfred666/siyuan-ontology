import type { HostProps } from "../frontend_core/fcomponent/runtime-host";
import type { PrefabRenderMode } from "../frontend_core/fcomponent/prefab-registry";
import { History, RefreshCw } from "lucide-react";
import { IconButton } from "../frontend_core/fcomponent/icon-button";
import { useCallback, useContext, useState } from "react";

import { readFleet, type FleetPanel, type FleetTarget } from "./fleet-stats-model";
import { DocumentIconRenderer } from "../frontend_core/fcomponent/document-icon";
import { usePrefabRead } from "./use-prefab-read";

function FleetSummary({ panels }: { panels: readonly FleetPanel[] }) {
    const metrics = [
        { label: "Memory", short: "M", panel: panels.find(panel => panel.title === "RAM") },
        { label: "Disk", short: "D", panel: panels.find(panel => panel.title === "/") },
        { label: "GPU", short: "G", panel: panels.find(panel => panel.title.startsWith("GPU ")) },
        { label: "CPU", short: "C", panel: panels.find(panel => panel.title === "CPU") },
    ];
    return <div className="okf-fleet-summary">{metrics.map(({ label, short, panel }) => {
        const value = panel?.value ?? "Unavailable";
        return <span key={label} className="okf-fleet-reading" role="group" aria-label={`${label}: ${value}`} title={`${label}: ${value}`}>
            <span>{short}</span><span>{value === "Unavailable" ? "N/A" : value}</span>
        </span>;
    })}</div>;
}

function FleetMetric({ panel, history }: { panel: FleetPanel; history: boolean }) {
    const points = panel.values?.map((value, index) => value === null || !Number.isFinite(value) ? undefined : {
        x: panel.values!.length === 1 ? 50 : index * 100 / (panel.values!.length - 1),
        y: 100 - Math.min(100, Math.max(0, value)),
        label: `${panel.labels?.[index] ?? index}: ${value}%`,
    });
    return <section className="okf-fleet-metric" aria-label={panel.title}>
        <div className="okf-prefab-summary"><strong>{panel.title}</strong><span>{panel.value}</span></div>
        {history && <>
            {panel.detail && <p>{panel.detail}</p>}
            {points?.some(Boolean) ? <svg viewBox="-2 -3 104 106" preserveAspectRatio="none" role="img" aria-label={`${panel.title} history`}>
                <polyline points={points.filter(point => point !== undefined).map(point => `${point.x},${point.y}`).join(" ")}
                    fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
                {points.map((point, index) => point && <circle key={index} cx={point.x} cy={point.y} r="1.5" fill="currentColor"><title>{point.label}</title></circle>)}
            </svg> : <p>History unavailable.</p>}
        </>}
    </section>;
}

export function FleetStatsCard({ mode, host, runtime, machine, compact, icon }: HostProps & FleetTarget & { mode: PrefabRenderMode; compact?: boolean; icon?: string }) {
    const DocumentIcon = useContext(DocumentIconRenderer);
    const read = useCallback((_: string, signal: AbortSignal) => readFleet(host, { runtime, machine }, signal), [host, runtime, machine]);
    const { data, error, loading, refresh } = usePrefabRead(machine, read);
    const [history, setHistory] = useState(true);
    return <section className={`okf-fleet-stats${mode === "card" ? " okf-fleet-compact" : ""}${compact ? " okf-fleet-icon-view" : ""}`} aria-label="Fleet statistics" aria-busy={loading}>
        {compact && <div className="okf-fleet-device">
            <DocumentIcon icon={icon} size={12} className="okf-fleet-device-icon" />
            <span className="okf-fleet-machine">{machine}</span>
        </div>}
        {mode === "tab" && <div className="okf-prefab-toolbar">
            <IconButton label="Refresh fleet" disabled={loading} onClick={refresh}><RefreshCw aria-hidden="true" /></IconButton>
            <IconButton label="Show history" aria-pressed={history} onClick={() => setHistory(!history)}><History aria-hidden="true" /></IconButton>
        </div>}
        {loading && <p role="status">Loading fleet statistics...</p>}
        {error && <p role="alert">{error}</p>}
        {data && (mode === "card" ? <FleetSummary panels={data.panels} /> : <>
            <p className="okf-prefab-summary"><strong>{data.machine}</strong><span role="status">{data.status}</span></p>
            {mode === "tab" && data.detail && <p>{data.detail}</p>}
            <div className="okf-fleet-panels">{data.panels.map(panel => <FleetMetric key={panel.title} panel={panel} history={mode === "tab" && history} />)}</div>
            {!data.panels.length && <p>No metrics available.</p>}
        </>)}
    </section>;
}
