import { defineComponent } from "@openuidev/lang-core";
import { diagram } from "./Diagram.props";

export const Diagram = defineComponent({
    ...diagram,
    component: null,
    props: diagram.props.superRefine(async ({ code }, ctx) => {
        try {
            const response = await fetch("http://127.0.0.1:17832/validate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ source: code }),
                redirect: "error",
                signal: globalThis.AbortSignal?.timeout(2000),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const result = await response.json();
            if (result.ok === true) return;
            if (result.ok !== false || !result.error) throw new Error("Invalid response");
            ctx.addIssue({ code: "custom", path: ["code"], message: result.error });
        } catch (error) {
            ctx.addIssue({ code: "custom", path: ["code"], message: `D2 validator unavailable: ${error}` });
        }
    }),
});
