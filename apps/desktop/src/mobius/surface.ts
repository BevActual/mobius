import type { AppModeId } from './chat-mode';
import { MAX_CONTEXT_ITEM_CHARS, type ContextItem } from '@mobius/shared';
import type { AppId } from '../apps';
import type { TasksState } from '../apps/tasks/useTasks';
import { smartName, smartView } from '../common/time/tasks-view';

/**
 * What an application offers the agent where you are: a few things worth asking, each with the context it needs.
 * Every app answers in the same shape, so the composer shows the same kind of controls in every app and only what
 * they say changes. Context is always explicit: a suggestion attaches what it uses, as a chip you can see.
 */
export interface Suggestion {
  /** The words on the chip. */
  label: string;
  /** What is sent. */
  prompt: string;
  /** What it needs attached first. */
  attach?: 'page' | 'note' | 'tasks' | 'sheet' | 'mail' | 'chat' | 'code' | 'photo' | 'cut' | 'album' | 'picture' | 'person' | 'library';
  /** For a starter: the words put in the box for the person to finish, instead of the prompt itself. What they type
   * after them goes on the end of the prompt, which is sent behind Details. */
  box?: string;
  /** The reads it always starts with, done before the model is asked so it spends no round asking for them. */
  reads?: (now: Date) => SuggestedRead[];
  /** It ends in changes: the turn is done once they are all made, and the summary of what changed is its answer. */
  finishes?: true;
  /** The apps whose tools it works with (tasks, calendar): only theirs are offered, so the request is much shorter. */
  tools?: readonly string[];
  /** How hard the model thinks for its turn: a suggestion whose work is fully laid out starts sooner with little. */
  effort?: 'none' | 'low' | 'medium' | 'high';
  /** The app's mode it runs in (Analyse in Sheets and Database): the composer switches to it, so the next turns stay in it. */
  mode?: AppModeId;
}

/** A read done before the model is asked: a tool that only reads, and its arguments. */
export interface SuggestedRead { tool: string; arguments: Record<string, unknown> }

/**
 * Plan my day's reads: the day itself, worked out in code before the model is asked (which tasks, when, the Focus time
 * hour and lunch; the model placing them was right four runs in five), and unread mail for the one reply.
 */
export const planMyDayReads = (_now: Date): SuggestedRead[] => [
  { tool: 'tasks.plan_day', arguments: {} },
  { tool: 'mail.search', arguments: { mailbox: 'inbox', unread: true, limit: 20 } },
];

export interface SurfaceState {
  app: AppId;
  /** A web page is showing in the browser. */
  hasPage: boolean;
  /** How many tabs show a web page: two or more can be compared. */
  pages?: number;
  /** The note open in Notes (or the document open in Docs, with `folder` 'docs'), if any. */
  /** `extra` is what is said about it, such as its open comments, sent after its text. */
  note: { path: string; title: string; text: string; extra?: string; folder?: 'notes' | 'docs' | 'slides' | 'designs' | 'studio' | 'boards' | 'publish' | 'motion' | 'cad' | 'scene' | 'rooms' | 'circuits' | 'play' | 'notebooks' | 'money' | 'health' | 'lab' | 'maps' | 'forms' | 'cards' | 'type' | 'views' | 'research' | 'reading' | 'databases' | 'terminal' } | null;
  /** The view open in Tasks, written out as a checklist, if Tasks is open. */
  tasks?: { title: string; text: string } | null;
  /** The sheet open in Sheets, as values with their formulas, if Sheets is open. */
  sheet?: { title: string; source: string; text: string } | null;
  /** The picture open in Paint: its size and layers, for canvas.read and canvas.add_layers. */
  picture?: { title: string; source: string; text: string } | null;
  /** The Video project open: its clips with their lengths, and its cut. */
  cut?: { title: string; source: string; text: string } | null;
  /** The photo open in Photo: described in words, with its edits file. */
  photo?: { title: string; source: string; text: string; /** The picture as shown, to send to models that read pictures. */ picture?: string } | null;
  /** The album open in Photo when no photo is: its name and how many photos it has. */
  album?: { name: string; photos: number; /** Its photos, as one picture of them all numbered in order, for models that read pictures. */ sheet?: () => Promise<string | null> } | null;
  /** The file open in Code, with the last test output if it failed. */
  code?: { title: string; source: string; text: string; failing: boolean } | null;
  /** The email open in Mail, if any. */
  mail?: { id: string; title: string; text: string } | null;
  /** The person whose card is open in Contacts: `text` is what of the card goes along. */
  person?: { key: string; name: string; text: string } | null;
  /** Media's library when it has something in it: its files, one a line, and what is playing. */
  library?: { text: string } | null;
  /** The conversation open in Messages: its recent messages as an attachment, and what Catch me up asks of it. */
  chat?: { id: string; title: string; item: ContextItem; catchUp: string } | null;
  /** The folder open in Files, relative to the workspace ('' is the workspace itself), if a folder is open there. */
  folder?: string | null;
  /** Settings is open over the app: nothing the app offers applies, so nothing is suggested. */
  settings?: boolean;
}

/** Tidy the folder open in Files: one files.move whose moves are worked out in code (plan "kind"), so every move is
 *  checkpointed and undone together, and the model writes no list of moves and counts nothing. */
export const tidyFolder = (folder: string) => `Tidy my ${folder} folder by kind. Call files.move once, with folder ${JSON.stringify(folder)} and plan "kind" and no moves: it works out every move itself, so read nothing first. Then write its lines, word for word, as your whole reply: nothing before or after them and no word of your own. Name no tool in what you write.`;

