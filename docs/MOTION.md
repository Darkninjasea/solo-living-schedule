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

## The sign-in scene

`apps/web/src/features/signin-scene` draws the Day Dial as a metal and glass ring over Manila Bay, with three.js. Nothing is downloaded but the code: sky, water and ring are all made on the device. The sky follows Manila time (`sky.ts`).

- **Waiting:** the inner rings open into a gyroscope and drops of water rise from the bay in a spiral, for as long as the server takes.
- **Refused:** the machine turns red, throws its armour open, shakes and lets go, over about 1.8 seconds. This is never held back.
- **Signed in:** the form fades, the camera flies through the ring and `ArrivalRing` clears the light. The wait is shown for at least 1.1 seconds (`SHOWN_FOR`) and the flight takes about 1.1, so a very fast sign-in takes up to about 2.2 seconds longer than it could.
- **The machine** (`machine.ts`, `machine-shaders.ts`) works in stages: the armour plates unlock, the plasma core ignites, then the projected instruments brighten. The instruments show real time: the day so far, daylight hours, and the minutes of this hour. At rest they stay faint.
- **Sky and water** (`shaders.ts`): clouds are true volumes lit by the sun, painted into a picture once a minute, not every frame. The water reads its reflection several times along the line of sight, so reflections stretch as they do on a real bay. Drops refract the sky.
- **The bay** (`bay.ts`) has a paraw that drifts by, with a lantern after dark, and gulls by day.
- **Typing** sends a small ripple across the water.

It is a separate download (about 150 kB compressed) that the form never waits for, and it is left out of the offline files. Low-power devices, browsers without WebGL 2 and a failed download get the drawn dial. When the device asks for less motion (on Windows, "Animation effects" off) the scene is calm, not still: water, light and colour move, while the camera, the rings and the lightning do not. A button under the form plays the full animation instead; the choice is remembered on that device (`full-motion` in `lib/motion.ts`). Every shader is built before the first frame, because building one on Windows can stop the picture for seconds. It stops drawing in a hidden tab, and lowers its own sharpness if frames run slow. If even its lightest form would make typing lag, it gives way to the drawn dial.

Sign-in and the welcome page use it on every screen. The other account pages use it on computers only (`scene="wide"` in `AuthLayout`), because their forms need the room on a phone.
