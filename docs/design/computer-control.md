# Mobius uses the computer

On 15 December 2026, after reading about OpenAI's Skydive, Andrew said Mobius should be able to control the actual
computer too, not only its own apps. This page is the plan. It goes with
[talk-while-working.md](talk-while-working.md): the same talk, steer, take-over and pointer pieces work when Mobius
acts in other programs.

## What it is like to use

You ask "fill in this expense form in the company portal from my receipts" by typing or talking. Mobius opens the app
or brings it forward, and a thin frame in Mobius's colour lights the edge of the screen while it works. Its own
pointer moves to each field, and a small label says what it is doing. You can keep talking to change course. Touching
the mouse or the keyboard takes control back at once, and Esc twice stops it from anywhere. Before it sends, pays,
deletes or submits, it stops and asks. When it finishes, the chat lists every step it took.

## How it sees

1. **The accessibility tree first.** On Windows, UI Automation gives every window's controls with their names, roles,
   values and positions ("Button 'Submit'", "Edit 'Amount' = 42.50"). Mobius sends this to the model as text. That
   works with any model, local ones included, is far smaller than a picture, and lets it act on a control by name
   rather than guessing pixels.
2. **A picture when the tree is thin.** Canvases, games, some Electron apps and remote desktops show little in the
   tree. Then Mobius takes a screenshot of that window only, for models that read pictures, with the tree's controls
   marked on it.
3. **Only what it needs.** It reads one window at a time, never the whole screen by default. Password fields are
   never read (UI Automation marks them).

## How it acts