/**
 * The demo's Browser moment: with a few product pages open, one ask compares them in a table in Notes, each cell
 * linked to the words on the page it came from.
 */
export const COMPARE_TABS = 'Compare the web pages open in my browser tabs. List them with browser.tabs. Read a tab that has a file (one of my own pages) with files.read on that file, and any other with browser.read (its tabId). Write the comparison as a new note in my Notes, in the Research notebook (notes/Research/), called "<what they are> compared" (no colon or slash in the name): one table with a column for each page, headed by its title linked to its address, and a row for each thing the pages give that is worth comparing, taken from what they say (a row no page answers is left out). Link each cell to where it came from on its page, with a #:~:text= link to those words. Where only some pages say, write "not stated" for the others. Under the table, say in three short lines which suits whom. Keep the pages\' facts exactly. Change nothing else. In your reply, do not repeat the table: name the note in one line, then give the three lines on which suits whom.';

/**
 * The demo's Home and Tasks moment: one ask, and the day is planned. Tasks get times, each shows as a dashed block in
 * Calendar, mail that needs an answer today gets a draft, and a free hour is held. Nothing is sent and no event moves.
 */
/** The apps Plan my day works in: tasks (the plan, worked out and made in code) and mail (the one reply). */
export const PLAN_MY_DAY_TOOLS = ['tasks', 'mail'] as const;

export const PLAN_MY_DAY = 'Plan my day. tasks.plan_day has already worked it out: which tasks, when, lunch and the Focus time hour. In one step, write its lines, word for word, as your whole reply. The reply ends with their last line: no sentence of your own before or after them, and never a word about a task, block, reply or draft being made, set or saved. In the same step, call tasks.schedule_day with the start it gave, and if one unread message needs an answer from me today, suggest a short reply to that one in my voice with mail.draft; draft no others. The draft asks or holds and never commits me: no yes to a time or an order, and no day or deadline for anything I will do or send. If the message asks to meet, it says I will check my calendar and come back. It is laid out as an email, with the greeting, each paragraph, "Thanks," and my name on lines of their own. Do not send anything and do not move my events. Name no tool in what you write.';

/**
 * The demo's Sheets moment: a year of numbers, and Mobius adds a total, marks what stands out beside it, draws them
 * as a chart and says why, every figure a formula in the sheet.
 */
export const WHAT_STANDS_OUT = 'What stands out in this sheet? Read it with sheets.read. Then, with sheets.write, add a Total row under the numbers and an Average row under that, as SUM and AVERAGE formulas over each column of numbers (each average inside ROUND(…, 1)), and in the first empty column a heading "Stands out" with a few plain words and its number beside each row that is far from the average, such as "high: 412 units" or "low: 41 units". In the same sheets.write, add one column chart (charts) of the rows above the Total, from the column of labels to the main column of numbers, titled for what it shows, placed two columns to the right of the last used column, on row 1. Leave every other cell as it is. Then tell me in three short lines what stands out and why, naming the cells that hold those numbers.';

/** Code's moment: the failing test's cause found and fixed, checked by running the tests again, kept or discarded. */
export const DEBUG_TEST = 'A test in this project fails; the attached file ends with the output. Find the cause, fix it with files.edit, and run code.test to check, saying nothing until then. Then tell me once, in a sentence or two, what was wrong. I keep or discard the change.';

/** The demo's Database moment: a question in plain words, the SQL shown where it can be read, then the rows. */
export const ASK_DATABASE = 'Answer my question about the attached database with db.query, changing nothing. Start with the SQL you ran, in a ```sql block, so I can read it; then the answer in a sentence; then the rows it found as a short list, one row a line (not a table). The question: ';
/** The demo's Photo moment: one look for every photo in an album, in one photos.edit, waiting for Keep. */
export const matchAlbum = (album: string) => `Make the photos in the album "${album}" match: look at how they differ in light and color (the attached picture shows them all, numbered in the album's order, when your model reads pictures), then give them all the same look with one photos.edit on the album, one adjustment with a short name, amounts kept gentle (most within 30). Say nothing until it is done, then say in one short line what you set.`;

/** The demo's Slides moment: a document becomes a deck in Slides, with the layouts and notes chosen, ready to Play. */
export const MAKE_A_DECK = 'Make this document a deck in my Slides, as slides/Presentations/<its title>.md, about eight slides, in the deck format: slides split by a line ---; in each, an optional style comment (<!-- style: accent --> for the opening title, <!-- style: dark --> for a section, <!-- style: warm --> for one big statement), a ### kicker, a ## title, - bullets (three or four, never more, a few words each), and after Notes: what to say, in my voice. Open with a title slide that has a kicker and a title and no bullets. Give each main part of the document a section slide or a bullets slide, put its one key point and its biggest number each on a statement slide, and end on what happens next; at most half the slides have bullets. Use only what this document says: read no other file, and keep its facts and numbers exactly. Leave this document as it is. End with one short line naming the deck and its slide count.';

/** Music's chips change the song file and nothing else, so only the file tools are offered. */
export const MUSIC_TOOLS = ['files', 'studio'] as const;

/** Music's demo ask: the bass and the warmer pad are worked out in code (studio.bass_and_pad) and written as one
 *  change, so the model only says one line and makes one call. */
export const bassAndPad = (path: string) => `Add a bassline under this song and make the pad warmer: call studio.bass_and_pad once, with path ${JSON.stringify(path)}, and no other call. In the same answer, first say in one short line what you are adding and changing; I hear it as it lands, so don't say you can't play it.`;

