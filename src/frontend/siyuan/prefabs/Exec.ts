import { defineAction, type LibraryActionEvent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { createCommandExecutor } from "../command-execution";
import { showMessage } from "siyuan";

const Exec = defineAction({ name: "Exec", description: "Execute a command through the configured backend", params: z.object({
    argv: z.array(z.string()).min(1), runtime: z.string().optional(), cwd: z.string().optional(),
    stdin: z.string().optional(), stream: z.boolean().optional(),
}) });

export default Exec;

const notifyError = (message: string) => showMessage(message, 5000, "error");

export const exec = createCommandExecutor(notifyError);

export async function onAction(event: LibraryActionEvent<{ actions: { Exec: typeof Exec } }>) {
    if (event.type !== "Exec") return;
    const result = await exec(event.params);
    let output = "";
    if ("stdout" in result) output = `${result.stdout}${result.stderr}Exit: ${result.exit_code}`;
    else for await (const part of result) {
        output += part.type === "exit" ? `Exit: ${part.exit_code}` : part.type === "error" ? part.error : part.text;
    }
    showMessage(output, 5000);
}
