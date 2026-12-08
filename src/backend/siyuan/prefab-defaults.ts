const sources = import.meta.glob<string>("../../frontend_prefabs/*.{ts,tsx,css}", { eager: true, query: "?raw", import: "default" });

export const prefabDefaults = Object.fromEntries(Object.entries(sources).map(([path, source]) => [path.slice(path.lastIndexOf("/") + 1), source]));