/** Whether a song (its file's text) has a pad and no bass: Music's demo ask fits it. */
export function wantsBassAndPad(text: string): boolean {
  try {
    const tracks = (JSON.parse(text) as { tracks?: { instrument?: string }[] }).tracks ?? [];
    return tracks.some((t) => t.instrument === 'pad') && !tracks.some((t) => t.instrument === 'bass');
  } catch {
    return false;
  }
}

export function suggestionsFor(state: SurfaceState): Suggestion[] {
  if (state.settings) return [];
  switch (state.app) {
    case 'browser':
      return state.hasPage
        ? [
            ...((state.pages ?? 0) >= 2 ? [{ label: 'Compare these', prompt: COMPARE_TABS }] : []),
            { label: 'Summarize this page', prompt: 'Summarize this page in a few short points.', attach: 'page' as const },
            { label: 'What matters here?', prompt: 'What on this page matters most, and is anything on it questionable?', attach: 'page' as const },
            { label: 'Keep as a note', prompt: 'Write the useful parts of this page as a note in my Notes, with a link back to it.', attach: 'page' as const },
          ]
        : [];
    case 'notes':
      return state.note
        ? [
            // The demo's Notes moment: record a meeting into the note, then one press fills in the notes typed during it, and one more sends who does what to Tasks.
            { label: 'Meeting notes', prompt: 'This note holds a meeting as it was said. Fill in my notes from it with files.edit, keeping every line I typed exactly as it is: under each line of mine, add what was said about it as short points, and if I typed nothing but the heading, write short notes under its first heading and above the rest. Then add the decisions and a checklist of who does what, by when, with - [ ] items: only things someone agreed to do (an arrival or a piece of news is not one), each day as its date. Keep the heading and what was said exactly as they are. Make the change without asking first: I keep or discard it.', attach: 'note' },
            { label: 'Make a to-do list', prompt: 'Turn the actions in this note into tasks with tasks.add, each with its date (a day like "end of week" or "Friday" as YYYY-MM-DD); an arrival or a piece of news is not an action. Look at tasks.list first: put them in the list for the note\'s project if there is one, otherwise in my Inbox, and leave out any action a task there already covers. Word each as something to do with no name in front; for an action someone else owns, end it with their name in brackets. List them back as a short to-do list, and say which you left out because they were already there. Change nothing in the note.', attach: 'note' },
            { label: 'Review this', prompt: 'Review this note: what is unclear, what is missing, and what could be shorter. Comment and suggest; change none of its text.', attach: 'note', mode: 'review' },
            { label: 'Tidy this note', prompt: 'Tidy this note: fix spelling and grammar and make the structure clearer. Keep my meaning and my voice. Show me the changes before saving.', attach: 'note' },
          ]
        : [{ label: 'Find in my notes', prompt: 'Search my notes and tell me what I have written about ' }];
    case 'tasks':
      return [
        { label: 'Plan my day', prompt: PLAN_MY_DAY, attach: 'tasks', reads: planMyDayReads, finishes: true, tools: PLAN_MY_DAY_TOOLS },
        { label: 'Break down a task', prompt: 'Take the biggest task here and break it into a few small steps. Add the steps as tasks in the same list and tell me what you added.', attach: 'tasks' },
        { label: 'Find tasks in my notes', prompt: 'Read my notes and add the actions you find as tasks in my Inbox. Tell me what you added.' },
      ];
    case 'docs':
      return state.note
        ? [
            // The demo's second Docs beat: a long draft becomes a one-page brief, a new document beside it.
            { label: 'One-page brief', prompt: 'Make a one-page brief from this document, as a new document beside it in my Docs, named after it with brief at the end (when its name already ends in brief, with one-page at the end instead): a title, two or three sentences on what it is and why it matters, then at most four short sections that follow its outline, each two or three lines, and what is decided and what is next in two lines. At most 450 words in all, so leave out detail a reader of one page can do without, and do not state its length. Keep its facts and numbers exactly; add nothing it does not say. Leave this document as it is.', attach: 'note' },
            // The demo's Slides moment, from Docs: a brief becomes a deck ready to play.
            { label: 'Make this a deck', prompt: MAKE_A_DECK, attach: 'note' },
            // Review mode (comments and suggestions, never an edit to the text), reachable from the panel as Mail's Triage is.
            { label: 'Review this', prompt: 'Review this document as an editor would: what is unclear, what a reader would still want to know, and what could be shorter. Comment and suggest; change none of its text.', attach: 'note', mode: 'review' },
            { label: 'Tighten it', prompt: 'Make this document shorter and clearer, keeping its meaning and my voice. Make the changes in the document itself.', attach: 'note' },
          ]
        : [{ label: 'Draft a document', prompt: 'Draft a document in my Docs about ' }];
    case 'sheets':
      return state.sheet
        ? [
            // The demo's Sheets moment: what stands out, with the working left in the sheet as formulas.
            { label: 'What stands out?', prompt: WHAT_STANDS_OUT, attach: 'sheet' },
            { label: 'Analyze…', box: 'Analyze ', prompt: 'Answer from the attached sheet, with a chart or a table where one helps, and change no cell. The question: ', attach: 'sheet', mode: 'analyse' },
            { label: 'Explain these numbers', prompt: 'Explain what this sheet works out, in plain words, and point at the cells each part comes from.', attach: 'sheet' },
            { label: 'Check the formulas', prompt: 'Check the formulas in this sheet for mistakes, such as a range that misses a row or a total that counts something twice. Say which cells, and ask before changing anything.', attach: 'sheet' },
            { label: 'Add a column…', prompt: 'Add a column to this sheet that works out ', attach: 'sheet' },
          ]
        : [{ label: 'Make a budget', prompt: 'Make a budget workbook in my Sheets for ' }];
    case 'messages':
      // Other people's words go as an attachment, never as the prompt; Mobius drafts and the person sends.
      return state.chat
        ? [
            { label: 'Catch me up', prompt: state.chat.catchUp, attach: 'chat' },
            { label: 'Draft a reply', prompt: 'Draft a short reply in my voice to the latest message in the attached conversation that asks me something or waits on me, answering what it asks. Write only the reply, ready to paste. Do not send anything; I will.', attach: 'chat' },
            { label: 'Make a task from this', prompt: 'If the attached conversation asks me to do something, add it to my Tasks with tasks.add, worded as something to do, with its date when one is said (as YYYY-MM-DD). Look at tasks.list first and add nothing a task there already covers. Say in one line what you added, or that nothing in it asks something of me.', attach: 'chat' },
          ]
        : [];
    case 'mail':
      if (state.mail) {
        return [
          // The whole job in one ask: to-dos, a meeting, and a reply, each waiting for the person (the launch demo).
          { label: 'Take care of this', prompt: `Take care of the attached email. Add any to-dos it asks of me to my Tasks with tasks.add, with their due dates. If it asks for a meeting, read my calendar with calendar.list. When the email names a time and it clashes with nothing, add that meeting with calendar.add; otherwise pick a time that clashes with nothing and suggest it with calendar.suggest. Then suggest a short reply in my voice with mail.draft (replyTo: ${state.mail.id}) that says what I will do and when. Do not send anything. End with one line for each thing you did.`, attach: 'mail' },
          { label: 'Draft a reply', prompt: `Suggest a short reply to the attached email with mail.draft (replyTo: ${state.mail.id}), in my voice, answering what it asks. Check my calendar first if it is about a time.`, attach: 'mail' },
          { label: 'Add a reminder', prompt: 'If the attached email asks me to do something by a time, suggest a calendar event for it with calendar.suggest, a little before it is due. Say what you suggested.', attach: 'mail' },
        ];
      }
      return [
        { label: 'What needs me?', prompt: 'Look through my mail from the last few days and tell me what needs a reply or an action from me, newest first. Say which message each comes from.' },
        { label: 'Summarize my inbox', prompt: 'Summarize my inbox from today in a few short points.' },
        { label: 'Find…', prompt: 'Find the email about ' },
      ];
    case 'slides':
      return state.note
        ? [
            { label: 'Write presenter notes', prompt: 'Write short presenter notes for each slide of this deck that has none, in my voice. Change only the notes, in the deck itself.', attach: 'note' },
            { label: 'Tighten the wording', prompt: 'Make the titles and bullets of this deck shorter and clearer, keeping what they say. Make the changes in the deck itself.', attach: 'note' },
            { label: 'What is missing?', prompt: 'Read this deck and tell me what an audience would still want to see.', attach: 'note' },
          ]
        : [{ label: 'Make a deck', prompt: 'Make a deck in my Slides about ' }];
    case 'canvas':
      return state.picture
        ? [
            { label: 'Block in the flats', prompt: 'Block in this picture\'s main areas as flat color on new layers (an underpainting I can paint over): a sky, the ground and the main shapes, in a quiet, harmonious palette.', attach: 'picture' },
            { label: 'Add a title', prompt: 'Add a short title to this picture as a text layer, placed where it reads well.', attach: 'picture' },
            { label: 'Warm it up', prompt: 'Add an adjustment layer that makes this picture a little warmer and richer.', attach: 'picture' },
          ]
        : [];
    case 'video':
      return state.cut
        ? [
            { label: 'Make a rough cut', prompt: 'Make a rough cut of about 45 seconds from these clips in cut.json: upbeat, varied shots of 3 to 6 seconds, ending on the last clip. Use only the clips listed, within their lengths. Say which shots you used.', attach: 'cut' },
            { label: 'Tighten it', prompt: 'Make this cut shorter by trimming the slow starts and ends of shots, keeping their order. Change only in and out times in cut.json.', attach: 'cut' },
            { label: 'Add titles', prompt: 'Add a short title to the first and last shots of this cut in cut.json, from the project name.', attach: 'cut' },
          ]
        : [];
    case 'studio':
      return state.note
        ? [
            // The demo's Music moment: a song with a pad and no bass gets both in one press, heard while it plays. The two
            // edits are laid out in full, so the model doesn't think first (on 0.1.9 thinking held the first edit to 9.5 s).
            ...(wantsBassAndPad(state.note.text) ? [{ label: 'Bass and a warmer pad', prompt: bassAndPad(state.note.path.startsWith('studio/') ? state.note.path : `studio/${state.note.path}`), attach: 'note' as const, finishes: true as const, tools: MUSIC_TOOLS, effort: 'none' as const }] : []),
            { label: 'Add a bass line', prompt: 'Add a bass track to this song that follows its chords and key: root notes on beat 1 and the "and" of 3, varied a little every fourth bar. Leave the other tracks as they are; give the new track a new id.', attach: 'note' },
            { label: 'Add drums', prompt: 'Add a drums track to this song that fits its tempo: kick, snare on 2 and 4, closed hats in eighths, a small fill in the last bar. Leave the other tracks as they are.', attach: 'note' },
            { label: 'Describe a part…', prompt: 'In this song, ', attach: 'note' },
          ]
        : [{ label: 'Start a song', prompt: 'Make a song in Music, 8 bars, with chords and a melody, that feels ' }];
    case 'photo':
      return state.photo
        ? [
            { label: 'Warm it up', prompt: 'Warm up this photo a little with one new adjustment in its edits file, keeping the other adjustments as they are. Say what you changed.', attach: 'photo' },
            { label: 'Brighten the shadows', prompt: 'The bottom of this photo looks darker than the top. Add one adjustment to its edits file that brightens only the lower part, softly, and leaves the sky alone. Say what you changed.', attach: 'photo' },
            { label: 'Adjust…', prompt: 'In this photo, ', attach: 'photo' },
          ]
        : state.album && state.album.photos > 1
          ? [{ label: 'Make these match', prompt: matchAlbum(state.album.name), attach: 'album' as const }]
          : [];
    case 'design':
      return state.note
        ? [
            { label: 'Draft a screen…', box: 'Draft a screen for ', prompt: 'Add a new frame to this design, to the right of the others and the size of the first, for the screen described below. Use the color styles, text styles and components already in the design where they fit (copies of components, not new layers that look like them), with auto layout where it helps, and clear layer names. Give everything new ids. In your reply, describe the screen in words a designer uses: no ids, coordinates or color codes. The screen: ', attach: 'note' },
            { label: 'Make a dark version', prompt: 'Add a new frame to this design, to the right of the others, that is a dark mode version of the first frame. Use the color styles already in the design where they fit, add any new colors as styles, and check that text contrast passes AA. Keep the ids of what you leave alone; give new layers new ids. In your reply, describe the new frame in words a designer uses: no ids, coordinates or color codes.', attach: 'note' },
            { label: 'Name the layers', prompt: 'Give every layer and group in this design a short name that says what it is to a designer (Title, Price, Avatar, Book button), in place of names like Rectangle 3 or Path. Change only names; keep every id. Say in one line how many you renamed.', attach: 'note' },
            { label: 'Check contrast', prompt: 'Check the contrast of every text layer in this design against what is behind it, and list any below AA (4.5:1) with a color that would pass. Change nothing yet.', attach: 'note' },
            { label: 'Tidy the spacing', prompt: 'Line up the layers in this design on an 8-point grid with even spacing, changing only x, y, w and h. Keep every id.', attach: 'note' },
          ]
        : [{ label: 'Sketch a screen', prompt: 'Make a design in my Design app, a phone-sized frame, for ' }];
    case 'terminal':
      return state.note
        ? [
            { label: 'Explain this', prompt: 'Explain what the attached terminal output says, in plain words. If it is an error, say what most likely caused it and what to try, as commands I can type.', attach: 'note' },
            { label: 'What next?', prompt: 'Looking at the attached terminal output, what should I run next to get where I seem to be going? Give the commands and say what each does.', attach: 'note' },
          ]
        : [{ label: 'How do I…', prompt: 'Give me the terminal commands to ' }];
    case 'database':
      return state.note
        ? [
            { label: 'Analyze…', box: 'Analyze ', prompt: 'Answer from the attached database with db.query, with a chart or a table where one helps, and change nothing. The question: ', attach: 'note', mode: 'analyse' },
            { label: 'Describe the data', prompt: 'Look at the attached database with db.query (a few rows of each table, counts, ranges) and describe what it holds in a short paragraph per table. Change nothing.', attach: 'note' },
            { label: 'Find problems', prompt: 'Check the attached database for problems with db.query: empty values, duplicates, values that look wrong or out of range. List what you find with the query that shows it. Change nothing.', attach: 'note' },
            { label: 'Ask about it…', box: 'In this database, ', prompt: ASK_DATABASE, attach: 'note' },
          ]
        : [{ label: 'Make a database', prompt: 'Make a small SQLite database in my Database app (db.execute: CREATE TABLE and INSERT) for ' }];
    case 'reader':
      return state.note
        ? [
            { label: 'Summarize this', prompt: 'Summarize the attached article in five short bullet points, then say in one line who would find it worth reading in full.', attach: 'note' },
            { label: 'Key claims', prompt: 'List the main claims the attached article makes, and for each, what evidence it gives. Say which ones it does not back up.', attach: 'note' },
            { label: 'Questions about it', prompt: 'Give me five good questions to think about after reading the attached article.', attach: 'note' },
          ]
        : [
            { label: 'What should I read?', prompt: 'Look through my reading list in Reader (reading/) and tell me which saved article to read first, and why, in a few lines.' },
            { label: 'Catch me up', prompt: 'Summarize the articles in my Reader reading list (reading/) in one line each.' },
          ];
    case 'files':
      return [
        // The demo's Files moment: a messy folder sorted in one undoable step, each move shown before it is kept.
        ...(state.folder ? [{ label: 'Tidy this folder', prompt: tidyFolder(state.folder) }] : []),
        { label: 'What changed lately?', prompt: 'Look through my workspace with files.list and tell me which files changed most recently, and where they are. Change nothing.' },
        { label: 'Find a file…', prompt: 'Find the file in my workspace that ' },
        ...(state.folder ? [] : [{ label: 'Tidy a folder…', prompt: 'Suggest a tidier layout for this folder in my workspace, as a short list of moves, and change nothing until I agree: ' }]),
      ];
    case 'wiki':
      return [
        { label: 'What do you know about me?', prompt: 'From my Knowledge and what you remember, tell me in a few short points what you know about me and how I like to work.' },
        { label: 'Remember…', prompt: 'Remember this about me: ' },
        { label: 'Anything out of date?', prompt: 'Read my Knowledge pages and tell me what looks out of date or contradicts itself. Change nothing.' },
      ];
    case 'research':
      return state.note
        ? [
            { label: 'Check the claims', prompt: 'Check the facts marked from the web in this report against their sources (web.read each source again). Mark any that do not hold up as unsure, with what the source actually says, in the report itself. Tell me what you changed.', attach: 'note' },
            { label: 'Go deeper', prompt: 'Find three or four more sources for this report, from angles it does not cover yet, and add what they say to the report and its sources. Keep what is already there.', attach: 'note' },
            { label: 'Turn into a doc', prompt: 'Write this report up as a short document for other people in my Docs (docs/Documents/<a short title>.md): the answer, the reasons, and the sources as links. Leave the report as it is.', attach: 'note' },
          ]
        : [{ label: 'Research…', box: 'Research ', prompt: 'Research on the web: search two or three times with web.search, read three or four of the best pages with web.read, and write a report in my Research app (research/Research/<a short title>.md) with the answer first and every fact linked to the page it came from. Cite only pages you read with web.read; a search result you did not read is not a source. The question: ' }];
    case 'board':
      return state.note
        ? [
            { label: 'Sort into themes', prompt: 'Group the stickies on this board into a few themes: move each sticky under a text heading for its theme, laid out in columns, and color each theme its own color. Keep every id and every sticky\'s text; add headings as new text items.', attach: 'note' },
            { label: 'Turn into a flowchart', prompt: 'Turn what is on this board into a flowchart: shapes for the steps (diamonds for decisions), joined by arrows in order, laid out top to bottom. Keep the ids of what you reuse; give new items new ids.', attach: 'note' },
            { label: 'Summarize the board', prompt: 'Summarize this board in a few short paragraphs: the main themes, what was decided and what is still open. Change nothing on the board.', attach: 'note' },
            { label: 'Add ideas', prompt: 'Add six more stickies with new ideas to this board, near the others and in the same style. Keep everything already there as it is.', attach: 'note' },
          ]
        : [{ label: 'Start a board', prompt: 'Make a board in Whiteboard, with stickies laid out in columns, for ' }];
    case 'views':
      return state.note
        ? [
            { label: 'Add tiles for…', prompt: 'Add tiles to this view (keep the ids of the tiles already there) for ', attach: 'note' },
            { label: 'What stands out?', prompt: 'Look at what this view shows (its tiles read my apps) and tell me in a few lines what needs me first today. Change nothing.', attach: 'note' },
          ]
        : [
            { label: 'Make a dashboard for…', prompt: 'Make a dashboard in Database (views/Dashboards/<a short name>.json) with the tiles that fit, for ' },
            { label: 'A morning dashboard', prompt: 'Make a dashboard in Database called Morning (views/Dashboards/Morning.json): what Mobius needs from me, tasks due today, today\'s events, unread mail and what runs next.' },
          ];
    case 'code':
      return state.code
        ? [
            ...(state.code.failing ? [{ label: 'Why is a test failing?', prompt: DEBUG_TEST, attach: 'code' as const }] : []),
            { label: 'Explain this file', prompt: 'Explain what the attached file does, in plain words: its parts and how they fit together.', attach: 'code' },
            { label: 'Write tests for this', prompt: 'Write tests for the attached file, in the style the project already uses, run code.test, and tell me what they cover.', attach: 'code' },
            { label: 'Change…', prompt: 'In the attached file, ', attach: 'code' },
          ]
        : [{ label: 'Start a project', prompt: 'Make a small project in my Code, in a new folder code/<name>/, that ' }];
    case 'calendar':
      return [
        // The demo's Calendar moment: the box reads "Find a time with " and the person names who, such as Sam.
        { label: 'Find a time with…', box: 'Find a time with ', prompt: 'Find an hour in the next seven days, on weekdays only, when I am free and so are the people I name. First look with mail.search for what they said about when suits them. Then call calendar.free once, following it: for afternoons, with dayStart 13:00 so every free afternoon is there. Then suggest the best two or three of the free times calendar.free gives, on different days where it can, each with calendar.suggest, best first. Then draft the invitation for the best one with mail.draft, to them, with the time and what it is about. Send nothing, and say nothing until the end, not even a note that you will look again. End with the times in one short list. I want to meet with ' },
        { label: 'What is coming up?', prompt: 'Look at my calendar for the next seven days and tell me what to prepare for. Where it would help, suggest time to prepare.' },
        { label: 'Plan my week', prompt: 'Look at my calendar and my tasks and suggest when to do the most important tasks this week.' },
      ];
    case 'contacts': {
      if (!state.person) return [{ label: 'Who have I lost touch with?', prompt: 'Look with contacts.search at who is in my contacts and with mail.search at my mail, and name up to five people I used to write with and have not heard from in months: who each one is, and what we last wrote about. Leave out companies and newsletters. Change nothing and send nothing.' }];
      // A company's card, or a one-word name, is called by its whole name.
      const name = state.person.name;
      return [
        { label: `Catch me up on ${name}`, prompt: 'Catch me up on the person whose contact card is attached, from my own things: search my mail for their address with mail.search and read the newest that matter, and look at my calendar for when we last met and when we meet next. Say in a few short lines what is going on between us, what I owe them and what they owe me, with the date of each. When there is nothing, say so.', attach: 'person' },
        { label: 'Write an email', box: `Write an email to ${name} about `, prompt: `Suggest an email with mail.draft to ${name}, at the address on their attached contact card, in my voice. Do not send it. It is about `, attach: 'person' },
        { label: 'Prepare me to meet', prompt: 'Find my next meeting with the person whose contact card is attached in my calendar, and prepare me for it in a few lines: when and where, what we last wrote about in my mail, what is still open between us, and two or three things worth raising. When no meeting is planned, say so and give me the rest.', attach: 'person' },
      ];
    }
    case 'media':
      return state.library
        ? [
            { label: 'What should I finish?', prompt: 'From the attached library, tell me what I started and did not finish, most worth going back to first, with how much is left of each. Change nothing.', attach: 'library' },
            { label: 'Pick something for tonight', prompt: 'Pick three things to watch tonight from the attached library, films or the next episode of a show I am in the middle of, and say in one line each why. Only what is in the library. Change nothing.', attach: 'library' },
            { label: 'Make a playlist for…', box: 'Make a playlist for ', prompt: 'Make a new playlist in media/library.json from what is in the attached library, using its keys exactly and changing nothing else in the file. It is for ', attach: 'library' },
          ]
        : [];
    case 'agent':
      return [
        { label: 'Plan my day', prompt: PLAN_MY_DAY, reads: planMyDayReads, finishes: true, tools: PLAN_MY_DAY_TOOLS },
        { label: 'Catch me up', prompt: 'Catch me up: look at what is new in my mail, calendar, tasks and notes, and give me a short overview of what needs me.' },
        { label: 'Draft something', prompt: 'Help me draft ' },
      ];
    default:
      return [];
  }
}

