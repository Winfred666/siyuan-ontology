import { readFileSync } from "node:fs";

const { PREFAB_BASE_URL, PREFAB_SOURCE_URI } = process.env;
if (!PREFAB_BASE_URL || !PREFAB_SOURCE_URI) throw new Error("Set PREFAB_BASE_URL and PREFAB_SOURCE_URI.");

const response = await fetch(`${PREFAB_BASE_URL.replace(/\/$/, "")}/prefabs/bundle`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    redirect: "error",
    body: JSON.stringify({
        frontCjs: readFileSync("dist/front.cjs", "utf8"),
        frontCss: readFileSync("dist/front.css", "utf8"),
        schemasCjs: readFileSync("dist/schemas.cjs", "utf8"),
        sourceUri: PREFAB_SOURCE_URI,
    }),
});
if (!response.ok) throw new Error(`PUT /prefabs/bundle failed: HTTP ${response.status}`);
