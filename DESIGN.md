# DESIGN.md — ChatApp Visual System (Modern WhatsApp Web Reference)

This document is the single source of truth for UI styling in `app/frontend` (**CSS Modules** + semantic CSS custom properties).
Every UI change must follow these tokens, layout rules, and anti-slop constraints. When code and this file disagree, update the code to match this file.

---

## 1. Visual Direction & Architecture

- **Reference**: Modern WhatsApp Web (2024–2026) — flat, calm, dense-but-breathable messaging workspace.
- **Styling system**: **CSS Modules (`*.module.css`)** colocated with components + global semantic design tokens in `app/frontend/src/styles/tokens.css` and base reset in `app/frontend/src/styles/base.css`. Do not use Tailwind utility classes in TSX.
- **Hierarchy**: Quiet neutral surfaces, crisp `1px` hairline dividers, high-contrast ink for message readability, and a single restrained emerald accent (`#00A884` / `#1DAA61`) reserved for primary actions, active states, unread badges, and online indicators.
- **Modes**: **Light mode** is the default (`:root`); **Dark mode** (`[data-theme="dark"]` or `.dark` on `<html>`) is supported through the same semantic CSS variables. Components never branch on theme with hardcoded colors.

---

## 2. Semantic Design Tokens (`src/styles/tokens.css`)

All colors, typography, radii, and elevation tokens live in `app/frontend/src/styles/tokens.css`.
Component `*.module.css` files must consume `var(--...)` tokens — never raw hex codes or off-palette hues (`blue`, `purple`, `pink`, `yellow`).

| Token | Light (Default) | Dark | Usage |
|---|---|---|---|
| `--surface-app` | `#FFFFFF` | `#111B21` | Primary app canvas, sidebar, modal body |
| `--surface-subtle` | `#F0F2F5` | `#202C33` | Headers, composer bar, search input fill, hover/active chips |
| `--surface-hover` | `#F5F6F6` | `#202C33` | Row hover state in room/friend lists |
| `--surface-active` | `#F0F2F5` | `#2A3942` | Selected room row, active pill |
| `--surface-control-hover` | `#E2E6EA` | `#2A3942` | Distinct hover state for buttons/icon controls on subtle surfaces |
| `--surface-chat` | `#EFEAE2` | `#0B141A` | Chat timeline canvas (subtle CSS pattern only; no external image URLs) |
| `--surface-bubble-in` | `#FFFFFF` | `#202C33` | Incoming message bubble |
| `--surface-bubble-out` | `#D9FDD3` | `#005C4B` | Outgoing message bubble (never blue) |
| `--surface-overlay` | `rgba(11, 20, 26, 0.5)` | `rgba(11, 20, 26, 0.72)` | Modal backdrop |
| `--ink-primary` | `#111B21` | `#E9EDEF` | Primary text, message body, titles |
| `--ink-secondary` | `#54656F` | `#8696A0` | Timestamps, secondary metadata, icons |
| `--ink-muted` | `#667781` | `#667781` | Placeholders, empty-state copy |
| `--ink-bubble-out-meta` | `#54656F` | `#A8C9BF` | Outgoing bubble timestamp/status metadata (>=4.5:1 contrast on outgoing bubble) |
| `--border-hairline` | `#E9EDEF` | `#222E35` | `1px` dividers between sidebar, header, rows, modals |
| `--border-strong` | `#D1D7DB` | `#374248` | Input borders, focused controls |
| `--accent` | `#008069` | `#00A884` | Primary CTA (>=4.5:1 with `--accent-ink`), active tab indicator, unread badge, online dot |
| `--accent-hover` | `#006B58` | `#06CF9C` | Primary CTA hover |
| `--accent-subtle` | `#E7FCE3` | `#103529` | Selected state tint, admin badge |
| `--accent-ink` | `#FFFFFF` | `#111B21` | Text/icon placed on `--accent` |
| `--read-tick` | `#53BDEB` | `#53BDEB` | Read receipt double-check icon only |
| `--danger` | `#EA0038` | `#F15C6D` | Destructive actions (delete, leave, remove), error text |
| `--danger-subtle` | `#FEF2F2` | `#3B1A20` | Error banner background |

---

## 3. Typography

- **Font stack** (`--font-sans`): `"Segoe UI", "Helvetica Neue", Helvetica, "Apple SD Gothic Neo", "Noto Sans KR", Arial, sans-serif` for native-feeling speed and crisp Korean + Latin rendering.
- **Scale** (keep strictly to these roles):
  - App / Modal title: `19px`, weight `600`, line-height `24px`, letter-spacing `-0.01em`
  - Room / Contact name: `15px`, weight `500`, line-height `20px`
  - Message body & primary input: `14.5px`, line-height `1.38`
  - Secondary preview / helper / button: `13px`, line-height `1.35`
  - Timestamp / badge / caption: `11px`, line-height `16px`, `font-variant-numeric: tabular-nums`
- Never use oversized marketing display sizes (`48px`+) inside the app workspace; keep Landing Page hero headlines restrained (`32px–38px`, weight `600`).

