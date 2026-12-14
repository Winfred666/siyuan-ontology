import { z } from "zod/v4";

type MarkReactive = (schema: z.ZodType) => void;

function selection(mark: MarkReactive) {
    const selectedFile = z.string().nullable().optional();
    const lines = z.array(z.number().int().positive()).min(1).max(2).nullable().optional();
    mark(selectedFile);
    mark(lines);
    return { selectedFile, lines };
}

export const fileExplorer = (mark: MarkReactive) => ({
    name: "FileExplorer",
    description: "Runtime file explorer",
    props: z.object({
        cwd: z.string(), path: z.string().default("."), runtime: z.string().default(""), ...selection(mark),
    }),
});

export const git = (mark: MarkReactive) => ({
    name: "Git",
    description: "Source control workspace",
    props: z.object({
        cwd: z.string().startsWith("/"), runtime: z.string().default(""), ...selection(mark),
    }),
});
