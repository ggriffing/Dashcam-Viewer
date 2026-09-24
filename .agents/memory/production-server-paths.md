---
name: Production server paths
description: Prevent startup failures caused by module URL globals in the production server bundle.
---

Use a project-root working-directory path for the optional local environment file, not `import.meta.dirname`, when starting the server.

**Why:** The production server is bundled as CommonJS. The bundler replaces `import.meta` with an empty object there, so startup can fail even though the development server and build succeed.

**How to apply:** When adding server-startup file paths, check that they work both in development and in the production run command; smoke-test the built server rather than relying on a successful build alone.