---

## 4. Layout & Spacing

- **App Shell (`DashboardPage`)**:
  - Full-viewport two-pane split (`height: 100vh; overflow: hidden; display: flex`).
  - **Sidebar**: fixed width `360px` (`400px` on `>=1024px`), `flex-shrink: 0`, right `1px solid var(--border-hairline)`.
  - **Top bars** (Sidebar header & Chat header): fixed height `60px`, padding `0 16px`, `background: var(--surface-subtle)`, `border-bottom: 1px solid var(--border-hairline)`.
  - **Chat timeline**: `flex: 1; overflow-y: auto; padding: 16px 48px` (`16px` on narrow viewports), `background-color: var(--surface-chat)`.
  - **Composer bar**: `min-height: 62px; padding: 10px 16px; background: var(--surface-subtle); border-top: 1px solid var(--border-hairline)`.
- **Spacing rhythm**: `4px` increments (`4px`, `8px`, `12px`, `16px`, `20px`, `24px`).
- **Radii** (CSS variables in `tokens.css`):
  - `--radius-sm: 6px` (chips, small controls)
  - `--radius-md: 8px` (message bubbles, inputs, secondary buttons)
  - `--radius-lg: 12px` (modals, popovers, auth cards)
  - `--radius-pill: 9999px` (primary pill CTAs, icon buttons, avatars, badges)

---

## 5. Core Component Rules

- **Chat Bubbles (`ChatBubble`)**:
  - Outgoing: `background: var(--surface-bubble-out); color: var(--ink-primary)` (never blue).
  - Incoming: `background: var(--surface-bubble-in); color: var(--ink-primary)`.
  - Subtle elevation only: `box-shadow: var(--shadow-bubble)` (`0 1px 0.5px rgba(11, 20, 26, 0.13)`).
  - Metadata (timestamp + read tick) sits inline in `11px var(--ink-secondary)`, with read ticks in `var(--read-tick)`.
  - Max width: `65%`.
  - Deleted messages: muted italic text, no reaction/edit actions.
- **Room & Friend Rows (`SideBar`, `FriendList`)**:
  - Height `72px`, padding `0 12px`, `48px` avatar, single-line truncated title + date on top, single-line truncated preview + unread pill (`var(--accent)`) on bottom.
  - Online indicator dot: `background: var(--accent); box-shadow: 0 0 0 2px var(--surface-app)` (never gray for online).
- **Modals (`CreateChatModal`, `GroupSettingsModal`, `ProfileModal`, `AvatarUploadModal`)**:
  - Consistent header (`title` + close SVG icon button), `background: var(--surface-app)`, `border: 1px solid var(--border-hairline)`, `border-radius: var(--radius-lg)`, `box-shadow: var(--shadow-modal)`, backdrop `var(--surface-overlay)`.
- **Auth & Landing Pages (`LandingPage`, `LoginPage`, `SignUpPage`)**:
  - Calm WhatsApp Web aesthetic: `var(--surface-subtle)` canvas, single crisp `var(--surface-app)` card with `1px solid var(--border-hairline)`, emerald primary CTA.
  - No marketing fluff, no tilted mockups, no floating gradient blobs.

---

## 6. Anti-AI-Slop Rules (Hard Bans)

The following patterns are **explicitly forbidden** in `app/frontend`:

1. **No AI-slop decorative effects**:
   - No blurred pastel/purple/pink/yellow background blobs, tilted/rotated preview cards (`rotate(...)`), exaggerated hover bounce (`translateY(-4px)`), neon glows, glassmorphism (`backdrop-filter: blur(...)` on cards), or multi-stop gradients (`linear-gradient(...)` on buttons/backgrounds).
2. **No Tailwind utilities or hardcoded colors**:
   - Do not use Tailwind utility classes in TSX. Style components exclusively through colocated `*.module.css` files referencing `var(--...)` tokens from `src/styles/tokens.css`.
   - Never hardcode raw hex colors or off-palette hues (`blue`, `purple`, `pink`, `yellow`) in component CSS or TSX.
   - Never use gray for an online status dot; online indicators must use `var(--accent)`.
3. **No external hotlinked UI assets**:
   - Never reference third-party image URLs (e.g., `githubusercontent.com`, `statis.whatsapp.net`) for chat backgrounds or empty states. Use inline SVG or pure CSS patterns.
4. **No raw emojis as UI chrome**:
   - Never use Unicode emojis (`🔍`, `🟢`, `🔴`, `✕` text) as UI button icons. Use clean `1.5px` stroke inline SVGs. Emojis are allowed only as user-generated message reactions/content.
5. **No native browser dialogs for new UI work**:
   - Avoid introducing new `alert()` / `confirm()` calls when refactoring interactive modals; prefer inline error banners (`role="alert"`) and explicit confirmation UI.
6. **Single token source**:
   - All design tokens live in `app/frontend/src/styles/tokens.css`. Do not duplicate tokens in component stylesheets or legacy Tailwind config files.