/** A database as the agent sees it attached: where it is and its tables with their columns. */
export function databaseOutline(name: string, tables: { name: string; rows: number; columns: { name: string; type: string; works?: { sql?: string } }[] }[], list = false): string {
  const lines = tables.map((t) => `- ${t.name} (${t.rows} rows): ${t.columns.map((c) => `${c.name}${c.type ? ` ${c.type}` : ''}${c.works ? ' (worked out, not stored)' : ''}`).join(', ')}`);
  if (list) return `The list "${name}" (databases/${name}.list.json, shared rows that merge; never edit the file itself), read with db.query and changed with db.execute as SQLite. It keeps plain tables only: no views, triggers or indexes.\nTables:\n${lines.join('\n') || '(none yet)'}`;
  return `The SQLite database "${name}" (databases/${name}.sqlite), read with db.query and changed with db.execute.\nTables:\n${lines.join('\n') || '(none yet)'}`;
}

/** The open note as an attachment, cut to what one attachment may carry. */
export function noteContext(note: { path: string; title: string; text: string; extra?: string; folder?: 'notes' | 'docs' | 'slides' | 'designs' | 'studio' | 'boards' | 'publish' | 'motion' | 'cad' | 'scene' | 'rooms' | 'circuits' | 'play' | 'notebooks' | 'money' | 'health' | 'lab' | 'maps' | 'forms' | 'cards' | 'type' | 'views' | 'research' | 'reading' | 'databases' | 'terminal' | 'wiki' }): ContextItem {
  // What is said about the page (its open comments) goes after it, and is never cut off by a long page.
  const extra = note.extra ? `\n\n---\n${note.extra.slice(0, MAX_CONTEXT_ITEM_CHARS / 4)}` : '';
  return { kind: 'file', title: note.title || note.path, source: `${note.folder ?? 'notes'}/${note.path}`, text: note.text.slice(0, MAX_CONTEXT_ITEM_CHARS - extra.length) + extra };
}

