# Create

## Slides

Presentations, played as Keynote plays them.

![The Slides app in Mobius](../readme/apps/slides.png)

- **Paste a picture** (Ctrl+V) and it goes on the slide. Something cut out of a photo stands whole on it.
- **All decks**, over the slides at the left, shows every deck by its first slide, the newest first, with New deck and
  what a new one can start from. Slides opens there when no deck is open.
- **With no decks yet**, Slides offers a pitch, a project update and a lesson to start from, each shown as its first
  slide.
- **A new slide** says in grey where its title, bullets and text go; what you leave empty is not shown in Play. A
  **Layout** in Format changes how a slide looks and keeps its words. A deck is called what its first slide says until its
  file has a name of its own.
- **Find and replace** (Ctrl+F) looks through every slide, with its boxes, tables, charts and presenter notes; a match
  opens its slide, and Replace all is one step to undo.
- **Print or save as PDF** (**Share**, or Ctrl+P): every slide that is not skipped, one to a landscape page, edge to
  edge, as Play shows it. Choose a PDF printer in the dialog to save the deck as a PDF.
- **The bar** has **Add** (a slide, from a layout or plain, and what goes on it), **Format**, **Text**, **Shape** and **Picture**, with **Comments**, **Play** and **Share** at the right. Pick
  something on the slide and its own tools take their place: colors, **Smaller** and **Bigger**, **Arrange**, **Delete
  box**, and what a table, chart, clip or line needs. Rest the pointer on an icon for its name and keys.
- Slides has no side bar: the slides are a strip at the foot, and what you will say is under the
  slide. The bar keeps **Add** and **Play**; **Format** is under the deck's name. Pick something on the slide and its tools
  stand beside it: **font**, **size** in points, **bold** and **color**, what a table, chart, clip, line or picture has of
  its own, **⋯** for the rest, and Mobius for its words. Ctrl+K finds each of them by name.
