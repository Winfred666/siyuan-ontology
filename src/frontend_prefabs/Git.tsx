/* openui://Git?checkouts=%5B%7B%22runtime%22%3A%22mac%22%2C%22cwd%22%3A%22%2Ftmp%22%7D%5D (model illustration only; arrays are not decoded by URI tabs) */
import { Suspense } from "react";
import "./runtime-prefabs.css";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { reactive, useStateField } from "@openuidev/react-lang";
import GitView from "./scm-workspace";
const selection = {
    selectedFile: reactive(z.string().nullable().optional()),
    lines: reactive(z.array(z.number().int().positive()).min(1).max(2).nullable().optional()),
};
export default defineComponent({ name: "Git", description: "Source control workspace", props: z.object({
    checkouts: z.array(z.object({ runtime: z.string(), cwd: z.string().startsWith("/") })), ...selection,
}), component: ({ props }) => {
    const selected = useStateField("selectedFile", props.selectedFile);
    const lines = useStateField("lines", props.lines);
    return <div className="okf-runtime-prefab">
        <Suspense fallback={<div role="status" aria-busy="true">Loading source control...</div>}><GitView {...props} selectedFile={selected.value} lines={lines.value}
            onSelectedFileChange={selected.setValue} onLinesChange={lines.setValue} /></Suspense>
    </div>;
} });