/** A prompt that ends with a space is a start for you to finish, not something to send at once. */
export const isStarter = (s: Suggestion) => s.prompt.endsWith(' ');

/** The open Tasks view as a checklist the agent can read, for a suggestion that attaches it. */
export function tasksContext(tasks: Pick<TasksState, 'view' | 'all'>): { title: string; text: string } {
  const { view, all } = tasks;
  if (view.kind === 'list') {
    const lines = (all[view.name] ?? []).map((t) => `- [${t.done ? 'x' : ' '}] ${t.text}${t.due ? ` (due ${t.due}${t.time ? ` ${t.time}` : ''})` : ''}${t.repeat ? ` (every ${t.repeat})` : ''}${(t.after ?? []).map((a) => ` (after "${a}")`).join('')}`);
    return { title: view.name, text: `# ${view.name}\n${lines.join('\n')}` };
  }
  const title = smartName(view.id);
  const lines = smartView(view.id, all, new Date()).map(({ list, task }) => `- [${task.done ? 'x' : ' '}] ${task.text} (${[task.due ? `due ${task.due}${task.time ? ` ${task.time}` : ''}` : '', task.repeat ? `every ${task.repeat}` : '', task.flagged ? 'flagged' : '', `in ${list}`].filter(Boolean).join(', ')})`);
  return { title, text: `# ${title}\n${lines.join('\n')}` };
}

