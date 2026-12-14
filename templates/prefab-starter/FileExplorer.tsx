import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { fileExplorer } from "./workspace.props";
import FileExplorerView from "./file-explorer";
import "./runtime-prefabs.css";

export const FileExplorer = defineComponent({
    ...fileExplorer(reactive),
    component: ({ props }) => {
        const selected = useStateField("selectedFile", props.selectedFile);
        const lines = useStateField("lines", props.lines);
        return <div className="ontology-runtime-prefab">
            <FileExplorerView {...props} selectedFile={selected.value} lines={lines.value}
                onSelectedFileChange={selected.setValue} onLinesChange={lines.setValue} />
        </div>;
    },
});
