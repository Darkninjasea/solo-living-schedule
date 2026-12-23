# Motion

No animation library is used. Everything is CSS in `packages/ui/src/styles/theme.css`, plus a small
script (`apps/web/src/lib/motion.ts`) for what CSS cannot do: numbers that count, and knowing when
to hold still.

## Speeds and curves

| Token              |  Time | For                                          |
| ------------------ | ----: | -------------------------------------------- |
| `--duration-micro` | 140ms | press, hover, focus, checkboxes              |
| `--duration-base`  | 220ms | toggles, icons, small changes of state       |
| `--duration-panel` | 320ms | dialogs, drawers, sidebar, page entrances    |
| `--duration-slow`  | 700ms | figures and charts that draw themselves once |

`--ease-out-soft` to arrive, `--ease-in-soft` to leave, `--ease-spring` for small confirmations.
Closing is always faster than opening.

## Presets

| Class                                  | Use                                                          |
| -------------------------------------- | ------------------------------------------------------------ |
| `page-enter`                           | a page's sections arrive in order (set once, in `AppLayout`) |
| `stagger`                              | the same for a list                                          |
| `reveal`                               | a card below the first screen rises as it scrolls into view  |
| `animate-slide-next`, `-prev`          | moving through time in the calendar                          |
| `animate-grow-x`, `-y`, `animate-ring` | bars and rings, once                                         |
| `animate-check-in`                     | a tick, a badge that just arrived                            |
| `animate-now`                          | the current minute: the only repeating cue inside the app    |
| `skeleton`                             | loading placeholder; waits 150ms, then a slow sheen          |

`AnimatedNumber` counts when a figure appears or changes, never on other renders.

## Rules

- Animate `opacity` and `transform`. The exceptions are small: the sidebar's own width, the ring's
  stroke, and the "now" line, which moves once a minute.
- Entrances use `backwards`, not `both`: a finished animation that still fills keeps a stacking
  context, and menus slip under the next section.
- Nothing waits for an animation. The opening light and the ring after signing in lie over content
  that is already usable and never catch a click.
- **Reduced motion**: every animation and transition ends at once, and scripts skip theirs.
- **Low power** (two or fewer cores, 2 GB of memory or less, or data saver): `html.low-power` turns
  off live blur and repeating motion.
- Live blur is only for what floats over moving content: frame bars, dialogs, menus, toasts. Cards
  are translucent without blur, because dozens of blurred cards make scrolling slow.
- The drifting points (`NightSky`) and pointer parallax are on the sign-in side only.
