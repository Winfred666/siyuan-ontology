import type { HostCapabilities } from "../../contracts/host-capabilities";
import { readPrefabTarget } from "./prefab-target";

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
    if (!Array.isArray(input)) throw new Error("Invalid fleet-stats history.");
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
        if (Object.keys(disk).length) metric("/", value => record(record(value.disk)["/"]).pct,
            `${disk.used_gb ?? "—"} / ${disk.total_gb ?? "—"} GiB`);
        for (const [key, raw] of Object.entries(record(machine.gpu))) {
            const gpu = record(raw);
            metric(`GPU ${key}`, value => record(record(value.gpu)[key]).util_pct,
                `${gpu.name ?? ""} · ${gpu.mem_used_gb ?? "—"} / ${gpu.mem_total_gb ?? "—"} GiB`);
        }
    }
    const timestamp = latest?.timestamp;
    const stale = timestamp && now - Date.parse(/[Zz]|[+-]\d\d:\d\d$/.test(timestamp) ? timestamp : `${timestamp}Z`) > 600_000;
    const errors = Array.isArray(machine.errors) ? machine.errors : Object.keys(record(machine.errors));
    let detail = `Sample ${timestamp ?? "none"}`;
    if (errors.length) detail += ` · Unavailable: ${errors.join(", ")}`;
    if (machine.status === "asleep") detail += ` · Last seen ${machine.last_seen ?? "never"}`;
    const status = latest?.machines[name] ? String(machine.status ?? "unknown") : "Waiting for the collector";
    return { machine: name, status: `${stale ? "stale · " : ""}${status}`, detail, panels };
}

export async function readFleet(host: HostCapabilities, id: string, signal: AbortSignal): Promise<FleetSnapshot> {
    const target = await readPrefabTarget(host, id);
    if (typeof target.machine !== "string" || !target.machine.trim()) {
        throw new Error('Configure "machine" in the document’s first JSON code block.');
    }
    signal.throwIfAborted();
    if (target.runtime !== undefined && typeof target.runtime !== "string") throw new Error('Expected a configured "runtime" name.');
    const result = await host.exec({ runtime: target.runtime, argv: ["fleet-stats", "status", target.machine, "-n", "24"] });
    if (!("stdout" in result)) throw new Error("Expected a buffered fleet result.");
    signal.throwIfAborted();
    if (result.exit_code !== 0) throw new Error(result.stderr.trim() || `Fleet exited with code ${result.exit_code}.`);
    return fleetHistory(JSON.parse(result.stdout), target.machine);
}
