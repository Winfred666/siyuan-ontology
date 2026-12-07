import type { VaultNodeGeometry } from "../contracts/vault-graph";

export function validGeometry(value: VaultNodeGeometry | undefined): value is VaultNodeGeometry {
    return !!value && [value.x, value.y, value.width, value.height].every(Number.isFinite) && value.width > 0 && value.height > 0;
}
