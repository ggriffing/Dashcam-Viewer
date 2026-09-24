---
name: Clerk custom social entry
description: Why custom OAuth entry screens must account for Clerk SDK sign-in API and provider-list timing
---

For custom social sign-in screens, check the installed Clerk SDK's hook surface rather than assuming an older redirect API is available on its current hook. The available first-factor list can be empty until a sign-in attempt has been initialized, even when Clerk's built-in form already offers the provider.

**Why:** A custom home-page entry initially failed type checking with the hook's newer sign-in surface, and then incorrectly displayed "social sign-in unavailable" when reading the legacy sign-in resource before initializing an attempt. Initialization made the development Google option visible without hardcoding environment-specific availability.

**How to apply:** When replacing a Clerk form with custom provider buttons, use the installed SDK's typed API, derive offered providers from Clerk's actual initialized sign-in factors, and retain the canonical routed Clerk pages for OAuth callbacks and fallback.