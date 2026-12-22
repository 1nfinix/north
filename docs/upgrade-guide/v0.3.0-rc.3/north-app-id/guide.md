---
kind: upgrade-guide
description: "North packages require a dedicated application ID, and Windows blocks installation over a registered legacy North."
---

# North Desktop application ID

English | [中文](guide.zh.md)

## Change

North uses `io.github.1nfinix.north` for every deployment. Packages using the former `com.deepseek.harness` identifier share a registration with DeepSeek Harness. Windows now stops setup when that registration names North.

## Migration

1. Quit North and back up the application and `~/.north`. Keep the machine configuration in place.
2. If you build installers, set `DSH_DESKTOP_APP_ID=io.github.1nfinix.north` in the selected packaging preset or platform file. Use the same ID for signing.
3. On Windows, if prompted, open PowerShell in the previous North installation directory and run `& '.\Uninstall North.exe' /KEEP_APP_DATA`. Wait for removal to finish before running setup again. Leave DeepSeek Harness installed. On macOS, replace `North.app` in its original folder.
4. Open North and verify your existing sessions and deployment. Check that Windows lists North once or that the macOS bundle has the new `CFBundleIdentifier`.
