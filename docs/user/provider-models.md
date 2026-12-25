# Provider Models

The default model catalog is managed in `data/model-catalog.v1.json`. This page
describes the bundled catalog; automatic updates can provide newer model records.

In **Settings → Providers → Model Catalog**, Automatic Updates checks the Cusco
GitHub repository after startup when due, then daily while the app is running.
Use **Refresh Now** to check immediately. Catalog Status shows the revision,
last successful check, and any download error. An offline or failed check keeps
the saved catalog; the app also bundles a fallback copy.

Catalog updates preserve credentials, custom endpoints, custom APIs, and valid
model selections. New recommendations apply when no explicit default is saved.
Running agent turns retain their original model configuration. If a selected
model is retired without a replacement, choose another model before sending.
Previously unrecorded parameters stay unknown until verified; a JSON entry does
not imply Cusco implements every capability described by a provider.

Provider credentials can use an API key or a supported account connection.
See [Provider authentication](provider-authentication.md) for setup, token
storage, subscription compatibility, and image-generation behavior.

Thinking levels are shown only when the selected provider and model support
them. If a chat's saved level is not supported by a newly selected model, Cusco
falls back to the model's configured default when available, then to `Auto`,
and finally to the model's first supported level. Models without thinking
support keep the chat picker disabled.

## Thinking Levels

| Level | Meaning |
|---|---|
| `Off` | Disable provider reasoning when the API supports disabling it. |
| `Minimal` | Smallest explicit thinking mode, currently used by Gemini 3.6 Flash and Gemini 3.5 Flash-Lite. |
| `Auto` | Let the provider choose its default thinking behavior. |
| `Low` | Request low reasoning effort or a low thinking budget. |
| `Medium` | Request medium reasoning effort or a medium thinking budget. |
| `High` | Request high reasoning effort or a high thinking budget. |
| `X-High` | Request extra-high reasoning effort when the provider supports it. |
| `Max` | Request maximum reasoning effort for quality-first workloads. |

## Built-In Models

| Provider | Default model | Models | Thinking levels |
|---|---|---|---|
| OpenAI | `gpt-5.6-sol` | `gpt-6.2-astra`, `gpt-6.2-sol` | `Auto`, `Low`, `Medium`, `High`, `X-High`, `Max` |
| OpenAI | `gpt-5.6-sol` | `gpt-6.1-terra`, `gpt-6-luna` | `Off`, `Auto`, `Low`, `Medium`, `High`, `X-High`, `Max` |
| OpenAI | `gpt-5.6-sol` | `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna` | `Off`, `Auto`, `Low`, `Medium`, `High`, `X-High`, `Max` |
| OpenAI | `gpt-5.6-sol` | `gpt-5.5`, `gpt-5.4-mini` | `Off`, `Auto`, `Low`, `Medium`, `High` |
| OpenAI | `gpt-5.6-sol` | `gpt-4.1` | None |
| Anthropic | `claude-sonnet-5` | `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-fable-5` | `Low`, `Medium`, `High`, `X-High`, `Max` |
| Anthropic | `claude-sonnet-5` | `claude-haiku-5-5`, `claude-opus-5`, `claude-sonnet-5` | `Off`, `Low`, `Medium`, `High`, `X-High`, `Max` |
| Anthropic | `claude-sonnet-5` | `claude-haiku-4-5` | `Off`, `Auto`, `Low`, `Medium`, `High` |
| Google Gemini | `gemini-4-neon` | `gemini-helium` | `Minimal`, `Low`, `Medium`, `High`, `X-High` |
| Google Gemini | `gemini-4-neon` | `gemini-4-neon`, `gemini-4-hydrogen` | `Low`, `Medium`, `High`, `X-High` |
| Google Gemini | `gemini-4-neon` | `gemini-4-carbon`, `gemini-4-argon`, `gemini-3.8-flash` | `Low`, `Medium`, `High` |
| Kimi | `kimi-k3.1-pro` | `kimi-k3.1-pro`, `kimi-k3.1-pro-highspeed` | `Low`, `High`, `Max` |
| Kimi | `kimi-k3.1-pro` | `kimi-k3` | `Max` |
| Kimi | `kimi-k3.1-pro` | `kimi-k2.7-code` | `Auto` |
| Kimi | `kimi-k3.1-pro` | `kimi-k2.6` | `Off`, `Auto` |
| DeepSeek | `deepseek-v4-pro` | `deepseek-v4-pro`, `deepseek-flash` | `Off`, `Low`, `High`, `Max` |
| Grok | `grok-4.7` | `grok-4.7`, `grok-4.6`, `grok-4.20-multi-agent` | `Low`, `Medium`, `High`, `X-High` |
| Grok | `grok-4.7` | `grok-4.5` | `Low`, `Medium`, `High` |
| Grok | `grok-4.7` | `grok-4.3` | `Off`, `Low`, `Medium`, `High` |
| Z.ai | `glm-5.3` | `glm-5.4`, `glm-5.3` | `Low`, `High`, `Max` |
| Z.ai | `glm-5.3` | `glm-5.3-flash`, `glm-5.3-flashx`, `glm-5.3-flashx-legal` | `Low`, `High`, `Max` |
| Z.ai | `glm-5.3` | `glm-5.2` | `Off`, `Auto`, `High`, `Max` |
| Z.ai | `glm-5.3` | `glm-5-turbo` | `Off`, `Auto` |
| Custom APIs | First discovered model | Discovered or user configured | None |

