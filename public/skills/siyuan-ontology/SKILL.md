---
name: siyuan-ontology
description: Open official OpenUI components by URI in the SiYuan plugin.
---

Use `openui://<ComponentName>?...` with the official component name (case-insensitive), original prop keys and `URLSearchParams` encoding for nested URLs, `&`, `#`, `?` and spaces. DSL arguments are positional in the Zod props object’s key order; URI keys are those same field names. URI values accepted as strings stay literal; other fields decode JSON before the component schema validates and applies defaults.

Use only the isolated feature workspace/API for development. Never edit `.sy` or live notes. Entrypoints: `src/frontend/siyuan/openui-block.tsx`, `src/frontend/siyuan/openui-uri.tsx`.

## D2 node links in Diagram

Add a `link:` line inside the node’s braces and replace `<id>` with the target block ID. In the OpenUI string, `\n` starts a new D2 line and `\/` becomes `/`.

```text
;;;ontology/openui
root = Diagram("Notes: {\n  link: siyuan:\/\/blocks/<id>\n}")
;;;
```

The host’s `siyuan:` protocol handler determines whether the block opens in the same SiYuan window. In the web Gallery, clicking the link may do nothing. HTTP(S) links open externally.

For a compact node, define the `app` class first, then separate `class` and `link` with a semicolon:

```text
;;;ontology/openui
root = Diagram("classes: {app: {style.fill: \"#dbeafe\"}}\nWebsite: {class: app; link: https://example.com}")
;;;
```
