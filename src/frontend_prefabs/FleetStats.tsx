/* openui://FleetStats?machine=mac&runtime=mac */
import { useEffect, useState, useCallback, useContext } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { OpenUIEnvironment } from "../frontend_core/fcomponent/openui-environment";
import { DocumentIconRenderer } from "../frontend_core/fcomponent/document-icon";
type PrefabRenderMode = import("../frontend_core/fcomponent/prefab-registry").PrefabRenderMode;
export const ExecParams = z.object({
    argv: z.array(z.string()).min(1), runtime: z.string().optional(), cwd: z.string().optional(),
    stdin: z.string().optional(), stream: z.boolean().optional(),
});
export type ExecParams = z.infer<typeof ExecParams>;
export interface ExecResult {
    stdout: string;
    stderr: string;
    exit_code: number;
}
export type ExecEvent = {
    type: "stdout" | "stderr";
    text: string;
} | {
    type: "exit";
    exit_code: number;
} | {
    type: "error";
    error: string;
};
async function* commandEvents(response: Response): AsyncIterable<ExecEvent> {
    const reader = response.body?.getReader();
    if (!reader)
        throw new Error("Execution engine stream is unavailable.");
    const decoder = new TextDecoder();
    let pending = "";
    try {
        while (true) {
            const chunk = await reader.read();
            pending += decoder.decode(chunk.value, { stream: !chunk.done });
            let boundary: RegExpExecArray | null;
            while ((boundary = /\r?\n\r?\n/.exec(pending))) {
                const frame = pending.slice(0, boundary.index);
                pending = pending.slice(boundary.index + boundary[0].length);
                const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
                    .map(line => line.slice(5).replace(/^ /, "")).join("\n");
                if (!data)
                    continue;
                const event = JSON.parse(data) as ExecEvent;
                yield event;
                if (event.type === "exit" || event.type === "error")
                    return;
            }
            if (chunk.done)
                throw new Error("Execution engine stream ended before a result.");
        }
    }
    finally {
        await reader.cancel().catch(() => { });
        reader.releaseLock();
    }
}
export async function runExec(params: ExecParams & {
    stream: true;
}, signal?: AbortSignal): Promise<AsyncIterable<ExecEvent>>;
export async function runExec(params: ExecParams & {
    stream?: false;
}, signal?: AbortSignal): Promise<ExecResult>;
export async function runExec(params: ExecParams, signal?: AbortSignal): Promise<ExecResult | AsyncIterable<ExecEvent>>;
export async function runExec(params: ExecParams, signal?: AbortSignal): Promise<ExecResult | AsyncIterable<ExecEvent>> {
    const { runtime, cwd, argv, stdin, stream } = ExecParams.parse(params);
    const configResponse = await fetch("/plugin/private/ontology/command/config", { cache: "no-store", signal });
    if (!configResponse.ok)
        throw new Error(`Execution engine configuration is unavailable (HTTP ${configResponse.status}).`);
    const config = await configResponse.json() as {
        endpoint: string;
    };
    if (!config.endpoint)
        throw new Error("Execution engine is not configured.");
    const endpoint = new URL(config.endpoint);
    if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.pathname !== "/exec")
        throw new Error("Expected an HTTP /exec endpoint.");
    const response = await fetch(endpoint.href, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: stream ? "text/event-stream" : "application/json" },
        body: JSON.stringify({ runtime, cwd, argv, stdin, stream }), signal,
    });
    if (!response.ok) {
        const result = await response.json() as {
            error?: string;
        };
        throw new Error(result.error || `Command endpoint returned HTTP ${response.status}.`);
    }
    return stream ? commandEvents(response) : await response.json() as ExecResult;
}
export interface FleetTarget {
    runtime?: string;
    machine: string;
}
export interface FleetPanel {
    title: string;
    value: string;
    detail?: string;
    labels?: readonly string[];
    values?: readonly (number | null)[];
}
export interface FleetSnapshot {
    machine: string;
    status: string;
    detail?: string;
    panels: readonly FleetPanel[];
}
type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue {
    return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
}
function number(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}
export function fleetHistory(input: unknown, name: string, now = Date.now()): FleetSnapshot {
    if (!Array.isArray(input))
        throw new Error("Invalid fleet-stats history.");
    const snapshots = input.map((value: unknown) => {
        const sample = record(value);
        if (typeof sample.timestamp !== "string" || !sample.machines || typeof sample.machines !== "object") {
            throw new Error("Invalid fleet-stats sample.");
        }
        return { timestamp: sample.timestamp, machines: record(sample.machines) };
    });
    const latest = snapshots[snapshots.length - 1];
    const machine = record(latest?.machines[name]);
    const panels: FleetSnapshot["panels"][number][] = [];
    const metric = (title: string, value: (machine: RecordValue) => unknown, detail = "") => {
        const current = number(value(machine));
        panels.push({ title, value: current === null ? "Unavailable" : `${current.toFixed(1)}%`, detail,
            labels: snapshots.map(sample => sample.timestamp.slice(11, 16)),
            values: snapshots.map(sample => {
                const entry = record(sample.machines[name]);
                return entry.status === "online" ? number(value(entry)) : null;
            }),
        });
    };
    if (Object.keys(machine).length) {
        metric("CPU", value => value.cpu);
        const memory = record(machine.memory);
        metric("RAM", value => record(value.memory).pct, `${memory.used_gb ?? "—"} / ${memory.total_gb ?? "—"} GiB`);
        const disk = record(record(machine.disk)["/"]);
        if (Object.keys(disk).length)
            metric("/", value => record(record(value.disk)["/"]).pct, `${disk.used_gb ?? "—"} / ${disk.total_gb ?? "—"} GiB`);
        for (const [key, raw] of Object.entries(record(machine.gpu))) {
            const gpu = record(raw);
            metric(`GPU ${key}`, value => record(record(value.gpu)[key]).util_pct, `${gpu.name ?? ""} · ${gpu.mem_used_gb ?? "—"} / ${gpu.mem_total_gb ?? "—"} GiB`);
        }
    }
    const timestamp = latest?.timestamp;
    const stale = timestamp && now - Date.parse(/[Zz]|[+-]\d\d:\d\d$/.test(timestamp) ? timestamp : `${timestamp}Z`) > 600000;
    const errors = Array.isArray(machine.errors) ? machine.errors : Object.keys(record(machine.errors));
    let detail = `Sample ${timestamp ?? "none"}`;
    if (errors.length)
        detail += ` · Unavailable: ${errors.join(", ")}`;
    if (machine.status === "asleep")
        detail += ` · Last seen ${machine.last_seen ?? "never"}`;
    const status = latest?.machines[name] ? String(machine.status ?? "unknown") : "Waiting for the collector";
    return { machine: name, status: `${stale ? "stale · " : ""}${status}`, detail, panels };
}
export async function readFleet(target: FleetTarget, signal: AbortSignal): Promise<FleetSnapshot> {
    if (typeof target.machine !== "string" || !target.machine.trim()) {
        throw new Error('FleetStats requires a nonempty "machine".');
    }
    signal.throwIfAborted();
    if (target.runtime !== undefined && typeof target.runtime !== "string")
        throw new Error('Expected a configured "runtime" name.');
    const result = await runExec({ runtime: target.runtime, argv: ["fleet-stats", "status", target.machine, "-n", "24"] }, signal);
    signal.throwIfAborted();
    if (result.exit_code !== 0)
        throw new Error(result.stderr.trim() || `Fleet exited with code ${result.exit_code}.`);
    return fleetHistory(JSON.parse(result.stdout), target.machine);
}
export function usePrefabRead<T>(nodeId: string, read: (id: string, signal: AbortSignal) => Promise<T>) {
    const [data, setData] = useState<T>();
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [revision, setRevision] = useState(0);
    const refresh = useCallback(() => setRevision(value => value + 1), []);
    useEffect(() => {
        const controller = new AbortController();
        setData(undefined);
        setError("");
        setLoading(true);
        void Promise.resolve().then(() => read(nodeId, controller.signal)).then(value => {
            if (!controller.signal.aborted)
                setData(value);
        }, reason => {
            if (!controller.signal.aborted)
                setError(reason instanceof Error ? reason.message : String(reason));
        }).finally(() => { if (!controller.signal.aborted)
            setLoading(false); });
        return () => controller.abort();
    }, [nodeId, read, revision]);
    return { data, error, loading, refresh };
}
function IconButton({ label, className = "", ...props }: import("react").ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
}) { return <button type="button" {...props} className={`okf-card-icon ${className}`} title={label} aria-label={label}/>; }
function RefreshCw() { return <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>; }
function History() { return <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>; }
function FleetSummary({ panels }: {
    panels: readonly FleetPanel[];
}) {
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
function FleetMetric({ panel, history }: {
    panel: FleetPanel;
    history: boolean;
}) {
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
                <polyline points={points.filter(point => point !== undefined).map(point => `${point.x},${point.y}`).join(" ")} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke"/>
                {points.map((point, index) => point && <circle key={index} cx={point.x} cy={point.y} r="1.5" fill="currentColor"><title>{point.label}</title></circle>)}
            </svg> : <p>History unavailable.</p>}
        </>}
    </section>;
}
export function FleetStatsCard({ mode, runtime, machine, compact, icon }: FleetTarget & {
    mode: PrefabRenderMode;
    compact?: boolean;
    icon?: string;
}) {
    const DocumentIcon = useContext(DocumentIconRenderer);
    const read = useCallback((_: string, signal: AbortSignal) => readFleet({ runtime, machine }, signal), [runtime, machine]);
    const { data, error, loading, refresh } = usePrefabRead(machine, read);
    const [history, setHistory] = useState(true);
    return <section className={`okf-fleet-stats${mode === "card" ? " okf-fleet-compact" : ""}${compact ? " okf-fleet-icon-view" : ""}`} aria-label="Fleet statistics" aria-busy={loading}>
        {compact && <div className="okf-fleet-device">
            <DocumentIcon icon={icon} size={12} className="okf-fleet-device-icon"/>
            <span className="okf-fleet-machine">{machine}</span>
        </div>}
        {mode === "tab" && <div className="okf-prefab-toolbar">
            <IconButton label="Refresh fleet" disabled={loading} onClick={refresh}><RefreshCw aria-hidden="true"/></IconButton>
            <IconButton label="Show history" aria-pressed={history} onClick={() => setHistory(!history)}><History aria-hidden="true"/></IconButton>
        </div>}
        {loading && <p role="status">Loading fleet statistics...</p>}
        {error && <p role="alert">{error}</p>}
        {data && (mode === "card" ? <FleetSummary panels={data.panels}/> : <>
            <p className="okf-prefab-summary"><strong>{data.machine}</strong><span role="status">{data.status}</span></p>
            {mode === "tab" && data.detail && <p>{data.detail}</p>}
            <div className="okf-fleet-panels">{data.panels.map(panel => <FleetMetric key={panel.title} panel={panel} history={mode === "tab" && history}/>)}</div>
            {!data.panels.length && <p>No metrics available.</p>}
        </>)}
    </section>;
}
export const compact = true;
export default defineComponent({ name: "FleetStats", description: "Machine metrics", props: z.object({
        machine: z.string(), runtime: z.string().optional(),
    }), component: ({ props }) => {
        const environment = useContext(OpenUIEnvironment)!;
        return <><style>{css}</style><FleetStatsCard {...props} mode={environment.mode} compact={environment.compact} icon={environment.icon}/></>;
    } });
