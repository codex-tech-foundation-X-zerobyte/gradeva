# ADR 0001: One design system in cascade layers

**Status:** Accepted, 13 December 2026
**Deciders:** Okpala Samuel (owner)

## Context
The interface had three stylesheets stacked on each other (`styles.css`, a "soft theme" block inside it, and `theme.css`), so later files overrode earlier ones by accident of order. Every card carried a gradient strip, a hover lift and an entrance animation. The menu was 31 flat links with no groups, icons, collapse or log-out on desktop. The theme button floated over content. The heading font (Sora) has no naira sign, so money fell back to a system font. The owner rated the result 0/10.

## Decision
1. Replace all three with `src/styles/`, ordered by `@layer reset, tokens, base, shell, components, screens, site, print`. Order is declared once, so specificity fights stop.
2. Keep existing class names where they carry meaning (`card`, `btn`, `table`, `row`, `kpis`) so about 100 screens improve without being edited. Rename only what lied (`gold` is now `primary`).
3. Derive the action colour and active marker from the school's own brand colours (`--school-brand`, `--school-accent`) and keep Gradeva's chrome neutral, because each school is a tenant.
4. Put grouping and icons for the menu in `workspace/navMeta.ts`, separate from `NAV`, so routes, permissions and tests are untouched.
5. Use Bricolage Grotesque and Public Sans: both include the naira sign and tabular figures.

## Consequences
- Good: one place to change the look; dark mode and school branding come from tokens; menu is scannable and collapsible; money lines up in columns.
- Cost: tests must not use inline `style` attributes as selectors (one did, and was changed to a class).
- Risk: a school with a very light brand colour. `onColor()` picks a readable text colour, and dark mode lightens the colour, but a very pale brand will make a weak button.
- Follow-up done in the same change: every route and screen loads on demand (first load is about 30 to 40 percent smaller), and teachers' offline screens are prefetched so the service worker caches them.

## Figma
There is no Figma file. `docs/design-tokens.json` is the palette, radii, fonts and layout sizes exported in the Tokens Studio format (import it into Figma with the Tokens Studio plugin, themes Light and Dark). It is generated from `src/styles/tokens.css`; if the CSS changes, regenerate it. Colours the CSS derives with `color-mix()` (soft tints, the dark-mode brand colour) are deliberately left out, since Figma should derive them from the action colour the same way.