Built-in chat model lists are maintained in Cusco's GitHub catalog. Each built-in
provider's Endpoint row shows its active
URL and offers an edit action for advanced custom deployments. Custom
endpoints receive the provider API key and chat content, and may not provide
the compatibility, reliability, or experience of the official service. A
visible Reset action restores the provider's default official endpoint. Kimi
also keeps Global (`api.moonshot.ai`) and CN (`api.moonshot.cn`) as explicit
official choices; selecting either one exits custom-endpoint mode.

## Context Windows

The composer usage percentage uses these approximate maximum context windows
from the built-in model metadata.

| Provider | Model | Context window |
|---|---|---|
| OpenAI | `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna` | 1.05M tokens |
| OpenAI | `gpt-5.6-sol` | 1.05M tokens |
| OpenAI | `gpt-5.6-terra` | 1.05M tokens |
| OpenAI | `gpt-5.6-luna` | 1.05M tokens |
| OpenAI | `gpt-5.5` | 1M tokens |
| OpenAI | `gpt-5.4-mini` | 400K tokens |
| OpenAI | `gpt-4.1` | 1M tokens |
| Anthropic | `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` | 1M tokens |
| Anthropic | `claude-fable-5` | 1M tokens |
| Anthropic | `claude-opus-5` | 1M tokens |
| Anthropic | `claude-sonnet-5` | 1M tokens |
| Anthropic | `claude-haiku-4-5` | 200K tokens |
| Google Gemini | `gemini-4-carbon`, `gemini-4-neon`, `gemini-helium`, `gemini-4-hydrogen`, `gemini-4-argon`, `gemini-3.8-flash` | 1,048,576 tokens |
| Kimi | `kimi-k3.1-pro`, `kimi-k3.1-pro-highspeed` | 1,048,576 tokens |
| Kimi | `kimi-k3` | 1M tokens |
| Kimi | `kimi-k2.7-code` | 256K tokens |
| Kimi | `kimi-k2.6` | 256K tokens |
| DeepSeek | `deepseek-v4-pro` | 1M tokens |
| DeepSeek | `deepseek-flash` | 1M tokens |
| Grok | `grok-4.7`, `grok-4.6`, `grok-4.5` | 500K tokens |
| Grok | `grok-4.3`, `grok-4.20-multi-agent` | 1M tokens |
| Z.ai | `glm-5.4`, `glm-5.3` | 1M tokens |
| Z.ai | `glm-5.3-flash`, `glm-5.3-flashx`, `glm-5.3-flashx-legal` | 1M tokens |
| Z.ai | `glm-5.2` | 1M tokens |
| Z.ai | `glm-5-turbo` | 200K tokens |
| Custom APIs | Discovered or user configured | Unknown |

## Image Generation Models

Image generation models are configured separately from chat models. The
`image_gen` chat tool uses the standalone image generation provider and model
chosen in Settings, independent of the active conversation's chat provider. For
example, an OpenAI chat can generate images through Gemini when Gemini is the
selected image provider. Each custom API can also have manually entered image
models that use its OpenAI-compatible image generation endpoint.

