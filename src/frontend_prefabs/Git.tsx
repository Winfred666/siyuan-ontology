/* openui://Git?cwd=%2Ftmp&runtime=mac */
import "./runtime-prefabs.css";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod/v4";
import GitView from "./scm-workspace";
export default defineComponent({ name: "Git", description: "Source control workspace", props: z.object({
    cwd: z.string().startsWith("/"), runtime: z.string().default(""),
    selectedFile: reactive(z.string().nullable().optional()),
    lines: reactive(z.array(z.number().int().positive()).min(1).max(2).nullable().optional()),
}), component: ({ props }) => {
    const selected = useStateField("selectedFile", props.selectedFile);
    const lines = useStateField("lines", props.lines);
    return <div className="ontology-runtime-prefab">
        <GitView checkouts={[props]} selectedFile={selected.value} lines={lines.value}
            onSelectedFileChange={selected.setValue} onLinesChange={lines.setValue} />
    </div>;
} });
