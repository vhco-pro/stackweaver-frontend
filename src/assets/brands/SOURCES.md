<!-- Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details. -->
# Brand logos

Logos shown next to documentation headings, page titles, sidebar entries and overview cards. The
registry that maps names to these files is `src/lib/brands.ts`. A `-dark` file is the variant for the
dark theme, used where the light artwork would disappear on a dark background.

Each logo is a trademark of its owner and is used only to refer to that product. Which logos a public
page may show is decided per brand by the owner's published policy, recorded in
`docs/internal/research/brand-logo-usage-policies.md` and applied through each brand's `usage`.
Terraform is deliberately absent: Stackweaver runs OpenTofu.

| File | Source | License of the artwork file |
|------|--------|-----------------------------|
| `opentofu.svg`, `opentofu-dark.svg` | [opentofu/brand-artifacts](https://github.com/opentofu/brand-artifacts), `symbol-only/transparent/SVG` on-light and on-dark | Project brand artifacts |
| `zitadel.svg`, `zitadel-dark.svg` | [zitadel/zitadel](https://github.com/zitadel/zitadel), `apps/login/public/logo/zitadel-logo-solo-*design.svg` | Apache-2.0 repository |
| `azure.svg`, `azure-devops.svg` | Microsoft [Azure architecture icons](https://learn.microsoft.com/en-us/azure/architecture/icons/) V25: `10018-icon-service-Azure-A.svg`, `10261-icon-service-Azure-DevOps.svg`, unmodified | Microsoft icon terms: documentation, diagrams and training only |
| `microsoft-entra.svg` | Microsoft [Entra architecture icons](https://learn.microsoft.com/en-us/entra/architecture/architecture-icons), October 2023: `Microsoft Entra ID color icon.svg`, unmodified | Microsoft icon terms, not in marketing |
| `ansible.svg`, `flux.svg` | [simple-icons](https://github.com/simple-icons/simple-icons) 16.38.0, in the brand colour it records | CC0-1.0 |
| `claude.svg` | Anthropic [press kit](https://www.anthropic.com/press-kit), `Claude logos/3 Claude Spark/SVG` (Claude Spark, Clay), unmodified | Anthropic trademark guidelines: prior approval |
| `openai.svg`, `openai-dark.svg` | OpenAI [brand page](https://openai.com/brand/) logo kit `openai-logos.zip`, Blossom black and white; viewBox cropped to the mark's bounds, paths unchanged | OpenAI brand guidelines: permission and co-brand approval |
| `cursor.svg`, `cursor-dark.svg` | Cursor [brand page](https://cursor.com/brand) asset kit, `General Logos/Cube/SVG` CUBE_2D_LIGHT and CUBE_2D_DARK, unmodified | Cursor brand page: no conditions published |
| `perplexity.svg`, `perplexity-dark.svg` | Perplexity [brand hub](https://www.perplexity.ai/hub/brand), `perplexity-symbol-offblack.svg` and `-offwhite.svg`; viewBox cropped to the mark's bounds, paths unchanged | Brand hub: no third-party terms published |
| `windsurf.svg`, `windsurf-dark.svg` | Windsurf [brand page](https://windsurf.com/brand), `windsurf-black-symbol.svg` and `windsurf-white-symbol.svg`; viewBox cropped to the mark's bounds, paths unchanged | Windsurf brand guidelines: a mockup for uses not covered |
| `cline.svg`, `cline-dark.svg` | Cline [brand page](https://cline.bot/brand) kit, `General Logos/Bot/SVG/BOT_LIGHT.svg` and `BOT_DARK.svg`; viewBox cropped to the mark's bounds, paths unchanged | Brand page: no conditions published |
| `cdk-terrain.svg`, `cdk-terrain-dark.svg` | [cdktn.io](https://cdktn.io/) `brand/mark/sunny-light.svg` and `sunny-dark.svg`, unmodified | CDK Terrain project mark, backed by the Open Constructs Foundation: no usage conditions published |
| All other files | [gilbarbara/logos](https://github.com/gilbarbara/logos) via `@iconify-json/logos` 1.2.20 | CC0-1.0 |

Dark variants of AWS, GitHub, Helm, Okta, Auth0 and Vault recolour the dark parts of the light
artwork to white or the brand's on-dark colour; the light Vault file uses HashiCorp's black mark for
light backgrounds.
