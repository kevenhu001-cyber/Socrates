# Provider marks

These symbols identify selectable API providers. Brand names and symbols are
the property of their respective owners. The marks do not indicate that
Socrates is affiliated with, endorsed by, or sponsored by those providers.

| Local asset | Source |
| --- | --- |
| `openai.svg`, `openai-dark.svg` | [OpenAI Design Guidelines](https://openai.com/brand/), official Blossom in black and white. Extracted the mark as an unchanged SVG path from the guideline illustration and adjusted its canvas. |
| `openrouter.svg`, `openrouter-dark.svg` | [OpenRouter brand assets](https://openrouter.ai/brand/), official current transparent Ink and Cloud glyphs. Removed the intrinsic size attributes; path geometry and paint unchanged. |
| `deepseek.svg`, `deepseek-dark.svg` | [DeepSeek official ICON.svg](https://github.com/deepseek-ai/awesome-deepseek-integration/blob/main/docs/_logo%20svg/ICON.svg) and [brand guidelines](https://github.com/deepseek-ai/awesome-deepseek-integration/blob/main/docs/_logo%20svg/guidelines.md). Preserved the whale’s path and blue paint; replaced the SVG class stylesheet with an equivalent `fill`. |
| All other marks | [LobeHub Lobe Icons](https://github.com/lobehub/lobe-icons/tree/979a584b5e04a0354532c3ec296092ce57d9a9c9), from [`@lobehub/icons-static-svg@1.107.0`](https://www.npmjs.com/package/@lobehub/icons-static-svg/v/1.107.0). See [MIT license notice](LICENSE.lobehub.txt). |

The LobeHub files keep the original drawings. Runtime-dependent
`currentColor` in the published SVGs is resolved to a neutral dark/light
foreground for use in HTML images; fixed brand colors retain their source
values. A few dark-background files use the source's alternate monochrome
variant when its primary color is insufficient against dark surfaces.
`siliconflow` is the Lobe Icons SiliconCloud mark. The MIT license notice
does not license third-party trademarks.

The SVGs are local, static, and non-interactive. They need no external
fonts, code, or requests.

Model-only marks (Claude, Gemma, Meta, Doubao, Cohere, Perplexity, Hunyuan, StepFun and Yi) use the pinned Lobe Icons dependency; original geometry retained, currentColor resolved per theme.