export const css = String.raw `
.okf-root {
  --okf-row-height: 22px;
  --openui-font-body: system-ui, sans-serif;
  --openui-font-code: ui-monospace, SFMono-Regular, Consolas, monospace;
  --openui-text-label-default: 400 13px/var(--okf-row-height) var(--openui-font-body);
  --openui-text-label-default-heavy: 600 13px/var(--okf-row-height) var(--openui-font-body);
  --openui-space-xs: 4px;
  --openui-space-s: 4px;
  --openui-space-m: 8px;
  --openui-radius-s: 2px;
  --openui-radius-m: 4px;
  --openui-shadow-m: 0 2px 6px rgb(0 0 0 / 15%);
}
.okf-root .okf-openui-inline {
  .okf-runtime-prefab { flex: none; height: min(480px, 60vh); overflow: auto; }
  .file-explorer { min-height: 0; }
}
.okf-root .okf-runtime-prefab {
  display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden;
  font: var(--openui-text-label-default);
.okf-button { border: 1px solid var(--openui-border-default); border-radius: var(--openui-radius-s);
  min-height: var(--okf-row-height); padding: 0 var(--openui-space-s); color: inherit; background: var(--openui-foreground); font: inherit; cursor: pointer; }
.okf-button-tertiary { border-color: transparent; background: transparent; }
.okf-button:not(:disabled):hover { background: var(--openui-sunk); }
.okf-button:disabled { opacity: .55; cursor: default; }
.okf-icon-button { display: inline-grid; place-items: center; flex-shrink: 0; width: var(--okf-row-height); padding: 0; }
.okf-icon-button-icon { display: block; width: 14px; height: 14px; }
.okf-icon-button-icon > svg { display: block; width: 100%; height: 100%; }
.okf-icon-button-circle { border-radius: 50%; }
.okf-icon-button-large { width: 40px; height: 40px; }
.okf-skeleton-stack { display: flex; flex-direction: column; gap: var(--openui-space-xs); }
.okf-skeleton-bar { width: 100%; border-radius: var(--openui-radius-s); background: var(--openui-sunk); }
.file-badge { font-family: var(--openui-font-code); font-size: 12px; line-height: var(--okf-row-height); }
.workspace-row { display: flex; align-items: center; gap: var(--openui-space-xs); height: var(--okf-row-height); min-width: 0; padding: 0 var(--openui-space-xs); color: inherit; font: inherit; text-align: left; }
button.workspace-row { width: 100%; border: 0; background: transparent; cursor: pointer; }
.workspace-row > span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.workspace-row svg, .file-badge { flex-shrink: 0; }
button.workspace-row:hover { background: var(--openui-highlight); }
.expand-list { min-width: 0; }
.expand-list-trigger:disabled { cursor: default; color: var(--openui-text-neutral-secondary); }
.expand-list-trigger:disabled:hover { background: transparent; }
.scm-files { list-style: none; margin: 0; padding: 0; }
.workspace-row > .workspace-file-icon { flex: 0 0 14px; width: 14px; height: 14px; }

.file-session { display: flex; flex-direction: column; min-height: 0; flex: 1; gap: var(--openui-space-s); }
.code-editor { flex: 1; min-height: 0; overflow: hidden; }
.code-editor .cm-editor { color: var(--openui-text-neutral-primary); background: var(--openui-foreground); }
.code-editor .cm-scroller { font: 13px/var(--okf-row-height) var(--openui-font-code); overflow-x: hidden; }
.code-editor .cm-gutters { color: var(--openui-text-neutral-secondary); background: var(--openui-background); border-color: var(--openui-border-default); }
.code-editor .cm-activeLine, .code-editor .cm-activeLineGutter { background: var(--openui-highlight); }
.file-session footer { display: flex; justify-content: flex-end; }

[data-status="M"] { color: var(--openui-text-alert-primary); }
[data-status="D"] { color: var(--openui-text-danger-primary); }
[data-status="A"], [data-status="?"], [data-status="C"] { color: var(--openui-text-success-primary); }
.file-counts { flex-shrink: 0; font: 12px/var(--okf-row-height) var(--openui-font-code); }

}

.okf-root {
    .okf-openui-inline .okf-fleet-stats { flex: none; height: min(360px, 50vh); overflow: auto; }
    .okf-prefab-summary { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin: 4px 0 8px; }
    .okf-prefab-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; }
    .okf-prefab-toolbar input:not([type="checkbox"]) { flex: 1; min-width: 140px; }
    .okf-fleet-panels { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
    .okf-fleet-compact { height: 100%; }
    .okf-fleet-icon-view { box-sizing: border-box; display: flex; flex-direction: column; gap: 2px; flex: 1; container-type: size; width: 100%; min-height: 0; padding: 3px 4px 2px; }
    .okf-fleet-device { display: flex; align-items: center; gap: 6px; flex: none; min-width: 0; font-size: 9px; line-height: 12px; }
    .okf-fleet-device-icon { flex: none; display: block; }
    .okf-fleet-machine { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .okf-fleet-icon-view .okf-fleet-summary { flex: 1; height: auto; min-height: 0; }
    .okf-fleet-icon-view p { margin: 0; font-size: 10px; line-height: 12px; }
    @container (width < 120px) {
        .okf-fleet-icon-view .okf-fleet-summary { grid-template-columns: minmax(0, 1fr); gap: 0; font-size: 9px; line-height: 10px; }
    }
    .okf-fleet-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; align-content: center; height: 100%; font-size: 11px; font-weight: 400; line-height: 16px; font-variant-numeric: tabular-nums; }
    .okf-fleet-reading { display: grid; grid-template-columns: 1ch minmax(0, 1fr); column-gap: 4px; align-items: baseline; min-width: 0; white-space: nowrap; }
    .okf-fleet-reading > :last-child { text-align: right; }
    .okf-fleet-metric { border: 1px solid var(--canvas-border); border-radius: 4px; padding: 8px; min-width: 0; }
    .okf-fleet-metric p { font-size: 12px; }
    .okf-fleet-metric svg { display: block; width: 100%; height: 64px; color: var(--canvas-primary); }
}

`;
