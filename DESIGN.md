# DESIGN.md — 출퇴근 기록

## Visual Direction
- **Mode**: Operate (macOS desktop timekeeping utility)
- **Aesthetic**: Calm Precision Timepiece — inspired by Swiss horology, architectural ledgers, and refined macOS utilities. Zero generic SaaS indigo/violet gradients, zero cards-within-cards, zero decorative badge soup.
- **Signature Move**: A unified architectural timepiece sheet with a prominent tabular-nums counter (`44px–48px`), separated by `1px` warm stone hairlines from an inline 3-column metric strip (`오늘` | `이번 주` | `이번 달`) and a crisp, scannable monthly time ledger below.

## Color Tokens
- **Canvas (`--bg-canvas`)**: `#F6F5F1` (warm off-white paper)
- **Elevated Surface (`--bg-surface`)**: `#FFFFFF` (crisp sheet)
- **Subtle Surface (`--bg-subtle`)**: `#FAF9F6` (table header / modal well)
- **Hairline Border (`--border-hairline`)**: `#E5E2DA`
- **Strong Border (`--border-strong`)**: `#D4D0C5`
- **Primary Ink (`--ink-primary`)**: `#171717`
- **Secondary Ink (`--ink-secondary`)**: `#6B6963`
- **Muted Ink (`--ink-muted`)**: `#6B6963` (WCAG AA ≥4.5:1 compliant on both `#FFFFFF` and `#FAF9F6`)
- **Primary Action**: `#171717` (`hover: #2C2C2A`) with `#FFFFFF` label
- **Semantic State Indicators** (used strictly for live status & destructive feedback):
  - Working: `#15803D` / tint `#ECFDF3` / border `#BBF7D0`
  - Meal Break (Lunch / Dinner): `#B45309` / tint `#FFFBEB` / border `#FDE68A`
  - Outing: `#0369A1` / tint `#F0F9FF` / border `#BAE6FD`
  - Done: `#4338CA`? No — `#3F3F46` / tint `#F4F4F5` / border `#E4E4E7` (neutral graphite)
  - Destructive: `#BE123C` / tint `#FFF1F2`

## Typography & Spacing
- **Font Stack**: `-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Noto Sans KR", sans-serif`
- **Numerals**: `font-variant-numeric: tabular-nums` enforced on all clocks, durations, times, and targets.
- **Hierarchy**:
  - App Title: `18px` (`font-semibold`, tracking `-0.02em`)
  - Live Clock Display: `44px` (`font-semibold`, tracking `-0.035em`, line-height `1.05`)
  - Metric Values: `20px` (`font-semibold`, tracking `-0.02em`)
  - Section Headings: `13px` (`font-semibold`, `#171717`)
  - Ledger Rows: `13.5px` with compact vertical rhythm (`py-2.5`) so 6+ rows fit comfortably in the `960x780` desktop window.

## Anti-AI-Slop Guarantees
1. No `indigo-*` or purple gradient defaults.
2. No nested cards inside `StatusCard` (replaced by a single bordered sheet + `1px` hairline grid dividers).
3. No multi-line wrapping in progress-bar captions (`whitespace-nowrap` on target and remaining text).
4. Consistent stroke weight (`1.75`) and monochrome discipline on secondary action buttons.
5. Custom focus rings, text selection, and scrollbar styling aligned to the `#F6F5F1` / `#171717` palette.
