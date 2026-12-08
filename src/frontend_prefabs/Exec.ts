import { defineAction, type LibraryActionEvent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import type { HostCapabilities } from "../contracts/host-capabilities";

const Exec = defineAction({ name: "Exec", description: "Execute a command through the configured backend", params: z.object({
    argv: z.array(z.string()).min(1), runtime: z.string().optional(), cwd: z.string().optional(),
    stdin: z.string().optional(), stream: z.boolean().optional(),
}) });

export default Exec;

export async function onAction(event: LibraryActionEvent<{ actions: { Exec: typeof Exec } }>, host: HostCapabilities) {
    if (event.type !== "Exec") return;
    const result = await host.exec(event.params);
    let output = "";
    if ("stdout" in result) output = `${result.stdout}${result.stderr}Exit: ${result.exit_code}`;
    else for await (const part of result) {
        output += part.type === "exit" ? `Exit: ${part.exit_code}` : part.type === "error" ? part.error : part.text;
    }
    return output;
}
