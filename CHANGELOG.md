# Changelog

All notable user-visible changes to Cusco are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Review and edit long-term memory suggestions from the current agent or from local Chinese and English rules. Turning off Memory for a chat also turns off suggestions.

### Changed

- Reduce repeated instructions in Agent Mode, accept common command and path arguments, and explain how to correct missing or conflicting inputs before approval.
- Keep the start and end of long command and file results, collapse terminal progress updates, and show the command timeout.
- Label images with their filenames and apply model image support and format limits consistently across providers.

### Fixed

- Show failed and timed-out Bash commands as failed. Preserve split UTF-8 characters and redact credentials split across command output reads.

## [0.5.59] - 2026-12-31

### Added

- Add x86_64 Flatpak and AppImage previews and SHA-256 checksums to GitHub releases.
- Add xAI Grok 4.20 Multi-Agent (`grok-4.20-multi-agent`) with a 1M-token context window and configurable 4/16-agent reasoning effort.

### Changed

- Move the Grok default chat model to Grok 4.7 (`grok-4.7`), align Grok 4.5's context window to 500K tokens, and add aliases for `-latest` and retired Grok model slugs.

### Fixed

- Keep attachment, prompt and other bundled icons at their intended size on GTK 4.14, including in the AppImage.
- Restore bundled plugin skills in installed builds, save imported skills and plugins in writable user data, and preserve AppImage plugin choices across launches.
- Render indented Markdown code blocks in lists with their language label and copy button, including while replies stream.

## [0.5.58] - 2026-12-25

### Added

- Add Google Gemini Helium (`gemini-helium`) with a 1M-token context window and Minimal, Low, Medium, High, and X-High thinking levels.

### Changed

- Move the Gemini default model to Gemini 4 Neon (`gemini-4-neon`).
- Improve startup, streaming Markdown rendering, animation, chat search, history saving, sidebar formatting, and Usage aggregation performance by eliminating O(N²) hot paths, coalescing Pango layout passes, caching Bloom/date/catalog lookups, and lazy-loading MathJax, Usage, Plugins, Settings, and the Image Editor.
- Move the Kimi default model to Kimi K3.1 Pro (`kimi-k3.1-pro`).
- Improve Usage card provider-icon physics with rounded-square colliders, realistic gravity and bounce, non-overlapping drops, and true equilibrium settling so icons no longer freeze mid-tip.

### Removed

- Remove retired Gemini 3.6 Flash, Gemini 3.5 Flash-Lite, and Gemini 3.1 Pro Preview chat models from the picker; saved selections migrate to Gemini 3.8 Flash and Gemini 4 Carbon.

## [0.5.57] - 2026-12-16

### Added

- Open Quick Prompt with Super+Shift+Enter or from Files, then follow, open or stop active tasks in the GNOME top bar.
- Add 21 chat and image models across OpenAI, Anthropic, Gemini, Kimi, Grok, and Z.ai.
- Add Z.ai GLM-5.4 with a 1M-token context window, image input, and streamed tool calls.
- Add Google Gemini Nano Banana 3 as a selectable image generation model.

### Changed

- Reduce memory use when starting Cusco, switching between chats, opening Usage, and saving long messages.
- Move the Gemini chat default to 3.8 Flash and the Gemini and Grok image defaults to Nano Banana 2.1 and Grok Imagine Image 2.0.
- Move Fedora COPR publishing to the local release process. GitHub Actions no longer submits COPR builds or requires COPR credentials.

### Removed

- Remove Automations and its Agent Mode tools. Past results remain in Chats. To stop old scheduled commands, use `crontab -e` to remove the blocks marked `# CUSCO_CRON_BEGIN` through `# CUSCO_CRON_END`.

## [0.5.56] - 2026-10-28

### Added

- Add Kimi K3.1 Pro with a 1M-token context window, image input, and Low, High, and Max reasoning efforts.

### Fixed

- Recover damaged conversation index markers or quarantine unrecoverable ones to stop repeated parse errors during saves, and publish asynchronous writes only after they are complete.

## [0.5.55] - 2026-10-17

### Added

- Add DeepSeek Search as a web search fallback, sharing the DeepSeek API key and returning cited web results.

## [0.5.54] - 2026-10-14

### Removed

- Remove desktop notifications after 10 seconds without provider updates.

## [0.5.53] - 2026-10-05

