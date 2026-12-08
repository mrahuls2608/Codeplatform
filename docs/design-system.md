# Design System: CodePlatform

Last updated: 2026-12-08. This file defines the values. [components.md](components.md) uses them, and [ui-guidelines.md](ui-guidelines.md) says how to build screens with them.

## 1. Three styles, one system

| Style | Where | Feel | Theme |
| --- | --- | --- | --- |
| **Site** | Question list, mock setup and reports, profile, settings, company and admin pages | Clean and quiet | Light or dark |
| **Code** | Solving a question; mock, contest and hiring tests | Dark, dense, focused | Always dark |
| **Arena** | Contest pages, leaderboards, rankings | Bold and competitive | Light or dark, with a navy header band |

All three share spacing, components, status colors, icons and wording. Only surfaces, the accent and heading font change. The style is set once on the page layout with `data-style="site"`, `"code"` or `"arena"`.

## 2. Color

Components use the token names, never a hex value.

### Site

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | `#F6F7F9` | `#10151B` | Page |
| `surface` | `#FFFFFF` | `#182029` | Tables, forms, panels |
| `sunken` | `#ECEFF3` | `#222C37` | Table headers, hover, code in text |
| `line` | `#D5DAE1` | `#33404D` | Dividers |
| `control` | `#7A8594` | `#748496` | Borders of inputs and checkboxes |
| `text` | `#17202B` | `#E7ECF1` | Main text |
| `muted` | `#51606F` | `#A3B0BD` | Secondary text |
| `accent` | `#1B5CB8` | `#8AB8FF` | Links, main buttons, focus |
| `on-accent` | `#FFFFFF` | `#0D1A2B` | Text on accent |

### Code

| Token | Value |
| --- | --- |
| `bg` | `#0E1318` |
| `surface` | `#151C23` |
| `sunken` | `#1E2730` |
| `line`, `control`, `text`, `muted`, `accent`, `on-accent` | Same as Site dark |

### Arena

Arena uses the Site colors for content, plus a header band:

| Token | Value | Use |
| --- | --- | --- |
| `band` | `#14213A` | Header band behind the title, countdown and rank |
| `on-band` | `#FFFFFF` | Text on the band |
| `on-band-muted` | `#B9C6DC` | Secondary text on the band |
| `spark` | `#FFD23F` | Countdown, main button on the band, own rank |
| `on-spark` | `#14213A` | Text on spark |

`spark` is used only on the band, or as a background with `on-spark` text. As text on white it can't be read.

### Status

| Token | Light text / background | Dark text / background | Use |
| --- | --- | --- | --- |
| `success` | `#17693A` / `#E1F3E7` | `#7BD69A` / `#173425` | Accepted, Easy, paid, final |
| `warning` | `#85500A` / `#FCF0D9` | `#F0BF6A` / `#3A2C14` | Queued, running, Medium, provisional |
| `danger` | `#B3261E` / `#FCE8E6` | `#FF9E96` / `#43201F` | Wrong answer, Hard, errors, delete |
| `info` | `#1B5CB8` / `#E4EEFB` | `#8AB8FF` / `#1B304B` | Notes, upcoming, announcements |

### Contrast

Calculated with the WCAG formula. Text needs 4.5:1; input borders and focus need 3:1.

| Pair | Light | Dark |
| --- | --- | --- |
| `text` on `bg`, `surface`, `sunken`, lowest | 14.2 | 11.9 |
| `muted` on the same, lowest | 5.6 | 6.4 |
| `accent` on the same, lowest | 5.5 | 7.0 |
| `on-accent` on `accent` | 6.4 | 8.6 |
| `control` on the same, lowest | 3.2 | 3.7 |
| Status text on its background, lowest | 5.4 | 6.6 |
| `muted` in Code style, lowest | — | 6.8 |
| `on-band-muted` on `band` | 9.3 | 9.3 |
| `spark` with `band` | 11.1 | 11.1 |

`line` is decorative and has low contrast. Never use it as the only edge of a control.

## 3. Type

| Use | Font |
| --- | --- |
| Interface and reading | IBM Plex Sans |
| Code, values, timers | IBM Plex Mono |
| Arena headings | Archivo, 700 |

