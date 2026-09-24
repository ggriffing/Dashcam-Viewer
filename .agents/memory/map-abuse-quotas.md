---
name: Map abuse quotas
description: Rate limiting paid map requests in an autoscaled deployment
---

Protect paid upstream requests with both authenticated-account and trusted-origin quotas backed by shared storage. A frontend guard or a per-process counter is not sufficient.

**Why:** The map image endpoint can be requested directly without visiting the protected viewer, and autoscaled instances do not share process memory. Each instance's independent quota would multiply the effective allowance.

**How to apply:** Keep unauthorized requests away from the upstream service, obtain origin addresses only through the trusted proxy, fail closed if shared quota storage is unavailable, and let the managed database schema reach production through Publish rather than startup DDL.