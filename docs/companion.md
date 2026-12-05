# Command companion

The installed `ontology/runtime/` contains the Python companion and its pinned dependencies. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) first; the initial run downloads Python 3.12 and dependencies. No source checkout, pnpm or Node is needed. From that installed directory:

```sh
OKF_RUNTIME_ROUTES='{"mac":"local","aliyun":"ssh:aliyun","pop-os":"ssh:pop-os"}' \
uv run --project . --frozen --no-dev python -B -m uvicorn --app-dir . \
  back.command_runtime:app --host 127.0.0.1 --port 8197
```

Keep this foreground process under your service supervisor, independently of the SiYuan window. The kernel plugin does not spawn it. SSH routes require working SSH aliases and credentials on the companion machine. A command's `runtime` selects one of these explicit routes; an empty runtime runs locally on the companion machine.

| SiYuan frontend | Companion and connection |
| --- | --- |
| Local desktop | Run the companion locally; use `http://127.0.0.1:8197/exec`. Local file actions use the desktop's filesystem. |
| Central Docker, browser UI | Run the companion as a separate supervised host process/service. The frontend calls it directly, so configure a URL reachable **from the browser**, not a container-only hostname. Serve it through a trusted HTTPS reverse proxy for an HTTPS UI. `127.0.0.1` means the browser's own computer. Desktop-only filesystem actions are unavailable. |

Configure the endpoint using an authenticated request to the current SiYuan host:

```http
PUT /plugin/private/ontology/command/config
Content-Type: application/json

{"endpoint":"http://127.0.0.1:8197/exec","runtime":"mac","cwd":"/absolute/work-folder"}
```

The frontend reads this kernel-owned configuration and posts command JSON directly to `/exec`. Stored `runtime` and `cwd` values are not injected into command arguments. Send the desired values with each action. This endpoint executes commands without companion authentication: keep it on loopback or behind trusted access controls, never expose it publicly. Do not install Python into the SiYuan host image.

Host setup remains upstream: [SiYuan Docker hosting](https://github.com/siyuan-note/siyuan#docker-hosting), [plugin SDK](https://github.com/siyuan-note/plugin-sample), [native API/authentication](https://github.com/siyuan-note/siyuan/blob/master/docs/API.md).
