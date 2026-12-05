# Gustlog mobile design guide

How Gustlog should look and behave on a phone, and how we check it. The goal is a
**classic, clean mobile app**: a front-desk tool that disappears into the work.
Staff use it one-handed, between guests, often on a mid-range Android phone.

> A professional interface is not one with more animation or colour. It is one
> where people don't have to think about how to use it.

This guide turns that idea into rules we can check. The tokens live in
`frontend/src/index.css`; the building blocks live in `frontend/src/components/`.

---

## 1. Skills to install

These are Claude Code skills: packaged design rules that Claude follows while
building or reviewing UI. Each person who works on the UI installs them once, on
their own machine. Nothing here is a runtime dependency of the app.

### Required

| Skill | What it gives us | How to get it |
|---|---|---|
| **frontend-design** (Anthropic, official) | Intentional visual direction; avoids template look | In Claude Code: `/plugin` → marketplace `claude-plugins-official` → install `frontend-design` |
| **hallmark** (Nutlope, MIT) | A hard rule floor plus a linter (`sloplint`) and an **audit** mode that scores existing screens | `git clone https://github.com/Nutlope/hallmark` and copy `skills/hallmark/` to `~/.claude/skills/hallmark` |

### Recommended (cover the six principles one by one)

If your Claude account has the **vectorlab-ux-skills** and **design** plugins
enabled, they appear automatically; check with `/skills` in Claude Code.

| Principle | Skill(s) |
|---|---|
| Visual hierarchy | `vectorlab-ux-skills:typography`, `design:design-critique` |
| Spacing | `vectorlab-ux-skills:spacing`, `vectorlab-ux-skills:viewports` |
| Typography | `vectorlab-ux-skills:typography` |
| Consistency | `design:design-system`, `vectorlab-ux-skills:colour-palette`, `vectorlab-ux-skills:anti-slop` |
| Clear actions | `vectorlab-ux-skills:verbs`, `vectorlab-ux-skills:icon-buttons`, `design:ux-copy` |
| Information architecture | `vectorlab-ux-skills:page-patterns`, `vectorlab-ux-skills:surfaces` |
| States people actually hit | `vectorlab-ux-skills:loaders`, `empty-states`, `errors`, `forms`, `labels` |
| Motion and accessibility | `vectorlab-ux-skills:motion`, `reduced-motion`, `keyboard`, `design:accessibility-review` |
| Final check | `vectorlab-ux-skills:ux-audit`, then `/hallmark audit` |

### Optional

- **`puppeteer-core`** (`npm i -g puppeteer-core`) turns on Hallmark's render tier,
  which screenshots pages and checks contrast and layout in a real browser. Without
  it, the code check still runs.
- **Do not** run Hallmark's `install-hook.mjs` unless the whole team agrees: it
  edits your Claude `settings.json` to lint after every file write.

### How to run the checks

```bash
# Code check (no browser needed). Run from anywhere outside the repo so its
# .hallmark/ record folder does not land in git.
node ~/.claude/skills/hallmark/scripts/sloplint.mjs <repo>/frontend/src --genre modern-minimal --scope app

# Then the normal checks
cd frontend && npx tsc -b && npm test && npm run build
```

The target is **0 FAIL**. A REFLEX may be waived only with a written reason in the
stamp at the top of `index.css`.

---

## 2. The six principles, as Gustlog rules

### 2.1 Visual hierarchy: the important thing is seen first

- **One main action per screen**, in brand red (`Button` primary). Examples:
  Check out on a stay, Check in to 102 on the check-in bar, Clock in on the profile.
  Setup actions (Add room, Add staff member) are `secondary`, not red.
- **Red is reserved** for that one action, the active nav tab and notification
  counts. Names and amounts are ink. Red text reads as an error.
- **Numbers lead, labels follow.** A figure is set large in Manrope with
  `tabular`; its label sits under it in DM Sans, a step smaller (see the Reports
  figures card).
- **Status is said in words**, in a soft pill (`In-house`, `Overdue`,
  `Due out today`). No pulsing or decorative dots.

### 2.2 Spacing: consistent, never crowded

- Page gutter: **16px** on phones (`px-4`), 24px from `sm`.
- Rhythm on a 4/8 grid: 4, 8, 12, 16, 24, 32. Between sections: **24px** (`gap-6`).
  Inside a card: **16 to 20px** padding.
- Rows in a list: at least **56px** tall (tap target 44px or more).
- Content never hides under the bottom nav: `main` keeps `pb-32`, and a fade
  sits behind the floating nav.

### 2.3 Typography: size and weight carry importance

