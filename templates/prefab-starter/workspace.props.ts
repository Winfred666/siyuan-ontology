import { z } from "zod/v4";

type MarkReactive = (schema: z.ZodType) => void;

export function git(mark: MarkReactive) {
    const selectedFile = z.string().nullable().optional();
    const lines = z.array(z.number().int().positive()).min(1).max(2).nullable().optional();
    mark(selectedFile);
    mark(lines);
    return {
        name: "Git",
        description: "Source control workspace",
        props: z.object({
            cwd: z.string().startsWith("/"), runtime: z.string().min(1), selectedFile, lines,
        }),
    };
}