### Added

- Add Take over to the background desktop preview so users can click, drag, scroll, and type after stopping the agent's current turn.
- Add a Remove All button to Archived Chats; hold it for three seconds to permanently delete all archived chats.

## [0.5.52] - 2026-09-29

### Added

- Run Computer Use in an independent background GNOME desktop by default, with a separate browser profile, application launch tool, and a visible stop control.
- Preview the live agent desktop by hovering over Stop agent desktop, and open the preview in a separate window.

### Changed

- Start each Computer Use turn on Background; agents can select Current desktop when the user requests the foreground or an already open window, without a fixed mode setting.
- Keep the agent desktop hover preview compact, remove its heading, and use an icon button to open the separate window.

### Fixed

- Animate the chat transcript to the top after loading earlier messages.
- Start Cusco from source when the installed GSettings schema lacks newer Computer Use keys by using the fallback settings store.

## [0.5.51] - 2026-09-25

### Changed

- Show Agent working time in tenths of a second for runs shorter than one minute.

## [0.5.50] - 2026-09-25

### Fixed

- Open Cusco and connect local or unauthenticated MCP servers when GNOME Keyring's Secret Service is unavailable.
- Fix the computer-use GNOME Shell extension failing to enable on GNOME 51 after removal of the legacy Clutter backend API, while retaining support for GNOME 45–50.

## [0.5.49] - 2026-09-14

### Fixed

- Save bundled plugin removal state per user so removing and reinstalling plugins works in RPM and other read-only system installations.

## [0.5.48] - 2026-09-14

### Added

- Render inline and display LaTeX math in chat messages, tables, and Markdown document previews, with offline native GTK display and copyable TeX source.
- Add a predefined Chrome DevTools plugin with the official local MCP server, seven bundled skills, and a helper for creating a named browser tab group per task.

### Changed

- Reserve plugin Connect buttons for authentication; configure plugins without authentication automatically before tool discovery.
- Use the running Chrome profile and its existing logins for Chrome DevTools tasks, retaining named task tab groups. Upgrade saved original preset arguments while preserving custom configurations.

### Fixed

- Keep the transcript in place after scrolling up during a response, including later streamed updates and response completion; resume following when returning to the bottom.
- Warn about response delays only after provider inactivity, resetting on streamed updates and suppressing warnings during tool execution or approval waits.
- Preserve bundled plugin sources when removing a plugin, so its skills and MCP configuration remain available for reinstalling, and reliably save removal state on Ubuntu.
- Configure and start local MCP servers when installing plugins, with startup errors available under Plugins → MCP.
- Include local skill directories in agent context so bundled references and helper assets can be found from any chat working directory.

## [0.5.47] - 2026-09-11

### Added

- Manage the default chat and image models in a validated JSON catalog, with daily GitHub updates, offline fallback, and manual refresh controls in provider settings.

### Changed

- Replace the two retired DeepSeek Flash entries with `deepseek-flash`, including vision support, and migrate saved selections to the canonical model. Flash uses the configured search fallback because its API ignores native web search.

### Fixed

- Preserve complete model parameters during catalog updates and prevent stale discovery results from overriding built-in capabilities or hiding new models.

## [0.5.46] - 2026-09-10

### Added

- Add a Cloudflare plugin backed by Cloudflare's official hosted API MCP server, with OAuth, Secret Service credentials, and permission-gated access across the Cloudflare API.
- Support listing, inspecting, editing, pausing, resuming, running, and deleting automations from Agent Mode alongside creation.

### Changed

- Remove the close button from the artifact workspace header.

### Fixed

- Fix OpenAI subscription chats stopping before tool execution, and preserve reasoning and tool-call context when continuing after tool results.
- Preview plain-text and `.txt` file artifacts inline and in the workspace with native, selectable, wrapped text, including previously saved revisions.

## [0.5.45] - 2026-09-09

### Fixed

- Start each automation run with only its task prompt as history, enable skills and MCP tools in background runs, and append results to the automation chat without mixing queued runs.

## [0.5.44] - 2026-09-01

### Changed

- Show saved prompts as compact, single-line title rows in the composer prompt menu.

### Fixed

- Escape percent signs in scheduled automation commands so cron runs them instead of splitting the command before Cusco starts.

## [0.5.43] - 2026-09-01

### Added