Fonts are hosted with the app. Only weights 400, 500 and 600 are loaded for Plex Sans, and 400 and 500 for Plex Mono.

| Token | Size / line height | Use |
| --- | --- | --- |
| `display` | 40 / 44 | Arena titles; 32 / 36 on phones |
| `title` | 28 / 36 | Page title |
| `heading` | 20 / 28 | Section heading |
| `body` | 16 / 24 | Reading, forms |
| `compact` | 14 / 20 | Tables, coding screen, controls |
| `small` | 13 / 18 | Hints and times |
| `code` | 14 / 21 | Editor and values; users can choose 12 to 20 |

- Question statements are `body`, at most 70 characters wide.
- Use tabular numbers for scores, times and ranks.
- Use sentence case. Avoid all capitals, apart from acronyms.

## 4. Space and shape

| Token | Value | Use |
| --- | --- | --- |
| `space-1` | 4 px | Icon and text |
| `space-2` | 8 px | Inside controls |
| `space-3` | 12 px | Table cells, dense panels |
| `space-4` | 16 px | Between fields, phone page edge |
| `space-6` | 24 px | Inside panels, desktop page edge |
| `space-8` | 32 px | Between groups |
| `space-12` | 48 px | Between sections |

| Token | Value | Use |
| --- | --- | --- |
| `radius-control` | 6 px | Buttons, inputs, badges |
| `radius-panel` | 8 px | Dialogs, panels |
| `border` | 1 px | Panels and controls |
| `shadow-float` | `0 8px 24px rgb(16 21 27 / 0.18)` | Menus and dialogs only |

Surfaces on the page are separated by color, space or a line, not by shadow. The Code style has square, touching panels with lines between them.

## 5. Sizes

| Item | Size |
| --- | --- |
| Button, input | 40 px high; 32 px in Code style and tables |
| Touch target | At least 44 px on touch screens, using space around smaller controls |
| Icon | 16 px with text, 20 px alone |
| Page width | 1,200 px; forms 640 px; Code style uses the full width |

| Breakpoint | Width |
| --- | --- |
| `sm` | 640 px |
| `md` | 900 px; the coding screen shows two columns from here |
| `lg` | 1,200 px |

## 6. Focus and motion

- **Focus:** a 2 px outline in `accent`, 2 px away from the control. On the band, use `spark`. Never remove it.
- **Motion:** 120 ms for hover and color, 180 ms for menus and dialogs, with `ease-out`.
- Leaderboard rows don't slide around; a changed row is tinted for 1 second.
- The countdown doesn't pulse or flash.
- With reduced motion, changes are instant.

## 7. Icons and star levels

- Lucide icons, 1.75 px lines. An icon goes with a label unless its meaning is universal, such as close or search, and then it has an accessible name.
- Star level is always a number with a star, such as "4 ★", in `text` color. Levels don't have their own colors, because seven shades are hard to tell apart.

## 8. In code

Tokens are CSS variables in `apps/web/src/ui/tokens.css` and are connected to Tailwind with `@theme inline`. Light and dark are separate blocks rather than `light-dark()`, because Tailwind's CSS compiler rewrites `light-dark()` in a way that resolves on `<html>`, which would break the always-dark Code style. A test checks that the two copies of the dark values match.

```css
:root,
[data-theme="light"] { --bg: #F6F7F9; --surface: #FFFFFF; --text: #17202B; --accent: #1B5CB8; }
[data-theme="dark"]  { --bg: #10151B; --surface: #182029; --text: #E7ECF1; --accent: #8AB8FF; }
[data-style="code"]  { --bg: #0E1318; --surface: #151C23; --text: #E7ECF1; --accent: #8AB8FF; }

@theme inline {
  --color-bg: var(--bg);
  --color-surface: var(--surface);
  --color-text: var(--text);
  --color-accent: var(--accent);
}
```

This is a short example; the real file has every token. The theme follows the device until the user chooses one. The Code style must set the dark value of every token, including status colors, even when the rest of the site is light.

A test calculates the contrast pairs above from the CSS file and fails if one drops below its limit.
