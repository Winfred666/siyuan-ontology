#!/bin/sh
set -eu
runtime="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
export PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
    curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$HOME/.local/bin" UV_NO_MODIFY_PATH=1 sh
fi
if [ "$#" -eq 0 ]; then
    set -- "$runtime/local.py" service install
fi
exec uv run --no-project --python 3.12 python -B "$@"