- Add Agent Mode tools for direct Streamable HTTP MCP configuration, OAuth connection, non-sensitive status inspection, and same-turn invocation without installing a plugin.

### Changed

- Negotiate current MCP `2026-07-28` discovery and request metadata while retaining the `2025-11-25` initialization fallback for existing servers.

### Fixed

- Keep links in user messages readable against the accent-colored message bubble.
- Enforce MCP tool allowlists during discovery and invocation, preserve unrelated settings with atomic `mcp.json` updates, identify OAuth registration as a native client, and report required discovery failures instead of treating them as empty successful lists.

## [0.5.42] - 2026-08-30

### Added

- Add a Linear plugin backed by Linear's official hosted MCP server, with OAuth 2.1 dynamic registration, Secret Service credentials, permission-gated planning tools, and consequential-write safeguards.
- Add a Slack plugin backed by Slack's official hosted MCP server, with registered-app OAuth setup, PKCE, Secret Service tokens, permission-gated workspace tools, and messaging privacy safeguards.
- Add a Notion plugin backed by Notion's official hosted MCP server, with OAuth/PKCE connection, Secret Service credentials, permission-gated workspace tools, and read-first write safeguards.
- Add a GNOME Extension Developer plugin with version-aware GJS scaffolding, lifecycle and review guidance, preferences templates, debugging workflows, packaging checks, and evaluation cases.
- Add a GitHub plugin for repository, pull request, issue, and Actions workflows, with automatic OpenAI-style `.mcp.json` discovery and bearer tokens stored in Secret Service.
- Add a native Mail plugin for Microsoft, Microsoft 365, Exchange, and generic IMAP/SMTP accounts from GNOME Online Accounts, with permission-gated inbox search and bounded message reads over OAuth2 or password authentication.
- Add scheduled AI automations with a bottom `Chat | Automations` sidebar switch, native create/edit/pause/run/delete controls, per-task conversations, and assistant output stored as normal messages.

### Changed

- Clarify the agent-mode waiting status as “Waiting for agent response...” while a response is pending.
- Show clear bundled brand icons for the GitHub, Notion, Slack, and Linear plugins in the plugin catalog.
- Identify bundled plugins as developed by Cusco and remove OpenAI porting notices from the catalog and plugin details.
- Use a compact icon and text treatment for empty sidebar states.
- Route native GNOME Online Accounts plugins through independent runtimes so Gmail and other mail accounts can be connected, refreshed, changed, and removed without sharing connector state.
- Replace the exposed cron-command creation tool with a permission-gated automation tool that schedules an AI prompt while preserving existing command jobs for compatibility.

### Fixed

- Pause transcript auto-follow when the user scrolls upward during a streamed response, and resume it after they return to the bottom.
- Route mouse-wheel input over the closed thinking-level selector to the message transcript instead of changing the selected level.
- Give disabled chat selectors and options an explicit muted color treatment instead of fading the controls.
- Fade the empty-chat illustration out immediately over 200 ms when the first user message enters the transcript.
- Keep chat submission and response completion responsive by finalizing streamed messages in place, incrementally refreshing sidebar rows, and moving transcript writes to an ordered asynchronous persistence queue.

## [0.5.41] - 2026-08-28

### Added

- Add Z.ai GLM-5.3-Flash with 1M context, native image input, always-on reasoning controls, and streamed tool calls.
- Add a native Gmail connector that uses Google accounts from GNOME Online Accounts, stores only the chosen GOA account ID, and exposes permission-gated search, message-read, and thread-read tools without a hosted connector server.
- Add a native Plugins destination beside Usage that reads Cusco marketplace data directly, installs complete plugins into the Cusco repository, and supports confirmed removal.
- Add repository-owned `skills/` discovery and automatic discovery of skills bundled inside installed Cusco plugins.
- Add native STDIO and Streamable HTTP server creation in Plugins → MCP, including environment-backed secret fields.
- Add a native Connect action for installed connector-backed plugins using Cusco-managed MCP configuration, OAuth, verified connection state, and Secret Service token storage.
- Add native detail dialogs for plugin and skill rows, including provenance, status, capabilities, source information, and full monospaced skill content.

### Changed

