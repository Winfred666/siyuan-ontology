import { D2 } from "@d2lang/d2";
import { defineDiagram } from "./diagram-view";

export const Diagram = defineDiagram(async code => {
    const d2 = new D2();
    try { return await d2.renderSVG(code); }
    finally { void d2.dispose(); }
});
