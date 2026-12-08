import "./runtime-prefabs.scss";
import "./builtin-prefabs.scss";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { useContext } from "react";
import { useRuntimeHost } from "../frontend_core/fcomponent/runtime-host";
import { OpenUIEnvironment } from "../frontend_core/fcomponent/openui-environment";
import { FleetStatsCard } from "./fleet-stats";
export const compact = true;
export default defineComponent({ name: "FleetStats", description: "Machine metrics", props: z.object({
    machine: z.string(), runtime: z.string().optional(),
}), component: ({ props }) => {
    const host = useRuntimeHost();
    const environment = useContext(OpenUIEnvironment)!;
    return <FleetStatsCard {...props} host={host} mode={environment.mode} compact={environment.compact} icon={environment.icon} />;
} });
