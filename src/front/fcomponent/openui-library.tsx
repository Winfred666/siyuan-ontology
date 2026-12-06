import { createLibrary, defineComponent, reactive, Renderer, useStateField, type ParseResult } from "@openuidev/react-lang";
import { lazy, Suspense, useContext, useState, type ReactNode } from "react";
import { z } from "zod/v4";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import type { VaultNode } from "../../contracts/vault-graph";
import { CommandButton, type CommandOutput } from "./command-button";
import { DocumentIconRenderer } from "./document-icon";
import { RuntimeHostProvider, useRuntimeHost } from "./runtime-host";
import { OpenUIEnvironment } from "./openui-environment";
import { FleetStatsCard } from "./fleet-stats";
import { FileExplorerSkeleton } from "./prefab-skeleton";
import { ScmSkeleton } from "./scm-workspace/skeleton";

const FileExplorerView = lazy(() => import("./file-explorer"));
const GitView = lazy(() => import("./scm-workspace/scm-workspace"));
const selection = {
    selectedFile: reactive(z.string().nullable().optional()),
    lines: reactive(z.array(z.number().int().positive()).min(1).max(2).nullable().optional()),
};
const Text = defineComponent({ name: "Text", description: "Plain text", props: z.object({ text: z.string() }),
    component: ({ props }) => <div className="okf-openui-text">{props.text}</div> });
const Input = defineComponent({ name: "Input", description: "Text field", props: z.object({
    name: z.string(), label: z.string(), value: reactive(z.string().optional()),
}), component: ({ props }) => {
    const field = useStateField(props.name, props.value);
    return <label className="okf-openui-field">{props.label}<input name={props.name} value={field.value ?? ""}
        onChange={event => field.setValue(event.currentTarget.value)} /></label>;
} });
const WebView = defineComponent({ name: "WebView", description: "Embedded HTTP page", props: z.object({ url: z.string() }),
    component: ({ props }) => {
        const environment = useContext(OpenUIEnvironment)!;
        return <div className="okf-openui-webview"><environment.WebPortal url={props.url} interactive={environment.interactive} /></div>;
    } });
const CommandRun = defineComponent({ name: "CommandRun", description: "Execute only on button click", props: z.object({
    name: z.string(), label: z.string(), argv: z.array(z.string()).min(1), runtime: z.string().optional(),
    cwd: z.string().optional(), stdin: z.string().optional(), stream: z.boolean().optional(),
}), component: ({ props: { name, label, ...action } }) => {
    const host = useRuntimeHost();
    const environment = useContext(OpenUIEnvironment)!;
    const result = useStateField<CommandOutput>(name, { stdout: "", stderr: "", exit_code: null, status: "idle", progress: 0, error: "" });
    return <CommandButton host={host} action={action} interactive={environment.interactive} result={result.value} onResult={result.setValue}>{label}</CommandButton>;
} });
const FileExplorer = defineComponent({ name: "FileExplorer", description: "Runtime file explorer", props: z.object({
    runtime: z.string(), cwd: z.string(), path: z.string().optional(), ...selection,
}), component: ({ props }) => {
    const selected = useStateField("selectedFile", props.selectedFile);
    const lines = useStateField("lines", props.lines);
    return <div className="okf-runtime-prefab"><Suspense fallback={<FileExplorerSkeleton />}>
        <FileExplorerView {...props} selectedFile={selected.value} lines={lines.value}
            onSelectedFileChange={selected.setValue} onLinesChange={lines.setValue} />
    </Suspense></div>;
} });
const Git = defineComponent({ name: "Git", description: "Source control workspace", props: z.object({
    checkouts: z.array(z.object({ runtime: z.string(), cwd: z.string().startsWith("/") })), ...selection,
}), component: ({ props }) => {
    const selected = useStateField("selectedFile", props.selectedFile);
    const lines = useStateField("lines", props.lines);
    return <div className="okf-runtime-prefab"><Suspense fallback={<ScmSkeleton />}>
        <GitView {...props} selectedFile={selected.value} lines={lines.value}
            onSelectedFileChange={selected.setValue} onLinesChange={lines.setValue} />
    </Suspense></div>;
} });
const FleetStats = defineComponent({ name: "FleetStats", description: "Machine metrics", props: z.object({
    machine: z.string(), runtime: z.string().optional(),
}), component: ({ props }) => {
    const host = useRuntimeHost();
    const environment = useContext(OpenUIEnvironment)!;
    return <FleetStatsCard {...props} host={host} mode={environment.mode} compact={environment.compact} icon={environment.icon} />;
} });
const Stack = defineComponent({ name: "Stack", description: "Vertical prefab layout", props: z.object({
    children: z.array(z.union([Text.ref, Input.ref, WebView.ref, CommandRun.ref, FileExplorer.ref, Git.ref, FleetStats.ref])),
}), component: ({ props, renderNode }) => <div className="okf-openui-stack">{renderNode(props.children)}</div> });

export const openuiLibrary = createLibrary({ root: "Stack", components: [Stack, Text, Input, WebView, CommandRun, FileExplorer, Git, FleetStats] });

const compactLibrary = createLibrary({ root: "Stack", components: [Stack, FleetStats] });
const EmptyPortal = () => null;
const ignoreErrors = () => {};

function hasCompactView(result: ParseResult | null): boolean {
    const root = result?.root;
    if (!root) return false;
    return root.typeName !== "Stack" || (Array.isArray(root.props.children) && root.props.children.length > 0);
}

function CompactOpenUI({ source, icon, host }: { source: string; icon?: string; host: HostCapabilities }) {
    const DocumentIcon = useContext(DocumentIconRenderer);
    const [hasView, setHasView] = useState<boolean>();
    return <>
        {hasView !== false && <RuntimeHostProvider host={host}>
            <OpenUIEnvironment value={{ WebPortal: EmptyPortal, mode: "card", interactive: false, compact: true, icon }}>
                <Renderer library={compactLibrary} response={source} onParseResult={result => setHasView(hasCompactView(result))} onError={ignoreErrors}>
                    <Renderer.Content className="okf-compact-content" hidden={!hasView} />
                </Renderer>
            </OpenUIEnvironment>
        </RuntimeHostProvider>}
        {hasView !== true && <DocumentIcon icon={icon} className="okf-document-icon" size={40} />}
    </>;
}

export function openuiIconView(node: VaultNode, host: HostCapabilities): ReactNode {
    if (node.prefab?.type !== "openui") return undefined;
    return <CompactOpenUI key={node.prefab.source} source={node.prefab.source} icon={node.icon} host={host} />;
}
