<div align="center">
  <img src="assets/jellyemu-decoupe-banner.png" alt="JellyEmu Logo" />
  <p>Built on-top of <a href="https://github.com/Jellyfin-PG/RetroKit">RetroKit</a>.</p>
  <p>A plugin for jellyfin (10.11.x - 12) to import, manage, play and share your games with users.</p>
  <p><sub>Now with pico-8, Flash, VR/AR, <a href="https://github.com/Jellyfin-PG/JellyEmu-HomeAssistant-Plugin">HomeAssistant</a>, RetroArch, RetroAchievements, NetPlay, MCP, and <a href="https://github.com/Jellyfin-PG/JellyEmu-Playnite">Playnite</a> support.</sub></p>
</div>

<p align="center">
  <a href="https://github.com/Jellyfin-PG/JellyEmu/actions">
    <img src="https://img.shields.io/github/actions/workflow/status/Jellyfin-PG/JellyEmu/release.yml" />
  </a>

  <a href="https://github.com/Jellyfin-PG/JellyEmu/releases">
    <img src="https://img.shields.io/github/downloads/Jellyfin-PG/JellyEmu/total?label=downloads" />
  </a>

  <a href="https://github.com/orgs/Jellyfin-PG/projects/2">
    <img src="https://img.shields.io/badge/Project-Board-blue" />
  </a>

  <a href="https://github.com/Jellyfin-PG/JellyEmu/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/Jellyfin-PG/JellyEmu/ci.yml?branch=main&label=CI%20%26%20Tests" alt="CI Status" />
  </a>
  
  <a href="https://github.com/Jellyfin-PG/JellyEmu/actions/workflows/codeql.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/Jellyfin-PG/JellyEmu/codeql.yml?branch=main&label=CodeQL%20Security" alt="CodeQL Status" />
  </a>

  <a href="https://groups.google.com/u/1/g/jellyemu">
    <img src="https://img.shields.io/badge/Google%20Groups-Join%20Community-4285F4?logo=google&logoColor=white" alt="Google Groups" />
  </a>

  <a href="https://ko-fi.com/jellyemu">
    <img src="https://img.shields.io/badge/Kofi-Support%20JellyEmu-FF424D?logo=kofi&logoColor=white" alt="Kofi" />
  </a>

  <a href="https://discord.gg/r3nTJdn7Vd">
    <img src="https://img.shields.io/badge/JellyEmu-Discord-5865F2?logo=discord&logoColor=white" alt="JellyEmu Discord" />
  </a>
  
  <a href="https://discord.gg/rxZZHhpZQ8">
    <img src="https://img.shields.io/badge/JellyfinCommunity-Discord-00A4DC?logo=discord&logoColor=white" alt="JellyfinCommunity Discord" />
  </a>
  
  <a href="https://jellywatch.app/hub/jellyemu">
    <img src="https://jellywatch.app/hub/jellyemu/badge.svg" alt="JellyfinCommunity Discord" />
  </a>
</p>

---

## Screenshots

<p align="center">
  <a href="assets/screen01.png">
    <img src="assets/screen01.png" width="45%" alt="Jellyemu details page" />
  </a>
   
  <a href="assets/screen02.png">
    <img src="assets/screen02.png" width="45%" alt="Jellyemu rom emulator" />
  </a>

  <a href="assets/screen03.png">
    <img src="assets/screen03.png" width="45%" alt="Jellyemu home page" />
  </a>

  <a href="assets/screen04.png">
    <img src="assets/screen04.png" width="45%" alt="Jellyemu save state browser" />
  </a>
  
  <a href="assets/screen05.png">
    <img src="assets/screen05.png" width="45%" alt="Jellyemu pico8 emulator" />
  </a>

  <a href="assets/screen06.png">
    <img src="assets/screen06.png" width="45%" alt="Jellyemu profile" />
  </a>
</p>
<p align="center">
  <em>Click on an image to view it full size.</em>
</p>

---

## Optional MCP Server

JellyEmu includes an optional built-in **Model Context Protocol (MCP)** server at `/jellyemu/mcp` so AI assistants can inspect your library, diagnose launch or BIOS issues, check playtime stats, and (if allowed) manage preferences, save shares, and firmware settings.

It is **disabled by default** and can be toggled on or off anytime in **JellyEmu Settings → MCP Server**.

<p align="center">
  <img src="https://img.shields.io/badge/Claude-D97757?style=for-the-badge&logo=claude&logoColor=white" alt="Claude" />
  <img src="https://img.shields.io/badge/ChatGPT%20%2F%20OpenAI-412991?style=for-the-badge&logo=openai&logoColor=white" alt="OpenAI" />
  <img src="https://img.shields.io/badge/Gemini-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Gemini" />
  <img src="https://img.shields.io/badge/GitHub%20Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white" alt="GitHub Copilot" />
  <img src="https://img.shields.io/badge/Perplexity-1FB8CD?style=for-the-badge&logo=perplexity&logoColor=white" alt="Perplexity" />
  <img src="https://img.shields.io/badge/Ollama-000000?style=for-the-badge&logo=ollama&logoColor=white" alt="Ollama" />
</p>

### Security & Control
- **Off by default** — returns `403 Forbidden` unless explicitly enabled by an admin.
- **Scoped Bearer tokens (`je_mcp_...`)** — stored hashed with SHA-256, tied to a specific Jellyfin user, and revocable anytime.
- **Tiered permissions & per-tool toggles** — choose `read` (default), `user_write`, and/or `admin`, and exclude individual tools per token.
- **No secret leakage** — `get_server_health` returns booleans only, and `get_preferences` / `set_preferences` redact and block credential keys (tokens, secrets, passwords, API keys).
- **Tool discovery** — supports standard MCP JSON-RPC `initialize`, `ping`, `tools/list`, and `tools/call`.

### Available Tools (21)

| Tier | Tools |
| :--- | :--- |
| **`read`** *(14)* | `get_server_health`, `list_platforms`, `list_games`, `get_game_details`, `diagnose_game`, `get_bios_status`, `get_user_stats`, `get_top_games`, `get_active_sessions`, `list_saves`, `get_preferences`, `get_input_mapping`, `list_cosmetics`, `list_marketplace_feeds` |
| **`user_write`** *(4)* | `set_preferences`, `set_profile_cosmetics`, `create_save_share`, `revoke_save_share` |
| **`admin`** *(3)* | `set_active_bios`, `refresh_bios_scan`, `delete_save` *(requires `confirm: true`)* |

---

<div align="center">

<h2>Documentation</h2>

<table>
<tr>
<td align="center" width="25%">

<a href="https://github.com/Jellyfin-PG/JellyEmu/wiki/Installation">
<b>Installation</b>
</a>

<br>
Install JellyEmu and its dependencies

</td>

<td align="center" width="25%">

<a href="https://github.com/Jellyfin-PG/JellyEmu/wiki/Plugin-Setup">
<b>Plugin Setup</b>
</a>

<br>
Setup JellyEmu and Library

</td>

<td align="center" width="25%">

<a href="https://github.com/Jellyfin-PG/JellyEmu/wiki/Supported-Platforms">
<b>Supported Systems</b>
</a>

<br>
See a list of supported systems
</td>

<td align="center" width="25%">

<a href="https://github.com/Jellyfin-PG/JellyEmu/wiki">
<b>Wiki</b>
</a>

<br>
View all documentation

</td>
</tr>
</table>
</div>