| Provider | Default image model | Supported image models |
|---|---|---|
| OpenAI | `gpt-image-2` | `gpt-image-2.6-sunburst`, `gpt-image-2.6-flare`, `gpt-image-2` |
| Google Gemini | `gemini-nano-banana-2.1` | `gemini-nano-banana-3`, `gemini-nano-banana-2.1`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image` |
| Grok | `grok-imagine-image-2.0` | `grok-imagine-image-2.0`, `grok-imagine-image` |
| Z.ai | `glm-image` | `glm-image` |
| Custom APIs | None | User configured per endpoint |

## Provider Notes

- OpenAI normalizes the `gpt-5.6` alias to `gpt-5.6-sol`. GPT-6.2 Astra
  and Sol require reasoning. GPT-6.1 Terra and GPT-6 Luna also offer `Off`.
- Gemini migrates saved `gemini-3.5-flash`, `gemini-3.5-flash-lite`,
  `gemini-3.6-flash`, and `gemini-3.7-flash` IDs to `gemini-3.8-flash`,
  `gemini-3.1-pro` and `gemini-3.1-pro-preview` to `gemini-4-carbon`,
  and `gemini-3.1-flash-image` to `gemini-nano-banana-2.1`. Gemini 3.8
  Flash, Gemini Helium, and the Gemini 4 models have a 65,536-token synchronous
  output limit in Cusco. In Agent mode, built-in Gemini chat models can use Google
  Search and URL Context. Cusco shows provider tool activity and cited sources
  and preserves Gemini's server-tool context between turns. URL Context accepts
  up to 20 complete, publicly
  accessible URLs per request; private, local, authenticated, and paywalled
  URLs are not available to the provider tool.
- Claude Fable 5.2 and Opus 5.5 use always-on adaptive thinking. Opus 5.5
  and Haiku 5.5 default to `Medium` effort. Fable 5.2 and Sonnet 5.5 default
  to `High`. Cusco sends adaptive thinking effort in `output_config`.
  Haiku 4.5 uses manual extended-thinking budgets.
- Kimi K3.1 Pro and its high-speed variant support image input and always-on
  thinking, with `Max` as the default. Cusco defaults to 131,072 output
  tokens per request for both. Kimi K3 is always-on and exposes `Max`
  only. Cusco sends K3 reasoning effort in `reasoning_effort` and its output
  limit in `max_completion_tokens`. Kimi restricts K2.7 Code and K2.6 to
  accounts registered before November 1, 2026, and expects to retire them in
  late December.
- DeepSeek uses `deepseek-v4-pro` as its default and offers `deepseek-flash`
  (currently DeepSeek V4.1 Flash). Both models use the Responses API, have a
  1M-token context window and 384K maximum output, support `Off`, `Low`, `High`,
  and `Max` reasoning, and default to `High`. Flash accepts text plus JPEG,
  PNG, GIF, and WebP images and produces text; Pro remains text-only.
  The retired `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` IDs resolve
  to `deepseek-flash` in saved selections and discovery results, without duplicate
  picker entries. Older unsupported IDs such as `deepseek-v3` are ignored.
  Flash uses Cusco's configured search fallback because DeepSeek ignores native
  Responses tools such as `web_search`. Cusco preserves reasoning and
  function-call history between stateless requests.
  Flash's verified parameter metadata includes temperature (0–2, non-thinking
  only), top-p (0.95–1, effective in thinking mode), and tool-choice strings.
  Parallel tool calling is always enabled by the API; its control is ignored.
  See [DeepSeek models](https://api-docs.deepseek.com/quick_start/pricing),
  [vision](https://api-docs.deepseek.com/guides/vision), and
  [Responses compatibility](https://api-docs.deepseek.com/guides/responses_api).
- Grok defaults to `grok-4.7`. Grok 4.7, 4.6, and 4.5 default to `High`
  reasoning and have a 500K-token context window. `grok-4.20-multi-agent`
  coordinates 4 parallel agents at `Low` or `Medium` reasoning effort and 16
  agents at `High` or `X-High`. Retired chat slugs (`grok-3`, `grok-4-0709`,
  `grok-4-fast-*`, `grok-4-1-fast-*`) resolve to `grok-4.3`, `grok-code-fast-1`
  and `grok-build-0.1` resolve to `grok-4.5`, and saved
  `grok-imagine-image-quality` and `grok-imagine-image-pro` selections resolve
  to `grok-imagine-image-2.0`, which defaults to `low` quality in Cusco to match
  xAI's redirect.
- GLM-5.4, GLM-5.3, and the GLM-5.3 Flash family use always-on thinking and
  default to `Max`. GLM-5.4 and the Flash family have a 131,072-token maximum
  output, accept images in Cusco, and stream tool calls. GLM-5.4's native
  video and file inputs are not available in Cusco. GLM-5.2 supports explicit
  `High` and `Max` reasoning effort. GLM-5 Turbo offers thinking on/off.
- Each entry in the Custom APIs list uses the generic OpenAI-compatible chat
  completions adapter and keeps its own endpoint, models, default selection, and
  Secret Service API key. Cusco fetches models from `GET /models` when an entry
  is added or refreshed; manual model IDs remain available for services that do
  not expose discovery. Custom API models do not have built-in thinking metadata.
  Custom image models are entered manually per endpoint and use its configured
  base URL with an OpenAI-compatible image generation request.

## Constrained Provider Details

| Provider | Model | Details | Thinking levels |
|---|---|---|---|
| Anthropic | `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5` | 1M-token context and 128K-token output limit. | `Low`, `Medium`, `High`, `X-High`, `Max` |
| Anthropic | `claude-haiku-5-5` | Fast model for high-volume tasks. 1M-token context and 128K-token output limit. | `Off`, `Low`, `Medium`, `High`, `X-High`, `Max` |
| Anthropic | `claude-fable-5` | Next-generation intelligence for long-running agents. Context 1M. | `Low`, `Medium`, `High`, `X-High`, `Max` |
| Anthropic | `claude-opus-5` | For complex agentic coding and enterprise work. Context 1M. | `Off`, `Low`, `Medium`, `High`, `X-High`, `Max` |
| Anthropic | `claude-sonnet-5` | The best combination of speed and intelligence. Context 1M. | `Off`, `Low`, `Medium`, `High`, `X-High`, `Max` |
| Anthropic | `claude-haiku-4-5` | Fastest Claude model with near-frontier intelligence. Context 200K. | `Off`, `Auto`, `Low`, `Medium`, `High` |
| Google Gemini | `gemini-4-carbon`, `gemini-4-argon` | Gemini 4 models for complex reasoning. | `Low`, `Medium`, `High` |
| Google Gemini | `gemini-4-neon`, `gemini-4-hydrogen` | Gemini 4 models for coding and agent workflows. | `Low`, `Medium`, `High`, `X-High` |
| Google Gemini | `gemini-helium` | Fast, efficient Gemini model for high-volume workloads, coding, agents, and everyday tasks. | `Minimal`, `Low`, `Medium`, `High`, `X-High` |
| Google Gemini | `gemini-3.8-flash` | Flash model for software engineering, agents, and enterprise workflows. | `Low`, `Medium`, `High` |
| Kimi | `kimi-k3.1-pro` | Kimi flagship model for coding, 3D creation, financial research, reasoning, and visual understanding. Context 1M. | `Low`, `High`, `Max` |
| Kimi | `kimi-k3.1-pro-highspeed` | Higher-throughput variant of Kimi K3.1 Pro. | `Low`, `High`, `Max` |
| Kimi | `kimi-k3` | Kimi flagship model for long-horizon coding, knowledge work, reasoning, and visual understanding. Context 1M. | `Max` |
| Kimi | `kimi-k2.7-code` | Kimi coding model with stronger long-context instruction following and higher coding task success. Context 256k. | `Auto` |
| Kimi | `kimi-k2.6` | Kimi intelligent multimodal model for agent, code, visual understanding, and general tasks with thinking and non-thinking modes. Context 256k. | `Off`, `Auto` |
| DeepSeek | `deepseek-v4-pro` | DeepSeek reasoning-capable model. | `Off`, `Low`, `High`, `Max` |
| DeepSeek | `deepseek-flash` | DeepSeek V4.1 Flash model with text and image input. | `Off`, `Low`, `High`, `Max` |
| Grok | `grok-4.7` | xAI flagship for coding, agent workflows, and knowledge work. | `Low`, `Medium`, `High`, `X-High` |
| Grok | `grok-4.6` | xAI frontier model for coding, agentic tasks, and knowledge work. | `Low`, `Medium`, `High`, `X-High` |
| Grok | `grok-4.5` | xAI Grok model for frontier chat, coding, and agentic work. | `Low`, `Medium`, `High` |
| Grok | `grok-4.3` | xAI Grok text and vision model with a 1M token context window. | `Off`, `Low`, `Medium`, `High` |
| Grok | `grok-4.20-multi-agent` | xAI multi-agent deep research model coordinating 4 or 16 parallel agents. | `Low`, `Medium`, `High`, `X-High` |
| Z.ai | `glm-5.4` | Z.ai flagship multimodal model for coding, reasoning, and long-horizon tasks. | `Low`, `High`, `Max` |
| Z.ai | `glm-5.3` | Z.ai model for complex coding and long-horizon agent tasks. | `Low`, `High`, `Max` |
| Z.ai | `glm-5.3-flash` | Z.ai cost-efficient native multimodal model for coding, agentic work, and visual understanding. | `Low`, `High`, `Max` |
| Z.ai | `glm-5.3-flashx`, `glm-5.3-flashx-legal` | Higher-throughput Flash model and its legal research variant. | `Low`, `High`, `Max` |
| Z.ai | `glm-5.2` | Z.ai flagship model for coding and agent applications. | `Off`, `Auto`, `High`, `Max` |
| Z.ai | `glm-5-turbo` | Z.ai faster GLM-5 series model optimized for agent workflows. | `Off`, `Auto` |

## References

- Claude model overview: https://platform.claude.com/docs/en/about-claude/models/overview
- Claude adaptive thinking: https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking
- Claude effort levels: https://platform.claude.com/docs/en/build-with-claude/effort
- Claude extended thinking: https://platform.claude.com/docs/en/build-with-claude/extended-thinking
- Kimi K3.1 Pro quickstart: https://platform.kimi.ai/docs/guide/kimi-k3-1-pro-quickstart
- Kimi pricing and context windows: https://platform.kimi.ai/docs/pricing/chat
- Kimi K3 quickstart: https://platform.kimi.ai/docs/guide/kimi-k3-quickstart
- Gemini model catalog: https://aistudio.google.com/docs/models
- Gemini Helium model: https://aistudio.google.com/docs/models/gemini-helium
- Gemini model deprecations: https://aistudio.google.com/docs/deprecations
- Gemini latest model guide: https://ai.google.dev/gemini-api/docs/latest-model
- Gemini thinking guide: https://ai.google.dev/gemini-api/docs/thinking
- Gemini URL Context: https://ai.google.dev/gemini-api/docs/generate-content/url-context
- Gemini tool combinations: https://ai.google.dev/gemini-api/docs/generate-content/tool-combination
- Gemini image generation guide: https://ai.google.dev/gemini-api/docs/image-generation
- OpenAI model catalog: https://developers.openai.com/api/docs/models
- OpenAI GPT-6.2 model guidance: https://developers.openai.com/api/docs/guides/latest-model
- OpenAI image generation guide: https://developers.openai.com/api/docs/guides/images-vision
- DeepSeek Responses API guide: https://api-docs.deepseek.com/guides/responses_api
- DeepSeek Responses API reference: https://api-docs.deepseek.com/api/create-response
- DeepSeek Vision guide: https://api-docs.deepseek.com/guides/vision
- DeepSeek models and pricing: https://api-docs.deepseek.com/quick_start/pricing
- DeepSeek thinking mode: https://api-docs.deepseek.com/guides/thinking_mode
- xAI models overview: https://docs.x.ai/developers/models
- xAI reasoning guide: https://docs.x.ai/developers/model-capabilities/text/reasoning
- xAI multi-agent research guide: https://docs.x.ai/developers/model-capabilities/text/multi-agent
- xAI model retirement guide: https://docs.x.ai/developers/migration/may-15-retirement
- xAI chat completions API: https://docs.x.ai/developers/rest-api-reference/inference/chat
- xAI Grok 4.6 developer guide: https://docs.x.ai/developers/grok-4-6
- xAI Grok 4.6 announcement: https://x.ai/news/grok-4-6
- xAI Grok 4.7 developer guide: https://docs.x.ai/developers/grok-4-7
- xAI image model migration: https://docs.x.ai/developers/migration/imagine-image-quality-nov-2
- xAI image generation API: https://docs.x.ai/developers/rest-api-reference/inference/images
- xAI model listing API: https://docs.x.ai/developers/rest-api-reference/inference/models
- Z.ai GLM-5.4 guide: https://docs.z.ai/guides/llm/glm-5.4
- Z.ai GLM-5.3-Flash announcement: https://z.ai/blog/glm-5.3-flash
- Z.ai GLM-5.3-Flash guide: https://docs.z.ai/guides/vlm/glm-5.3-flash
- Z.ai GLM-Image guide: https://docs.z.ai/guides/image/glm-image
- Z.ai image generation API: https://docs.z.ai/api-reference/image/generate-image
- Z.ai GLM-5-Turbo guide: https://docs.z.ai/guides/llm/glm-5-turbo
- Z.ai GLM-5.3 announcement and API changes: https://z.ai/blog/glm-5.3
- Z.ai thinking parameter overview: https://docs.z.ai/guides/overview/concept-param
