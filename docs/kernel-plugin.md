# SiYuan adapters

Use the native SDK rather than a second host or custom transport. Frontend and kernel plugin lifecycles are independent.

| Platform hook | Owner | Consumer contract |
| --- | --- | --- |
| `Plugin.onload`, `onunload`, `addTab`, tab `init` / `destroy` | `src/front_adapter/siyuan/`, `src/front_adapter/siyuan/index.ts` | Mount UI and dispose its React root |
| `openTab`, `eventBus`, native menu hooks | `src/front_adapter/siyuan/` | Semantic document actions, not DOM/event payloads |
| `/api/file/getFile`, `/api/file/putFile` | `src/front_adapter/siyuan/file-api.ts` | `CanvasStore` in `src/contracts/canvas-store.ts` |
| `plugin.lifecycle.onload` / `onunload` | `src/back_adapter/siyuan/lifecycle.ts`, `src/back_adapter/siyuan/index.ts` | Start and release the capture service |
| `storage`, `server.private.http.handler`, `client.fetch`, `rpc.broadcast` | `src/back_adapter/siyuan/capture-service.ts` | Capture requests/results defined in `src/contracts/capture.ts` |

`src/back/capture.ts` parses capture input/config and formats Markdown without SiYuan imports. `src/front/` renders the canvas without native SDK imports or HTTP. Shared models and ports have no host dependency. Adapter directions own platform decoding and lifecycle cleanup; consumers receive independent, meaningful operations.

## Capture service

The retained service exposes `GET /status`, `GET /capture`, `PUT /capture/config`, and `POST /capture` beneath `/plugin/private/<plugin-name>/`. Configure `notebookId` before committed capture. Preview does not write a Daily Note. The adapter stores configuration/history using native plugin storage and broadcasts `capture-received` after capture.

This service is independent of the canvas tab. The old sample settings and capture-panel demos were removed. Do not depend on their UI or old file paths.

SiYuan authenticates private plugin endpoints. Its API token is an administrator credential. Never place it in source, shared configuration, review artifacts or issue comments. Local preview tooling creates a separate workspace instead of using the user's notebook.

## References

- [Official frontend plugin SDK](https://github.com/siyuan-note/petal)
- [Official frontend and kernel sample](https://github.com/siyuan-note/plugin-sample/tree/v0.5.2)
- [SiYuan source](https://github.com/siyuan-note/siyuan)
