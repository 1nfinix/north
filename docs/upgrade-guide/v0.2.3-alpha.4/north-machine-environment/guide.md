---
kind: upgrade-guide
description: "North Desktop now selects model routes from one machine file instead of per-user settings or separate builds."
---

# North Desktop uses one deployment per machine

English | [中文](guide.zh.md)

## Change

North and North Dev now share one installer. Administrators who deployed LAN settings inside the application or in a personal `north.env` must move those settings before launching the new version. A missing machine file selects external mode. North keeps using `~/.north` and leaves `~/.north-dev` untouched.

## Migration

1. Quit both applications for all users. Back up the old applications and configuration. Install North once. Leave `NORTH_DEV_BUILD` and `NORTH_ENV_PATH` unset when building locally.
2. Give administrators exclusive write access to the directory and file at `/Library/Application Support/North/north.env` on macOS or `C:\ProgramData\North\north.env` on Windows. Grant users read access. Use root ownership on macOS or Administrators ownership on Windows. Replace links with regular files. Clear any custom DeepSeek Base URL in external and development deployments.
3. For LAN access, run `node scripts/north-local-env.mjs internal` with `NORTH_ENVIRONMENT=internal` and `NORTH_LAN_ONLY=1`. Fill in each URL and matching pin with an approved gateway. Remove unused slots. Keep personal credentials out of the shared file.
4. For external or development deployments, use only `NORTH_ENVIRONMENT=external` or `NORTH_ENVIRONMENT=development` together with `NORTH_LAN_ONLY=0`.
5. Start a new session. Verify that development defaults to coding and the other environments default to Office. Select an approved gateway for internal sessions or the official provider for external and development sessions.