- Negotiate MCP OAuth client authentication across public, confidential, pre-registered, Client ID Metadata Document, and dynamically registered clients; expose advanced resource, scope, callback, and client settings plus sign-out in Plugins → MCP.
- Copy skills added from Settings into Cusco’s repository `skills/` folder and label skill rows as Global or Cusco.
- Hide Browser, Build Web Apps, Build iOS Apps, Build macOS Apps, Codex App Tools, and Chrome from the Cusco plugin marketplace.
- Hide internal marketplace source identifiers and OpenAI developer attribution from plugin descriptions.
- Move Plugins, Usage, and Settings into a hamburger menu in the sidebar header, removing the footer destinations.
- Keep the sidebar header buttons transparent while idle, with native feedback on interaction.
- Declare that the current plugin catalog is ported from OpenAI and adapted for Cusco.
- Move Skills and MCP management out of Settings and into native header tabs beside the plugin catalog.
- Remove the installed/available summary card from the Plugins catalog while retaining compact source attribution.
- Match the Add MCP Server dialog width to plugin and skill details.
- Let plugin and skill details expand across the available window width for readable descriptions and metadata.
- Use a native top-right close control for plugin and skill detail dialogs, and remove the decorative skill detail icon.
- Remove the redundant Installed label from plugin rows and present Remove as a destructive action.
- Match the Usage header to Plugins with a back button, centered interval tabs, and a refresh action.
- Render the plugin catalog with the same native card layout and width as Skills, sized to the visible rows.

### Fixed

- Declare the GNOME Online Accounts runtime dependency in CI and release packages so the native Gmail connector loads on fresh installs.
- Show sent messages and Agent activity in the first UI frame, keep optimistic message rows in place after approval, and refresh MCP and connector tools concurrently so preflight work no longer leaves the transcript visually idle.
- Correct the Add MCP Server form’s transport selector and compound input rows, and keep scrollbars flush-right in server and skill detail dialogs.
- Refresh expiring MCP access tokens from Secret Service, preserve rotated refresh tokens, and validate OAuth discovery and callback metadata.
- Register connected Gmail tools in the Agent Mode runner, use one native tool call for "read latest email," and forbid shell-based mailbox or GOA credential fallbacks.
- Use GOA's secure IMAP/XOAUTH2 mail configuration instead of the Gmail REST API, avoiding failures when GNOME's Google Cloud project does not enable `gmail.googleapis.com`.
- Extract the OAuth access token from GOA's boolean-prefixed GJS finish tuple instead of accidentally sending the success flag as Gmail's bearer credential.
- Keep the Plugins search and filter controls available when a filter has no results, and provide direct ways to return to all plugins or chat.
- Keep detail descriptions unselected when their dialogs open by focusing the close control instead.
- Load SKILL.md content on demand before opening skill details so the full monospaced content is shown.
- Remove stale Global and Cusco skill rows after their folders are deleted.

### Removed

- Remove the bundled Figma plugin because Figma remote MCP access is restricted to approved catalog clients.

## [0.5.40] - 2026-08-21

### Added

- Add the experimental `deepseek-v4-flash-vision-exp` model with model-specific image attachments and documented DeepSeek reasoning controls.

### Changed

- Remove the leftover inner padding from transparent assistant messages while preserving padded user-message bubbles.
- Adapt assistant and thinking-stream pacing to provider speed and buffered text, with bounded catch-up after completion so long responses no longer remain half-revealed.
- Animate each multi-word catch-up reveal as one cohesive group instead of staggering its words independently.
- Reduce the icon-button footprint beneath messages for a more compact action row.

### Fixed

- Keep the Agent Mode run timer in one stable footer position when a streamed response changes from “Working…” to its completed duration, preventing a duplicate-looking completion flash.
- Keep DeepSeek Responses reasoning confined to the reasoning card instead of duplicating it at the start of the assistant answer.
- Show assistant message actions as soon as the complete streamed text is visible, entering with the selected stream-reveal motion instead of waiting for the final word animation to settle.
- Preflight streamed transcript growth before GTK paints it, preventing delayed whole-message vertical jumps while following the latest response.
- Keep the live thinking ticker at a fixed three-row height from its first line, fading text inside reserved slots and rotating later rows in place so concurrent reasoning and answer streams no longer shift or ghost.
- Hide the expandable “Reasoning” header while its live preview is streaming, then restore it when the reasoning is complete.

## [0.5.39] - 2026-08-19

### Added

