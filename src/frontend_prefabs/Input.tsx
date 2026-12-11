/* openui://Input?name=draft&label=Draft&value=Hello+world */
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { reactive, useStateField } from "@openuidev/react-lang";
export default defineComponent({ name: "Input", description: "Text field", props: z.object({
    name: z.string(), label: z.string(), value: reactive(z.string().optional()),
}), component: ({ props }) => {
    const field = useStateField(props.name, props.value);
    return <label className="ontology-openui-field">{props.label}<input name={props.name} value={field.value ?? ""}
        onChange={event => field.setValue(event.currentTarget.value)} /></label>;
} });