| Role | Font | Size / weight |
|---|---|---|
| Page title (h1) | Manrope | 26 to 28px, bold, `text-wrap: balance` |
| Section title (h2) | Manrope | 15 to 17px, bold |
| Body, inputs | DM Sans | 15 to 16px (inputs 16px on phones so iOS doesn't zoom) |
| Secondary text | DM Sans | 13px, `text-muted` |
| Figures (money, room numbers) | Manrope | bold, `tabular` |

Rules:
- **Sentence case everywhere.** No ALL-CAPS labels, no letter-spaced small caps,
  no eyebrow label above a heading.
- **No dot-joined strings** ("Deluxe · 2 adults · Due out…"). Use commas, or two
  short lines when the parts contain their own commas (dates).
- **Ranges use "to"**, not dashes: "5 Dec to 8 Dec".
- Code font (`font-mono`) only for codes such as receipt numbers and GSTINs,
  never for words like "On duty".
- Typographic apostrophes in visible copy: ’ not '.

### 2.4 Consistency: one system

- **Every colour and shadow is a token** in `@theme` (`index.css`). No hex values
  or `rgb()` inside components. Current shadow tokens: `--shadow-card`,
  `--shadow-pop`, `--shadow-float`, `--shadow-hairline`, `--shadow-raised`,
  `--shadow-tab`, `--shadow-bar`.
- **Surfaces:** white cards (`surface` utility or `Card`) on the soft `ivory`
  page. Depth, not outlines. One radius per level (`--radius-card` = 12px).
- **Components, not one-offs:** `Button`, `Field`, `Input`, `Select`, `Sheet`,
  `Card` (`ui.tsx`); `ListRow`, `ListGroup`, `SegmentedTabs`, `SearchBar`,
  `StayCard`, `Fab`, `SubPageHeader` (`mobile.tsx`); `RoleAvatar`,
  `PropertyLogo`. Two-option switches use `SegmentedTabs`, never underline tabs.
- **Same words for the same thing:** the nav says Home, Rooms, Bookings, Guests,
  More, and back links match ("← Home"). Money is `rupees(paise)`; summary figures
  use `rupeesWhole(paise)`.

### 2.5 Clear actions: people know what a tap does

- **Buttons start with a verb** and name the object: "Check in to 102",
  "Record payment", "Send welcome". Never OK, Submit or Proceed.
- Icon-only buttons have an `aria-label` (and a `title` on desktop).
- Destructive actions (void a payment, delete a room) confirm with the object's
  name, or offer undo.
- A tap gives feedback: `pressable` (scale on press) and `haptic()` on native.
- Motion only answers something the person did (a sheet sliding up, the
  Check in button shrinking while scrolling). Animate `transform` and `opacity`
  only; never `transition-all`, never width or height. Every animation has a
  `prefers-reduced-motion` fallback (global rule in `index.css`).

### 2.6 Information architecture: related things together

- **Bottom nav, five places at most:** Home, Rooms, Bookings, Guests, More.
  Everything else lives in More or Settings (`lib/menu.ts` is the single list).
- **Settings is a searchable list** of rows grouped as Property, Rooms & guests,
  Team & reports, Account; each row opens its own page with a back arrow.
- **Create and edit happen in a `Sheet`**, not a new page, unless the task is long
  (check-in).
- **A stay page reads top to bottom in order of use:** who and when, the main
  action, the guest and ID, messages, the bill.
- Every list or region that loads data has **four states**: loading (a skeleton
  shaped like the content), empty (what goes here and the action that fills it),
  error (what broke and a retry), and full.

---

## 3. Screen checklist

Before merging any UI change, walk each changed screen at **390 × 844** (phone)
and **1280 × 800** (desktop):

- [ ] One red action, and it is the right one
- [ ] No ALL CAPS, no eyebrows, no "·" strings, no dash ranges
- [ ] No hex or `rgb()` in the diff outside `index.css`
- [ ] Nothing scrolls sideways; nothing hides under the nav or the bottom bar
- [ ] Loading, empty and error states exist where data loads
- [ ] Back link and nav use the same words
- [ ] Tap targets 44px or more; inputs 16px on phones
- [ ] `sloplint` 0 FAIL; `tsc`, tests and build pass
- [ ] Checked as owner, front desk and housekeeping (each sees only what they may)

---

## 4. Audit history

| Date | Result | Notes |
|---|---|---|
| 2026-12-05 | Hallmark audit: **37 FAIL → 0 FAIL** | Removed 22 ALL-CAPS labels and 80 dot-joined strings; tokenised shadows and colours; Reports reworked (segmented control, one figures card, whole rupees); Profile restyled; Stay header split into two lines; pulsing dots removed; dash ranges now "to". Waived: 28b (live camera feed needs no poster), 64 (Void badge is already `font-sans`). |

## 5. Still to do

1. Choose the Home layout (concepts at `/preview/a`, `/b`, `/c`).
2. Check-in as clear steps (guest, ID, room, payment) with the summary bar kept.
3. Compact guest rows on Home (6 or 7 guests per screen instead of about 2½).
4. Pull to refresh, swipe a row to call or WhatsApp, an offline banner.
5. Dark mode for night shifts (tokens make this mostly a second palette).
