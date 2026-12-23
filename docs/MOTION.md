# Motion

No animation library is used (the 3D room, below, uses three.js). Everything is CSS in `packages/ui/src/styles/theme.css`, plus a small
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
| `parallax`                             | background layers, at `--depth` pixels over a full scroll    |
| `scroll-progress`                      | the line under the top bar: how far down the page you are    |
| `animate-word`, `-typing`, `-sheen`    | the greeting, the assistant thinking, light over the action  |
| `animate-slide-next`, `-prev`          | moving through time in the calendar                          |
| `animate-grow-x`, `-y`, `animate-ring` | bars and rings, once                                         |
| `animate-check-in`                     | a tick, a badge that just arrived                            |
| `animate-now`                          | the current minute: the only repeating cue inside the app    |
| `skeleton`                             | loading placeholder; waits 150ms, then a slow sheen          |

`AnimatedNumber` counts when a figure appears or changes, never on other renders.

## Nebula Glass

Four depths of glass, only through these utilities: `glass` (content cards), `glass-spot` (cards
that answer the pointer; add `tilt` for perspective), `holo` (one per page, its headline) and
`glass-float` (bars and panels over moving content). Violet belongs to the assistant alone.

- **Background** (`components/Nebula`): gradient lights moved by the graphics card, a fading grid
  and 12 to 48 particles at 30 frames a second at most. It loads 600ms after the page, changes mood
  on Sleep and the assistant, and stops when the tab is hidden.
- **Scroll engine** (`lib/scroll-engine`): one observer for the app. Cards, titles, charts and rings
  that are below the screen when they appear wait, then enter once when reached. It marks only what
  it has just measured, so if it doesn't run nothing is hidden. There is no scroll listener.
- **Going back** (`hooks/useScrollMemory`): returns to where you were; new pages start at the top.
- Page entrances come from the side you are heading to in the menu (`--from`).
- Pointer light and tilt need a mouse; parallax needs a screen of 768px or more.

## Pictures of your records

Four drawings carry real figures. Each has its numbers in words beside it.

- `finance/MoneyJar`: the month to scale; `jar.ts` does the arithmetic in centavos.
- `schedule/sky.ts`: the day view's sky. Every colour keeps white text above 4.5 to 1 (tested).
- `sleep/night` and `SleepWeek`: the moon shows one night, the pillows the last seven.
- `kitchen/OpenFridge`: shelves from the inventory; one tap puts a low item on a shopping list.

## The 3D room

`features/room` draws the top of the dashboard as a small room (three.js, its own 160 kB download,
only when shown). Nothing in it is an image or a model file: `models.ts` builds each piece.

- `room-state.ts` turns the dashboard's widgets into the room: coins in the jar, bills on the
  fridge, papers, leaves, dishes, laundry. No extra requests, and nothing is invented.
- `light.ts` is the light at any minute in Manila. The slider previews another time; the wall clock
  follows it. The parol hangs from September 1 to January 6.
- `scene.ts` draws at 30 frames a second when only the cat moves, 60 while the camera does, and not
  at all off screen or in a hidden tab. Shadows are redrawn only when the light or the furniture
  changes, and the picture gets softer on a device that falls behind.
- Every object is also a real button with its figure in words. With reduced motion the room holds
  still. Devices marked low power, or without WebGL 2, start on the simple view.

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
- The still sky (`NightSky`) is on the sign-in side and the Sleep page.
