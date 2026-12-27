# Interface Surface Materials — Visual Reference

This collection is about the **material and finish of the interface itself**: what the page, panels, cards, controls and overlays look and feel like. It is not a collection of layouts or component patterns.

Images are embedded from their original public sources. This file references the original images rather than re-hosting their binary files.

## 1. Matte dark surfaces

A restrained, non-glossy base material. The surface is opaque; depth comes from small changes in brightness, spacing, fine borders and carefully controlled elevation.

![Halo dark design system](https://storage.uiverse.io/design-systems/halo/images/2026-05-25T19-30-14-162Z/cover.png)

Source: [Uiverse — Halo Dark Design System](https://uiverse.io/design/)

![Dark surface elevation layers](https://cdn-images-1.medium.com/v2/resize%3Afit%3A1600/1%2AVxFlQP8FhIspsx410ZsLcQ.png)

Source: [Muzli — Dark Mode Design Systems](https://muz.li/blog/dark-mode-design-systems-a-complete-guide-to-patterns-tokens-and-hierarchy/)

**Material cues:** near-black or charcoal base, low-gloss finish, subtle tonal steps, 1px hairlines, minimal shadow. Avoid making every card a visibly raised tile.

## 2. Mica — softly tinted opaque material

Mica is not clear glass. It is an opaque or mostly opaque surface that can pick up a subtle tint from the background while keeping content readable.

![Mica material in dark and light modes](https://fluent2.microsoft.design/_image?f=png&h=940&href=https%3A%2F%2Ffluent2websitecdn.azureedge.net%2Fcdn%2Fdesignlanguage-material-mica-01.pb5eTBl_.webp&w=1536)

Source: [Microsoft Fluent 2 — Material](https://fluent2.microsoft.design/material) · [Microsoft Learn — Mica](https://learn.microsoft.com/en-us/windows/apps/design/style/mica)

**Material cues:** quiet background tint, restrained color pickup, low transparency, clean text contrast. Useful for the persistent app shell or broad background planes.

## 3. Acrylic / frosted glass

Acrylic is a translucent, frosted surface that blurs what sits behind it. It is especially suitable for temporary floating layers such as menus, popovers and flyouts.

![Acrylic material in dark and light modes](https://fluent2.microsoft.design/_image?f=png&h=940&href=https%3A%2F%2Ffluent2websitecdn.azureedge.net%2Fcdn%2Fdesignlanguage-material-acrylic-02.D7f1a5gm.webp&w=1536)

Source: [Microsoft Fluent 2 — Material](https://fluent2.microsoft.design/material) · [Microsoft Learn — Acrylic](https://learn.microsoft.com/en-us/windows/apps/design/style/acrylic)

![Dark acrylic app surface](https://learn.microsoft.com/de-de/windows/apps/design/style/images/app-acrylic-dark-theme.png)

Source: [Microsoft Learn — Acrylic material](https://learn.microsoft.com/en-us/windows/apps/design/style/acrylic)

**Material cues:** translucent tinted fill, background blur, subtle grain, thin light edge, soft contained shadow. Avoid stacking several strong acrylic layers over one another.

## 4. Glassmorphism — visible translucency

![Dark glassmorphism dashboard](https://habrastorage.org/r/w780/getpro/habr/upload_files/39d/d4c/43c/39dd4c43c80195ff429abec3ccedf9d9.png)

Source: [Habr — Glassmorphism поверх shadcn/ui](https://habr.com/ru/articles/979046/)

![Dark glassmorphism dashboard panels](https://cdn.dribbble.com/userupload/43617017/file/original-de4994cd5fa8d615c0999755f08e9ac4.png?resize=%7Bwidth%7Dx%7Bheight%7D&vertical=center)

Source: [Dribbble — Versa UI Glassmorphism Theme](https://dribbble.com/shots/26121306-Projects-Page-Versa-UI-Glassmorphism-Theme)

**Material cues:** visible background through a tinted panel, blur, fine border, restrained shadow and layered depth. Works best where there is something attractive but non-distracting behind the panel.

## 5. Liquid Glass — reflective and refractive glass

Unlike classic glassmorphism, Liquid Glass aims to behave more like a clear optical material: edge highlights, reflections, refraction and subtle changes with movement.

![Liquid Glass sidebar material](https://cdn.dribbble.com/userupload/49054157/file/still-89c534850037ce37ca1b381df626d5dd.png?resize=966x682)

Source: [Dribbble — Liquid Glass Effect Sidebar UI](https://dribbble.com/shots/27739956-Liquid-Glass-Effect-Sidebar-UI-Design)

![Glassmorphism versus Liquid Glass](https://www.setproduct.com/blog/assets/liquid-glass-vs-glassmorphism/liquid-glass-refraction-vs-blur.webp)

Source: [Setproduct — Liquid Glass vs Glassmorphism](https://www.setproduct.com/blog/liquid-glass-vs-glassmorphism)

**Material cues:** crisp specular edges, selective refraction, controlled highlights, subtle depth. Use selectively on small controls or special floating surfaces rather than making the entire app look like a glass sculpture.

## 6. Ambient light and restrained glow

![Dark inspector panels with ambient glow](https://cdn.dribbble.com/userupload/47051805/file/9ba9912a56e821e894635887a89021e5.jpg?resize=400x0)

Source: [Dribbble — Inspector UI](https://dribbble.com/search/inspector-ui)

**Material cues:** a faint local glow behind an active surface, soft gradient tint, dark neutral surroundings. Glow should support focus or state, not become a permanent neon outline around every component.

## 7. Fine grain / noise

Fine grain is a very subtle texture placed over a flat surface. It can stop large dark areas from looking sterile without adding another visible UI layer.

Reference: [Surface Grain — ericts/ui](https://ui.ericts.com/docs/surface-grain)

**Material cues:** extremely low-contrast, fine and consistent grain; no obvious speckles, paper texture or noisy gradients. Keep it below text and controls in the visual hierarchy.

## 8. Soft UI / neumorphism

![Neumorphism surface example](https://uilingo.dev/styles/neumorphism/)

Source: [UI Lingo — Neumorphism](https://uilingo.dev/styles/neumorphism/)

**Material cues:** one continuous surface, inset and raised shadows, tactile controls. Treat as a secondary reference only: it can reduce contrast and make controls harder to distinguish in a dense AI workspace.

---

## Recommended material direction for IGseek

A **matte ambient base with restrained acrylic overlays** is the strongest starting point:

1. **Main canvas:** deep matte charcoal, not pure black; subtle tonal variation and optional very fine grain.
2. **Persistent panels:** mostly opaque, slightly lifted surfaces with quiet borders. Keep the chat readable and visually calm.
3. **Floating menus and dialogs:** dark acrylic with controlled blur, a thin edge highlight and a soft shadow.
4. **Buttons and chips:** satin/matte finish by default; reserve translucent glass for selected or floating states.
5. **Accent lighting:** small, localized ambient glow around active states only. Avoid broad neon gradients.
6. **Liquid Glass:** use as a selective accent, not as the universal material.

This keeps the interface premium and tactile without turning every surface into glossy glass.

## Material vocabulary

| Term | What it means | Best use |
|---|---|---|
| Solid / Matte | Opaque, non-reflective fill | Main canvas, cards, dense content |
| Mica | Opaque, subtly background-tinted surface | App shell, persistent panels |
| Acrylic | Frosted translucent blur | Menus, popovers, temporary overlays |
| Glassmorphism | Visible translucent blur with a light edge | Floating cards and selected surfaces |
| Liquid Glass | Reflective / refractive optical material | Small signature controls and accents |
| Ambient | Localized light and color around a surface | Focus, active state, background atmosphere |
| Grain | Fine low-contrast surface texture | Large quiet surfaces |
