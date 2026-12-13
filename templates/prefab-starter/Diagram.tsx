import { D2 } from "@d2lang/d2";
import { defineComponent } from "@openuidev/react-lang";
import { useEffect, useState, type ReactNode } from "react";
import { diagram } from "./Diagram.props";
import "./Diagram.css";

export const Diagram = defineComponent({
    ...diagram,
    component: function DiagramView({ props: { code } }) {
        const [view, setView] = useState<ReactNode>(null);
        useEffect(() => {
            const d2 = new D2();
            let active = true;
            setView(null);
            d2.renderSVG(code).then(svg => {
                if (active) setView(<img className="prefab-diagram" alt={code}
                    src={`data:image/svg+xml,${encodeURIComponent(svg)}`} />);
            }, error => {
                if (active) setView(<span role="alert">{error.message}</span>);
            }).finally(() => d2.dispose());
            return () => { active = false; };
        }, [code]);
        return view;
    },
});
