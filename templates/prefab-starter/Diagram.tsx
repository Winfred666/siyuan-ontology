import { D2 } from "@d2lang/d2";
import { defineDiagram } from "./diagram-view";

export const Diagram = defineDiagram(async code => {
    const d2 = new D2();
    try {
        const { diagram, renderOptions } = await d2.compile(code);
        const linked = diagram.shapes.filter(shape => shape.link).sort((a, b) => b.id.length - a.id.length);
        for (const shape of diagram.shapes) {
            shape.link ||= linked.find(parent => shape.id.startsWith(parent.id + "."))?.link ?? "";
        }
        return await d2.render(diagram, renderOptions);
    } finally { void d2.dispose(); }
});
