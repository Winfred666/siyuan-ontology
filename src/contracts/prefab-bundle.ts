import { z } from "zod/v4";

export const PrefabBundle = z.strictObject({
    frontCjs: z.string(),
    frontCss: z.string().optional(),
    schemasCjs: z.string(),
    sourceUri: z.string().optional(),
});
export type PrefabBundle = z.infer<typeof PrefabBundle>;

export const PrefabBundlePath = z.literal("/prefabs/bundle");
export const PrefabBundleMethod = z.enum(["PUT", "GET", "DELETE"]);
export const PrefabBackExternal = z.enum(["@openuidev/lang-core", "zod", "zod/v4"]);
export const PrefabFrontExternal = z.enum([
    "react", "react/jsx-runtime", "react-dom", "@openuidev/react-lang", "zod", "zod/v4", "./runtime-host",
]);
