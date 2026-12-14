import { z } from "zod/v4";

export const mediaType = z.enum(["image", "video", "audio"]);

export const remoteMedia = {
    name: "RemoteMedia",
    description: "View HTTP media or a live runtime JSON list with scores.",
    props: z.object({
        src: z.string().min(1),
        runtime: z.string().optional(),
        type: mediaType.optional(),
    }),
};
