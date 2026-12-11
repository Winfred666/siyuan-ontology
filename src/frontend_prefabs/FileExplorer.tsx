/* openui://FileExplorer?runtime=mac&cwd=%2Ftmp&path=.&selectedFile=example.txt&lines=%5B1%2C2%5D */
import { Suspense } from "react";
import "./runtime-prefabs.css";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { reactive, useStateField } from "@openuidev/react-lang";
import FileExplorerView from "./file-explorer";
const selection = {
    selectedFile: reactive(z.string().nullable().optional()),
    lines: reactive(z.array(z.number().int().positive()).min(1).max(2).nullable().optional()),
};
export default defineComponent({ name: "FileExplorer", description: "Runtime file explorer", props: z.object({
    runtime: z.string(), cwd: z.string(), path: z.string().optional(), ...selection,
}), component: ({ props }) => {
    const selected = useStateField("selectedFile", props.selectedFile);
    const lines = useStateField("lines", props.lines);
    return <div className="okf-runtime-prefab">
        <Suspense fallback={<div role="status" aria-busy="true">Loading files...</div>}><FileExplorerView {...props} selectedFile={selected.value} lines={lines.value}
            onSelectedFileChange={selected.setValue} onLinesChange={lines.setValue} /></Suspense>
    </div>;
} });
