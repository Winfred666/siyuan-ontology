import { defineComponent, markReactive } from "@openuidev/lang-core";
import { fileExplorer } from "./workspace.props";

export const FileExplorer = defineComponent({ ...fileExplorer(markReactive), component: null });
