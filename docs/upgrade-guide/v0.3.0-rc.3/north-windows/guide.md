---
kind: upgrade-guide
description: North for Windows now reads deployment settings from the current account and stores data separately for each environment.
---

# North for Windows deployment

English | [中文](guide.zh.md)

## Change

North reads `%USERPROFILE%\.north\north.env` on Windows. An existing machine file blocks startup until the account has a complete deployment. New installations without either file use the external service. The installation directory does not select the environment.

## Migration

1. Quit North and back up the account folder and the old machine file.
2. Obtain a trusted file for this account. Check its environment and model routes before placing it in the account folder. Keep the old file intact.
3. For internal and development profiles, configure all gateways and their matching pins. Set the direct network prefix and, for internal deployments, the proxy and proxy network prefix.
4. Restart and confirm the expected assistant and model. Sessions and plugins use `.north\environments\<environment>`. Existing data stays in its original location. Keep private history out of other deployments.
