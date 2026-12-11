/* openui://Text?text=Hello+world */
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";

export default defineComponent({ name: "Text", description: "Plain text", props: z.object({ text: z.string() }),
    component: ({ props }) => <div className="ontology-openui-text">{props.text}</div> });