- Add provider-selectable OAuth authentication for eligible ChatGPT, Claude,
  Google Gemini, and Grok accounts, with PKCE, automatic token refresh, and
  Secret Service storage, including an explicit Claude Code OAuth usage-risk
  disclosure.
- Add Gemini 3.7 Flash as Google's default chat model with Medium-default thinking and a 64K output limit.
- Add Grok 4.6 as xAI's default chat model with 500K context and XHigh reasoning.
- Add GLM-5.3 to Z.ai with its always-on Low, High, and Max thinking efforts.
- Keep live reasoning expanded in a three-line ticker that slides completed lines upward and brings new lines in from below.
- Show today's total token usage in the top-right of the Daily tokens panel.
- Add a Settings → About debug window for replaying custom assistant streams with configurable delivery and animation timing.

### Changed

- Keep subscription authentication as a request profile beneath the existing
  remote providers instead of exposing local CLI agents as separate providers.
- Move DeepSeek chat to its Responses API with native Web Search, typed reasoning streams, and stateless reasoning history.
- Reserve the available assistant-message width from the first streamed token while keeping user messages compact.
- Float the Usage destination over the bottom of the chat list and give its pie-chart icon three distinct colors.
- Remove the background fill from assistant messages while preserving distinct user-message bubbles.

### Fixed

- Keep OAuth loopback callbacks reachable through both localhost address
  families and open until the browser receives Cusco's completion page.
- Let real provider responses finish their paced text reveal before rebuilding
  the final transcript row, preventing long answers from jumping to the end.
- Keep animating streamed messages when a provider revises its partial response, instead of showing the remaining response immediately.
- Prevent sending from silently stalling by running GTK through GJS's async-aware application loop.
- Hide the empty-chat illustration as soon as the first message appears.
- Represent custom providers in Usage and Settings with their name initial on a distinct background.
- Use contained, low-rebound rigid-body physics for compact, stable Usage provider-icon piles that cannot be knocked out of the card.

## [0.5.38] - 2026-08-13

### Added

- Added Blur in, Fade in, Slide up, and Off preferences for native assistant streaming text animations.

### Changed

- Smoothed uneven provider output into a steady, language-aware one-piece-per-tick reveal, while preserving immediate canonical response state, stable Markdown, accessibility, and reduced-motion behavior.

### Fixed

- Cleared the message composer before send setup work so the submitted draft disappears immediately.
- Kept streaming Markdown delimiters stable across GJS and ICU versions with different word-boundary behavior.
- Prevented streamed response tails from appearing all at once at completion or stalling when their conversation is hidden.

## [0.5.37] - 2026-08-12

### Changed

- Styled Usage digits with monospaced semibold numerals while keeping punctuation proportional, and animated the daily token chart from zero with an ease-out reveal.

### Fixed

- Show sent messages immediately while prompt hooks, sidebar updates, and durable conversation storage finish, restoring the draft cleanly when a hook blocks the prompt.

## [0.5.36] - 2026-08-11

### Added

- Added a Usage dashboard with selectable date ranges, daily token activity, cache and output metrics, reporting coverage, and provider/model breakdowns.

### Changed

- Aligned the Usage page title and date range with a roomier shared left inset.
- Animated provider icons into a gravity-driven pile inside the Usage summary card.
- Gave token, conversation, message, provider, and model totals prominent numeric styling.
- Kept the Usage summary and daily chart row at a stable height as the window grows.
- Removed the separator above the Usage destination in the sidebar.
- Replaced the Usage sidebar glyph with a pie-chart icon.
- Smoothed the daily token usage chart and added immediate per-day hover details, a vertical crosshair, and denser date labels.
- Streamed model output from OpenAI, Anthropic, Gemini, and compatible providers as it arrives, with stable native Markdown formatting for incomplete responses.
- Sized model output budgets from each model's configured limit and remaining context, with a 16,384-token default for custom and discovered models.
- Increased the default provider response timeout from 45 seconds to 300 seconds.

### Fixed

- Kept daily-usage tooltips stable while moving the pointer between the chart and tooltip.
- Kept Agent reasoning and tool activity grouped with the assistant response after completion, reload, and transcript export instead of showing an empty assistant card.
- Retried provider streams that end before visible output, preserved authoritative final text and search sources, and avoided unsupported streaming options on custom compatible APIs.
- Kept long streamed responses responsive by batching provider snapshots and updating only the unfinished Markdown or code block instead of rebuilding the entire message for every token.
- Prevented incomplete or output-limited native tool-call batches from executing, and allowed one bounded corrective response before stopping safely.
- Retried provider requests that receive HTTP 408 responses instead of ending the chat immediately.