- **Time for the talk** (in Format's **Deck** pane) is how many minutes you have. In the presenter view
  (**P** in Play) each slide gets its share by how much its notes say, and a line under the slide says whether you are on
  time, ahead or behind. With no time set it shows only the clock.
- **The slides** are in the left panel, the chosen one at 16:9 to edit, and its presenter notes in the panel under it (Ctrl+J
  shows and hides them). **All decks**, over them, goes to your other decks, and picking the open deck comes back. The **Format** panel, open in the [inspector](../getting-started/tour.md#the-inspector) from the start, has two panes: **Slide** (its style and layout)
  and **Deck** (how long it runs, Play from the start, and Ask Mobius). Bullets keep their dots while you type them.
- **Email as PowerPoint** and **Email as PDF** in **Share** put the deck on a new message in Mail. With no
  mail account yet, **Email…** opens Mail to add one. Nothing is sent until you press Send.
- **PowerPoint files:** **Open a PowerPoint file…** under the deck's name, and **Export as PowerPoint (.pptx)** in **Share**. Tables and
  charts stay tables and charts both ways, so their numbers can still be changed.
- **Pictures:** add one with **Picture** in the bar, from this computer or from Mobius (a part saved as a picture in
  CAD, a photo, a drawing), or paste or drop it on the slide. It sits beside the words, or
  fills a slide that has none, and is kept in a `<deck> files` folder beside the deck. A second one is a box you can
  move, size and **Crop** (double-click it); **Show all of it** takes the crop off, and the file never changes.
- **In Play** (in the Slide pane): pick how Play moves on from a slide (None, Dissolve, Push or Move in), and **Skip**
  a slide to leave it out of Play. A skipped slide stays in the navigator as a short, dimmed bar with its title and a crossed-out eye.
- **Keys:** ↑ ↓ pick a slide, Alt+↑ ↓ moves it, Ctrl+D duplicates, Delete removes, and Ctrl+Enter plays from the
  picked slide. The same keys show in each slide's right-click menu.
- **Play** shows each slide full screen. Arrows, Space or a click go on (a click on the left third goes back), a
  number and Return jumps, **B** blacks the screen, **P** shows the presenter view with the next slide, notes and the
  clock, and **Esc** stops.
- **Ask Mobius** about the deck; what it changes comes back with a colored edge, and **Keep** keeps every slide it changed.

**Kept in:** `workspace/slides/`, each deck a Markdown file with slides split by `---`, and its pictures in a
`<deck> files` folder beside it.

## Design

Frames on a canvas, as in Sketch and Figma.

![The Design app in Mobius](../readme/apps/design.png)

- Design opens on the design you had open last (or the newest one). **New design** is at the top of the Designs panel
  (Ctrl+N).
- **All designs**, in the menu under the design's name, shows every design by its first frame, the newest first. Pick one
  to open it, or the one you were in to go back. The list at the left has the same small pictures.
- Press a tool, or its letter (**V** move, **F** frame, **R** rectangle, **O** oval, **L** line, **T** text), then drag
  on the canvas to draw it there, or click for one of the usual size. Pressing the tool again puts one in the middle
  of the frame. New text starts at a size that reads well in its frame (20 on a phone, 36 on a slide), and its box follows
  what you type: it widens with the words, then wraps before they leave the frame. Hold Shift while drawing a line to keep it flat, upright or at 45°. A line's **Stroke** in the inspector sets its color and width, arrowheads at the end or both ends, and
  solid or dashed.
- **Images**: paste a picture, drop one on a frame, or use **Image** in the bar (Ctrl+Shift+K). It fills its
  box and is cropped to it, and takes a corner radius like a rectangle. Pictures are kept beside the design, in
  `<design> files/`.
- **SVG** comes in as layers you can change: paste SVG text (an icon site's Copy SVG), or drop or pick an `.svg` file.
  Each shape becomes a path with its fill and border, a shape with holes becomes an Exclude group so the holes stay,
  and the whole picture one group named after its title or file. Gradients come with it; text and filters are left out; an SVG
  with no shapes Design can read is placed as a picture instead.
- Nothing stands at the sides. The tools are at the foot of the canvas: move, frame, rectangle,
  oval, pen and text, with the other shapes, pictures, comments and React components behind **More**. What you choose has
  a card beside it with the settings that matter first: its color, corners, width and height, what opens when it is pressed and its
  shadow, or a text's font, weight and size, a frame's **Size** (iPhone, iPad, Mac, slide or square), and a line to tell Mobius what to change. **All settings** shows the whole
  inspector, and Design remembers that. The menu under the design's name opens **Layers** and **Assets** over the canvas,
  and has the pages, **Colors**, React, **Make it a website**, rulers and zoom. A panel or the card can be kept open at
  the side for long work. **Try it** plays the design.
- The **Inspector** is a panel on the right, beside Mobius. Hide or show it from the View menu or with Ctrl+Alt+I.
- Pick with a click, Shift-click or a box. Move with smart guides, size from any edge, line layers up from the
  inspector, copy and duplicate. Double-click a text layer to type on the canvas.
- Rename layers and frames in the layer list. Each layer row has **Lock** and **Hide** buttons (or Ctrl+Shift+L and
  Ctrl+Shift+H): a hidden layer is not drawn, and a locked one stays put while you work around it.
- Right-click a layer, a frame or the canvas for cut, copy, paste, duplicate, rename, bring to front, send to back,
  hide, lock and delete, each with its shortcut. **Shift+1** fits everything, **Shift+2** zooms to what is picked.
- Give a frame or shape a **Border** from the inspector (color or style, and width). Drag layers up or down the layer
  list to change what is in front, or onto another frame to move them there.
- **Export** a frame as a PNG at 1×, 2× or 3× from the inspector (or right-click › Export as PNG). It is saved in
  Photo, in a **Design exports** album.
- **Components**: pick layers and choose **Create component** (Ctrl+Alt+K). They move to a component frame, marked in
  purple, and a copy takes their place. Insert more copies from the component's inspector. Change the component and
  every copy follows; a copy can still have its own text and colors. **Go to main** selects the component, and
  **Detach** turns a copy back into plain layers.
- **Groups**: pick layers and press **Ctrl+G** (or right-click › Group selection). A click on any of them picks the
  whole group, and Ctrl+click picks one layer inside it. The layer list shows each group with its layers under it;
  double-click to rename it. **Ctrl+Shift+G** ungroups.
- **Auto layout** (Shift+A on a frame, or **Add auto layout** in its inspector) places the frame's layers one under
  another or side by side, with a gap between them and padding around them, lined up to one side or the middle. A
  group counts as one. Drag a layer to a new place and the rest make room; **Hug contents** sizes the frame around them.
- **Wrap** (a row's auto layout) puts layers that don't fit on a new line below, like tags or a grid of cards. A layer
  in an auto layout can **Ignore auto layout** (it stays where you put it, such as a badge in a corner), and a layer that
  fills the width or height can keep to a **Min** and **Max** size.
- **Nested auto layout**: Shift+A on picked layers stacks them in a card of their own, a **Background** box behind
  them that hugs them, inside the frame (and the frame's own auto layout places the card as one). Cards go inside
  cards: group a card with other layers (Ctrl+G) and give that group auto layout too. A layer or card in an auto
  layout can **Fill width** or **Fill height** (Resizing in its inspector): it takes the room the layout has left for
  it, so a row's label grows while its icon keeps its size.
- **Rich text**: pick words in a text layer's Text box and press **B**, **I** or **U** (or Ctrl+B, Ctrl+I, Ctrl+U), or
  give them a color of their own under **Picked words**. **Auto width** makes the box as wide as its words, **Auto
  height** keeps its width and grows down with its lines, and **Fixed** keeps the size you give it.
- **Text**: a text layer's inspector sets its **Font** (Inter and JetBrains Mono come with Mobius; Arial, Georgia and
  the other common ones are on nearly every computer), size, weight, **Line height** (in %), **Letter** spacing,
  underline or strikethrough, and case. **+** beside **Style** makes a **text style** from it; other text can use the
  style from the inspector or Assets, and changing a layer's own type takes it off the style.
- **Rotation** (in Position) turns a layer about its middle. **Fill** can be **Solid** or a **Gradient** on frames
  and shapes: **Straight** at an angle, or **Round** from a middle you place. Click its strip to add a color, drag one
  along, press Delete to take it away; the arrows beside it turn the colors round. **Effects** adds a **drop shadow** (offset, blur, spread, color) to a frame or layer, and
  **Layer blur** softens a layer. PNG export draws all of them.
- **More effects**: **Add another shadow** stacks shadows, and each can be a **Drop shadow** or an **Inner shadow**
  (inside the edge). **Blend** mixes a layer with what is under it (Multiply, Screen, Overlay and the rest), and
  **Background blur** on a shape blurs what is behind it, for frosted glass.
- The **Pen** (P) draws a path: click to add corners, drag to pull out a curve, click the first point to close it
  (filled) or press Enter to leave it open (a stroke). Double-click a path, or press Enter on it, to move its points
  and handles; **Closed** in its inspector opens or closes it.
- **Boolean** (in the inspector when two or more rectangles, ellipses or paths are picked): **Union** (Ctrl+Alt+U),
  **Subtract** (Ctrl+Alt+S), **Intersect** (Ctrl+Alt+I) or **Exclude** (Ctrl+Alt+X) groups them as one shape in the
  back-most layer's fill, and its border on the outline they make. The layers stay as they are, so the result can be
  changed or ungrouped (Ctrl+Shift+G).
- **Pages** (above the layers) split a design into canvases of their own. **+** adds one, a double-click renames it,
  **×** deletes it with its frames. A frame moves to another page from its right-click menu.
- **Export as SVG** and **Export as PDF** (a frame's right-click menu) save the frame beside the design, in its files
  folder: the SVG keeps text as text and shapes as paths, for other design tools; the PDF has a page per picked frame,
  drawn at twice its size. **Export page as PDF** (right-click the empty canvas) puts every frame on the page in one
  PDF, and **Copy as SVG** copies a frame to paste into another app.
- **Code** (a layer's inspector): **Show CSS** gives the layer's CSS, with the color styles it uses as custom
  properties, to read or **Copy CSS**. A layer's own **Export** saves it alone as a PNG into Photo at 1×, 2× or 3×.
  **Export tokens** (with nothing picked, under Color styles) saves the styles beside the design as
  `<design> tokens.css` (custom properties, a block per mode, a class per text style) and `<design> tokens.json`
  (Design Tokens format).
- **React to frame**: paste a React component's code onto the canvas, or pick a file with **Import React component…**
  (the canvas's right-click menu), and it becomes a new frame of layers: inline styles, text, images, inline SVG (as
  paths) and the components the file defines, laid out as a browser would for absolute positions, block flow and
  flexbox. Each element with children is a group named after it, and color custom properties become color styles.
  Parts worked out as the code runs (conditions, lists, props it cannot see) are left out, and Design says how many.
- **Screenshot to layers**: a picture layer's **Rebuild as layers** (in its inspector or right-click menu) sends the
  picture to Mobius, which rebuilds what it shows as editable layers over it and hides the picture.
- **Big designs**: a design can hold up to 16 MB (200 frames of up to 2,000 layers). On a page of more than 12 frames,
  frames far from the view are drawn without their layers, frames seen from far out (under 30%) are one picture each
  until something in them is picked, and the layer list shows a frame's layers when its arrow opens it.
- **Website** turns the page of the design you are on into a website. Each frame is a web page, shown on a computer and a
  phone side by side; drag the handle between them, or pick computer, tablet or phone in the bar, to try any width.
  Mobius finds the sections, rows and columns in where your layers are: big type and wide spaces shrink with the screen,
  and columns stand below each other on a phone. To draw the phone yourself, add a frame named after the page
  (**Home, phone** beside **Home**) and a phone gets that one. Layers drawn across each other stay as drawn and grow and
  shrink together.
  - Links from **Prototype** become links between pages, and a frame that opens over another opens over the page.
    **On click** can also **Open a web or email address**.
  - **Before it goes out** tries every page from 320 to 2560 wide, and lists links that go nowhere, words too small for a
    phone, and pictures with no description for people who can't see them, which you can write there.
  - **Save website** writes ordinary web pages (HTML, one style sheet, pictures made small, the fonts it uses, no scripts)
    to `pages/<name>/` in your workspace, to put with any web host. Saving again brings the same folder up to date; a file
    you changed there yourself is kept beside the new one as `name (yours)`. **Try it in Browser** saves and opens it.
    Mobius puts nothing online by itself.
- **Version history** (the clock in **Hand off**, or under the design's name): a version is kept every few minutes as you work and before Mobius
  changes the design. **Save version** names the design as it is now, and a name keeps a version for good; double-click
  an autosave (or **Name it**) to name it. Picking a version shows its frames and what restoring it would change
  ("1 layer comes back"); **Restore this version** is an edit like any other, so Undo puts the design back. Versions
  live beside the designs in `designs/.versions/<folder>/<design>/`, the names in `names.json` there.
- **Open as React in Code** (a frame's right-click menu) writes the frame as a React component, `src/design/<Frame>.tsx`,
  into the project open in Code (or a new one named after the design) and opens it there; **Copy as React** copies the
  same code. Color styles become CSS custom properties on the outer box, a frame with auto layout uses flexbox, each
  component placed becomes a component of its own, and shapes, paths and boolean groups are inline SVG.
- **Prototype**: a layer's **On click** (in its inspector) goes to another frame, or back; the picked layer shows its
  link as a line to the frame. **Present** (the play button, Ctrl+Alt+Enter) plays the design from the picked frame:
  clicking a linked layer follows it, a click elsewhere shows where the links are, the arrow keys step through the
  page's frames, Backspace goes back, R starts again and Esc closes.
  A link's **Comes in** is Fade, At once, Slide from the right, Slide up (both leave the way they came on
  Back) or **Smart animate**: a layer with the same name on both screens grows or moves from the one to the other, so a
  small picture becomes the large one, and the rest fades. **Open over
  this frame** shows its frame over the current one, dimmed behind it, for menus and sheets (a click outside or Esc
  closes it). A frame taller than a phone can **Scroll in a shorter screen** (its Present section): Present shows a
  screen that tall and the rest scrolls.
- **Constraints** (a layer's inspector, in a frame without auto layout): Left, Right, Left and right (stretches),
  Center or Scale, and the same up and down, say where the layer stays when its frame is resized.
- **Properties**: pick a layer inside a component and choose **Text property**, **Show/hide property** or (on a copy
  inside it) **Swap property**. Each copy then shows that property under Content: its own text, a tick to show or hide
  the layer, or which component to use. Renaming a property renames it on every copy.
- **Variants**: **Add variant** on a component makes another version of it beside it (a hover or a dark one), in a
  **Variant set** with properties (Variant, and more from **Add property**). A copy of any version switches between
  them from its inspector, keeping its own text and colors on the layers of the same name.
- **Assets** (from the **Panels** menu, on the left) shows the design's components, color styles and text styles. Choose a
  component to place a copy in the picked frame (or the page's first), or a color style to put it on what is picked:
  a shape's or frame's fill, or text's color.
- **Layout grids**: **Add layout grid** in a frame's inspector lays columns over it (or rows, or squares), with a count,
  gutter and margin; layers snap to them as they move. **Ctrl+Shift+4** hides or shows every grid.
- **Rulers and guides**: **Shift+R** shows rulers along the canvas. Drag from one onto a frame for a guide across or
  down it; layers snap to guides. Drag a guide to move it, or off the frame to take it away.
- **Distances**: with a layer picked, hold **Alt** over another layer (or the frame) to see the gaps between them.
- **Masks**: pick a shape and the layers over it and choose **Use as mask** (Ctrl+Alt+M): the back-most shape (a
  rectangle, ellipse or path) clips the rest and is not drawn itself, as a round avatar crops its photo. Again on the
  mask group takes the mask off.
- **More fills**: **Add fill** under a shape's Fill paints another color over its own (a see-through one tints it);
  each has its own row, with − to take it off.
- **Picture fit**: an image's **Fit** is Fill, cropped (the default), Fit, all of it (room left around it), or Stretch.
- **Colors on this page** (in the inspector, with nothing picked) lists every color the page is drawn with and how many layers
  show it. Click one to pick those layers; its plus makes it a color style that they all follow from then on. In Layers,
  each shape and picture shows itself in small.
- **Modes** (light and dark): with nothing picked, **Add dark mode** under Color styles gives every color style a
  second color, one swatch per mode. A frame's **Mode** (its inspector) picks which colors it shows, so one screen
  and its components can be seen in both without a second copy. **Add mode** adds more (a high-contrast one, say);
  rename one by its name, remove one with its ×.
- **Libraries**: tick **Share as a library** in Assets, and that design's components show in every other design's
  Assets under its name. Placing one brings the component in, on a page called Library, with the styles it uses.
  When the library changes, its section offers **Take updates**: the brought-in components become as the library's
  are now, and their copies follow, keeping their own text and colors. **Add styles** adds all of its styles.
- Mobius's changes are dashed to keep or discard. **Draft a screen…** (in Mobius beside a design) adds a new frame for
  the screen you describe, built from the design's own styles and components; **Name the layers** gives every layer a
  name that says what it is. It can also make pictures with your
  [Images model](../guide/models-and-gateways.md#a-model-for-each-job).

**Kept in:** `workspace/designs/`, each design a JSON file, with its pictures in a `<design> files` folder beside it.

## Photo

Your pictures, with edits you can always take back.

![The Photo app in Mobius](../readme/apps/photo.png)

- **Lift the subject**: hold on the photo for a moment and the person, animal or thing in it comes up off its background.
  Let go to **Copy subject** (then paste it in a slide, a board or a document), **Save as a picture** with nothing behind
  it, or **Open in Paint**. A right-click on the photo has the same, as **Lift the subject**. It is found on your
  computer, in about a second; nothing is sent anywhere, and the photo itself stays as it is.
- **The bar** follows what is open. Over a photo it has five ways to edit, one at a time: **Adjust**, **Filters**, **Crop**,
  **Retouch** and **Fill**, then the tools of the one you are in (**Auto** in Adjust, **Rotate left** and **Flip** in Crop)
  and the few that are always there: **Compare**, **Copy edits** and **Paste edits**. **Revert to original** is under the photo's name. Over an album it has
  **Add**, **Make pictures** and **Play slideshow**. With photos picked (Ctrl+click): **Compare**, **Rate**, **Move** and **Delete**, done to
  each of them; **Esc** picks none. Rest the pointer on an icon for its name and keys. Which photos show, their order and
  their size stand over the album, and your albums at the left until a photo is opened (Alt+L folds them away). **Share**, at the right of
  an open photo, has **Export…**, **Copy photo**, **Use in…** and **Email…**; over an album it is **Export**. Export asks for
  the format and size, set as they were last time; Enter saves.
- There is no side bar, and the ways to edit stand in a card at the photo's right, as icons: **Adjust**,
  **Filters**, **Crop** and **Retouch**, with **Fill**, **Snapshots**, **Draw on it in Paint** (brushes, words
  and layers) and **Show clipping** behind **⋯**. Adjust starts with
  what is used most: **Improve** lets Photo set the light and color (press it again to take that off), and under it are
  **Brightness**, **Contrast**, **Shadows**, **Highlights**, **Warmth** and **Color**. They change all of the photo, or the part
  picked in the row of small pictures: the **Subject** and the **Sky** are there when Photo finds them, on your computer,
  and **+ Part** adds one you paint, an ellipse, or what lies above or below a line. Point at a part to see where it is.
  **All settings** opens everything else (layers, curve, color mixer, grading, detail); **Fewer settings** goes back, and
  Photo remembers which you left. **Say what to change** asks Mobius in your own words; its change comes back to keep or
  discard. The card's first button keeps it open at the side; put away, the ways to edit are in the bar again. The
  arrow at the top left goes back to the album (**Esc**), other albums open from the app icon (**Alt+L**), and
  **Pick** is in the bar beside Compare. Stars, info, keywords and
  people come up over the foot of the photo when you point at it. **Copy edits** and **Paste edits** are under the photo's name.
- With no photos yet, **Add photos** (or dropping pictures on the window) copies them into a first album, **Photos**.
  In **All Photos**, where no one album is open, they go into **Photos** too.
  **Above the clouds** opens a photograph with its adjustments, to see how each was done.
- **Albums** are folders in `workspace/photos/`, shown as a grid. The list shows each with its first photo. Your original files are never changed. The slider in
  the toolbar (or **−** and **+**) makes the pictures bigger or smaller. Right-click a picture to open, rename (**F2**),
  export, move it to another album or delete it; you can also drag it onto an album in the Albums panel. Right-click an
  album to rename or delete it.
- The **Albums** panel has a search for albums, **Library** (with Recently Deleted), **Smart albums** and **Albums**. Over
  an open photo stand the way back to its album and **Show original**; its size, date, stars, keywords and edits show along
  the foot of the page.
- The albums stay at the left while a photo is open, on a neutral gray. **Ctrl+\** puts them away to give the photo the
  room; put away while editing, they are still there when you go back to the album.
- **Raw files** from cameras (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2 and more) open like any photo and are never
  changed. On Windows, the full picture is read with Windows' own camera codecs (Microsoft's free Raw Image Extension
  adds most cameras); elsewhere, or when no codec knows the camera, Photo shows the JPEG the camera keeps inside the raw
  file, which is often full size. Thumbnails always use that JPEG, so an album of raw files opens quickly.
- **Smart albums** gather photos from every album that match rules, as Lightroom's smart collections: click **+** beside
  Smart albums, name it, and add rules (stars at least, flag, keyword, person, edited, raw file, a copy, year taken,
  taken in the last so many days, in album), matching all of them or any. The sheet counts the photos that match as you
  go. The album keeps itself up to date: rate a photo and it appears. Right-click one to edit or delete it; deleting a
  smart album never touches its photos. The rules are kept in `workspace/photos/.smart.json`.
- **Play slideshow** (under the photo's or album's name, or **Ctrl+Enter**) shows the album, or the photos the grid shows, one after
  another with their edits, filling the screen on black; it starts from the picture you're on. **Space** pauses, the
  arrows step, **Escape** ends it. Move the mouse for the controls, where you can choose 3, 5 or 10 seconds each.
- **Print…** (under the photo's or album's name, or **Ctrl+P**) prints the photos the grid shows, or the open photo, with their
  edits: choose the paper (Letter, A4, A3, 4 × 6, 5 × 7, 8 × 10), one photo to a page (the whole photo, or filling the
  page) or a contact sheet of 2 to 8 across, the margin, and names under the photos, and see the pages as they will
  come out. Print opens the system's print dialog, which also saves the pages as a PDF. Up to 400 photos at once.
- **Merge to HDR…** (under the photo's or album's name) fuses bracketed shots of one scene, taken at different exposures, into one
  photo that keeps detail in both the shadows and the sky (exposure fusion, so no tone mapping is needed). The shots
  taken within a few seconds of the photo you're on are picked for you; click a shot to add or leave it out. **Auto
  align** lines up shots taken by hand. The preview follows your choice, and **Merge** saves `<name> HDR.png` beside
  the shots, which are never changed.
- **Merge to panorama…** (under the photo's or album's name) joins overlapping shots of a wide view, taken turning in one place,
  into one picture, left to right (2 to 12 shots, each sharing about a third with the next). The shots taken in one
  sweep around the photo you're on are picked for you. **Cylindrical** suits a wide turn, as the sides don't stretch;
  **Perspective** keeps straight lines straight for a narrower view. **Auto crop** trims the uneven edges. **Merge**
  saves `<name> Panorama.png` beside the shots, which are never changed. Shots that don't overlap are named.
- **Recently Deleted** keeps deleted photos, with their edits, until you empty it; right-click one to put it back in
  its album. Deleting an album moves its photos there.
- **Crop** also has **Lens corrections** and **Transform**, as Lightroom's panels of those names: **Distortion**
  straightens lines a lens bowed (positive for barrel, negative for pincushion), **Vignetting** brightens corners the lens
  left dark (its **Midpoint** says how far in it starts), and **Vertical** and **Horizontal** straighten lines that lean
  because the camera was tilted, such as a building's sides. The picture is enlarged just enough that no empty edge shows;
  **Reset lens** takes them all away.
- **Snapshots**, a tab beside Adjust, keeps the photo's look under a name to come back to, as Lightroom's Snapshots
  panel: **Take a snapshot** (there, or under the photo's name) and name it, try something else, then click the snapshot to
  put that look back (Undo takes it away again). The one the photo shows now is marked; double-click to rename one, or
  remove it with its **×**. Snapshots are kept in the photo's edits file, up to 20.
- **Make a copy** (right-click a picture, the **⋯** menu of an open photo, or **Ctrl+'**) gives a photo a second
  version, as Lightroom's virtual copy: the same picture with edits of its own, starting as the photo's are now. It sits
  beside the photo marked **Copy 1**, **Copy 2** and so on, and takes no room, since only its edits are kept. A copy goes
  with its photo when the photo is renamed, moved or deleted; a copy deleted on its own waits in Recently Deleted as a
  photo of its own.
- **Adjust** (exposure, highlights, shadows, contrast, saturation, warmth and more), **Filters** and **Crop** (turn,
  flip, straighten) sit in the **Adjust** panel in the
  [inspector](../getting-started/tour.md#the-inspector), open from the start. An adjustment can apply to all of the
  picture or to part of it: the subject or the sky, a line, an ellipse, or where you paint. **The subject** is found by
  a small model built into Mobius and **The sky** from the picture's colors, both on your computer; **Find again** looks
  once more after cropping, and **Invert** applies an adjustment everywhere but its area (the background, say). **Color grading** has a color wheel each for the shadows, midtones and highlights (drag
  the dot away from the middle for a stronger color; double-click to take it away), with Balance and Blending for where
  they meet. **Curve** bends the tones (all three colors or one) by dragging points on a tone curve. **Color mixer** changes one color at a time (its hue, saturation and luminance), such
  as a deeper blue sky or softer greens. **Pick a neutral**, under Color, sets Warmth and Tint when you click something in the photo that should be gray or white. **Compare**, in the bar (or **Y**), shows the photo before its adjustments on the left of a line and after on the right; drag the line, or move it with the arrow keys. The warning button on the histogram (or **J**) shows clipping on the photo: red where highlights blow out (faint where only one or two colors do), blue where shadows go black. **Detail** has Texture (sharper or smoother fine detail), Clarity (more or less local contrast), Dehaze
  (takes haze away, or adds it), Sharpen (along edges only, so flat sky stays smooth), Noise (smooths speckle while
  keeping edges) and Color noise (takes out blotches of color). **Effects** has Vignette and film Grain.
  Light, Color, Detail, Effects, Curve, Color mixer and Where each fold away, and each has its own reset once you change
  it.
- **Info**, in the foot of the photo, says when it was taken and with what: camera, lens, and its aperture, shutter
  speed, ISO and focal length, as the camera wrote them in the photo. **All Photos**, under Library, shows every album's
  photos together, newest first, under the month each was taken. An album can be sorted **By date taken** (oldest
  first) instead of by name.
- **People**, in the foot of the photo beside Keywords, finds the faces in it the first time it is opened. A small
  face model built into Mobius does this on your computer; the photo is never sent anywhere. Type who each one is (names
  from other photos are offered), or remove one that is not a face. **Find again** looks once more and keeps the names.
  In the album, **Person** shows only the photos with someone in them.
- **Save as filter** keeps an adjustment's look (its amounts, color mix and curve) in **Filters** under **Yours**, to
  set on other photos in one click. Each is a small file in the hidden `photos/.presets` folder; hover one to remove it.
- Keys: **←** and **→** step through the album, hold **M** to see the original, **Z** zooms, **Esc** goes back. In
  Crop, **R** rotates and **Enter** is Done.
- Edits are kept beside each photo in a small file, so every change can be put back. **Export** writes a new file next
  to the photo, or in a folder on your computer you choose under **Save in**, which it remembers. It asks for the export
  settings first: format (**Same as the photo** until you choose one, so a PNG screenshot stays sharp), size, quality, and a text **Watermark** (such as © Your name) with its place, size and
  opacity; leave the watermark empty for none.
- **Copy photo** (**Ctrl+C**, or right-click it) copies the photo with its edits, to paste in a slide, a document or
  another program, at up to 2560 pixels on its long side. **Email…**, in the same menu, puts it on a new message in Mail,
  made as Export would make it. Nothing is sent until you send it.
- **Edit in Paint**, under the photo's name (**Ctrl+E**), opens the photo, as it shows with its edits, as a new picture in Paint for
  layers, painting and retouching. There, **Save back to Photo** (**Ctrl+S**), under the picture's name, keeps the result beside the photo
  as `<name>-edit.png`; saving again writes over that file. The photo itself never changes.
- **Fill** changes part of a photo with your [Images model](../guide/models-and-gateways.md#a-model-for-each-job)
  (GPT Image, or a picture model through OpenRouter): paint over the part, say what goes there (or leave it empty to
  take away what is there), and press **Fill**. The result is placed over the photo as a layer, dashed until you
  **Keep** it, **Discard** it or **Try another**. Only the painted part changes, and the photo itself never does. Each
  fill may cost money on your account.
- **Make pictures** (over an album, or on Photo's first page) makes pictures from words: say what they show, choose the shape, how
  many (up to four at once) and a style, and press **Enter**. The button says about what they will cost. On each picture:
  **Keep in** the album you came from, **More like this**, **Change a part** (opens it with Fill) and **Discard**. **Made with**, at
  the right, has the models of the services you have connected (OpenAI, OpenRouter and xAI make pictures) and what each
  costs; under **Always the same person or thing**, add a picture or a few to have new ones keep to them. **Make
  pictures like this…**, in a photo's menu, starts from that photo. Your words and the pictures you add go to the service you
  chose, on your own account.
- **Make them on this computer**, under **Made with**, is free and sends nothing anywhere. It needs a graphics card with 8 GB or
  more and one download of about 7 GB (Windows). **Set up** starts it; after that **FLUX.2 klein** is one of the models. Settings, AI
  model, Pictures sets it up too, and takes it off again.
- Every picture Mobius makes is kept in the album **Made by Mobius**, with its words, its model and what it cost. **Info**,
  under the open picture, shows them.

  ![Making pictures in Photo](../readme/apps/photo-make.png)

**Kept in:** `workspace/photos/<album>/`, your original files untouched, with edits beside each in `<photo>.edits.json`
and fills in the album's hidden `.layers` folder.

## Paint

Paint (called Canvas before) is for painting, drawing and editing pictures in layers. Photo stays the place for your
library and for adjusting photos.

- **Pictures** at the left lists your pictures, newest first. Each is an OpenRaster file (`.ora`) in
  `workspace/paint/`, a format Krita, MyPaint and GIMP also open. Click **+** (or press **Ctrl+N**) for a new picture:
  pick a size or type your own, up to 8192 pixels a side. A new picture has white **Paper** with an empty layer on top.
  Right-click a picture to rename (**F2**) or delete it; a deleted one waits in `paint/.deleted/`.
- The top bar has four places to work, each with its own tools. **Draw**: **Brush** (**B**), **Eraser** (**E**),
  **Smudge**, **Liquify**, **Retouch** (the **Healing brush** and the **Clone stamp**), **Gradient**, **Paint bucket**, **Text** and
  **Eyedropper** (**I**, or hold Alt while painting). **Select**: picking a part, moving it, filling it, cutting it out.
  **Adjust**: filters, adjustment layers and clipping. **Image**: turning, flipping, sizing and animation. A tool's key
  goes to its place by itself; hold Space to move the picture about (or **H** for the hand).
- Over the picture stand the settings of the tool in hand: the brush, the color, and sliders for **Size** (or **[** and
  **]**) and **Opacity**. The zoom is at their right.
- The picture runs to the window's edges and the tools lie over it. At the left stand the tools, and under
  them the brush's size, strength and color (press the brush again for the brushes). **Adjust**, **Image** and **Guides**
  are in the bar, and so is **Layers**, a small card at the lower right that **Keep open at the side** turns into a
  column. What a tool needs beyond that shows at the foot while you hold it. **Ctrl+0** shows the whole picture; **Fill the
  window**, under its name, goes back to the edges.
- **Brush** opens the brushes, each with a sample stroke. **Brushes and pens**: Round, Pencil, Ink pen, Marker, Soft round,
  Airbrush, Chalk, Spatter and Pixel. **Paint**: Oil, Palette knife, Dry brush, Gouache and Watercolor. **Charcoal and
  pastel**: Charcoal, Pastel and Colored pencil.
- Under them are the chosen brush's settings. **Flow** is each touch's strength and **Smoothing** lets the line trail the
  pen to steady a shaky hand. A plain brush has **Hardness**, **Spacing**, **Size jitter**, **Scatter** and **Grain** (a
  dry, papery edge). With a pen, pressure can set the size, the opacity or both. **Reset brush** puts the preset back.
  Your brush and color are remembered next time.
- The paints behave as paint does. Oil is laid in streaks by the brush's hairs, runs out along the stroke, and stands up
  off the canvas in ridges lit from the top left. **Bristles** sets how far the hairs stand apart, **Mixing** how much of
  the color already on the layer it picks up and drags along, **Thickness** how high it stands, and **Canvas** how much
  of the weave shows. Watercolor pools and gathers at its edge as it dries: **Spread** is how far the edge wanders, and
  **Paper** how rough the paper is. Charcoal, pastel and colored pencil catch on the paper's tops and leave its hollows
  bare.
- **Turn into a painting…** (**Adjust** > **Filters**) paints the picture again with real strokes, in oil, watercolor or
  pastel: a loose ground first, then smaller strokes where the picture asks for them, each following the shapes under it.
  **Detail** sets how fine it gets. Watch it, press **Stop here** when you like it as it is, or let it finish: the
  painting is a layer of its own, with your picture untouched under it. With something selected, only that part is
  painted. A large picture takes a few minutes.
- **Color** opens the color picker: drag in the square for saturation and brightness and along the strip for hue (the
  arrow keys work on both), or type a hex color. Under them are the colors you painted with most recently, then
  swatches.
- **Select** (**M**) draws a rectangle, an ellipse or a lasso (pick the shape over the picture), and the **Magic wand**
  (**W**) selects the color you click on the marked layer, within its **Tolerance** (all of that color when
  **Contiguous** is off). Hold Shift to add to the selection, Alt to take away, and both to keep only the overlap; a
  click without a drag lets go of it. While something is selected, painting, filling and the gradient keep inside it.
  **Selection**, in the bar, has **Select all** (**Ctrl+A**), **Deselect** (**Ctrl+D**), **Reselect** (**Ctrl+Shift+D**), **Invert
  selection** (**Ctrl+Shift+I**); beside it are **Fill with color** (**Alt+Backspace**), **Clear selection** (**Delete**) and
  **Layer via copy** (**Ctrl+J**).
- **Move** (**V**) drags the selected pixels, or the whole layer when nothing is selected; the arrow keys nudge them a
  pixel (ten with Shift). **Free transform** (**Ctrl+T**) puts handles round them: drag a corner to scale (Shift to
  change the proportions), an edge to stretch, inside to move and outside to turn (Shift for 15° steps). **Enter** or
  **Apply** puts them down; **Escape** or **Cancel** leaves them as they were. **Image** also flips them and turns them
  a quarter.
- **Gradient** (**G**) fades the color out along the line you drag.
- **Text** (**T**): click on the picture and type; Ctrl+Enter or Escape (or a click elsewhere) keeps it as a text layer
  named by its words. The row over the picture sets the font (Sans, Serif, Mono, Hand), size, bold and alignment, and the color is
  the brush's. Click the words again with the Text tool to change them, and drag them with **Move**: a text layer stays
  words, so it can be changed any time. To paint on it, right-click it in Layers and choose **Turn into pixels**. Text
  layers keep their words in the `.ora` file; other apps see their pixels.
- **Shape** (**U**) draws an **Arrow**, a **Box**, an **Oval** or a **Line** where you drag, to point at something in a
  screenshot or put a frame round it. Hold Shift for a square, a circle or steps of 15°. The brush's color, size and
  opacity are the shape's, and **Filled** fills a box or an oval. Over a photo or a screenshot the shapes go on a layer of
  their own, so you can move them or take them away.
- **Healing brush** (**J**): paint over a mark (a spot, a stray line); when you let go, what you painted is filled
  from the nearby patch that looks most like its surroundings, its color matched to what is around the mark.
- **Symmetry**: with the brush or eraser, **Guides**, over the picture, can paint each stroke again mirrored left and
  right, top and bottom, four ways, or turned round the center 6 or 8 ways. Faint dashed lines show the axes.
- **A picture that repeats**, for the ground in a game, wallpaper or cloth: **Repeat at the edges**, in **Guides**, makes
  paint that goes off one edge come in at the other, and shows copies of the picture around it. **Shift by half**, in
  **Image**, brings the edges to the middle, so you can mend a seam there with the healing brush or the clone stamp. Use it
  again to put them back.
- **Perspective**: with the brush or eraser, choose 1-, 2- or 3-point perspective in **Guides**. Faint lines fan out
  of each vanishing point; drag a point (its round handle) to place it, even past the picture's edge. With **Snap to
  lines** on, a stroke keeps to the guide nearest the way it first goes: towards a point, or (in 1- and 2-point)
  straight across or up, as with a ruler. Both are remembered for the next picture.
- **Smudge** (**R**): drag through the paint to pull its color along, as a finger through wet paint; it thins out the
  further it goes. The brush's size and hardness shape it, and its opacity is how strongly it pulls.
- **Filters**: **Blur…**, **Sharpen…**, **Add noise…** and more, under **Filters** in **Adjust**, change the marked layer (inside the selection, when
  there is one). The bar under the picture sets how much, shown as you drag; **Apply** (Enter) keeps it as one step,
  **Cancel** (Esc) puts the layer back.
- **Clone stamp** (**S**): Alt-click where to copy from, then paint: the brush paints a copy of the layer from there,
  keeping the same distance for later strokes until you Alt-click again.
- **Generative fill**: select a part, then **Generative fill…** in the bar and say what goes there (or leave it empty to
  remove what is there). The Images model you chose in Settings (as for Photo's Fill) makes it, and it comes in as a
  new layer, inside the selection only, named for what you asked. **Keep** it, **Discard** it, or **Try another**,
  which asks again and puts the new one in its place. Kept, it is an ordinary layer to mask, move or undo.
- **Mobius in Paint**: ask Mobius (its panel opens beside the picture) to block in flats, add a title or warm the
  picture up. It reads what the picture is made of and adds new layers on top: shapes of flat color to paint over,
  text, or an adjustment. They show dashed in Layers until you **Keep** or **Discard** them, from the bar under the
  picture; nothing else in the picture changes.
- **Layer styles**: under a layer's Opacity and Blend, **Drop shadow** and **Outline** draw round what the layer has,
  and follow it as it is painted or moved. The shadow's distance, softness and darkness, and the outline's width, can be
  changed; the outline takes the brush's color (**Use brush color** sets it again). They are kept in the `.ora` file
  beside the layer; other apps show the layer without them.
- **Layers**: **+ Layer** and **+ Adjustment**, above the list, add one. Drag a layer, or a whole group, to another place
  in the list; dropped between a group's layers, it joins the group. Everything else that can be done to a layer (duplicate, move up or down, group,
  mask, clip, lock, delete) is in the **⋯** menu beside them, the same as a right-click on its row.
- **Masks**: **Add mask** in a layer's menu gives the layer a mask, made from the selection when there
  is one. The mask's picture sits beside the layer's: click it to paint on the mask, where the brush hides the layer and
  the eraser shows it again (fill, clear and the gradient work on it too), and click the layer's own picture to paint on
  it again. Right-click to turn the mask off, apply it to the pixels, or delete it. Masks are kept in the `.ora` file
  beside their layer; other apps open the layer without it.
- **Adjustment layers**: **+ Adjustment** in Layers (or **Adjustment layer** in **Adjust**) adds a layer that changes the layers
  below it with Photo's sliders (Exposure, Contrast, Highlights, Shadows, Warmth, Tint, Saturation); they show in Layers
  when it is marked. It has no pixels of its own, only a mask (from the selection, when there is one): painting on it
  paints the mask, so the brush takes the change away there and the eraser brings it back. Its opacity sets how strong
  the change is. In the `.ora` file it is an empty layer with the settings beside it.
- **Clipping masks**: **Clip to layer below** (**Ctrl+Alt+G**, in **Adjust**, or right-click a layer) shows a layer only
  where the layer under it has pixels; an adjustment layer clipped this way changes only that layer. Clipped layers sit
  in from the left with a hooked arrow; the same keys release them.
- **Crop to selection**, in **Select**, cuts the picture to the selection's box. **Canvas size…**, under the picture's name, gives the picture more or
  less room, kept where the anchor says, and **Image size…** scales it (tick **Keep pixels sharp** to scale pixel art
  without blurring it). Each is one step to undo.
- For pixel art, the **Pixel** brush paints whole, solid square pixels (the eraser follows it), and from 8× zoom a
  pixel grid shows over the picture; **Image › Pixel grid** turns it off or on again. A small picture opens zoomed in
  by a whole step (2×, 3×, 4×… up to 32×), so its pixels stay square.
- Scroll to move around the picture, and hold Ctrl while scrolling to zoom at the pointer. **Ctrl+0** fits the picture
  to the window, and **Ctrl+1** shows it at actual size. **Ctrl+Z** undoes a stroke or a layer change, and
  **Ctrl+Shift+Z** redoes it.
- **Layers** at the right lists the layers, top first, and you paint on the one that is marked. You can add
  (**Ctrl+Shift+N**), duplicate, move up or down, or delete a layer. Hide one with its eye, and double-click it to
  rename it. Right-click a layer to lock it. Under the list are the marked layer's **Opacity** and **Blend** mode, such
  as Multiply or Screen.
- **Animation**: **Image › Animation** puts a **Timeline** under the picture, to draw frame by frame. The marked layer
  becomes the first drawing of a row; every other layer stays still, showing on every frame, as a background does. A
  drawing is a card as wide as it is held: drag its right edge to hold it for longer, or drag the card to move it, and
  what follows makes room. Go to an empty frame and paint, and a drawing starts there; **New drawing** (**N**) puts one
  after this one. **New row** is for something that moves on its own, such as dust behind a runner.
  - The drawings either side show faint behind the one you are on (**onion skin**: earlier ones red, later ones green),
    as many as **Before** and **After** say. They are only a guide: the eyedropper, the paint bucket and exports see
    the frame without them.
  - **Enter** plays and pauses, at 6 to 60 frames a second, over and over unless **Loop** is off. **,** and **.** step
    a frame, and with Shift a drawing. The animation ends with its last drawing; click **Frame 1 of 48** to end it on
    another frame.
  - **Sound**, at the foot of the timeline (or **Add › Sound…**, or drop a file there), puts music or a voice under the
    drawings, to draw to. Mobius listens to it on this computer and marks its beats down the frames, the first of each
    bar more strongly. Drag it to start elsewhere, and past the first frame to start further into it. Its speaker mutes
    it; right-click it to start it on this frame, end the animation with it, set its volume or hide its beats. It is
    kept in the picture's file: up to 8 sounds, 50 MB each. An animated PNG has no sound.
  - **In-between drawings** (**Shift+N**, or right-click a drawing): Mobius draws the ones between this drawing and the
    next in its row, from the lines of both. They stand dashed in the timeline: choose how many, and whether they slow
    at the start or the end, drag a dot on the path to bend it, then **Keep** or **Discard** them. Painting on one keeps
    them all. It follows lines made with the brush and the eraser and areas filled with the paint bucket, and works best
    when the two poses are near each other and drawn with the same lines. Nothing is sent anywhere.
  - **Mouths…** (under **Add**, or right-click a voice under the timeline): mouths that follow a voice. In the Mouths panel
    draw each mouth once, over the face; two are enough to start, and blinks and raised brows can be drawn too. Under
    **What is said**, type the words or press **Listen**, then **Place the mouths**: Mobius puts each on the frames it is
    said on, dashed, to **Keep** or **Discard**. A mouth is one drawing wherever it shows, so a change to it shows
    everywhere; right-click one in the timeline and choose **Make it its own drawing** to change it alone. Listening uses
    the listener chosen in Settings, and the panel says so when that sends the sound away from this computer. Words are
    read as English, and where each falls is worked out from how loud the voice is, so move a mouth where it is off.
  - Right-click a drawing to duplicate it, hold every drawing in its row alike, or show it on every frame.
    Right-click a still layer's name to make it a drawing.
  - **Export animation to Photo**, under the picture's name, saves an animated PNG, which plays wherever pictures show.
    The other exports, and **Save back to Photo**, take the frame you are on.
  - **Send to Video…**, under the picture's name, puts the drawings over a project's shots, see-through where nothing
    is painted, or records the whole picture as a film at the end of its cut. Over the shots they stay the ones in Paint:
    change a drawing, or the picture's name, and the film has it. Its sounds go along either way.
  - Each drawing is a layer, so a picture holds up to 100 of them. Pictures animated before the timeline, with a layer
    for each frame, open as a row of drawings.
- **Add › Open PSD or image…** (**Ctrl+O**) opens a Photoshop file as a new picture with its layers: their names,
  opacity, blend modes, hidden layers, masks, clipping, groups, drop shadows and outlines come across. A group inside
  a group becomes part of the outer one, as Paint's groups are one level deep. Text, adjustment and smart-object
  layers come in as the pixels Photoshop saved for them. A PNG, JPEG or WebP opens as a picture with one layer.
- **Save as Photoshop (.psd)**, under the picture's name, saves the picture with the same layers, groups, masks, blends and styles in
  the workspace's **Exports** folder, for Photoshop, Krita, GIMP or Affinity. Adjustment layers are left out; their
  look is in the flattened picture the file opens with.
- The picture is saved by itself a moment after each change; the foot of the page says **Saved**. **Export**, at the end of the bar, takes it out as a
  picture; **Export as PNG** (or JPEG) **to Photo**, under its name, flattens the picture and puts it in Photo's **Paint** album (**Canvas**, if you have that one from before).
- A picture opened from Photo says so along the foot (**From** the photo's name), and **Save back to Photo**
  (**Ctrl+S**) keeps it beside that photo.

## Music

A studio for writing, recording and mixing songs.

![The Music app in Mobius](../readme/apps/music.png)

- **The first page**, where no song is open, has six grooves drawn as rings of their own notes: French house, Late night
  beat, Live band, Club, Slow and wide, and a film score for strings, brass, piano and drums. Rest on one to hear it
  (or press Space on it); press it and it is a song of your own, with its parts also waiting in the first scene of **Play it live** (not the film score's). Your own templates are there too. Below them, **A song
  from words** makes a whole one with singing (below), **Hum a
  tune** records you and writes what it hears as notes for a piano, **Play it in** opens a piano on your keys, **Drop in
  a sound** starts from a WAV, MP3, M4A, FLAC or MIDI file, and **Empty song** starts with nothing. **Start from a groove** in
  the Music menu brings the page back.
- The song takes the window. One capsule in the middle of the bar has To the start, Play, Record and
  where you are; press its speed and key (**92 bpm, D minor**) to change them, tap the speed in, or turn on the metronome,
  the count in and the loop. Type a speed and press Enter, or leave the box. In a small window the capsule stands over the
  foot. At the foot is the chosen track's **Sound**: the six knobs that matter most, how loud it is, and keys (or a kit's
  pads) to try it on, lit by what plays. **Notes**, **Effects** and **Mixer** beside it change what the foot shows; its
  pin keeps Effects or the Mixer open at the window's side, and Music remembers that. **Add** has the kinds of track,
  **New song from a template…**, and **Sounds and loops…**. **Sounds and loops** is the list at the left of the song: a
  search over All, Sounds, Drums, Instruments, Clips and Effects, then your Samples, Make and Plug-ins. Press one to go in
  and the arrow to come back; press a sound to hear it, and drag it onto a track or press Enter to use it. The button beside
  the song's own, or Alt+L, folds the list away and brings it back, and Music remembers which. In a small window Alt+L opens
  it over the song. **Play it live** goes to Session and back
  (Alt+1, Alt+2). **All tools** brings back the whole set below: automation, split, loop, the mixer, export and the
  tracks' own sliders. Without it, everything is still under the app icon at the top left, or with Ctrl+K. The rest of
  this page says what each does; where it names a side panel, All tools shows it.
- **Songs** in the Songs panel, newest first, with **Sounds** below them: pick Drums, Bass, Piano, Pad or Lead to add a
  track of it to the open song. **Recorded** is real players: strings, violins, cellos, short strings, brass, horns,
  trombones, tuba, an upright piano and concert drums, each note a recording of the instrument. Choose which on the
  track's device; they come with Mobius and need no download. A louder note is played louder, not just turned up. **From Mobius** lists songs with a part Mobius wrote that you have not kept yet. The
  last song you had open opens when you come back. Right-click a song to delete it; Music asks first.
- **The top bar** holds **Add** (a track, or a MIDI file), Play (Space), Stop (twice, or Enter, to go back to the start)
  and Record (F9), **Session** and **Arrange** to switch between, then the tools of the one that shows, Loop (L), Capture, the computer keyboard and the Mixer. **Export** is at its end; **Export as a loop** there saves an Ogg that goes
  round with no gap, for a game. Where the song is, its tempo,
  meter and key stand over the tracks, to read and to change, with the metronome (K).
- **A song from words**, on the first page or under **Make**, **Song** in the Browser, makes a whole song with singing. Say
  what it is, write the words or leave them empty to have them written, and choose the voice and the length. It opens as
  tracks of its own (voice, drums, bass, and guitar and keys) with its verses and choruses as sections, so you can mute
  the drums or play your own bass. A card lets you listen, make another take and switch between takes, and Keep or
  Discard it. **Words**, at the right, lights the part being sung; press a part's name to go there. **Change** gives one
  part other words and sings only that part again, its music too; the rest stays the sound it was. In a song that has
  music already, the new one is made in its tempo and key and starts on the next bar.

  It is made on this computer for free once that is set up (a graphics card with 6 GB or more), or by Lyria 4 through
  OpenRouter or Google Gemini, about $0.10 a song; the button says the price. What you wrote is sent to the service you
  choose. Splitting into tracks and singing a part again always happen on this computer, each after its own one-time
  set-up.

![A song made from words in Music, with its tracks, its words and the card to keep it](../readme/apps/music-song.png)

- **Two views**, switched in the top bar. **Arrange** is the song from start to end, as below. **Session** is for
  trying parts against each other and playing them: tracks are rows, the song's parts (scenes) run across, and a clip is
  a circle of its own notes with a hand that goes round as it plays. Press a clip's circle to start it on the next bar;
  it goes round until its track is stopped or another of its clips starts. Press its name to open its notes, where Clip
  length sets how long it goes round (1 to 16 bars). A scene's block at the top starts every clip under it and shows how
  loud that part is; double-click it to name it. Rest on an empty place for **Record**, and **Idea**: a loop that fits
  there, in the song's key and over that scene's chords (Try another idea here, in a clip's menu, writes another).
  Click the place itself for an empty clip. Right-click a clip to duplicate it into the slot below or delete it (Ctrl+D
  and Delete work on the chosen clip).
- **Play the whole song.** Under the clips, hold a pad and the whole song does it until you let go: Close the filter,
  Stutter, Echo out, Drop out, Slow to a stop, Lift off. **Move** does two things at once under one finger: darker to
  brighter across, more room up. What you play is drawn beside them. Press Record first and it is written into Arrange
  as you play; without it, **Put it in Arrange** keeps it afterwards. In Arrange the pads you held are blocks under the
  tracks, and Delete takes one out.
  Clips are saved in the song as each track's `slots`, and scene names as `scenes`.
- **Tracks** are rows: a small picture of what plays each one in the track's color, its name and instrument on the left,
  the notes as solid clips in the track's color along the bars. The rows share the height there is, so a song of a few
  tracks fills the page and a long list stays small. The whole song fits across the window; Ctrl and the
  scroll wheel zoom in. Hover a track for Mute and Solo, or right-click its header to edit the notes (Enter),
  duplicate (Ctrl+D), mute (M), solo (S) or delete it (Delete); the keys work on the chosen track. Deleting says what
  went, with Undo. **Add track** after the last track adds one from the same sounds.
- **What Mobius changed** is lit in place, with a few words on each track ("2 dB louder", "Silent for half a bar"),
  and the sections it touched show how loud they were as a dashed line. A card says what you asked and what it did.
  Play on the card starts a bar before the change, and **Before** and **After** go between the two at the same moment,
  without stopping. Then Edit, Discard, Try another or Keep.
- **The bottom area** shows the chosen track: its notes or its devices. **Shift+Tab** switches between them (or pick
  Notes or Devices at the left of its bar), double-clicking a clip opens the notes and double-clicking a track's header
  opens its devices.
- **Devices** run left to right in the order the sound flows. The arrow in a device's head folds it to that head, so a long chain fits, and opens it again. A small Track strip comes first, with the track's
  color, Volume and Pan. Then comes the instrument, with a switch that bypasses it alone (saved as `instrumentOn`) and a
  menu at its end to change it, and its sound in four groups:
  - Oscillator: Shape (sine to saw), Detune, Sub (a sine an octave down) and Drive.
  - Filter: a curve with one point to drag, across for Cutoff and up for Resonance. Sweep, in the row of values under
    it (drag it or type), opens the filter at each note's start and closes it over the decay; the thin line and Opens to
    show how far.
  - Envelope: Attack, Decay, Sustain and Release drawn as one shape, with a handle at each corner to drag.
  - Motion: Vibrato and its Rate.

  A drums track has a Kit instead: Tune (in semitones), Decay and Tone, which move every drum together. Under it,
  **Pads** has a pad per drum: press one to hear it (higher on the pad is louder, or Q W E and A S D once the pads
  have focus), and the chosen pad's Tune, Decay, Level and Pan set that drum alone.

  Volume is a slider; the other settings are knobs, two to a row, with their value in mono under each. Drag a knob
  up or down (Shift for finer), or use the arrows, and double-click it to put it back. Everything is saved in the song
  (`pan`, `sound`, `kit`, `pads`), so Mobius can read and set it too.
- **Instrument Stack** (the stack button by the instrument's name, as Live's Instrument Rack, 22): chains side by side,
  each with its own instrument, a key zone (Key low and high), a velocity zone, Volume, Pan and Mute. Each note plays on
  every chain whose zones hold it, in place of the track's instrument, so a split or a layer is a couple of chains.
  **Add chain** adds one, up to 16. Saved as the track's `stack`.
- **Effects** follow the instrument, to its right. **Add effect** puts an EQ (three numbered bands on a curve: drag a
  band across for its frequency and up for its level, and scroll on the bell to make it wider or narrower), a
  Compressor (Threshold, Ratio, Attack, Release, Makeup), a Delay (a time in notes, Feedback, Mix) or a Reverb (Size,
  Damp, Mix) at the end of the track's chain. After Live 12's (26), there are also a Gate (Threshold, Return, Floor,
  Attack, Hold, Release), a Limiter (Gain, Ceiling, Release, and switches for True peak, which holds the wave between samples too, and Soft
  clip, which rounds the sharpest peaks off), a Saturator (Drive, Shape, Output, Dry/Wet), an Auto
  Filter (a filter type, Frequency and Resonance, swept by an LFO of a Shape, Rate and Amount; its **Warm** circuit filters as old
  synths do, twice as steep, with a Drive, and sings with the resonance all the way up), a Chorus (Delay, Rate,
  Amount, Dry/Wet), a Phaser (Frequency, Rate, Amount, Dry/Wet) and a Beat Repeat (Live 12's, 29.5: every Interval,
  Offset sixteenths in and by Chance, it takes a Grid of what comes in and repeats it for its Gate, each repeat
  quieter by Decay, at its Volume, mixed with the input, in its place or alone; it follows the song's beat). The
  Workbench can't draw the Gate, Limiter, Beat Repeat, Pump, Beat Shaper, Talk Box or Chorus yet. Each one has a switch to turn it off, a grip to drag it along the
  chain (or move it with the arrow keys), and a button to remove it. They are saved in the song as `fx`.
- **Pump** makes a track breathe with the beat, as French house does: it ducks by **Amount** on every beat (or every
  1/8, 1/2 or bar) and swells back over **Length**. **Ducks to** picks a drums track instead, and then it follows that
  track's kicks and nothing else in it, even when that track is turned all the way down.
- **Beat Shaper** moves a sound along curves you draw over the beat. **Moves** picks what the curve is for: Volume,
  Filter, Pan, Width, Drive or Time, each with its own curve and a dot when it has one. Click to add a point, Alt-drag
  the line to bend it, turn on **Draw steps** to draw in steps, or start from **Ready curves** (a gate, a wah, a
  stutter, a slow stop, a turn backwards). The drawing **Goes round every** 1/16 to 4 bars, with the beat or from each
  kick of the track in **Starts with**, and moves all of the sound or only its lows, middle or highs. **Amount** can be
  automated, so a stutter comes in just where you want it.
- **Analog**, an instrument, sounds like an old synth: no two notes come out quite the same. **Character** has what
  matters most: Brightness, Resonance, Drive, and **Drift**, how unsteady it is. Then come its two oscillators (saw,
  pulse or triangle), the envelopes for its warm filter and its loudness, and **Playing**: Glide slides from note to
  note, and One note at a time suits basses and leads.
- **Talk Box** makes a synth say vowels: **From** one **To** another, with each note, with the beat or by hand
  (**Mouth**, which automation can move), in the time **Takes** gives. **Tone** makes the mouth smaller or bigger,
  **Sharp** clearer and **Drive** brighter. **Says** picks another track, a voice for instance, and the synth then says
  what that track says, as a vocoder. It works best on a bright sound.
- **Chorus-Ensemble** has an **Ensemble** mode beside Chorus and Vibrato: three voices a side, for a wide sound out of a
  synth that has none, with its lows left in the middle.
- **Sidechain**: a Compressor or Gate (and a song's own device with a compressor in it) has a Sidechain section, as in Live
  (29.9.1). **Audio from** picks another track whose level triggers it, so a kick can duck a bass or pad; **Gain** raises
  or lowers that level and **Dry/Wet** blends the ducking with the compressor's own. Automatic makeup is off while
  keyed. **Sidechain EQ**, with or without another track, lets only one band of what triggers it count (a type,
  Frequency, Q and, for a bell or shelf, a gain), so a gate opens on the kick but not the hats. **Before its volume**
  hears the other track before its fader and effects, so a silent kick can still duck. Saved as the effect's
  `sidechain`.
- **Finish the song** (in the bar, beside Mixer) takes a loop to a finished song. **Build a short song** or **a full
  song from the loop** (40 or 80 bars) lays it out as an intro, a groove, a rise, a drop, a break, a second rise, a
  bigger drop and an outro: filters open into each drop, drum rolls and a riser lead up to it, a crash lands on it,
  the kick is heard as through a wall before the last one, and that has the lead an octave up. Each drop is louder than what leads into it. **Balance the tracks** listens to each track and sets its volume by what it is
  for (drums, bass, chords, a lead, a voice); how it moves is kept. **Finish for streaming** (−14 LUFS) and **Finish loud** (−9) listen to the whole
  song and put a limiter at the end of Main, with no peak over −1 dB.
  Sections stay apart in loudness, and a song is not pushed on once more would only flatten it. Each is one Undo.
- **Stack** (Live's Audio Effect Rack, 22): in Add effect, a Stack runs chains of effects side by side, each with its
  own Volume, Pan, mute and effects (Add chain for another, up to 16). Its eight macros each have a **Map** menu of the
  settings in its chains; a mapped setting moves between From and To as the macro turns. Automation and modulators can
  move a macro or any effect in a chain. Saved as an effect with `kind: "stack"`.
- **Modulators** follow the effects: **Add modulator** puts an LFO (Shape, a Rate synced to the song or in Hz, Phase),
  a Shaper (a line you draw through one round, then Rate and Phase as the LFO's) or an Envelope Follower (Attack, Release) on the track, as Live's devices of those names. **Moves** picks the setting
  (Volume, Pan, a send or an effect setting) and **Amount** how far, as a share of that setting's range. Saved as the
  track's `mods`, in the setting's own units.
- **The notes editor** draws, moves and stretches notes, selects with
  a box and snaps to the grid. **Draw** (the pencil, or B) makes a drag write a note in each grid step along the row it
  started on, or take notes out when it starts on one; each stroke is one Undo. With notes picked, Ctrl+E cuts each at the playhead (or at
  its middle), Ctrl+J joins those of a pitch into one, and Ctrl+L loops the bars they are in. When a note is picked, its name, Velocity
  and Delete join the bar, on a second line if the bar is narrow. Drums get a tall row per drum, named in full. **Steps** shows one bar as sixteen steps, the step sequencer: a row per
  drum, or for any other instrument a row per note of the song's key across two octaves (pick them with Range, and how long each step plays with Note length). Rows are named as the song's key spells
  them, so B♭ in F major. Piano roll and Steps switch how you edit the notes. In Steps,
  click a step to switch it on or off (Shift+click for an accent), drag across to paint, and pick the bar beside it. Under it, the **velocity lane** has one bar
  per note: drag up for louder, down for softer. The notes and devices are the bottom panel (Clip or Devices, Shift+Tab
  switches): drag its edge, or press Up and Down on it, for more room; double-click it for the usual size.
- **The computer keyboard** plays the chosen track: turn it on with the keys button in the top bar. A S D F G H J K
  play the white keys from C and W E T Y U the black ones; Z and X move down or up an octave and C and V make it
  softer or louder (the octave and velocity show beside the button). On a drums track, A S D F G H are the drums from the
  top. The keys you hold light up on the notes editor's keyboard. **Record** (the dot after Stop, or F9) plays from the playhead with the computer
  keyboard on and writes what you play into the chosen track as notes, as you play them; Record or Stop ends the take,
  and one Undo takes the take back. It records in the Arrange view for now. A chosen MIDI track is armed for its notes;
  an audio track records its input only once its **Arm** button (the dot by M and S) is on, so choosing one never opens
  the computer's input (Live 12, 19.2). An audio track's **Monitor** (in its right-click menu and its Audio from menu)
  says when you hear its input: **Auto** while it is armed; **In** always, armed or not, in place of its clips (to play
  a guitar through the track's effects); **Off** never, though an armed track still records (for when you listen
  through an interface). The track's header shows In or Off when it isn't on Auto.
  Audio recorded with the loop on goes round with it: each time round is its own take lane, and the track plays the
  latest pass, so you can record several tries in one go and comp the best parts afterwards. Notes recorded with the
  loop on keep a take lane per pass too, while the track keeps every pass's notes, as MIDI recording adds.
- **Fades** (Live 12, 22 "Audio Clip Fades"): hover an audio clip in Arrange and drag the small handle at its top-left
  or top-right corner to fade it in or out; the shading shows what the fade takes away, and a double-click on a handle
  takes the fade away. Where two audio clips meet, as a comp or a cut leaves them, they crossfade over the longer of
  the two fades there (10 ms when neither has one), so a comped part joins the take beside it with no click or dip: two takes crossfade keeping their loudness, and the two halves of one clip cut apart play on as one sound.
- **Expression** (the Expression button over the notes editor, Live 12's Note Expression): each note's own pitch bend,
  slide and pressure, drawn under the roll for the picked note, and recorded from a MIDI keyboard's wheel, slide and
  pressure (an MPE keyboard's per note). Synths and sampler tracks play it: on a sampler, bend changes how fast the
  sound plays, pressure swells it and slide below the middle darkens its tone. Plug-in instruments get it as each
  note's own expression (CLAP note expressions; VST3 note expression and polyphonic pressure), so instruments that
  support MPE bend, press and brighten each note on its own.
- **Sections**: over the tracks, the song's parts (Intro, Break, Drop) stand as blocks, each with its length and how loud
  the song is through it, as Mobius hears it a moment after you stop changing things. Press one to go there, drag it to move it with everything
  in it, on every track, drag its left edge to change where it starts, double-click to name it. Right-click to loop it,
  play it again, copy it to the end, join it to the one before or delete it with its music. **+** at the end adds one. Previous
  and Next, above the song, step from one to the next. Saved as the song's `locators`.
- **Automation** (the line button in the top bar, in Arrange, or A): lines drawn over each track's clips that move its settings
  as the song plays. The chosen track opens up, with its lines listed under its name: press one to draw it, press it again
  to choose the setting it moves: Volume, Pan, a send, or a setting of one of the track's effects (EQ bands, delay time,
  feedback and mix, compressor makeup, reverb mix, and the newer effects' main settings). **Another line** shows one more. Click
  the clips to add a point and drag to place it, drag a point to move it, double-click it (or Delete) to take it out.
  Alt-drag between two points bends the line. Press a section, or Shift-drag, to pick a stretch: ready shapes (Rise,
  Open up, Fall, Drop out, Wobble) appear beside it, and its right-click menu has more, with copy, paste and repeat. B draws in steps, or freehand with Alt. A
  clip is still taken by the strip along its top. **Record knob
  moves** in the ruler's menu writes the knobs you turn as the song plays. With points, the setting follows the line as it plays;
  with none, it stays where it is set. Moving an automated knob or fader by hand overrides its line, which grays with a
  Re-enable button; the track menu's Re-enable automation brings back every line (Live 12, 25.4). Saved as each
  track's `auto` and `autoOff`.
- **Clip envelopes** (Live 12, 27): under a clip's notes and velocities, a lane moves that clip's Volume (a share of
  the track's), Pan (added to the track's), a send, or one of the track's effect settings (the setting itself, over its
  automation while the clip plays), in the clip's own beats; it goes round the clip's loop and moves with the clip. Its
  name chooses the setting. **Unlink** (in the same menu, 27.3) gives the envelope a loop of its own, with a Loop start
  and Loop end in beats from the clip's start, so a 3-beat sweep can drift across a 4-beat clip. Saved as the clip's
  `envelopes` and `unlinked`.
- **Export as WAV** (**Export** at the end of the top bar, or Ctrl+Shift+E): plays the whole song into a file, every track
  through its sound, devices, pan and volume line, plus two seconds for echoes to ring out. 44.1 kHz stereo, saved in
  the workspace's `Exports` folder (Show in folder opens it), never over an earlier export.
- **Loop**: drag along the top of the ruler to loop some bars. Right-click the ruler (or press its top twice quickly)
  to loop the whole song again; its menu also turns the metronome on (K), adds or removes four bars, and zooms.
- Mobius writes songs as notes, not finished audio. A song is a JSON file it can read and write like a score, with your
  recordings beside it.
- A song just opened has the keyboard, so **Space** plays it straight away. It plays and pauses from any button in
  Music too, in the bar or on the page (Enter presses the button), and is a space only where words are typed.
- **Ask Mobius** for a part ("a bassline under this") or a sound ("make the pad warmer", "more space on the keys").
  Its change is a proposal until you keep it, and the card names each setting it moved ("Pad: cutoff 4.2 kHz →
  1.8 kHz"); Edit opens it. While the
  song plays, a change is heard within a beat or two without stopping it.

**Kept in:** `workspace/studio/`, each song a JSON file of notes; exported sound in `workspace/Exports/`.

## Video

Cut footage into a short film.

![The Video app in Mobius](../readme/apps/video.png)

- **Start a film** with a title card, a picture or a clip. Drop films, pictures and sounds on the timeline and they are in
  the film where you let go; dropped anywhere else on the page, or chosen with **+**, **From this computer…** or **From
  Mobius…**, they go at its end, and sounds under it from the playhead. Photo and the other apps send pictures with
  **Use in…**. A picture shows for five seconds until you drag its end or type another length.
- **Projects** in the Videos panel, each with its footage. Files dropped on the panel, or added with + beside Footage, stay
  out of the film until you put them in.
- **The timeline** shows each shot as a numbered filmstrip, with what is heard in it drawn along its foot, so a pause is
  a gap you can see. Trim from either end, split, duplicate, move and remove shots.
  Right-click a shot for its menu, or a clip in Footage to add it or show its folder.
- **Cut the pauses**, in **Cut**, finds every stretch where nobody is speaking, takes it out, and closes the film up. A
  breath is left at each side of the words, and captions, sounds and clips over the shots stay on their moments. With a
  shot chosen it does that shot; with none, every shot whose sound is on. A shot nobody speaks in is left alone. It
  listens on this computer and nothing is sent, and one Undo brings it all back.
- **Words**, in **Cut**, is the film to read. **Write down what is said** listens once to what the shots say, a phrase
  at a time; choose a phrase and the film goes there. **Take out** (or Delete) removes it from the film with the pause
  after it, and the film closes up. It stays in the words, crossed out, and **Put back** (or Enter) returns it. Drag or
  hold Shift for several. A phrase is what is said between two pauses; a single word inside one is not cut, since
  nobody can hear exactly where it ends. The listener chosen in Settings, Voice does it, as for captions.
- **The viewer** plays the shots in order, and full screen with F. Beside its buttons are saving the frame as a
  picture and the timeline's zoom.
- **The top bar** has four ways to work on the film, each with its own tools and its own part of the Shot panel. **Cut**
  splits, trims and orders the shots, and sets the film's shape and export size. **Look** has color, movement and fades, each
  shown on the chosen shot's own picture.
  **Titles** has titles, title cards and captions. **Sound** has music, sounds and how loud a shot is. Duplicating and
  removing the chosen shot are there in all four, and **Export** is at the end.
- **The Shot panel** in the [inspector](../getting-started/tour.md#the-inspector), open from the start, shows the chosen shot: In and Out as timecode (type `0:02.5`, or
  plain seconds), its title, and its place in the cut.
- **Color**, in **Look**. Start from a film look, each shown on the shot's own picture, then finish it by hand: a wheel
  each for the shadows, midtones and highlights with its own brightness, then warmth, tint, dark corners and film grain.
  **Match another shot** gives this shot the light and color of any other in the film, so clips from different cameras
  or times of day belong together. **Use on all shots** gives the whole film one look.
- **From the shot before**, in **Look**, is how a shot takes over: a cut, a dissolve, a wipe, a push, a zoom through, an
  iris, a blur, a light leak, a white flash or a dip to black, each drawn on your own two shots.
- **Title styles**, in **Titles**: Plain, Cinema, Story, Name, Poster, Outline and Glow, with a smaller second line and
  a way to come in. Words are dark over a light picture and white over the rest, with a soft
  plate behind them where the picture would hide them. **Cinema bars**, with no shot chosen in **Cut**, give the film the wide picture of the cinema.
- **Move**, in **Look**, pushes in, pulls out or pans over a shot. **Your own** sets the move by points: go to a
  moment, zoom, and place the picture with the sliders, or scroll and drag in the viewer. The picture glides from point
  to point; one point alone reframes the whole shot, to fill a tall film with a wide clip, say. The points show as
  diamonds on the chosen shot, and stay on their moments when it is trimmed, split or sped up.
- **Over the shots**, a second picture track: with no shot chosen, **Cut** puts a clip over the shots at the
  playhead, in a lane above them. Drag it along the lane to move it, or by an end to trim it. Show it over the whole
  picture (a cutaway, while the shot's sound goes on) or small in a corner (picture in picture), silent unless you give
  it a volume. The export draws it the same way, under the shot's title.
- **Drawn in Paint**: an [animated picture](#paint) is listed under the footage. Put it over the shots at the playhead
  with its **+**, or drag it to the timeline. In the viewer, drag it to place it (the arrows nudge it), or a corner to
  size it. The panel has it play once or **loop**, with or without a shadow, and **Everything** brings its painted
  background too. With a sound under it in Paint, it is heard, by the volume in the panel. **Open in Paint** changes the drawings, here as well. The export draws them at full quality.
- **Captions**, in **Titles**. **Write captions** listens to the shots and sounds and puts what is
  said at the moment it is said; one Undo takes them all back. The listener chosen in Settings, Voice does it: on this
  computer (free, and nothing is sent), or a service, which the panel names first as it gets the film's sound and may
  charge. Listening on this computer writes English. Or add captions at the playhead, or bring in an `.srt`; change the
  words and times in the list, and save them out as an `.srt`.
- **Keys** as in other editors: Space plays, S splits, I and O set the shot's start and end at the playhead,
  Ctrl+D (⌘D on a Mac) duplicates, the arrows step a frame and Up and Down jump between edits.
- **Make a shot**, in **Cut** and in a shot's own menu, makes footage you don't have. Start from **Words**, from **A
  picture** (the one at the playhead, one from Photo, or a file), or **Join two shots**, which starts on the last picture
  of the chosen shot and ends on the first of the next. Choose how long, whether it has sound of its own, how many to
  make and what makes it; the button says about what they cost before you press it. It takes a minute or more, and goes
  on if Mobius is closed. The first to arrive is tried in the film, dashed; choose another take to see that in its
  place, then **Keep in the film** or **Discard**. A shot Mobius made says so in the Shot panel, with its words and cost.
  It uses a service you have connected in Settings, AI services (OpenRouter, Google Gemini or xAI), and the words and
  pictures you give it are sent there. **Make them on this computer** is free and sends nothing: shots of 3 or 5 seconds
  without sound, with a graphics card with 12 GB or more and one download of about 10 GB (Windows). Those need Mobius
  open while they are made. A shot finished in 3D is made there instead: its Shot panel has **Open the
  scene**, and **Use the newest** once the scene has a newer take.

![Make a shot in Video](../readme/apps/video-make.png)

- **A whole film from one ask.** Tell Mobius what the film is ("a 28 second film of the Cape trip, with music") and it sets
  out a plan: shots cut from your footage, title cards, animations from Motion, scenes from 3D, new shots only where nothing
  else will do, a song, words read aloud and sounds. Each part shows what it costs with what you have connected. Press a part to
  leave it out, open it or make it another way, or choose **Only the free ones**. Nothing is made or spent until you press
  **Make it**; the parts then take their places as they come, and the song opens in Music as one of its own. **Put the old film
  back** returns to what you had. A part that fails says why and can be tried again by itself.

![A film Mobius planned, with what each part costs](../readme/apps/film-plan.png)

- **Export** saves the film, titles and sound included, as a video file in the project's `Exports` folder (MP4
  where the window can make it, otherwise WebM). It plays the cut through once while it is made, so a two-minute film
  takes two minutes; Stop ends it early. Music and sounds longer than the film fade out with it. Once it is saved, **Use
  in…** and **Email…** take it further.

**Kept in:** `workspace/video/<project>/`, the cut as `cut.json`, what is said as `words.json` and exported films in `Exports/`. What shots Mobius made were
made from is in `made.json`, and discarded ones go to `Discarded/`. Your clips are never changed.

## Recorder

Record your screen, your camera or your voice, take screenshots, and have them ready to share.

![The Recorder app in Mobius](../readme/apps/recorder.png)

- **Record** asks what to record: a whole screen, one window, a part of the screen, the camera, or only your voice. Your
  camera, your microphone and the sound of any program on the computer can go with the screen, and it can wait three
  seconds first. Mobius steps out of the picture, and a small bar over your other programs shows how long it has run, with
  Pause, Discard and Stop.
- Recorder opens on a large picture of what will be recorded, with one row under it: the screen or
  window, your camera, your voice and the computer's sound, then Record. Your camera and microphone stay closed until you
  press them. Waiting three seconds, and which camera or microphone, are under the app icon at the top left. While it records
  you see how loud it is, and Start again begins afresh. Your newest recordings are at the foot.
- **The finished film** is there when you stop, with a few switches beside it: zoom in where you clicked, captions, cut
  the pauses, your camera in a round corner, and a background behind the screen. Change any of them at any time; the
  recording itself stays as it was made.
- **Screenshots** of a screen, a window or a part, with "The same part again" for a series. Mark one up with arrows, boxes,
  freehand lines, a highlighter, text and numbered steps, put a spotlight on what matters, hide what nobody should see,
  crop it, and put a background behind it. Ctrl+C copies the marked-up picture. While you choose a part or crop, a
  magnifier shows the exact point, and the arrow keys move the part by one.
- **A long page** becomes one picture: choose the window, scroll it down yourself, and press Done. What stays put, such as
  a bar at the top, is kept once. If you scroll too fast for the pieces to be matched, Mobius says so and waits for you to
  scroll back. It ends by itself when the window closes, when the picture is as tall as it can be, or after a minute
  without scrolling, and keeps what it has.
- **Pin on top** keeps a screenshot over your other programs, to copy from or look at while you work. Drag it anywhere,
  make it bigger or smaller, and press Esc in it to close it. Up to five at once; they stay out of your recordings.
- **Compare with** (under the name, or by right-click in the library) lays one screenshot over another with an edge to
  drag, or shows them side by side, and outlines what changed. Keep the two as one picture if you want to send it.
- **Use it in** sends it on: a film opens in Video as a project you can cut further, or goes into a new slide, note or
  email draft; a screenshot can also go into a new document, or open in Paint or Photo. A document, a slide, a note and an
  email take up to 20 MB. Nothing is sent for you.
- **The library** keeps everything by day, by kind and in collections of your own. Search finds a recording by its name and
  by what was said in it.
- **Words** of a voice recording are written down when you ask, by the listener chosen in Settings, Voice.

Only you can start a recording. Mobius's agent has no tool for it, and Mobius may look at a screen only when
you press Record or Screenshot, and for a long page only until you press Done. While a screen is recorded, Mobius notes where the mouse is pressed, for the zooms, in that
recording's own files and nowhere else. It never notes keys.

What you hide in a screenshot is gone from the picture you copy, save or send on. The picture as it was taken stays in the
recording's folder as `Screenshot.png`, so you can change your mind: delete the screenshot if that should not be kept.

**Kept in:** `workspace/recordings/<name>/`, on this computer: `Screen.webm`, `Camera.webm`, `Voice.webm` or
`Screenshot.png`, what was chosen in `about.json`, the marked-up picture as `Marked up.png`, and saved films in `Exports/`.

**Good to know:** recording a screen needs Windows for now; the camera and the voice work elsewhere too. Films are saved
as MP4 where the window can make it, otherwise as WebM. Mobius's own window can't be recorded by itself; record the whole
screen instead.

## Code

A code editor for projects in your workspace.

![The Code app in Mobius](../readme/apps/code.png)

- The top bar has **Write**, **Changes** and **Run**, each with its own tools and its own list at the left. **Write** has the
  project's files as a tree, with the changed ones above it, and Search and Problems. **Changes** has the branch, each changed file,
  **Commit…** and **Push**, and Compare, History, Pull requests and Local history. **Run** has the project's tasks, and Tests,
  Debug, Console and Preview. **Run…**, **Split** and **Terminal** are there in all three.
- Code opens on the file alone. One capsule at the foot has **Run** (it runs what you ran last, or asks;
  the arrow beside it has the other ways: another task, Debug, the page, the console), what the last test run found, how many
  files changed since the last commit, and **Terminal**. Each opens what it names, and what you leave open is open next time.
  Files, the branch and earlier versions are in the list at the left (Alt+L folds it away and brings it back), and Split and Compare are in the name's menu.
  What Mobius changed is marked on its lines, with **Why**, **Undo**, **Try another** and **Keep** under each change.
- **The open file's name** in the bar opens its menu: your other projects, **Revert** and **Close file**, and the panels. A row of
  tabs shows once a second file is open, and **Save** at the right while something is not saved.
- **Projects** keep their files as a tree. Files Mobius changed in its last turn have the same dot as in every app.
- **A project's folder renamed by another program** (Explorer, git, a script) while it is open is found again under its new
  name, and what you typed saves there. One that was moved away or deleted says so above the file: **Choose its folder…**
  goes on where it is now, and **Save a copy…** puts what you typed in a folder you choose, over nothing.
- **The editor** types like a text field and reads like code, as in Xcode: the current line is lit, brackets and quotes
  close themselves, Tab and Shift+Tab indent, Ctrl+/ comments lines (in a block comment for CSS, HTML and Markdown), Ctrl+F finds and Ctrl+G goes to a line. Every
  change can be undone with Ctrl+Z.
- **Many cursors and big files**: Ctrl+D adds the next match, Alt+click and Ctrl+Alt+Up/Down add cursors, Alt+Up/Down
  move lines. Regions fold from the gutter or Ctrl+Shift+[ and ], the scope you are in stays at the top while you
  scroll, and Ctrl+Shift+O goes to anything the file defines. Ctrl+H finds and replaces, by whole word or pattern.
- **Language smarts** come from a language server already on your computer, or in the project's own
  `node_modules/.bin`: typescript-language-server (it needs TypeScript 5 in the project, `npm i -D typescript@5
  typescript-language-server`), rust-analyzer, pyright, gopls, clangd, and the vscode CSS, HTML and JSON servers.
  Nothing is downloaded. Problems are underlined and listed in the **Problems** panel (F8 goes to the next), completions
  show as you type or with Ctrl+Space, typing a call shows its signature above the cursor with the parameter you are
  on in bold (the arrows step through its overloads, Esc hides it, Ctrl+Shift+Space brings it back), resting the
  pointer on a word shows what it is, resting the cursor on a word marks its other uses in the file (where it is set
  marked more strongly; without a server, the same word's other places), F12 or Ctrl+click goes to its
  definition, Ctrl+F12 to its implementation (a list when there are several), the editor's menu to its type's
  definition, Shift+F12 lists every place it is used (narrow the list by file or text, Enter goes there), Shift+Alt+H
  lists what calls the function, Ctrl+T goes to a function, class or type in any file of the project, F2 renames
  it everywhere, Shift+Alt+F formats (**Format on save** is under **Options** in the status line) and Shift+Alt+O organizes
  the file's imports (**Sort imports on save** is under **Options**). Ctrl+. (or **Quick fix…**
  on a problem's hover) lists the server's fixes for the cursor's place, such as adding a missing import; one is a
  single step to undo. Right-click in the editor for all of these and cut, copy, paste and comment. A server that is
  missing or would not start says so in the status line, with Retry.
- **Edit with Mobius** (Ctrl+I, or the editor's menu): select some lines, or put the cursor on a blank line, and say
  what to change or write. Mobius puts its answer in place of those lines, marked with its dashed edge, with what was
  there shown struck through below the box. **Keep** (Ctrl+Enter) or carry on typing keeps it; **Discard** (Esc) puts
  the lines back; **Try another** asks again; typing another request ("and handle the empty list") changes it further.
  Mobius only answers here (it changes no files itself), and each edit has a chat of its own.
- **Mobius suggests as you type** (under **Options** in the status line, off at first) shows the code a model running on this computer would
  write next, as gray text at the cursor a moment after you stop typing at the end of a line. Tab takes it, Ctrl+Right
  (Alt+Right on a Mac) takes its next word, typing what it says keeps the rest showing, and Esc puts it away. It needs a
  coder model with fill-in-the-middle, such as Qwen2.5-Coder, started in Settings, Models; nothing leaves the computer.
- **Formatting** uses the project's own formatter when it has one, with the project's settings: Prettier installed in
  the project (`npm i -D prettier`) for JavaScript, TypeScript, CSS, HTML, JSON, Markdown and YAML, and Ruff or Black
  (in the project's `.venv` or on your path) for Python. It works without a language server. Otherwise the language
  server formats.
- **Reference counts**: with a language server, the end of each function, class or type's line says how many places
  use it; a click lists them (Shift+F12). **Reference counts** under **Options** turns them off.
- **Inlay hints**: with a language server that gives them (TypeScript, Rust, Go and others), types and parameter names
  show faintly in the line; **Type and parameter hints** under **Options** turns them off.
- **Bracket colors**: brackets in code take one of three colors by how deep they are, so a pair shares a color.
- **Coverage**: **Run with coverage** in Tests runs the test command so it also writes which lines ran (Vitest, Jest,
  `node --test`, pytest with pytest-cov, `go test`). The margin shows them green, and lines that did not run red; Tests
  gives the share. Code also reads `coverage/lcov.info`, `lcov.info` or `coverage.out` written by any other tool.
- **Vim**: **Vim keys**, under **Options** in the status line, turns on Vim's keys: Normal, Insert, Visual and Visual line modes; counts; h j k l,
  w b e, 0 ^ $, gg G, f t %, { }; the d c y > < operators and dd cc yy; x p P r J ~ o O; u and Ctrl+R; `.` for the last
  change; / ? n N * #; and :w and :<line>. The mode shows in the status line, and Ctrl shortcuts still work.
- **Several folders open together**: the folder button beside **Files** (or **Add folder to this project…** under
  the file's name) opens another project or folder with this one, such as a website and its API. The file list, tabs, Open a file
  (Ctrl+P) and Search cover them all, the split can hold a file of each, and Go to definition opens a file in another
  folder. Git, tests and the console are those of the folder whose file is showing. Mobius is told which folders are open
  together, with each one's own rules. **×** beside a folder's name takes it out; nothing on disk changes.
- **Options**, at the end of the status line, holds the editor's switches in one list, in the words Settings uses:
  Vim keys, suggestions, word wrap, the minimap, line blame, formatting on save and the rest.
- **Add** (the +) in the bar makes a file, opens a folder, clones a repository, opens a folder on another computer or starts a
  new project. The **Tests** panel comes up when a run starts, or from **Run**.
- **Minimap**: a file longer than its view is drawn small beside the editor. Click to go there, or drag the shaded part to
  scroll. Turn it off under **Options** in the status line or in Settings, Code.
- **Notebooks**: a `.ipynb` file opens as cells. Code cells run in the notebook's own Python (the project's `.venv`, or
  this computer's), one namespace for all its cells, so no Jupyter install is needed: Shift+Enter runs a cell and moves
  on, Ctrl+Enter runs it and stays, Alt+Enter adds a cell below. What it printed, its last value, matplotlib figures
  and errors show under it, and are saved in the file as Jupyter keeps them. Markdown cells show as text until
  double-clicked. **Run all**, **Stop**, **Restart** (variables cleared) and **Edit as JSON** are above the cells.
- **Remote folders**: the screen button by **Projects** opens a folder on another machine over SSH (the system's own
  `ssh`, with your keys and `~/.ssh/config`; no password is asked or kept) or in WSL on Windows. Code copies it here (not
  `node_modules`, `target` or virtual environments), so the editor, search and language servers work on real files;
  each saved, new or deleted file is written there at once, and tests, the Console, tasks and the terminal run there, in
  the same folder, with that machine's login shell. **Pull** copies it here again. Git's folder is copied the first time
  only, so commits made here stay this copy's.
- **Checkpoints** (View menu, right panel): every turn of Mobius's that changed the project, from any conversation,
  newest first, with the files it changed. **Go back to before this** puts every file that turn or a later one changed
  back as it was before it, in one step, and **Undo** brings them back. Changes Mobius makes, keeps or puts back in a
  remote folder are written to its remote as well.
- **Local history** (View menu, or the editor's menu): each saved version of the open file, kept on this computer for
  30 days (the last 50), along with how it was before its first save here. Picking one shows what differs from now;
  **Restore** puts it in the editor, to save or not. It works without git.
- **.editorconfig**: a project's `.editorconfig` files set each file's indent (spaces or tabs, and how wide), and on
  save trim trailing spaces and add or take off the last newline. The status line shows the indent in use.
- **Keyboard shortcuts** (View menu): the editor's commands and their keys. **Change** takes the next keys pressed, and
  the command then answers those only; a warning marks keys two commands share; **Reset** gives the usual keys back.
- **Semantic colors**: with a language server that gives them, parameters, properties, constants, types and
  functions are colored by what they are, over the text's own colors; **Colors from the language server** under **Options**
  turns them off.
- **Emmet**: in HTML (and Vue, Svelte, JSX and TSX at a line's start or after a tag) Tab after an abbreviation such as
  `ul>li.item*3`, `.card` or `a[href=/x]` writes the elements out with the caret in the first; in CSS, `m10`, `w100p`
  or `df` writes the property. Other words are left for Tab to indent. **Emmet** under **Options** turns it off.
- **Fit pasted lines to the indent** (**Options**, on): several pasted lines lose their shared indent and take the indent of the
  line they land on.
- **Pull requests** (View menu, in a project that is a git repository): its open pull requests on GitHub, through
  your own GitHub CLI (`gh`, signed in with `gh auth login`; Mobius keeps no GitHub token). One opens to its description,
  its changes file by file with the comments on their lines (each thread with a reply box), and its conversation, with a
  box to comment; **Check out** switches the project to its branch.
- **Blame**: in a project that is a git repository, the end of the cursor's line says who last changed it, when and
  why (the commit's subject), or that it is not committed yet; **Line blame** under **Options** turns it off. A click on it,
  or **File history** in the editor's menu, opens History on the open file (its commits, followed across renames) with
  that commit open; **Branch** shows every commit again.
- **Run a task** (Ctrl+Shift+B, **Run…** in the bar, the list at the left in **Run**, or **Tasks…** in the Console) lists what the project names: its
  package.json scripts (with npm, pnpm, yarn or bun, from its lock file), Cargo's build, run, test, check and clippy,
  and its Makefile's targets, the one run last first; anything else typed runs as typed. A script that keeps running
  (dev, start, serve, watch) starts beside the Console with Stop. Places a tool prints in the Console or Tests output
  (`src/a.ts:3:5`, `src/a.ts(3,5)`, Rust's `--> src/main.rs:3:5`) are links to that line.
  The open file on its own (`node second.js`) is offered last, or first where the project names nothing, and is saved before it runs.
- **Run buttons** sit beside each test and group of tests in a test file (Vitest, Jest, cargo, pytest and go test).
  One saves the file, runs your test command narrowed to that test, and turns green or red with how it went. Your
  chosen command stays as it is; a runner Code does not know runs the whole command. **Stop** on the Tests panel, or the
  running test's own button, ends a run and everything it started.
- **Failing** lists what a failed run failed, above its output: each test or error as name, `file:line` and message
  (cargo and rustc, Jest, Vitest, pytest, go test, tsc and ESLint), each a link to its place. **Fix with Mobius** on
  the Tests panel starts a loop: Mobius changes the code, runs only the failing tests (your command narrowed the
  runner's way), repeats until they pass, then runs the whole suite. After six failed runs in a row it stops and tells
  you what still fails; your next message, or your own Run, gives it six more.
- **Fix with Mobius in the Terminal**: a command that failed has the button beside Ask Mobius. Mobius gets the command
  and what it printed, fixes the cause, and checks with the tests, or asks you before running the command again. It
  can read what the Terminal printed (`terminal.read`, treated as untrusted text, with passwords, tokens and keys
  hidden before Mobius sees them) but never types into it.
- **Split** (Ctrl+\\) puts a second editor beside the first, on the same file or another one; F6 moves between them.
- **Fix with Mobius**: a problem's hover, its row in Problems, or Ctrl+. on its line (last in the quick fixes, or
  straight away when the server has none) sends it to Mobius with its place, to fix as a change you keep or discard.
- **Review** (in Changes) sends what changed since the last commit to Mobius, which answers with findings by file
  and line and changes nothing.
- **Review Mobius's change** as removed and added lines, keeping or putting back each one.
- **Debug** mode (in the composer's Mode menu while you are in Code) has Mobius reproduce the bug first, then propose
  the fix.
- **Source control**: the branch, each file changed since the last commit with git's mark (M modified, A added,
  D deleted, R renamed, ? not tracked yet, C in conflict) in the list and in the file tree, **Commit** and **Push**.
  Mobius asks before either. Click the branch to switch, or start **New branch…** from here; a task's menu in Tasks
  has **Start a branch in Code**, named for the task. A changed file's **Discard** (it asks once) puts it back as the
  last commit has it. **+** stages a file for the next commit and **−** takes it out again (**Stage all**, **Unstage
  all**); with anything staged, Commit takes only that. Clicking a changed file opens it in **Compare**: the last
  commit on the left and now on the right, each change with **Put back**, and **Stage** to put only that change in the
  next commit (**Unstage** takes it out; a new file is staged whole). **Compare** in the bar turns it on
  and off (Esc goes back to editing). **Amend last commit…** (in the ⋯ menu) adds what is staged to the last commit;
  leave the message empty to keep its own, or stage nothing to change only the message. **Merge** on a branch in the branch list merges it into the current one; when
  files conflict, a banner says so with **Finish merge** and **Abort**, and a file in conflict opens to each conflict
  with **Keep this**, **Keep incoming** or **Keep both**, then **Mark as settled**. **Rebase** on a branch (it asks
  once) makes the current branch's commits again after that branch's; its conflicts are settled the same way, one commit
  at a time, as are those of a rebase or cherry-pick started in the terminal. **History** (a bottom panel, in **Changes**) lists
  the branch's latest 300 commits, with lines beside them that show where branches left and came back, and the branches
  and tags on each. One opens to its message and files, with **Revert** to undo it in a new commit, **Switch to** a branch
  on it, and **New branch here…** to start one from it. **Commits on** has **All branches** (the remotes' too, as last
  fetched), or lists what one branch has and this one does not; **Bring into** makes such a commit's change on this branch
  (a cherry-pick). Amending or
  rebasing commits you have already pushed makes the branch differ from the remote, and **Push** is then refused: Code
  never forces a push.
- **Search** (Ctrl+Shift+F, a left panel) finds text in every file of the project, skipping what git ignores: **Aa**
  matches case, **ab** whole words, **.\*** a regular expression, and **files to include** narrows it to paths that contain some text (`src/` or `.ts`).
  Results are grouped by file; a click goes to the place. **Replace all** (it asks once) changes every match. Mobius
  searches the same way with `code.search` before it reads or changes code.
- **Debug** runs the open file's program and stops at its breakpoints: click a line number (or F9) to set one, then
  **Debug** in **Run** (F5). The program's line is tinted where it stopped; Continue (F5), Step over (F10), Step
  into (F11), Step out (Shift+F11) and Stop (Shift+F5) sit over the file. The **Debug** panel shows Variables (open one to
  see inside), the Call stack (a frame goes to its line) and every breakpoint; the **Debug console** shows what the
  program prints and evaluates an expression where it stopped. JavaScript and TypeScript run in this computer's Node
  with its own inspector (TypeScript from Node 22.6). Python uses debugpy from the project's environment; Rust
  (built with cargo first), C and C++ use lldb-dap or gdb 14 or later. Nothing is downloaded: without one, Debug says
  what to install.
  - **Right-click a line number** (or the pencil on a breakpoint in the panel) to say when it stops: **Only when** takes
    a condition such as `count > 10`, and **Print this instead of stopping** writes a line to the Debug console with
    each `{expression}` in it worked out. A breakpoint with a condition is a ring in the margin, a printing one a diamond.
  - **Watch** lists expressions and shows what each is every time the program stops.
  - **Stop on** chooses which errors stop the program: those nothing handles (the usual), every one, or none. It works
    for JavaScript, TypeScript and Python, and for Rust, C and C++ where the debugger offers it. Node counts an error
    thrown while an ES module is loading as handled, so choose every error to stop there; otherwise it is printed and the
    program ends.
  - **Run** picks what Start debugging (F5) runs: the open file, or a setup you saved. **New setup…** takes a file with
    arguments, environment (`NAME=value` lines) and a folder to run in, or attaches to a program already running on this
    computer: Node.js or Python by its debugger's port, a built program by its process id. Stopping leaves a program you
    attached to running. Setups are kept on this computer as plain text, so leave passwords out of them.
- **Language tools** (a right panel, in View; also from the status bar's "No … server") lists the language servers
  and debuggers Code uses for each language, found on this computer or what to install. **Add a language server…** and
  **Add a debugger…** name your own for any file endings: a program that speaks the Language Server Protocol or the
  Debug Adapter Protocol, with its command as you would type it (and, for a debugger, launch settings with `${file}`
  and `${folder}`). Yours come before the built-in ones and are kept on this computer (`code-tools.json`). This is how
  Code takes what an editor's extension would bring, without running extension code.
- **Extensions** (in Language tools) searches Open VSX, the open registry of VS Code extensions, and installs an
  extension's snippets, its colors for languages (TextMate grammars) and the file types it names. Nothing else is
  taken from the package and none of its code runs. Snippets join completions (type their prefix, or Ctrl+Space), also
  in files no language server knows. A grammar colors its language in the editor, the language's own comment marks
  are what **Ctrl+/** uses, and the status line names the language; Code's own engine reads the grammar, and a pattern it cannot read is left uncolored rather than guessed.
  Color themes are not used, as Code keeps Mobius's own themes. Kept on this computer (`code-extensions/`).
- **With no file open**, a start page shows the project, the files you opened lately, and Open a file, New file and
  Run tests.
- **Shortcuts** live in tooltips and Help, not the status bar, and show as your computer writes them: Ctrl on Windows
  and Linux, ⌘ on a Mac. Files wear one gray line icon; color is kept for git marks and Mobius's changes.
- **Console**: Mobius can run a command in the project's folder (it asks every time, and stops after five minutes)
  beside your own.

**Kept in:** `workspace/code/<project>/`, ordinary folders that git and other editors can use.

## Terminal

Run commands in a folder of your workspace.

![The Terminal app in Mobius](../readme/apps/terminal.png)

- **Shell** and **Commands**, in the bar, are the two ways to work. Shell has real terminals, one to a tab; **+** opens
  another, or lets you pick which shell when the computer has several. In Commands each command and what it printed is a
  block of its own, red when it failed, with Copy, Run again and Ask Mobius on it.
- In Commands, `cd` never goes past the workspace.
- Long-running commands are listed in the Sessions panel so you can come back to them.
- What a command prints shows as it comes. **Stop**, or Ctrl+C on the prompt, stops it.
- In Code, the terminal is a bottom panel: **Ctrl+`** shows and hides it, it starts in the open project's folder, and a
  place it prints (`src/app.ts:12:5`) opens that line in the editor.
- When Mobius wants to run a command, it asks every time.

## Whiteboard

A board for thinking out loud. (It was called Board before.)

![The Whiteboard app in Mobius](../readme/apps/canvas.png)

- Stickies, shapes, text, sections, arrows, pen lines and pictures, on a board you pan and zoom. The tools are in the
  bar; how near you are is at the bottom left, with **Fit** to see the whole board.
- The tools stand at the foot of the board instead: Select, Pen, the note in the color it will have,
  Shape, Text, Arrow and Picture, and after them how the one in your hand works (its color, which shape, how the arrow
  runs). Under **+** are Section, **Add a layout…**, **Vote**, **Timer…**, **Present** and **Find things to do**. The bar
  keeps the board's name, Undo, Mobius and Share. **Boards as pictures**, under the name, is what is called All boards
  below.
- **Who wrote it** stands at the foot of a note, once you have given the name people see you by
  (Settings, Sync, Invite). Yours say You. Without a name nothing is written.
- **Find things to do** looks through the notes when you ask: one that says a day ("by Friday"), has a box to tick, or lies
  in a section called To do is listed, and **Add to Tasks** puts them in your Inbox. Nothing is added before that.
- **All boards**, in the menu under the board's name, shows every board as a small picture, the newest first; with no
  board open they are there already.
- **Beside what you choose** is a capsule with its colors, **Vote**, **Mobius…** and Arrange (order, line up, copy, lock).
  An arrow has its line, route, heads and label there, a shape its kind and a text its size. With several chosen,
  **Tidy up** lines them up in a grid.
- **An arrow finds its way.** Curved or square, it goes around a note that stands between the two it joins. Drag its
  middle (the dot, or its label) to pull it aside; it stays so when the notes move. Pull it back into line, or right-click
  it and choose **Let go of the bend**, and it finds its own way again. A straight one stays straight until you pull it.
- **Right-click on the empty board** to add a sticky note there, paste, or select all.
- **On a slide or a page.** Right-click what you chose: **Use as a picture in…** gives it as it looks, arrows and all, and
  **Use the words in…** only its lines. **Use in…** under Share gives the whole board as a picture, and whiteboards are
  listed wherever you pick a picture **From Mobius**.
- **Mobius…** beside a note gives more ideas like it, says it shorter, or takes any question about it. With several
  chosen it sorts them into themes or sums them up in one note.
- **Make a task** of a note: right-click it, or look in **Mobius…** beside it. With several chosen, each becomes a task,
  and a note that holds a list becomes one for each line. A day in the words ("by Friday") is the task's day. They go to
  your Inbox in Tasks, with one Undo for all, and each task's details lead back to its note.
- **Sketch it, and hold still.** With the pen, draw a rough box, oval or diamond and keep the pen still at the end: it
  becomes the real shape. A line from one note to another becomes an arrow that stays joined to both, and a loop around
  some notes a section that holds them. Let go without waiting and it stays as you drew it.
- **Paste a list** from anywhere and each line is a note. A list with headings becomes a section for each heading, and
  cells copied from a sheet a section for each column.
- **On this board**, in the left panel, lists the board's sections and how much is in each. Click one to go to it.
- **Add a layout…**, under the board's name, puts in a ready-made one: Kanban, retro, mind map and more.
- Copy items between boards, or into any other app as words.
- **Vote** in the bar is dot voting: click a sticky or shape to give it a dot, Shift-click to take one back. The dots are
  kept in the board file, so Mobius can read the result, and the Inspector lists the ideas with the most votes. Clear
  votes starts again.
- **Timer** for a workshop round: pick 1 to 15 minutes, pause or stop it, and it chimes at zero.
- **Present** steps through the board's sections in order, top to bottom and left to right, each filling the view. Use the
  arrow keys to move and Esc to stop.
- **Export**, at the right, saves the board as a picture (PNG) or a drawing (SVG). **Email as picture** puts it on a
  new message in Mail instead, for you to write and send.
- Mobius's additions are dashed until kept, and the change bar says what it added and took away.

**Kept in:** `workspace/boards/`, each board a JSON file.

## Page layout

(It was called Publish before.) Pages laid out for print and PDF, as in InDesign: a flyer, a brochure, a zine or a newsletter. Page layouts are in Docs'
list, among the documents.

- **Pages** down the side, the pages themselves on the desk (side by side in pairs when **Facing pages** is on), and
  the [inspector](../getting-started/tour.md#the-inspector) for the chosen frame. Drag a page in the strip to move it
  (or Alt+Up and Alt+Down), and right-click it to move or delete it.
- **Frames:** draw a text frame (T), picture frame (F), rectangle (R), ellipse (E) or line (L) on a page; V picks,
  arrows nudge a millimetre (Shift: 5), Delete removes, Esc goes back to picking. Frames snap to the margins, the
  edges and the middle of the page. Sizes are in millimetres.
- **Words** are written in the inspector in Markdown (`#` starts a heading), and flow through the frame in one to four
  columns. When they don't fit, a **+** shows on the frame and the inspector says how many words are left:
  **Add pages for the rest** adds pages with a frame in their margins until they fit, and **Carry on in another
  frame…** threads them into a frame you pick.
- **Pictures** fill their frame or show whole, and are kept in a `<publication> files` folder beside it. Double-click
  one (or **Move in frame** in the inspector) to crop it: drag the picture inside its frame, scroll to zoom where the
  pointer is, and see what is cut off faintly around it. Arrows nudge it, + and - zoom, Enter or Esc is done.
- The pages are a strip at the foot, paired as they face each other, and the page or the pair in
  hand fills the window (the percentage at the bottom right fits it again after a zoom). **Add** (+) has the frames,
  shapes and lines to draw, a page and a page number. Click a picture or a frame and its settings stand beside it:
  **Replace**, **Crop**, **Zoom**, **Corners** (rounded, in millimetres) and **Add a caption**, with place and size folded
  under them. Paper, text styles, the grid, masters, the check and printing are under the publication's name. In the
  strip, Alt+Left and Alt+Right move a page.
- **Page setup** picks the paper (A4, A5, Letter, Half letter, DL flyer, Square), the orientation, the margins,
  facing pages and the bleed. Frames that filled the old margins fill the new ones.
- **Masters** hold what repeats on every page: **Page number** puts the page's number at the foot, and a text frame
  on a master is a running head. Make one with **New master** under the pages (the first goes on every page), change
  it there, and pick each page's master in the inspector. On facing pages a master is mirrored on left-hand pages, so a
  number in the outside corner stays outside.
- **Text styles…** sets the look of body text, the title (`#`), headings (`##`) and subheadings (`###`) in every
  story: font, size, line height, space after, alignment, colour and bold. **Baseline grid** shows lines a body-text
  line apart, to line frames up by.
- **Start from a template** (a flyer, newsletter or CV on the empty page, **All templates…** there, or **New from a template…** in the Page layout menu): a flyer, a tri-fold
  brochure, a zine, a newsletter or a CV, with frames placed, text styles to suit and words to write over.
- **Lay out a doc…** (in the Page layout menu, or from the templates) makes a new publication from a doc: its title across
  the first page, its words in columns, each picture on a page of its own with the words carrying on under it, pages
  added until the words fit, and a master with page numbers.
- **Fit the copy with Mobius**, beside words that don't fit, asks Mobius to rewrite the story shorter, keeping its
  headings and facts; the change comes back for you to keep or discard.
- **Print or PDF…** first checks the pages: words that don't fit, picture frames with no picture or a picture too
  coarse for its size (under 150 dots an inch), text past the margins, and things at the page's edge that stop short
  of the bleed. **Show** goes to each one; **Print anyway** prints. **Check before printing…** in the Page layout menu
  runs the check alone. Then every page prints at its size; choose Save as PDF in the print window for a PDF. With
  **Crop marks when printing** on (in Page setup), each page prints on a bigger sheet with its bleed and marks where to
  cut, as a print shop wants.

**Kept in:** `workspace/publish/`, each publication a JSON file of pages, frames in millimetres, and its stories as
Markdown. The format is described in `apps/desktop/src/apps/docs/publish/publish-format.ts`.

## Motion

Animation on a keyframe timeline, as in After Effects: titles, logo stings and short explainers. Animations are listed
in [Video](#video), under its projects: New animation is beside New project, and **Share** sends one to a project.

- **The stage** in the middle at the animation's size (16:9, square, 9:16 or 720p), the **timeline** under it and the
  [inspector](../getting-started/tour.md#the-inspector) for the chosen layer.
- **Layers:** draw a rectangle (R) or ellipse (E), click to write words (T), or add a **Picture…**. V picks; drag to
  move, drag the corner to size; arrows nudge (Shift: 10); Delete removes.
- **How a layer moves:** choose it, then a picture under **Comes in** (fade, slide, pop, spin, grow), **Moves** (drift,
  grow, beat, sway, turn) or **Goes out**. It plays once to show you. **Going** sets the way it goes; **Starts at** and
  **Takes** set when. No move takes it away and leaves the layer where it was. On the stage, a sliding layer shows
  faintly where it comes from.
- **The timeline:** a colored strip for each layer, front first, with a line for how much of it is there and its moves
  in words. Drag a strip to change when the layer shows, or its ends to shorten it. ˅ beside a name opens a lane for
  each setting that moves: drag its points in time.
- **Look:** the words, font, size and color, round corners, the layer's name and when it shows.
- **All settings:** place, size, scale, turn, opacity and color, each with a ◇. Click it to make the setting move:
  from then on each change sets a point at the time shown. Click again to add or remove a point there. Choose a point
  in the timeline to set how the layer gets to it: Even, Speeds, Settles, Both or Holds. × beside a lane stops that
  setting moving.
- **Ready-made moves** (the **Animate** menu): fade in or out, slide in from any side, pop, spin in, half a second
  from the playhead.
- **Play** with Space; Home and End go to the start and the end, comma and full stop step a frame; click or drag the
  ruler to scrub.
- **Settings…** sets the size, frames a second (24, 25, 30 or 60), the length and the background.
- **Animate with Mobius…** (**With Mobius…** in the toolbar, or the Motion menu): say how things should move ("make
  the title slide in and settle", "fade it all out at the end") and Mobius sets the keys, starting from the chosen
  layer and the playhead. The change comes back for you to keep or discard.
- **Start from a slide…** picks a deck and one of its slides: its small heading, title, each bullet and its text boxes and
  shapes become layers that come in one after another, on the slide's colour. Pictures, charts, tables and clips stay
  behind.
- **To Video…** records the animation as a film (it takes as long as the animation plays) and adds it to the end of a
  Video project's cut, as a clip to move and trim like any other.
- **Export as Lottie…** (in the Motion menu) saves the animation as a Lottie file in its `<animation> files` folder,
  for websites and apps that play Lottie (lottie-web and the Lottie players). Shapes, words, pictures (inside the
  file), the background and every key with its ease go with it.
- **Bring in a Lottie file…** adds a Lottie file's rectangles, ellipses, words, solids and pictures as layers, with
  their keys; into an empty animation it brings its size, speed and length too. Layers drawn as paths, precomps,
  masks and effects stay out, and the note says how many.

**Kept in:** `workspace/motion/`, each animation a JSON file of its stage and layers, with keyed properties. The
format is described in `apps/desktop/src/apps/video/motion/motion-format.ts`.


## CAD

3D parts for printing and making, built from solid shapes: a plate with holes, a bracket, a knob, a box with a lid.

- CAD opens on the part alone, large, with its width, depth and height drawn on it. The tools are a row
  at the foot: **Choose**, **Box**, **Cylinder**, a drawn shape, **Hole**, **Measure**, where to **look from**, and **+** for every
  other shape and finish. **Shape**, **Check** and **Drawing** stay in the bar; Check and Drawing bring their own tools to the foot.
- **How it's made** is the one panel, at the right: each step in plain words with its size, such as "Ø 26 mm,
  all through". Choose one and its sizes are sliders under it (one pull is one step to undo; click the number to type,
  also a sum), with its name, place and copies folded away below. At its foot it says whether the part is **ready to
  print**, or what is in the way, and about how much plastic it takes if printed solid in PLA. **Print it** checks the part
  against your printer and saves a 3MF file for the printer's own app. How long a print takes only that app can say. A machine, or
  a part with very fine curves, is checked when you press Print it. In a window under 1100 pixels wide the panel is a strip under the
  part, and **All settings** opens the whole of it.
- The part's other work is in the menu under its name: all parts as pictures, the drawing sheet, bringing files in and saving
  as STEP, STL or 3MF. What the rest of this page says of the list at the left and the inspector is in How it's made.
- **Planetary gearbox**, offered where there are no parts yet and under **All parts**, is a finished one to open and take
  apart; opening it makes a file of your own.
- **All parts**, in the menu under the part's name, shows every part as it is built, in its own color; the list at the
  left has the same pictures.
- **Three ways of working** in the bar: **Shape** (add shapes, cut a hole, finish the edges, measure), **Check**
  (measure, check for printing, go back through how it was built) and **Drawing**.
- **Shapes** from the bar or **Add a shape**: box, cylinder, cone, sphere, ring and gear. A new shape stands on top of what is
  there. **Hole** cuts a round one down through the part, in the middle of the chosen shape.
  Shapes are listed **in order** at the left, each with what it does (**Add**, **Cut**, or **Keep**: only where it
  overlaps): a cut takes away from the shapes before it. Drag a row to change the order; right-click it to hide,
  duplicate, move or delete it.
- **Machines:** a part can be made of **components**, each a solid of its own with its own color and **finish** (plastic,
  steel, polished steel, cast aluminum, black oxide, brass, rubber or paint). **New component** in the bar's Add starts one, and
  new shapes go into the chosen one. The list at the left shows the components; the chosen one's shapes stand under it.
  In the view, click a component to choose it and again for the shape under the pointer. Its inspector has its finish,
  size and weight. **Duplicate** makes another of the same: change the shapes of one and both change.
- **See how it works**, at the foot of the view: **Cut away** takes the right, the front or the top off to see inside
  (a component can be set to stay whole, as shafts and bolts are); **Take apart** moves every component clear of the
  next, as far as the slider says; **Run** turns each component by its **Turns** and **Orbits**. Only the view
  changes: exports have the machine whole and together.
- **Gears** have real involute teeth: give the number of teeth, the module and the slant, or turn on teeth on the inside for a ring.
  Gears of the same module mesh when their middles are half their two sizes apart; the inspector says how large each is.
- **The chosen shape** is blue in the view, with its sizes beside it: click one and type over it.
- **Pull a face to size it:** each face of the chosen shape turned to you has a round handle. Drag it and the shape grows
  that way, in whole millimeters (Alt for tenths), while the face across from it stays put; a round side grows all round.
  Near the end of another shape it comes **level** with it. A size made from one named size changes the named size, and
  everything made from it follows. A hole that went right through still does when the shape gets taller, by hand or by typing.
  Escape while you pull lets go; the arrow keys on a handle go a millimeter at a time (Shift for ten, Alt for a tenth).
- **Going back:** the line after the last row marks how far the part is built (Fusion's and Onshape's history). Drag it
  up, use its arrow keys, Home and End, or double-click a row, to see the part as it was there and change that shape; a
  new shape goes in at the line. **Build all** brings every shape back. Only the view rolls back: the file, export and
  Mobius always have the whole part.
- **The inspector** sets the chosen shape's name, what it does (Add, Cut or Keep), its size, its **place** (left and right,
  front and back, and up, from its base center) and its **turn** in degrees; or, with nothing chosen, shows the part's size,
  volume and weight in PLA, and its color.
- **The view:** drag to turn it, Shift-drag or right-drag to move it, the wheel to zoom. **3D**, **Front**, **Right**
  and **Top** (keys 0, 1, 3, 7) and **Fit** (F), at the foot of the view, frame the whole part; until you move the view it keeps the part in
  sight as it grows. Click a shape to choose it and drag it to slide it along the floor (1 mm steps; Alt for 0.1).
- **Drawn shapes:** a **drawn shape** is an outline seen from above, pulled up to its height; a **turned shape** is half
  a side, spun round the z axis (cups, knobs, bottles, spools). Draw the outline on a millimeter grid: click to add a
  point after the chosen one, drag points (0.5 mm steps, Alt for 0.1), click a + on an edge to put a point in, Delete
  takes one out; or start from a triangle, hexagon, L, star or arrow (cup, knob, bottle, bowl or spool when turned).
  **Edit outline…** in the inspector opens it again.
- **Draw on a face** (K, or its icon in Shape): click a flat face of the part and a drawn shape starts on it, turned to lie on the face, with the face's edges shown under the outline to draw against (seen from outside the part). It cuts down into the part (a pocket, 5 mm deep to start); **Pull down** off makes it reach out of the face, and with **Add** it grows out of it (a boss).
- **Sketch rules** on an outline, as SolidWorks and Fusion have them: click an edge to give it a **length** or make it
  **horizontal** or **vertical**; Shift+click a second edge to make them **equal**, **parallel** or **at right angles**;
  choose a point to **fix** it. The rules hold while points are dragged (a solver of CAD's own moves them as little as
  it can), each shows as a mark on its edge, and the outline turns from blue to black once it is **fully defined**;
  otherwise it says how many more rules would hold it still, or which rules disagree. The rules are kept with the part.
- **Arcs** in an outline: choose an edge and **Make it an arc** (it bows out; **Bow the other way** turns it over), then
  **Set radius**. Choose a corner and **Round this corner** by so many millimeters: the arc runs smoothly into both
  edges and keeps its radius as the outline changes. **Smooth here** keeps two edges running on into each other at a
  point. Arcs stay true circles in STEP files; for printing they are made of short flat pieces about 0.6 mm long.
- **Round the edges** of a box or cylinder by so many millimeters.
- **Finishes** in Shape: **Round edges**, **Bevel edges** and **Hollow** go at the end of the shapes list and
  work on every shape above them. Choose which edges (all, round the top, round the bottom, or the upright ones) and
  by how much, or how thick the walls are and whether the top or the bottom is left open. Edges are chosen by where
  they are, so the finish still finds them when a shape above changes. They are made on CAD's exact kernel (the view
  shows the exact part), so the roundings stay true in STEP files. Hollow before rounding: the other way round fails.
- **Sizes** (under the shapes): name a size once (`wall` = 2, `width` = `depth * 1.5`) and type it into any size
  field, as `wall` or `=wall * 2`; the field shows the sum and what it comes to. Change the size and every size
  made from it follows. Renaming a size renames it wherever it is used; typing a plain number into a field lets
  go of its sum, and so does dragging a shape that was placed by one. Sums take + − × ÷ ^, brackets, units (2in, 3cm),
  sqrt, min, max, round, and sin, cos and tan in degrees.
- **Drawing** shows the part as a workshop drawing in place of the 3D view (its first tool goes between the two), and follows
  the part as it changes: its front, top and right views and a view from above a corner on a Letter, Tabloid, A4 or A3 sheet, at the biggest standard scale that fits (or one you choose), with hidden edges dashed, its overall
  sizes, round holes' diameters and a title block (name, scale, units, projection, date). Third angle (the top view
  above the front) or first angle. The sheet's settings are in the Inspector while nothing is chosen. **DXF** saves it for AutoCAD and other CAD programs (lines on PART, HIDDEN, SIZES and
  FRAME layers), **SVG** as a picture that stays sharp, and **Print or save as PDF** prints it. The views come from CAD's exact kernel.
  Holes of one size are marked once, with how many there are, and **Hole places** gives the middle of each from the
  part's corner. Under **Tolerances** say how exact a size must be: a fit such as H7 (Mobius works out
  its limits), ±0.1, or +0.2/-0. Choose one for everything not marked, and how smooth the faces are.
- **Toolpaths** (in Drawing) works out how to mill the part out of a block on a three-axis machine, from above. Say what
  the block is made of, which machine it is and which cutters you have; Mobius clears the pockets and steps, drills the
  round holes, cuts the part out and leaves small tabs to hold it. **Play** shows it being cut. **Save G-code** keeps the
  files for the machine with the part's files: one for each tool on a hobby machine (GRBL), or one with tool changes for
  LinuxCNC, Mach3, Fanuc and Haas. It says what a cutter is too wide for and what can't be reached from above. The speeds
  are careful starting values: check them against your cutter's own, and run the job in the air first.
- **Parts list** (in Drawing), for a machine: each different component once, with how many there are, its material, size
  and weight. Components with the same name, finish and volume are counted together, and so are duplicates. Click a name to choose it
  in the view. **Open in Sheets** makes a workbook of it with columns for prices: weights, costs and totals are sums, so
  they follow what you type.
- **Copies** (in the inspector): **in a row** (how many, and each step), **round a circle** about the z axis (how
  many, over how many degrees), and **mirror** across left and right or front and back. The copies do what the shape
  does, so one cylinder that cuts, mirrored both ways, makes four holes in the corners of a plate.
- **Keys:** arrows nudge the chosen shape 1 mm (Shift: 10), Page Up and Page Down raise and lower it, Ctrl+D
  duplicates, Delete removes, Ctrl+Z and Ctrl+Y undo and redo. The eye in the list hides a shape, leaving it out.
- **CAD with Mobius…** (under the part's name): say what to make or change, with
  sizes ("a box 80 by 50 by 30 with 2 mm walls and a lid", "four holes for M3 screws in the corners") and Mobius
  changes the shapes, starting from the chosen one. The change comes back for you to keep or discard.
- **Measure** (M): click two points on the part for the distance between them, and how far apart they are along x,
  y and z. Points near a corner snap to it. Escape stops measuring.
- **Check for printing** (in Check) checks the part against your printer (Bambu Lab, Prusa, Creality Ender 3, Voron; the choice
  is remembered): that it fits, sits on the floor, is one piece, has no faces hanging out more steeply than 45° (they
  need supports; a gap of up to 10 mm held at both sides, like the top of a window, does not) and stands on a flat base.
  A part made of components is checked piece by piece, each lying the way it is exported.
- **Stress check** (in Check) says whether a part holds what it has to carry. Choose what it is made of, click the faces
  it is held at, then the faces that are pushed or pulled, with how hard (in newtons, with the weight that is) and which way.
  **Check it** takes a few seconds and colors the part by how stressed it is, with the highest stress, how many times the
  load it would take to bend it for good, and how far it moves, drawn larger so it can be seen. In a machine it checks one
  component at a time. The set-up is kept with the part; Mobius reads the answer too when it checks a part. It is an
  estimate for a steady load on one solid, by finite elements on up to 60,000 small bricks: it leaves out knocks,
  wear, screws and joints, and doesn't stand in for an engineer's check where someone could get hurt.
- **Bring in a STEP file** (in Add, or under the part's name) from a supplier or another CAD program (SolidWorks, Fusion,
  Inventor, FreeCAD): one solid comes in as a shape; a machine comes in as its components, with the names and places
  the file gives them, up to 200. They start as steel; choose each one's finish. Their curves stay true, so they go into
  drawings and out as STEP again exactly. A file over two meters across, or with more solids, comes in as one shape.
- **Bring in** an STL or 3MF file (from Thingiverse, Printables or another app): it is kept in the part's files and
  added as a shape, standing on what is there, to place, turn, **scale** and cut with like any other. It must be a
  closed solid to join or cut; one with holes in its surface says so.
- **Save a picture** (in Drawing) keeps the part as it is seen, 3840 pixels wide and without the floor, as a PNG with the part's files, to put in Docs or
  Slides. **Copy as a picture** (in Export, and in a drawing) puts it on the clipboard instead, to paste on a slide, in a
  doc or in a message.
- **Export** (at the right of the bar) STL or 3MF for a slicer, OBJ for other 3D apps, or **STEP** for other CAD apps (Fusion, SolidWorks,
  FreeCAD): saved in the part's `<part> files` folder. STEP is built on CAD's exact kernel (Open CASCADE), so circles
  and roundings are true curves rather than flat sides; a machine's components stay solids of their own with their
  names. A brought-in mesh is left out of it. A part made of components comes out in pieces to print: an STL for each, or
  one 3MF with them side by side, each turned the way it prints best.
- **Only to see the fit**: a component can be there just to check that the rest fits round it, like a circuit board in
  its case. It is not printed, weighed or listed.
- Parts are `cad/<folder>/<name>.json`, so Mobius can read and write them (see the agent guide,
  [docs/agent/cad.md](../agent/cad.md)). The shapes are built with Manifold, the solid kernel OpenSCAD uses.

## 3D

(It was called Scene before.) 3D scenes, as in Blender: objects with materials, lights and cameras, looked at plainly or lit, and pictures taken
through a camera. A new scene starts as Blender's does, with a cube, a light and a camera. Sizes are in meters, z up.

- **Rangefinder camera**, offered where there are no scenes yet and under **Scenes as pictures**, is a finished one to open;
  switch on **Rendered** in **Look** to see its glass and metal.
- **Scenes as pictures**, in the menu under the scene's name, shows every scene through its own camera, lit; the list at the left
  has the same pictures.
- The top bar has **Build**, **Look**, **Animate** and **Render**, each with its own tools, and the view fills the window behind
  it. **Select**, **Move**, **Turn** and **Size** are there in all four: with Move in the hand, drag an object along the
  floor; with Turn, round; with Size, larger or smaller. With Select, a click chooses and a drag turns the view.
- The scene fills the window and opens as its camera sees it, lit. **Select**, **Move**, **Turn** and
  **Size** stand upright at the left (along the foot in a small window), with **Tools** (the cube), **Look** (the brush) and
  **Objects** under them. Tools and Look open a panel with Build, Look, Animate and Render and every tool by name; its pin
  keeps it at the side, and 3D remembers that. While you edit or sculpt, the tools for it stand there instead, and the tick
  goes back. With Move in the hand, an **arrow** along each axis moves what is chosen that way alone. What is chosen has a
  card beside it with its finish and the time of day; **All settings** shows the rest, and its first button keeps the card
  at the side. **Light and sky**, in Look, has the light and the weather. At the foot are where the view looks from, the
  scene's camera and **Take the picture** (F12).
- **Add** (the + in the bar, or Shift+A where the pointer is): cube, sphere, cylinder, cone, torus, plane; a point light,
  a sun or a spot light; a camera (placed where the view is, looking the same way). New objects stand on the floor.
- **Objects**, lights and cameras are listed on the left, with **Find an object** above them: click to choose one, Shift or Ctrl to choose more (the last one chosen is the
  active one, drawn with a brighter edge), double-click to frame it, the eye to hide it.
- **G, R, S** move, turn and scale what is chosen, following the pointer: then **X**, **Y** or **Z** keeps to one
  axis, typing a number sets how far (G X 2 moves two meters along x), **Ctrl** snaps, a click or Enter keeps it and
  Escape or a right-click puts it back. **Shift+D** copies and moves the copy, **H** hides, **Alt+H** shows all,
  **X** or Delete deletes, **A** chooses all, Ctrl+Z and Ctrl+Y undo and redo.
- **The view:** drag to turn it, right-drag to move it, the wheel to zoom. At its corner stand **Frame** what is chosen
  (F) or everything (Home), **View from** the front, right or top (1, 3, 7), and **Camera** (0) to look through the scene's
  camera, with the picture's 16:9 frame shown.
- **Edit mode** (Tab, or **Edit** in **Build**) changes the chosen shape's own corners, edges and faces, as Blender's
  does; a cube or sphere becomes a mesh the first time something changes. **1**, **2** and **3** choose corners, edges
  or faces (click, Shift+click for more, **A** for all); **G**, **R** and **S** move, turn and scale them as above;
  **E** extrudes the chosen faces, following the pointer along their normal (E 1 Enter pulls them out a meter);
  **I** insets them: drawn in on a flat ring of new faces as wide as the pointer says (I 0.2 Enter for 20 cm), ready
  to extrude into a step or a panel;
  **M** merges the chosen corners at their middle; **X** deletes (whole faces in Faces, anything touching a chosen
  corner in Corners). Faces are the flat pieces a person sees, so a cube has six (an inset's ring and the face inside it stay faces of
  their own though they lie flat together). **K** takes the knife: draw a line across the shape, or click from point to
  point, and the faces you see are cut along it (Shift cuts right through; it holds on to corners and the middles of edges;
  Enter ends). **O** turns the **Soft area** on: what is near follows what you move, turn or size, less the further off,
  and the wheel changes how far. **F** closes a hole whose rim is chosen, or joins two chosen faces or rims by a tunnel;
  **Cut in four** cuts the chosen faces from their middle; **Ctrl+X** dissolves edges or corners and leaves the surface;
  **P** makes the chosen faces a shape of their own. Alt+click an edge for its **whole loop**, **]** and **[** choose one more
  or one less all round, and **L** all that hangs together. The Inspector shows the counts and
  the middle of what is chosen, to type a place. Tab goes back to objects.
- **Sculpt mode** (**Sculpt** in **Build**) shapes the chosen shape with brushes, like clay, as
  Blender's does. A shape with few corners is first cut finer (about 6,000 corners, its shape kept exactly);
  **More detail** cuts it four times finer again. Drag on the shape to sculpt, and drag off it (or
  Alt+drag) to turn the view. **Draw** (X) builds the surface up, **Clay** (L) lays it on in
  flat strips and fills hollows, **Crease** (V) cuts a fold, **Smooth** (S) evens out bumps, **Flatten** (T) presses it
  towards a plane, **Inflate** (I) swells it out, **Pinch** (P) draws it together, **Grab** (G) moves a piece along with
  the pointer and **Pull out** (K) draws out a horn, a finger or a tail. **Mask** (M) darkens what no brush may move;
  **Swap mask** turns it round and **Clear mask** takes it off. Ctrl works the other way (digs in, shrinks, rubs the mask
  out), and Shift smooths with any brush. **Both sides at once** does the same across the shape's own x, and **Add detail
  where you work** gives it more corners only under the brush: the smaller the brush, the finer. **[** and **]** size the brush, whose
  circle follows the pointer. Each stroke is one undo. Tab goes back to objects.
- **Modifiers** (**Add modifier** in **Build**, or **Add** under Modifiers in the Inspector) change a shape without
  changing its corners, top first, as Blender's modifier stack: **Mirror** copies it across its own x, y or z and
  joins the halves at the middle (model one half, see both); **Array** repeats it in a row, each copy an offset of its
  own size on; **Subdivision surface** rounds it, each level cutting every face into four (0 to 4; Ctrl and a number
  stays with opening pinned apps, so Blender's Ctrl+1 is not used); **Solidify** gives a thin surface a thickness. **Bend**,
  **Twist** and **Taper** work along its length (pick X, Y or Z), and **Towards a ball** swells it; **Bumps** raises hills and
  hollows for rocks, ground and dents (**Others like these** gives new ones); **Smooth** evens it out; **Even skin** covers it
  anew in pieces of one size, parts that overlap made one; **Fewer faces** keeps the shape in fewer triangles; **Wire**
  leaves only its edges, as rods. What needs more corners to bend by gets them. Each one
  can be left out for now (the eye), moved up or taken away; **Apply** makes it, and those above it, part of the mesh.
  Edit mode shows the shape with its modifiers and the corners before them. glTF export takes the shapes as modified.
- **Join and cut** (in **Build**, once two or more shapes are chosen): **Join shapes** makes them one, **Cut out** cuts
  the others out of the one chosen last (choose the hole first, then Shift+click the wall), **Keep the overlap** keeps
  only where they share the same place. The parts stay in the shape: the Inspector lists them, **Take out** puts one back
  in the scene where it was, to move or change and cut again. **Bevel** below the cut in the list
  rounds the hole's edge too; above it, only the shape's own edges. The shape keeps the color of the one chosen last. Flat or open shapes have no inside to cut: give them a
  thickness first (Solidify).
- **Letters** (in **Add**) are words that stand in the scene: type what they say, a line under a line, and choose the font
  (plain, serif, heavy, handwritten or typewriter, from the fonts this computer has), how tall and deep they are and how
  rounded their edges. They can be cut out of a wall, joined to a sign, moved, lit and exported as any shape.
- **Lines** (**Draw a line** in **Add**, or **Line** for a ready one): press and draw over the scene, or click from place to
  place (Enter ends, a click on the first point closes it); it lies on what is under the pointer. In the Inspector it is a
  **Pipe**, a **Ribbon**, **Turned** round the upright (a vase, a bowl, a column) or **Filled** (its outline, with depth). In
  **Build** its points show: drag one, press between two for one more, double-click for a sharp turn, Delete takes one out;
  a pipe can be thicker or thinner at each. **Edit** makes it a mesh with corners.
- **Lining up**: what you move lines up with what is near it, side to side, edge to edge and middle to middle, with a
  dashed line to show it, and stands on the floor or on top of another as it comes down. Hold Alt to move freely, Ctrl for
  steps of 10 cm.
- **Copies in a ring**: the **Array** modifier makes copies **in a row** or **in a ring** round a middle straight ahead of
  the first, all facing it, as chairs round a table. Change the one and all of them change.
- **Groups** (Ctrl+G, or **Group** in **Build**): the chosen things, lights too, are chosen, moved, turned, sized, hidden
  and copied as one. A click takes the whole group, a double click (or its own row at the left) one thing in it. The list
  at the left shows a group's things under its name, which can be changed in the Inspector. **Ctrl+Shift+G** lets them go.
  A glTF file's own groups come in as groups, and go out again as ones.
- **People**: **Add**, **Person** stands a real human figure in the scene, dressed and ready to move. In **Build** the
  Inspector has its **Body** (age from 18 to 90, height, weight, muscle, woman to man, skin), its **Face** (expression, eyes,
  hair and sixteen features) and its **Clothes** (a top and a bottom, or an outfit, with shoes and a hat; most take any
  color). A double click takes one part of it alone, to change its color and finish. In **Animate** it moves, down to its
  fingers. The scene's file keeps only the numbers and the names, not the shape. A person's shape is changed with its
  sliders, not in **Edit** or **Sculpt**.
- **Characters**: **Add**, **Explorer** stands a little figure in the scene, with bones in it. For figures of your own (shapes
  grouped, or a model brought in), choose them and press **Make a character** in **Animate**: the bones are worked out from
  where the shapes are, so have it stand upright, facing the front (y minus), its arms out a little. With a character
  chosen in **Animate**, the Inspector has **Moves**: 22 of them, from Stand, Walk, Run and Sneak to Sit, Talk, Dance,
  Pick up, Push, Punch, Swim and Fall down, most made by an animator. A click puts one after what it does already, and plays it; the timeline shows them as clips to drag, make longer at the
  end, or delete. Each has its **Speed** and which way it goes (**Turn**), and **Blend in** says how long one takes to become
  the next. A walk or a run goes as far as its steps do, straight on or along a path (**Follow a path**, its places
  dragged on the floor). **Feet stay on the floor** and **Look at the camera** do what they say.
- **Posing a character:** drag a hand, a foot, an elbow, a knee, the head, the chest or the hips in the view. The arm bends
  to reach, and the body leans after a hand taken further than it goes. The pose is held at that frame (the small
  diamonds under the frames), also in the middle of a move, which then goes on. **Pose** turns and bends the head and the
  body by numbers, **Mirror** changes left and right over, and **Alt+I** lets go of the pose at this frame. **Or say how it
  moves** has Mobius put the moves and poses together from your words, to keep or discard.
- A character's own shapes stay in the file as they were built. **Edit** and **Sculpt** show it that way, and what is
  grouped with it (Ctrl+G with a hat chosen too) is put on it and goes with its bones. glTF export takes the skeleton, what
  each bone holds and every frame of its moves; a model with a skeleton comes in with bones where its own are, when they have the usual
  names (Mixamo, Blender, VRM), but without its own animation.
- **Animation**, as Blender's keyframes: **I** keys the chosen objects' place, turn and scale at the frame shown, and
  **Alt+I** takes that key away. Once an object has keys, moving, turning or scaling it keys the frame by itself.
  Between keys it eases in and out, or goes straight (the Inspector's Animation group, for the key at this frame).
  In **Animate**, the timeline under the view plays it (**Space**), steps a frame (**Left**, **Right**), jumps to the start or end
  (**Shift+Left**, **Shift+Right**) or to the next or last key (**Up**, **Down**), and sets the first and last frames
  and the frames a second. Keys show as diamonds on it, for the chosen objects or all of them. Cameras and lights can
  be animated too. glTF export carries the animation, and **Bring in glTF…** brings it back as keys (at 24 frames a
  second, with keys kept only where the movement bends).
- **Things that fall**: in **Animate**, choose shapes and press **Falls**, or pick **Falls, rolls and bounces** at the
  right. When the scene plays they drop from where they stand at its first frame, hit each other, and roll and bounce off
  everything else. What follows its keys pushes what is in its way, and things bounce off characters, which do not fall
  themselves. **Made of** (steel, wood, rubber, stone) sets the weight for the shape's size, the bounce and the grip, not
  how it looks; each has its own slider too. **Push** starts it moving: set how fast, or **Draw the push in the view** and
  drag from it the way it should go. The dotted lines show where everything goes.
- A fall is worked out again after each change and is the same every time, on every computer. The grid is the ground when
  nothing else is under it. **Keep as keys** turns everything that fell into keys, to slow down, trim or change by hand.
  Pictures, films, Video and glTF export have the fall in them either way.
- **Cloth and rope**: choose a shape and pick **Hangs like cloth** at the right in **Animate** (a pipe drawn as a line
  **Swings like a rope**). A sheet over a table falls over it and folds down round it, a flag blows in the wind, a cushion
  lies on the floor. **Made of** (silk, cotton, wool, leather, rubber) says how heavy it is and how it folds, not how it
  looks. **Held by** its top edge, its corners, or what it touches, which takes it along: a flag on its post, a cape on
  someone's shoulders. **Wind** blows from where you look, across the view; a closed shape can be **Blown up**. It lies over what
  is there, and over what falls and walks, but pushes nothing itself. **Keep this shape** stops it as it hangs at the frame
  you are at, to go on building with. A file for other 3D apps has it as it hangs at that frame, not moving.
- **Hair and fur**: choose a shape and pick **Fur**, **Long hair**, **Curls** or **Bristles** at the right in **Build**. Then set
  its color, **Length**, how many **Strands**, how **Thick** they are, **Curl**, **Tufts** (how far they lean together), how far it
  **Hangs**, whether it **Lies flat** and how **Uneven** it is; **Only on top** leaves the sides and underside bare. It
  swings as its shape moves. A person's **Hair** has **Strand by strand** too, parted and combed, with the same settings.
  Strands take longer to draw than the other styles. A file for other 3D apps has them as they are at that frame.
- **Grow** (in **Build**) puts many of one thing over the ground: pines, grass, flowers, rocks, or **What is chosen**. It
  grows on the shape you chose, or the widest one there is. At the right: what it grows on, what it **keeps off** and by how
  much (a path), how many, how far **apart**, how much their size varies, how far they lean, and fewer on steep ground.
  **Paint more** and **Rub out** are brushes on the ground in the view (Esc puts them away). **Scatter again** stands them
  elsewhere; **Stop growing** leaves the one group they came from. Open that group and change a shape in it, and every copy
  changes.
- **Place** (in **Grow** and **Add**) is a whole place made by rules: land, still water, paths, and pines, trees, bushes,
  grass, flowers, reeds and rocks. At the right each rule is a line that says what it does: **Land** (one hill, hills, a
  valley, a bay, an island or level; how high, rough, worn and wide), **Water**, each
  **Path** (**Draw it** on the land yourself), each thing that grows (how thick, how far apart, in clumps, beside paths or
  water), and **Weather**. Open one to change it, and **Add** or take away others. You can also say what it should be in
  words. **Another like it** keeps the rules and leaves the rest to chance again.
- **Village** (in the place's **Add**) builds houses along streets that find their own way out from the most level ground,
  from a path or by the water. Each stands level, faces its street and is built differently; you choose how many, how far
  apart, how much they differ and how wide the streets are. In the desert they have flat roofs, in winter snow on them, and
  at night some windows are lit. Click a house to drag it elsewhere or take it away.
- **Weather** is one line for the **time** of day (the sun, its color and the sky go with it, night to night), the
  **season** (spring, summer, autumn, winter, or dry all year) and the weather: clear, clouds, rain or snow, how much, and
  mist. Rain and snow fall as the scene plays, and are in pictures and films. Time and weather are in the scene's own
  settings too, with nothing chosen.
- **Large places** are up to a kilometer wide (**Land**, **Wide**), and everything that grows there is drawn. Each kind of
  tree is kept once and drawn wherever it stands, and what is far off is drawn more simply, in the view alone: a
  Rendered picture has every tree as it is. **Export glTF** writes each kind once too, with a place for every one of them.
- **Your own changes stay** when a rule changes, and are listed under **By you**, each with **Take back**. Click a tree or a
  stone of the chosen place to drag it elsewhere or take it away. **Paint a clearing**, **Paint more** of something, and
  **Raise** or **Lower** the ground with a brush. **Stand on it** puts something of yours on the land, level under it, and it
  goes up and down with the ground. If what you moved ends up under water or beside the place, it says so.
- **The ground** (meadow, rock, sand, snow), **time** and **weather** are there too. They show in Lit and Rendered. A character walks up and down the ground
  things grow on. Things that fall land on that ground, but go through what grows on it.
- **Model from a picture** (in **Add**) turns a photo, a drawing or up to four sides of one thing into a shape with its
  colors. **Anything to change?** changes the picture first; **From words** makes one first, with what makes pictures in
  Photo. Choose how much **Detail**, whether it comes **ready to move, with bones** (for anything on two legs), and
  **few, clean faces** for a game. What comes back stands in the scene inside a dashed line until you **Keep in the
  scene** or **Discard** it, and you can make more to choose from. Kept, it is an object like any other. It runs on your own
  graphics card, for free, after one download, and your pictures never leave the computer.
- **Film** (Ctrl+F12, or **Film** in **Render**) records the animation through the scene's camera, lit, at
  1920 × 1080, as it plays (it takes as long as the animation runs; Esc stops). It is kept with the
  scene's files; **Send to Video** adds it to the end of a Video project's cut.
- **Finish this shot**, in **Animate** and **Render**, opens at the right. **As it is** films the scene as it stands.
  **Make it real** sends that film to a video model, which keeps your camera, your shapes and their timing and makes up
  the surfaces, the light and the weather from what you say, and from pictures you give it where the model takes them. The button says
  about what it costs before you press it. What comes back plays over the view beside your scene, with a line between
  the two to drag. **Send to Video** adds it to a film there; **Discard** puts it away. Change the scene and make it
  again as often as you like. It uses a service you have connected in Settings, AI services: Google Gemini (up to 15
  seconds) or xAI (up to 8.7 seconds), and the film, words and pictures are sent there. Google does not offer this in the
  European Economic Area, Switzerland or the United Kingdom. The takes stay with the scene's files.

![Finish this shot in 3D](../readme/apps/scene-finish.png)

- **Lit** (Z, in **Look**): off, the view shows the shapes in a plain studio light; on, it shows the scene's own lights on its
  materials, with the world's light all round.
- **Rendered** (Shift+Z, in **Look**) follows the light itself, as a photograph has it: soft shadows, reflections,
  clear and frosted glass, light that carries color from one thing to the next. A quick picture follows the view as it
  turns; standing still, it grows cleaner for as long as you look (the thin line at the bottom says how far it is). While something
  is dragged, Lit stands in for it. It uses this computer's graphics card and nothing online. Through the camera it
  also has the camera's **blur** (as a lens opened wide), its **focus** (what is in the middle, or an object chosen
  together with the camera) and its **exposure**.
- **Light**: a point, a sun, a spot or a **soft box** (a square that shines, as large as you say), each with its
  softness. All round it is one color, a photographer's **studio** for shiny things to show, or a day's **sky**, blue
  or red by how high the scene's sun stands.
- **The Inspector** has the chosen object's name and size; fifteen **materials** to pick at a click (gold, chrome, lacquer and glass among them), or a color of your own; thirteen **surfaces** under them (wood, boards,
  marble, rock, concrete, brick, tiles, cloth, leather, brushed steel, rust, ripples, checks) with their second color, size,
  depth and the way the grain runs, which need no picture and stay sharp close by; its
  **finish** (rough, metal, glass, soft light as in skin and wax, a shiny coat, glow) and its turn and size as sliders, with place, turn and scale to type under **Exact numbers**;
  a **picture** over it (Add a picture…: a PNG, JPEG or WebP kept with the scene's files, tinted by the color;
  each side of a cube shows the whole picture, and modified or edited shapes take it from the sides they face), and
  smooth shading; a light's kind, power and color; a camera's lens. With nothing chosen it sets the
  **world**, the light all round.
- **Mobius sees the scene.** After building or changing one it looks at it as a picture, through the camera or from four
  sides, and puts right what does not look as you asked. Mobius's window has to be open for it, since the window draws it.
- **Rendered layers** (under Export) saves two pictures that lie over each other exactly: what is chosen
  (or everything), cut out on a see-through ground but lit and shaded by the rest, for Photo, Video or a slide; and how far off it is, white the nearest, for blur or mist
  added later. **Movement blur**, on a camera, blurs what moves in rendered pictures and films (180° as a film camera has it).
- **Picture** (F12) takes a 1920 × 1080 picture through the scene's camera, lit, and keeps it as a PNG with the
  scene's files (a new picture replaces the last). In the Rendered look it takes a rendered one, and says how far it is;
  **Export** has it at 3840 × 2160 too. A film is rendered as well when the view is, frame by frame, however long each takes.
- **glTF** (in **Export**, at the bar's end): **Export glTF (.glb)** saves the scene as one glTF file
  with its files, for Blender, a game engine or the web (meshes, materials with their surfaces painted
  into pictures, lights in Blender's units, cameras);
  exporting again replaces it. **Bring in glTF…** (in **Add**) adds the meshes, lights and cameras of a `.glb` (or a `.gltf` with its
  data inside) beside what is there, each mesh where it was, with the pictures on their materials (PNG or JPEG base color)
  and any animation as keys.
- **Scene with Mobius…** (under the scene's name): say what to make or change ("a table with a bowl of fruit
  on it", "light it like a product shot") and Mobius changes the scene, to keep or discard.
- Scenes are `scene/<folder>/<name>.json`, so Mobius can read and write them (see the agent guide,
  [docs/agent/scene.md](../agent/scene.md)). The plan for the rest (sculpting,
  materials, animation, a path tracer) is in [cad-and-3d.md](../design/cad-and-3d.md).

## Lab

Look inside a small language model, and change its mind. It runs on your own computer, and nothing you type is sent anywhere.

- **Get the model** the first time: Qwen3 0.6B, 1.5 GB from Hugging Face. It is small enough to open in a few seconds.
- **Give it a sentence** to finish, in the field at the bottom. Keep it to about twenty words.
- **Sentence** shows what it would say next after each of its 28 layers, and the answer taking shape in the last column. Press a word,
  say what to nudge it **toward**, and drag: "The capital of France is" goes from Paris to Rome.
- **Model** shows all its layers, darker where this answer needs them more. Press one to go into it.
- **Layer** shows where each of its 16 heads looks. Turn one off to see what it was for.
- **Numbers** shows the numbers that decide where a head looks. Press one and change it.
- **Nothing is ever changed for good.** A page keeps the sentence and your changes, Undo takes back the last one, and **Keep as a copy** puts them
  on a page of their own. The model's own file stays as it came.
- **Remove the model from this computer** is under the page's name.
- Pages are `lab/<folder>/<name>.json`, so Mobius can read and write them ([docs/agent/lab.md](../agent/lab.md)).

What a word, a head or a layer seems to do here is what was measured for your sentence. It isn't proof of what it is for.

## Circuits

Circuits drawn from parts and wires, checked while you draw, tried out before anything is soldered, and laid out on a
board you can have made.

- **Start** from a blinker, a light with a button, a night light or an amplifier, or with an empty page.
- **Parts:** **Add** has every kind: resistors, capacitors, lights, switches and sensors, transistors, a 555 timer, an op
  amp, a regulator and logic gates; for anything else a chip or a connector with pins you name. Click where it goes. **R** turns it, **M**
  mirrors it, Shift+click puts down more of the same.
- **Wires:** drag from a pin to a pin, or press **W** and click. End on another wire and the two are joined, with a dot. Wires find their own way round
  the parts; drag a piece of one to move it. Put a part down on a wire and it goes into the wire.
- **Values** as you would write them: `4k7`, `10u`, `2.2 nF`. Up and Down go through the values parts are sold in.
- **Checks**, under the parts at the left, says what is not right yet: a pin on nothing, no ground, a supply shorted.
  Press one to see where.
- **Try it** (**2**) runs the circuit. Lights glow, and a press on a wire shows its voltage and puts it on the graph. Press buttons and
  switches on the page, make it darker for a light sensor, slide a resistor's value, and see what changes. Fast
  circuits are slowed down so you can follow them; the bar's **Speed** changes that. **Space** pauses.
- The parts are at the foot of the page, and **Find** there searches all of them ("knob", "555"). **Run** at the top right
  starts the circuit and **Stop** ends it. A card says what it does ("It blinks twice a second"), shows the voltage at the
  light, and has sliders for the values that make it so; press a part or a wire to see that one instead. Drawing, Board
  and Shopping list are under the circuit's name. In a small window, press the sentence to open the card.
- **How long a battery lasts:** choose the supply and fill in **If a battery, it holds**, such as 500 mAh. While the circuit runs with
  the Desk on, the card says about how long that is.
- **Board** (**3**) puts the parts on a circuit board at their real sizes and lays the copper between them. Drag a part
  and its copper follows; **R** turns it, **B** shows the other side. At the right are the board's size, screw holes,
  words to print on it, and whether parts lie flat or have legs to solder by hand.
- **Save for a board maker**, in Board, once everything there is ticked: one zip with the files board makers ask for
  (Gerber and drill files, a parts list, where each part goes). Parts with one name can have their legs in another
  order, so check their data sheets before you order.
- **Make a case in CAD**, in Board: a base and a lid to print, with posts for the screws and holes for the wires, lights and
  buttons. It opens in CAD as a part like any other, so you can make the walls thicker or move a hole. Measure tall
  parts before you print.
- **Share:** a picture (PNG or SVG), a parts list in Sheets, or **Save for KiCad**: the schematic and the board as a KiCad
  project. In KiCad's board window, press B to fill in the ground.
- **Open a KiCad schematic…** (under the circuit's name): a `.kicad_sch` file becomes a new circuit. Parts Circuits
  does not know come in as plain chips, and it tells you which.
- **Circuits with Mobius…** (under the circuit's name): say what it should do or ask how it works. Mobius draws it, checks
  it and runs it before it says it is done; you keep or discard what it changed.
- **Keys:** 1, 2 and 3 switch between Circuit, Try it and Board, F fits it in the window, Shift+drag chooses several, Ctrl+D makes
  them again, the arrows move them.

What it shows is worked out from simple models of usual parts. A built circuit differs a little, and Circuits is not for mains voltage.

**Kept in:** `workspace/circuits/`, each circuit a JSON file (see the agent guide,
[docs/agent/circuits.md](../agent/circuits.md)). How it works and what comes next is in
[docs/design/circuits.md](../design/circuits.md).

## Play

Games made by describing them, changed while they run, and shared as a web page.

![Building Lantern Island in the Play app](../readme/apps/play.png)

- **Start** by saying what you want to play, or from a game that plays: Lantern Island, where you run and jump to light every
  lantern, or Open ground, one island ready to build on.
- **Play** (**3**) it at once: W A S D or the arrows to run, Space to jump, the mouse to look round; a gamepad works too. Press Esc to
  get your mouse back and build.
- **Build** (**1**): look round with the mouse and press a thing to choose it. Drag it, or use the panel at the right for its size, which way
  it faces and whether it travels. The row at the foot puts down one more of what the game has, and **New…** asks Mobius for something it
  hasn't. Under the game's name: **In this game** lists what there is to find, to stand on and to look at, and **How it plays and is
  lit** has how the one you play moves, and the light: day, evening, night.
- **Rules** (**2**) reads as sentences: "When the explorer first touches a lantern, it lights up". Change them there, or say
  what should happen.
- **Mobius changes the game while it is open.** Say it under the thing you chose, or press **Change it** in the bar while you play. You stay where you were, with what
  you had already done. A line says what is different; **Keep** or **Discard** it.
- **Share** in the bar: **Save as a web page** makes one file of the whole game. It opens in the newest Chrome or Edge, with nothing to install;
  the newest Safari and Firefox should show it too, but have not been tried. **Can it be won?** has Mobius play
  your game through and say.
- **Undo** steps back through every change, 100 deep.

Play is young: it is for small games in 3D with running, jumping and things to find. Enemies, levels, saving and flat games come next.

**Kept in:** `workspace/play/`, each game a JSON file with a folder beside it for its things, rules, models and sounds (see the agent guide,
[docs/agent/play.md](../agent/play.md)). How it works and what comes next is in
[docs/design/play.md](../design/play.md).

## Rooms

Homes drawn as a plan: walls, doors and windows, and the rooms they close round, with their areas; the same home in
3D, a plan to print, and a 3D scene to furnish and render. Sizes show in feet and inches for US
English and in metres elsewhere (Settings > Rooms). A new home starts as one 6 × 4 m room
with a door and a window.

- What makes things (walls, doors, windows, stairs and the furniture most homes have) is at the foot
  of the plan, with **Find** for all the furniture. What you click has its settings in a card beside the plan. A piece's card says
  how big it is and how much room is **left to walk past**, measured on the plan to the nearest wall or furniture (under 60 cm it
  says "Only"), and has its color, a slider for its width, **Turn** and **Delete**; **Exact sizes** has the numbers. Under
  the card stands the home in 3D as a small picture: **Walk around** opens it. Floors, the roof, **Rooms and sizes** and the
  lists for Sheets are under the home's name.
- **Measure** (M, at the right of the bar): click where to measure from, then where to. It takes hold of corners, wall
  faces and furniture, and goes straight across when nearly straight; Alt measures just where you click. Esc clears it. Nothing is
  added to the plan.
- **Starting**: with no home yet, open **House above the bay**, a finished house, or start from a furnished studio apartment, one-bedroom apartment or garden
  office.
- **Walls** (W): click where a wall starts, then each corner; walls snap to the 5 cm grid, to other walls' corners
  and sides, and square or at 45°. Type a length and press Enter to place the next corner that far along. Click the
  first corner again, double-click or press Esc to stop. Alt places off the grid.
- **Doors** (D) and **windows** (N): click a wall to put one in it, then drag it along the wall. **Turn the door** in
  the Inspector chooses which side it opens to and where it hangs.
- **Rooms** appear by themselves where walls close round, with their floor area inside the walls. Click one to name
  it and choose its floor (oak, walnut, tiles, slate, carpet, concrete or any colour). Drag a name to move it.
- **Furniture** (U): choose a piece from the toolbar's **Furniture** menu (sofas, beds, tables, wardrobes, an island
  with stools, kitchen and bathroom pieces, plants, pictures, floor lamps and pendants), then click where it goes. Near a wall it stands back against it, facing into the room; Alt
  puts it just where you click. Drag it to move it, **R** turns it a quarter (Shift+R back 15°), and the Inspector
  sets its size, turn and colour. Furniture shows from above on the plan and in 3D, and goes with the home into the
  plan, the picture, glTF and 3D.
- **Stairs** (S): click where they go; near a wall they lie against it, and **R** turns them. The Inspector makes them
  straight, L, U or spiral, and says how many steps they need to reach the level above. Their hole in the floor above and
  their rails are made for you, and the level above shows where they arrive.
- **Roof**: with nothing chosen, **Add a roof** in the Inspector puts one over the whole home, whatever the shape of its
  walls: gable, hip, one slope (shed) or flat, with its pitch, overhang and color. A lower part beside a taller one gets
  a roof that leans on it. The plan shows its edge as a dashed line.
- **Select** (V): click a wall, door, window, stairs or room. Drag a wall to move it (walls that meet it follow), or the round
  ends of a chosen wall to move its corners. The Inspector sets a wall's length, thickness and height, and a door or
  window's width, height, sill and place along its wall. Delete removes what is chosen.
- **Levels**: the toolbar's level menu shows another floor (the one below is drawn faintly to trace over) or adds one.
  The Inspector, with nothing chosen, renames the level and sets its height above the ground and its wall height.
- **Plan and 3D**: the plan shows walls, door swings, window panes, rooms with names and areas, and wall lengths.
  **3D** shows the home furnished, its floors laid in planks, tiles or carpet, with frames and glass in the windows and
  doors standing open: drag to turn round it, Shift or right-drag to move, the wheel to zoom.
- **Time of day** (under the 3D view): drag from 6 AM to 9 PM. The sun rises in the east and sets in the west (north is
  up the plan), and the home's lamps come on in the evening.
- **See inside** cuts down the walls between you and the rooms, and follows as you turn. Switch it off for the whole
  house, with its roof. In a home with several levels, the level menu says which is the highest you see. **Rendered** follows the light ray by ray, so the sun falls in through the windows and lamps glow on the walls;
  it starts grainy and grows cleaner while you look.
- **Share** (at the end of the bar): **Save the plan (SVG)** at 1:50 for printing or other apps, **Save a picture** of the 3D view as
  it looks now, a
  **glTF** file for Blender, SketchUp and others, all kept with the home's files; **Open in 3D** makes a 3D scene of
  the home to furnish, light and render. **Doors and windows in Sheets** lists them all, marked D1, W1 and so on, with
  the rooms they are between, their sizes and areas, and a column for prices.
  **Shopping list in Sheets** lists the furniture: how many of each, for which room, how big, and a column for prices.
- **Rooms with Mobius…** (under the home's name): say what to draw or change ("a two-bedroom apartment with an
  open kitchen", "split the living room to make a study") and Mobius changes the home, to keep or discard.
- Homes are `rooms/<folder>/<name>.json`, so Mobius can read and write them (see the agent guide,
  [docs/agent/rooms.md](../agent/rooms.md)). The plan for the rest (IFC) is in
  [new-apps.md](../design/new-apps.md).

## Type

Your own typeface: draw its letters as outlines, space and kern them, and export a font that installs on Windows,
macOS and Linux. Sizes are font units, 1000 to the em by default. A new typeface starts with a space and the letters
H, O, n and o to build on. Typefaces are listed in [Design](#design), beside your designs: New typeface is beside New
design.

- **Letters**: a line of words set large in your typeface, then the whole alphabet. What is not drawn yet is faint, in
  Mobius's own font; click a faint letter to draw it. Click the words to type others: they are set in the font itself,
  compiled again as you draw, so they show what the exported font will do. The count at the bottom has **Draw the rest
  in this style**, which asks Mobius. **Add glyphs** in the bar adds glyphs for any characters you type.
- **One letter**: click it to open it large, between its neighbors, with lines for the capitals, small letters and
  baseline. The other letters are along the foot; Esc or **All letters** goes back.
- Select and Pen are at the foot of the letter, its settings are in a card beside it, and the
  button at the top left goes back to **Letters**.
- **Select**: drag points to move them (a point on the outline takes its handles with it), or drag round several.
  Arrows nudge by 1, Shift by 10; Delete removes points. Double-click a point to make it smooth or a corner.
- **Pen**: click to place corners, drag to pull out a curve; click the first point or press Enter to close the
  contour, Esc to stop. Outlines and holes are turned the right way round by themselves. A letter with nothing in it
  opens with the pen, over a faint letter to trace.
- Beside the letter: its **Space** (left, right and width; or drag the numbers under it), **Compare with** (another
  letter shown behind it), what it is **built from**, the characters it **draws** and its **name**.
- **Spacing**: pairs that need more or less room between them, such as AV. Drag the large pair, use the arrow keys or
  type the number. **Another pair** adds one, and **Space the rest with Mobius** asks Mobius for the common ones.
- **About**: family and style names, and the heights: ascender, capitals, small letters and descender.
- **Built from** (beside the letter): a glyph can draw other glyphs in, each moved across and up, such as Ó drawn from
  O and the acute accent. Change the O and the Ó changes with it. **Make parts into outlines** turns them into the
  glyph's own contours.
- **Accented letters…** (the Type menu) builds the accented letters of Latin-1 and Latin Extended-A (é, ñ, ü, ç, ő,
  š… about 180) from their letter and accent, each accent centred over the letter (a cedilla under it, an ogonek at
  its foot); move one under Built from. It lists the accents still to draw, and **Add these to draw** adds them. í and ì
  use dotless ı.
- **Share**, at the end of the bar, holds what takes the font out. **Export font (.ttf)** writes `<family>.ttf` beside the
  typeface (TrueType, with kerning as GPOS and a kern table). **Export font (.otf)** writes OpenType with PostScript outlines, which keeps cubic curves exactly as drawn.
  **Install font** puts it in your fonts on Windows (for you, no administrator needed) so every app can use it at
  once; installing again replaces the version before. On macOS and Linux, open the exported file to install it.
- **Export UFO** writes a UFO 3 folder for Glyphs, FontLab, RoboFont or fontmake, with parts as
  components, and **Bring in a UFO…** reads one (components that only move a glyph stay parts; scaled ones are drawn
  in; kerning groups spread to pairs).
- **Type with Mobius…** (under the typeface's name): "draw the rest of the lower case in this style", "add
  kerning for the common pairs"; what Mobius draws waits for you to keep.
- Typefaces are `type/<folder>/<family>.json`, so Mobius can read and write them (see the agent guide,
  [docs/agent/type.md](../agent/type.md)). Later: variable fonts, and an icon font from Design's icons ([new-apps.md](../design/new-apps.md)).
