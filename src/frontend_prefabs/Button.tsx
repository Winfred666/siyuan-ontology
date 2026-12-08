import { action, defineComponent, useTriggerAction } from "@openuidev/react-lang";
import { useContext } from "react";
import { z } from "zod/v4";
import { OpenUIEnvironment } from "../frontend_core/fcomponent/openui-environment";

export default defineComponent({ name: "Button", description: "Trigger a registered action on click", props: z.object({
    label: z.string(), onClick: action(),
}), component: ({ props }) => {
    const trigger = useTriggerAction();
    const environment = useContext(OpenUIEnvironment)!;
    return <button type="button" disabled={!environment.interactive} onClick={() => trigger("", undefined, props.onClick)}>{props.label}</button>;
} });
