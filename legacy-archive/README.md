# ElectroMart Legacy Archive

This directory is retained only for git history and manual reference.

- It is **not** loaded by the runtime server, local launcher or QA static server.
- It is blocked by the public static allowlist and the local static server (`404`).
- It is excluded from Docker builds (`.dockerignore`) and release source archives (`.gitattributes` `export-ignore`).
- No active regression gate discovers or executes scripts from this directory.
- Never reference these files from storefront HTML, scripts or service-worker caches.
