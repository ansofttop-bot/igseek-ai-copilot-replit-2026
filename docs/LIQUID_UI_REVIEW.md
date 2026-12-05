# Liquid-inspired UI review

## Scope

This first stage adds original CSS treatments, not the four upstream libraries. No upstream shaders or implementation code are copied. The backend, authentication, chat transport, native Expo UI, package.json and bun.lock are unchanged.

## References and decisions

- https://github.com/pmndrs/react-three-fiber : React renderer for Three.js. The project uses React 19, so a future integration must use Fiber 9, not Fiber 8. Defer this dependency until a concrete 3D scene is required. Use lazy loading, capped pixel density, an error boundary and on-demand rendering where possible.
- https://github.com/dashersw/liquid-glass-js : useful edge/rim/tint visual model. Inspected container.js: it captures document.body through html2canvas, retains a shared page snapshot, creates WebGL resources for containers and attaches scroll listeners without a matching disposal method in this class. Do not mount it indiscriminately around streaming chat controls. The CSS treatment is not equivalent to shader refraction.
- https://github.com/ruucm/shadergradient : ShaderGradient and ShaderGradientCanvas offer configurable animated 3D gradients with Fiber/Three peer dependencies. A genuine integration needs compatible dependencies, a regenerated lockfile, a CSS fallback and device testing. This stage uses CSS gradients instead, with no claim of shader parity.
- https://github.com/paper-design/liquid-logo : liquid-metal visual reference. The inspected LICENSE is PolyForm Shield 1.0.0 with a noncompetition condition, not MIT. No Paper source or shader is included. This is not a legal determination about every possible use.

## Existing implementation findings

The later rules in src/styles.css disable backdrop filtering and shadows on existing glass classes with !important. Some of these overrides use --color-card, which maps to --card; no --card declaration was present in the inspected root/light/dark theme definitions. The new isolated stylesheet uses the existing --surface token and scoped specificity to override the flat surface rules.

## Implemented behavior

- A height-preserving visual shell scopes the new overrides.
- Existing glass cards/composer get theme-aware surfaces and a subtle edge highlight.
- Desktop backdrop filtering uses feature detection; narrow screens use opaque surfaces.
- Existing logo masks receive an original CSS metallic gradient; marks inside navigation, links and buttons stay static and solid.
- Existing hero glow gets layered radial gradients.
- Decorative motion is enabled only for fine-pointer hover devices without reduced-motion preference.
- High-contrast and forced-color alternatives are supplied.
- No page snapshots, external scripts, additional network assets or new JavaScript animation loops are introduced.

## Validation status

Repository inspection and static review only. Type checking, test suite, production build, screenshots, runtime performance and device behavior were NOT executed or verified in this connector-only session. This change must not be described as a completed four-library integration or a verified redesign of every screen.

## Required validation

1. Run npm run lint, npm test and npm run build:vercel.
2. Check landing, login and chat in both themes at 320, 375, 768 and 1440 CSS pixels.
3. Check long Russian button/chip labels, keyboard focus, composer expansion and menu stacking.
4. Check reduced motion, increased contrast, forced colors and missing backdrop-filter support.
5. Check Android WebView/PWA and ensure existing install/offline indicators remain usable.
6. Compare scrolling and streaming responsiveness before and after the change on an actual mobile device.

## Rollback

Revert this commit to remove the visual shell and stylesheet import together. Do not rewrite published history: this repository is connected to Lovable.
