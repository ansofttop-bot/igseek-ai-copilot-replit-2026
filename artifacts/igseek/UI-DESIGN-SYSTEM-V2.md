# iGseek component system — v2

This design pass extends the ambient editorial redesign (PR #17). It uses original local components rather than installing or copying multiple UI kits.

## Catalog assessment

| Projects | Decision for iGseek |
| --- | --- |
| [Magic UI](https://github.com/magicuidesign/magicui), [React Bits](https://github.com/DavidHDev/react-bits), [Motion Primitives](https://github.com/ibelick/motion-primitives) | Adopt the bento hierarchy, spotlight concept and short coordinated transitions. Retain the existing shader and write local decorative art. |
| [shadcn/ui](https://github.com/shadcn-ui/ui), [Radix](https://github.com/radix-ui/primitives), [Lucide](https://github.com/lucide-icons/lucide), [Motion](https://github.com/motiondivision/motion) | Keep the installed primitives and icon/motion libraries. No migration of dialogs, authentication or router. |
| [HeroUI](https://github.com/heroui-inc/heroui), [Mantine](https://github.com/mantinedev/mantine), [Mantine UI](https://github.com/mantinedev/ui.mantine.dev), [MUI](https://github.com/mui/material-ui), [Ant Design](https://github.com/ant-design/ant-design), [Chakra UI](https://github.com/chakra-ui/chakra-ui) | Useful SaaS patterns, but another runtime component system would duplicate the existing foundation. |
| [Base UI](https://base-ui.com), [React Aria / Spectrum](https://github.com/adobe/react-spectrum) | Useful accessibility references; preserve Radix and native semantics rather than replacing working primitives. |
| [Anime.js](https://github.com/juliangarnier/anime), [AutoAnimate](https://github.com/formkit/auto-animate), [Iconify](https://github.com/iconify/iconify) | Not installed: Motion and Lucide already cover current requirements. |
| [Open Props](https://github.com/argyleink/open-props), [Style Dictionary](https://github.com/style-dictionary/style-dictionary), [Tokens Studio](https://github.com/tokens-studio/figma-plugin) | Local semantic CSS variables now; cross-platform token pipelines only when needed. |
| [Penpot](https://github.com/penpot/penpot), [Storybook](https://github.com/storybookjs/storybook) | Future design review / isolated component testing; not added to the production bundle. |
| [Nuxt UI](https://github.com/nuxt/ui), [shadcn-vue](https://github.com/unovue/shadcn-vue), [Reka UI](https://github.com/unovue/reka-ui), [Vuetify](https://github.com/vuetifyjs/vuetify), [PrimeVue](https://github.com/primefaces/primevue) | Vue-specific; no reason to port this React application. |
| [Web Awesome](https://github.com/shoelace-style/webawesome), [Shoelace](https://github.com/shoelace-style/shoelace), [Pico CSS](https://github.com/picocss/pico), [Aceternity UI](https://ui.aceternity.com) | Additional references only; avoid competing styling or custom-element systems. Verify per-component licensing before copying any upstream source. |

The primary sources reviewed for this pass were Magic UI's registry/recipes, React Bits' component catalog, Motion Primitives' README, shadcn's Radix registry, Radix accessibility docs, Open Props and Motion docs. Other catalog entries were screened by framework and role, not exhaustively audited.

## Implementation
- FeatureBento: seven capability tiles, six-column desktop grid, two-column tablet and one-column phone; native buttons for existing Engine/Wave/Models navigation, informational articles for the other capabilities.
- HeroChatPreview: selectable existing examples, motion indicator, stop rotation offscreen or while tab is hidden, disable automatic rotation for reduced motion.
- Workspace: remove redundant welcome fog/rays/noise layers on web; retain existing composer handlers, native shell layout, and starter actions.
- Semantic tokens: spacing, radius, border, motion; theme colors remain controlled by existing variables.
- No new package, lockfile, backend, routing or build changes.

## QA checklist (not yet executed)
Run from repository root:
```sh
pnpm --filter @workspace/igseek run typecheck
pnpm --filter @workspace/igseek run test:ux
pnpm --filter @workspace/igseek run build
```
Manual review: 320/390/768/1024/1440 px, dark/light/custom accent, translated long text, RTL, keyboard focus, reduced motion, disabled WebGL, screen-reader selection, pause/next/example controls, existing navigation and prompt submission, Android WebView and soft keyboard. Confirm Vercel preview before merge. Local network DNS blocked git access, so these checks are not claimed as passed.
