import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { git } from "./workspace.props";
import GitView from "./scm-workspace";
import "./runtime-prefabs.css";

export const Git = defineComponent({
    ...git(reactive),
    component: ({ props }) => {
        const selected = useStateField("selectedFile", props.selectedFile);
        const lines = useStateField("lines", props.lines);
        return <div className="ontology-runtime-prefab">
            <GitView checkouts={[props]} selectedFile={selected.value} lines={lines.value}
                onSelectedFileChange={selected.setValue} onLinesChange={lines.setValue} />
        </div>;
    },
});
