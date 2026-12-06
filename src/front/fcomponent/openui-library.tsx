import { createLibrary, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { lazy, Suspense, useContext } from "react";
import { z } from "zod/v4";
import { CommandButton, type CommandOutput } from "./command-button";
import { useRuntimeHost } from "./runtime-host";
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
    return <FleetStatsCard {...props} host={host} mode={environment.mode} />;
} });
const Stack = defineComponent({ name: "Stack", description: "Vertical prefab layout", props: z.object({
    children: z.array(z.union([Text.ref, Input.ref, WebView.ref, CommandRun.ref, FileExplorer.ref, Git.ref, FleetStats.ref])),
}), component: ({ props, renderNode }) => <div className="okf-openui-stack">{renderNode(props.children)}</div> });

export const openuiLibrary = createLibrary({ root: "Stack", components: [Stack, Text, Input, WebView, CommandRun, FileExplorer, Git, FleetStats] });