1. **By the control itself** where the app allows it (UI Automation's Invoke, Value, Toggle, Select, Scroll), so a
   click lands on the right button even if the window moves, and the person's mouse is not moved.
2. **In a web page, by the messages a click and typing are made of** (computer_behind.rs), sent straight to the page: a
   left click, and plain text into an empty field. It works while Edge lies behind the window you are in, and leaves
   your mouse, keyboard and window alone. Tried on a PC on 24 December 2026: Paint and WPF ignore such messages and a
   WinForms button doesn't count the click, so elsewhere the next way is used.
3. **By mouse and keys** (SendInput) when it must, with Mobius's pointer drawn where it clicks.
4. **Tools** (computer.*): list windows, read a window, take a picture of a window, open an app, focus a window,
   click, type, press keys, scroll, drag, wait for a change. They run in the native shell (mobius-shell, the one
   crate allowed unsafe code). The core registers them as external tools, so the same approvals and logs apply.

## Staying safe

- **A button turns it on.** A screen button beside the message box (Windows), also Settings > Approvals and safety
  > Let Mobius use this computer. It's off by default. Once on, Mobius looks and acts in any program without asking
  each one. Andrew chose this on 15 December 2026: "It should probably just be a button we can enable". The core
  rules allow `computer.list`, `read`, `open`, `focus` and `act` while it is on (access.rs `rules_of`). Mobius's own
  windows are never in the list.
- **Your hands win.** Any real mouse movement or key press (Windows marks the input Mobius sends itself, so the two
  are told apart) pauses Mobius at once, as Take over does. Resume hands back. Esc twice stops it everywhere.
- **The floors still ask.** Sending, paying, deleting, submitting, installing and changing system settings always
  ask, whatever the permission mode. It never types passwords or payment details, and never answers a Windows
  security prompt (it can't reach that screen anyway).
- **You can see it.** There's a frame around the screen while it acts, its pointer and label, and a step list in the
  chat with what it read and did.
- **It stays on this computer.** What it reads goes only to the model the person chose. With a local model, nothing
  leaves the machine. Pictures aren't kept.

## Order (one PR each)

1. **C1 See.** List windows, read a window's tree, open and focus apps, the Settings switch, and per-app asking. With
   these alone, Mobius can answer questions about what's on screen. Built with this plan: the `computer.windows`,
   `computer.read`, `computer.open` and `computer.focus` tools in mobius-center/src/computer_use/computer.rs, offered only while
   `computerUse` is on. Each tool except the list names its app as the resource, so "Always" covers one app. The
   Windows reader (mobius-shell/src/computer.rs) walks UI Automation's control view one element at a time, up to 400
   controls and 24 levels deep, skipping off-screen ones. It never asks a password field for its value, and it leaves
   Mobius's own windows out. A picture of a window came with C3 (`computer.look`).
2. **C2 Act.** Control patterns first, then mouse and keys. The frame and pointer overlay, and pausing when the person
   touches the mouse or keyboard, plus global Esc twice. Built: `computer.click` (a control's name is required), `computer.click_at` (a point on the window's last
   picture, or on the screen with `on: "screen"`, for things drawn without names), `computer.type`, `computer.keys`
   and `computer.scroll` (capability `computer.act`, asked once per app), and `computer.commit` (a floor in the core,
   asked every time). A click on a control whose name has a committing word (Send, Pay, Delete, Place order, Install,
   Confirm and others, as whole words), and the keys ctrl+enter, alt+s, delete and alt+f4, are refused outside
   commit. Typing into a password field is refused in the host and again in the shell. The window is brought forward
   and checked to be in front before any input. A click uses the control's own action (Invoke, Toggle, Select,
   Expand) where it has one, else a SendInput click. The overlay is a click-through, colour-keyed, topmost window
   with a 4 px frame, a pointer ring and a label, and it hides 3 s after the last action. Low-level hooks start the
   first time Mobius acts. Input Windows doesn't mark as injected pauses the acting turn once (agent take over),
   and Esc twice within 0.6 s cancels it, within 20 s of the last action.
3. **C3 Smooth.** Wait-for-change instead of fixed delays, a picture with the tree marked on it, and steps in the
   chat with jump-to-window. Built: after each click, typing, keys or scroll, Mobius reads the window again every
   150 ms until it changes and holds still (2 s at most), and the result says what changed (windows opened or
   closed, a new title, controls that appeared or went), so the model knows at once whether the step worked.
   `computer.look` (capability `computer.read`, so the same per-app answer covers it) gives a picture of the window,
   at most 1280 pixels on its longest side and 600 KB, with the controls a person can press boxed in violet and
   numbered, and a list of those numbers with each control's centre on the screen. Password fields are painted over
   first, since their letters can be showing ("Show password"): those marked as one, and those named like one. When
   Mobius can't tell where they are, it gives no picture and says why. A window that reads as almost
   nothing (three controls or fewer) points the model to it. Tool results can now carry pictures: a result that is
   JSON with a `pictures` list of `data:` URLs has them taken out and sent to the model as pictures after the
   results, inside the same "this is data" envelope, the newest two only, and never kept in the saved conversation.
   Each step in the chat names its program ("Clicked “Bold” in Excel") and has Show window.
4. **C4 Skydive touches.** Talk from anywhere (hold to talk outside Mobius), pointing and drawing on the real screen,
   and a short countdown before risky steps in Auto. Built: Talk from anywhere is a key that works over any program
   (Ctrl+Alt+M unless changed in Settings, Keyboard): it starts or stops Talk mode in the Mobius panel without
   bringing Mobius forward, so the person keeps looking at the program while they talk and Mobius works.
   `computer.point` rings a control on the real screen with a few words beside it for 8 seconds, with no frame,
   since nothing is being done (capability `computer.read`). A global key only reports a press, not a release, so
   "hold" became press to start and press to stop. The countdown is step 6 of docs/design/talk-while-working.md.

Windows comes first, because Andrew's PC is Windows 11. macOS (its Accessibility API and CGEvent) and Linux (AT-SPI)
follow the same tool names later. Nothing here costs money or needs a service. It uses only Windows' own APIs and
the `windows` crate (MIT/Apache).