## [0.5.35] - 2026-08-09

### Fixed

- Passed exact local file-attachment paths to Agent tools so models no longer guess incorrect locations for PDFs and other files.
- Let new chats send immediately while other chats keep responding without sharing attachments, questions, tools, or UI state, and limited queued-message previews to one ellipsized line.

## [0.5.34] - 2026-08-07

### Added

- Added automatic Fedora COPR submission and build verification for tagged releases.

### Changed

- Updated Anthropic's built-in model catalog to Claude Fable 5, Opus 5, Sonnet 5, and Haiku 4.5.
- Moved the live agent working timer inside the assistant message surface.

### Fixed

- Stopped empty assistant placeholders from tool-use history being sent to providers, preventing strict APIs such as Kimi from rejecting continued chats.
- Kept disabled provider and model selectors opaque while a chat response is running.

## [0.5.33] - 2026-08-04

### Added

- Added Fedora COPR packaging for supported Fedora releases and Rawhide on x86_64 and aarch64.
- Added an active status dot in each working chat's sidebar menu position, yielding to the chat menu on hover.

### Fixed

- Kept each chat's running indicator, elapsed timer, model controls, and queued messages attached to the correct chat when switching or creating a chat during a response.

## [0.5.32] - 2026-08-03

### Fixed

- Removed the empty icon placeholders from the artifact Preview and Source tabs.
- Kept Cusco responsive during output-heavy tool calls, gave shell tools a bounded five-minute window, and stopped timed-out command descendants from holding agent turns open.

## [0.5.31] - 2026-08-02

### Fixed

- Fixed idle memory growth caused by repeatedly rebuilding unchanged chat sidebar rows during cron log polling.

## [0.5.30] - 2026-07-31

### Changed

- Expanded tool results now appear above their artifact cards in assistant messages.

### Fixed

- Question-and-answer panels now use an opaque background so conversation content cannot show through them.

## [0.5.29] - 2026-07-30

### Changed

- Restyled image-editor shapes, arrows, lines, and text with Cartoonist sketch strokes and clearly handwritten type; arrows now have a draggable midpoint curvature handle.

## [0.5.28] - 2026-07-29

### Changed

- Cusco now opens configured sessions in a fresh unsaved chat with the message input focused, and ordinary empty chats stay out of history until the first non-empty user message.

### Fixed

- Computer use now centers popup crops on the relevant visual change and rejects clicks outside the active popup before they can close or retrigger it.
- Pressing Enter in the sudo password dialog now runs the pending command.

## [0.5.27] - 2026-07-28

### Added

- The message composer now supports familiar Readline/Emacs editing shortcuts for cursor movement, line and word deletion, transposition, and yank.
- Up and Down now navigate each chat's input history while preserving the current draft and normal multiline cursor movement.

### Changed

- Built-in DuckDuckGo search is now the default fallback for explicit web searches and models without native search, requiring no API key or additional software; Exa Search remains available as an optional API-key fallback with a free tier.

### Fixed

- Slash-command tool results such as `/search` now remain visually grouped with the assistant response, including after reopening the conversation.

## [0.5.26] - 2026-07-27

### Changed

- The Hooks configuration file now appears in Workspace settings after MCP, without a separate Hooks settings page.
- Turning on Computer Use now automatically enables Cusco's GNOME Shell extension for the current user.

## [0.5.25] - 2026-07-27

### Added

- A per-user installer now installs Cusco under `$HOME/.local` without requiring root access.

### Fixed

- Custom symbolic button icons now render reliably on Ubuntu and follow light, dark, and high-contrast theme changes.

## [0.5.24] - 2026-07-27

### Fixed

- Ubuntu now uses Cusco's stone-texture application icon instead of the obsolete chat-bubble artwork.
- Saving an API key now immediately enables its provider on Ubuntu and keeps the key available after Secret Service completes.

## [0.5.23] - 2026-07-26

### Changed

- Release tarballs and Debian packages now use Zstandard level 19 compression, matching RPM packages.
- The welcome chat now provides a richer formatted guide, and new chats start with Memory off and Agent plus enabled Skills on.
- Token usage details now show Cached and Uncached directly without a redundant Input row.