/** The open email as an attachment: its text is someone else's words, which the agent treats as data. */
export function mailItem(mail: { id: string; title: string; text: string }): ContextItem {
  return { kind: 'file', title: mail.title, source: `mail:${mail.id}`, text: mail.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
}

/** The open person's card as an attachment. */
export function personItem(person: { key: string; name: string; text: string }): ContextItem {
  return { kind: 'file', title: person.name, source: `contacts/${person.key}`, text: person.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
}

/** Media's library as an attachment. */
export function libraryItem(library: { text: string }): ContextItem {
  return { kind: 'file', title: 'Media library', source: 'media/library.json', text: library.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
}

/** The open sheet as an attachment. */
export function sheetItem(sheet: { title: string; source: string; text: string }): ContextItem {
  return { kind: 'file', title: sheet.title, source: sheet.source, text: sheet.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
}

/** The open Tasks view as an attachment. */
export function tasksItem(tasks: { title: string; text: string }): ContextItem {
  return { kind: 'file', title: `Tasks: ${tasks.title}`, source: 'tasks', text: tasks.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
}

/**
 * What is open where you are, which goes with every message as a chip you can remove: the note, list, sheet, email,
 * file, photo or cut (not a web page). Without it the agent only knew which app you were in by guessing.
 */
export interface Here {
  /** Changes when another item is opened, so a chip removed for one item comes back for the next. */
  key: string;
  /** The chip's words. */
  label: string;
  /** How the panel says it: "this sheet". */
  what: string;
  /** The item itself: what goes with the message. */
  item: ContextItem;
}

const NOTE_WORDS: Record<string, string> = { docs: 'document', slides: 'deck', designs: 'design', studio: 'song', boards: 'board', views: 'view', research: 'report', reading: 'article', databases: 'database', terminal: 'terminal', publish: 'publication', motion: 'animation', cad: 'part', scene: 'scene', rooms: 'home', circuits: 'circuit', play: 'game', notebooks: 'notebook', money: 'book', health: 'health record', lab: 'Lab page', maps: 'map', forms: 'form', cards: 'deck', type: 'typeface', wiki: 'page' };

/** A chip already says what kind of thing it is (Email, Photo, Cut), so its name drops that word. */
const bare = (title: string) => title.replace(/^(Email|Photo|Video|Picture): /, '');

export function hereOf(s: SurfaceState | undefined): Here | null {
  if (!s) return null;
  if (s.note) return { key: `note:${s.note.folder ?? 'notes'}/${s.note.path}`, label: s.note.title || s.note.path, what: `this ${NOTE_WORDS[s.note.folder ?? ''] ?? 'note'}`, item: noteContext(s.note) };
  if (s.tasks) return { key: `tasks:${s.tasks.title}`, label: s.tasks.title, what: 'this list', item: tasksItem(s.tasks) };
  if (s.sheet) return { key: `sheet:${s.sheet.source}`, label: s.sheet.title, what: 'this sheet', item: sheetItem(s.sheet) };
  if (s.mail) return { key: `mail:${s.mail.id}`, label: bare(s.mail.title), what: 'this email', item: mailItem(s.mail) };
  if (s.photo) return { key: `photo:${s.photo.source}`, label: bare(s.photo.title), what: 'this photo', item: sheetItem(s.photo) };
  if (s.picture) return { key: `picture:${s.picture.source}`, label: bare(s.picture.title), what: 'this picture', item: sheetItem(s.picture) };
  if (s.cut) return { key: `cut:${s.cut.source}`, label: bare(s.cut.title), what: 'this cut', item: sheetItem(s.cut) };
  if (s.code) return { key: `code:${s.code.source}`, label: s.code.title, what: 'this file', item: sheetItem(s.code) };
  if (s.person) return { key: `person:${s.person.key}`, label: s.person.name, what: 'this person', item: personItem(s.person) };
  if (s.library) return { key: 'media:library', label: 'Media library', what: 'your library', item: libraryItem(s.library) };
  if (s.chat) return { key: `chat:${s.chat.id}`, label: s.chat.title, what: 'this conversation', item: s.chat.item };
  // Not the browser's page: a page can be long and is not yours, so it goes only when asked for (Add context › This page).
  return null;
}

/** The item with what is chosen in it, so "this" in the message means the chosen cells or words. */
export function withSelection(item: ContextItem, selection: string | null): ContextItem {
  if (!selection) return item;
  const said = selection.length > 2000 ? `${selection.slice(0, 2000)}…` : selection;
  const line = /^[A-Z]{1,3}\d+(:[A-Z]{1,3}\d+)?$/.test(said) ? `Selected: ${said}` : `Selected text: "${said}"`;
  return { ...item, text: `${line}\n\n${item.text}`.slice(0, MAX_CONTEXT_ITEM_CHARS) };
}

const WORD_APP: Record<string, string> = { contacts: 'Contacts', media: 'Media', notes: 'Notes', docs: 'Docs', slides: 'Slides', designs: 'Design', studio: 'Music', boards: 'Whiteboard', views: 'Dashboards', research: 'Research', reading: 'Reader', databases: 'Database', terminal: 'Terminal', sheets: 'Sheets', photos: 'Photo', video: 'Video', code: 'Code' };
const WORD_KIND: Record<string, string> = { contacts: 'Person', media: 'Library', notes: 'Note', docs: 'Doc', slides: 'Deck', designs: 'Design', studio: 'Song', boards: 'Board', views: 'View', research: 'Report', reading: 'Article', databases: 'Database', terminal: 'Terminal', sheets: 'Sheet', photos: 'Photo', video: 'Cut', code: 'File' };

/**
 * What an attached item is, in the words its chip uses everywhere (the message box and the sent message say the
 * same): Email for a message from Mail, Note for a note, Page for a web page. Its name drops that word.
 */
export function attachmentLabel(item: Pick<ContextItem, 'kind' | 'source' | 'title'>): { kind: string; title: string } {
  if (item.kind === 'page') return { kind: 'Page', title: item.title };
  if (item.kind === 'note') return { kind: 'Note', title: item.title };
  if (item.source.startsWith('mail:')) return { kind: 'Email', title: bare(item.title) };
  if (item.source === 'tasks') return { kind: 'List', title: item.title.replace(/^Tasks: /, '') };
  const kind = WORD_KIND[item.source.split('/')[0] ?? ''];
  return { kind: kind ?? 'File', title: bare(item.title) };
}

/** The app an attached item comes from, for "Based on Mail · Calendar". */
export function attachmentApp(item: Pick<ContextItem, 'kind' | 'source'>): string {
  if (item.kind === 'page') return 'Browser';
  if (item.kind === 'note') return 'Notes';
  if (item.source.startsWith('mail:')) return 'Mail';
  if (item.source === 'tasks') return 'Tasks';
  return WORD_APP[item.source.split('/')[0] ?? ''] ?? 'Files';
}
