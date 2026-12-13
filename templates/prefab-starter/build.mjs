import { build } from "esbuild";

const back = ["@openuidev/lang-core", "zod", "zod/v4"];
const front = ["react", "react/jsx-runtime", "react-dom", "@openuidev/react-lang", "zod", "zod/v4", "./runtime-host"];

function bundle(entry, outfile, platform, externals) {
    return build({
        entryPoints: [entry], outfile, platform, bundle: true, format: "cjs",
        plugins: [{
            name: "host-externals",
            setup(builder) {
                builder.onResolve({ filter: /.*/ }, ({ path, kind }) => {
                    if (kind === "entry-point") return;
                    if (externals.includes(path)) return { path, external: true };
                    if (platform === "neutral" && !path.startsWith("./")) {
                        throw new Error(`Unsupported headless import: ${path}`);
                    }
                });
            },
        }],
    });
}

await bundle("Diagram.schema.ts", "dist/schemas.cjs", "neutral", back);
await bundle("Diagram.tsx", "dist/front.cjs", "browser", front);
