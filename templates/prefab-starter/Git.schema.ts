import { defineComponent, markReactive } from "@openuidev/lang-core";
import { git } from "./workspace.props";

export const Git = defineComponent({ ...git(markReactive), component: null });