### Fixed

- Providers can now be enabled immediately after saving an API key through Secret Service.
- Bundled symbolic SVG icons now render with the correct theme color on Ubuntu.
- Assistant and welcome text no longer appears selected while it is streaming.

## [0.5.22] - 2026-07-26

### Added

- Sudo password prompts now send a desktop notification when Cusco is not active.
- Active computer-use job descriptions now shimmer in the GNOME panel, and clicking the indicator returns to Cusco.

### Changed

- Agents now automatically exit computer use and hide its GNOME top-bar indicator once desktop control is no longer needed.
- Computer use now reuses suitable existing windows and can move one to a fresh workspace atomically, avoiding GNOME dynamic-workspace index churn.
- Enlarged computer-use screenshots now use a clearer grid and concise center-targeting guidance.
- The welcome chat now opens with one concise, gently streamed quick-start message without a regenerate button.

### Fixed

- API-key saves and removals no longer freeze the window while Secret Service is working.
- Composer provider and model labels now remain readable on light themes.
- Bundled symbolic toolbar icons and the scalable application icon now load correctly from release packages.
- Missed clicks inside an enlarged region now keep that crop visible for one centered retry instead of falling back to the full window.
- Popup loop detection now survives unchanged option misses and manual region observations.
- Active window capture now waits for verified focus and hides GNOME Overview instead of returning unrelated desktop pixels.

## [0.5.21] - 2026-07-24

### Changed

- RPM release packages now use Zstandard compression for smaller downloads.

## [0.5.20] - 2026-07-24

### Added

- Hovering over the chat header message count now shows message, tool, and token totals.
- Very long text pasted into the composer is now added as a private `.txt` article attachment.

### Changed

- Chat loading states now show the empty-chat artwork without a spinner or loading text.

### Fixed

- Streaming code blocks now keep a stable themed background while their content updates.

## [0.5.19] - 2026-07-23

### Changed

- Expanded reasoning content now has a subtle left border for clearer visual separation.

### Fixed

- Tool call subtitles are now limited to one line.

## [0.5.18] - 2026-07-23

### Added

- Added reviewed local lifecycle hooks for prompts, tools, permissions, context compaction, and turn completion, with per-chat working directories and native trust controls.
- Empty chats can now use a custom image selected from Chat settings, with an option to restore Cusco's default artwork.

### Fixed

- Text annotations in the image editor now edit directly on the canvas without a separate input bar.

## [0.5.17] - 2026-07-23

### Fixed

- Absolute local file links, including generated images, now open through valid file URIs.
- User message bubbles now keep the same background color in light and dark themes.

## [0.5.16] - 2026-07-22

### Added

- Added a maintained changelog and a current application screenshot to the public project documentation.

### Changed

- Providers with matching API keys in the environment are now enabled automatically at startup.
- GitHub releases now publish their notes from the matching changelog section.

## [0.5.15] - 2026-07-22

### Added

- Added Gemini 3.5 Flash-Lite support.
- Added support for pasting image attachments directly into the composer.

### Changed

- Long conversations now load their transcripts lazily for faster chat switching.
- Updated provider endpoints, model metadata, and native tool handling.

### Fixed

- Fixed Ask User cancellation behavior and question layout.

## [0.5.14] - 2026-07-22

### Added

- Added a native image viewer and editor with crop, transform, drawing, shape, arrow, and text tools.

### Changed

- Improved multimodal image attachments, previews, and generated-image workflows.

## [0.5.13] - 2026-07-21

### Added

- Added a native clipboard paste action.
- Added clearer agent activity feedback and improved agent workflows.

### Changed

- Hardened computer-use control flow and action verification.

### Fixed

- Fixed Gemini parallel tool-call signatures.
- Fixed long-response notification property handling.

