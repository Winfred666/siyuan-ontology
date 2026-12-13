import { z } from "zod/v4";

export const diagram = {
    name: "Diagram",
    description: "Render a diagram from D2 source.",
    props: z.object({ code: z.string() }),
};
