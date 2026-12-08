declare module "virtual:prefab-tooling" {
    export const defaults: Record<string, string>;
    export const tooling: import("./prefab-compiler").PrefabTooling;
}