Earlier releases are available on the [GitHub releases page](https://github.com/stonega/cusco/releases).

[Unreleased]: https://github.com/stonega/cusco/compare/v0.5.59...HEAD
[0.5.59]: https://github.com/stonega/cusco/compare/v0.5.58...v0.5.59
[0.5.58]: https://github.com/stonega/cusco/compare/v0.5.57...v0.5.58
[0.5.57]: https://github.com/stonega/cusco/compare/v0.5.56...v0.5.57
[0.5.56]: https://github.com/stonega/cusco/compare/v0.5.55...v0.5.56
[0.5.55]: https://github.com/stonega/cusco/compare/v0.5.54...v0.5.55
[0.5.54]: https://github.com/stonega/cusco/compare/v0.5.53...v0.5.54
[0.5.53]: https://github.com/stonega/cusco/compare/v0.5.52...v0.5.53
[0.5.52]: https://github.com/stonega/cusco/compare/v0.5.51...v0.5.52
[0.5.51]: https://github.com/stonega/cusco/compare/v0.5.50...v0.5.51
[0.5.50]: https://github.com/stonega/cusco/compare/v0.5.49...v0.5.50
[0.5.49]: https://github.com/stonega/cusco/compare/v0.5.48...v0.5.49
[0.5.48]: https://github.com/stonega/cusco/compare/v0.5.47...v0.5.48
[0.5.47]: https://github.com/stonega/cusco/compare/v0.5.46...v0.5.47
[0.5.46]: https://github.com/stonega/cusco/compare/v0.5.45...v0.5.46
[0.5.45]: https://github.com/stonega/cusco/compare/v0.5.44...v0.5.45
[0.5.44]: https://github.com/stonega/cusco/compare/v0.5.43...v0.5.44
[0.5.43]: https://github.com/stonega/cusco/compare/v0.5.42...v0.5.43
[0.5.42]: https://github.com/stonega/cusco/compare/v0.5.41...v0.5.42
[0.5.41]: https://github.com/stonega/cusco/compare/v0.5.40...v0.5.41
[0.5.40]: https://github.com/stonega/cusco/compare/v0.5.39...v0.5.40
[0.5.39]: https://github.com/stonega/cusco/compare/v0.5.38...v0.5.39
[0.5.38]: https://github.com/stonega/cusco/compare/v0.5.37...v0.5.38
[0.5.37]: https://github.com/stonega/cusco/compare/v0.5.36...v0.5.37
[0.5.36]: https://github.com/stonega/cusco/compare/v0.5.35...v0.5.36
[0.5.35]: https://github.com/stonega/cusco/compare/v0.5.34...v0.5.35
[0.5.34]: https://github.com/stonega/cusco/compare/v0.5.33...v0.5.34
[0.5.33]: https://github.com/stonega/cusco/compare/v0.5.32...v0.5.33
[0.5.32]: https://github.com/stonega/cusco/compare/v0.5.31...v0.5.32
[0.5.31]: https://github.com/stonega/cusco/compare/v0.5.30...v0.5.31
[0.5.30]: https://github.com/stonega/cusco/compare/v0.5.29...v0.5.30
[0.5.29]: https://github.com/stonega/cusco/compare/v0.5.28...v0.5.29
[0.5.28]: https://github.com/stonega/cusco/compare/v0.5.27...v0.5.28
[0.5.27]: https://github.com/stonega/cusco/compare/v0.5.26...v0.5.27
[0.5.26]: https://github.com/stonega/cusco/compare/v0.5.25...v0.5.26
[0.5.25]: https://github.com/stonega/cusco/compare/v0.5.24...v0.5.25
[0.5.24]: https://github.com/stonega/cusco/compare/v0.5.23...v0.5.24
[0.5.23]: https://github.com/stonega/cusco/compare/v0.5.22...v0.5.23
[0.5.22]: https://github.com/stonega/cusco/compare/v0.5.21...v0.5.22
[0.5.21]: https://github.com/stonega/cusco/compare/v0.5.20...v0.5.21
[0.5.20]: https://github.com/stonega/cusco/compare/v0.5.19...v0.5.20
[0.5.19]: https://github.com/stonega/cusco/compare/v0.5.18...v0.5.19
[0.5.18]: https://github.com/stonega/cusco/compare/v0.5.17...v0.5.18
[0.5.17]: https://github.com/stonega/cusco/compare/v0.5.16...v0.5.17
[0.5.16]: https://github.com/stonega/cusco/compare/v0.5.15...v0.5.16
[0.5.15]: https://github.com/stonega/cusco/compare/v0.5.14...v0.5.15
[0.5.14]: https://github.com/stonega/cusco/compare/v0.5.13...v0.5.14
[0.5.13]: https://github.com/stonega/cusco/compare/v0.5.12...v0.5.13
