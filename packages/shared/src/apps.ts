import board from '../apps/board.json' with { type: 'json' };
import browser from '../apps/browser.json' with { type: 'json' };
import cad from '../apps/cad.json' with { type: 'json' };
import calendar from '../apps/calendar.json' with { type: 'json' };
import canvas from '../apps/canvas.json' with { type: 'json' };
import cards from '../apps/cards.json' with { type: 'json' };
import circuits from '../apps/circuits.json' with { type: 'json' };
import code from '../apps/code.json' with { type: 'json' };
import contacts from '../apps/contacts.json' with { type: 'json' };
import database from '../apps/database.json' with { type: 'json' };
import design from '../apps/design.json' with { type: 'json' };
import docs from '../apps/docs.json' with { type: 'json' };
import forms from '../apps/forms.json' with { type: 'json' };
import health from '../apps/health.json' with { type: 'json' };
import lab from '../apps/lab.json' with { type: 'json' };
import maps from '../apps/maps.json' with { type: 'json' };
import mail from '../apps/mail.json' with { type: 'json' };
import media from '../apps/media.json' with { type: 'json' };
import messages from '../apps/messages.json' with { type: 'json' };
import money from '../apps/money.json' with { type: 'json' };
import motion from '../apps/motion.json' with { type: 'json' };
import notebook from '../apps/notebook.json' with { type: 'json' };
import notes from '../apps/notes.json' with { type: 'json' };
import pdf from '../apps/pdf.json' with { type: 'json' };
import photo from '../apps/photo.json' with { type: 'json' };
import play from '../apps/play.json' with { type: 'json' };
import publish from '../apps/publish.json' with { type: 'json' };
import reader from '../apps/reader.json' with { type: 'json' };
import recorder from '../apps/recorder.json' with { type: 'json' };
import research from '../apps/research.json' with { type: 'json' };
import rooms from '../apps/rooms.json' with { type: 'json' };
import scene from '../apps/scene.json' with { type: 'json' };
import sheets from '../apps/sheets.json' with { type: 'json' };
import skills from '../apps/skills.json' with { type: 'json' };
import slides from '../apps/slides.json' with { type: 'json' };
import studio from '../apps/studio.json' with { type: 'json' };
import tasks from '../apps/tasks.json' with { type: 'json' };
import typefaces from '../apps/type.json' with { type: 'json' };
import video from '../apps/video.json' with { type: 'json' };
import views from '../apps/views.json' with { type: 'json' };
import wiki from '../apps/wiki.json' with { type: 'json' };

/**
 * An app's card (docs/design/app-cards.md): what it is, what it keeps in the workspace, and what Mobius may read and
 * change in it. The engine reads the same files (crates/mobius-apps) and alone decides from them; the window shows it.
 */
export interface AppCard {
  id: string;
  name: string;
  group: string;
  /** The app it is a part of, when it opens inside another (Knowledge in Notes). */
  modeOf?: string;
  /** One of Mobius's own, opened from its switcher and not from the list of apps. */
  own?: boolean;
  /** Other words it is found by. */
  also?: string;
  /** What people call its things when they ask for one ("flashcard"), read by the engine: its guide then goes with their message. */
  asked?: string[];
  things: AppThing[];
  /** What it can keep current inside a card Mobius makes (docs/design/made-for-you.md): asked for as `<app>/<id>`. */
  shows?: { id: string; can: string; takes: string; /** Kept from inside the app by the person; Mobius is not told of it. */ by?: 'person' }[];
  /** What another app can be given of its things, best first (docs/design/handing-over.md): each a HandForm. */
  gives?: string[];
  /** What can be put in one of its things: how that is said, and what a new one for it is called. */
  takes?: { form: string; as: string; new: string }[];
  /** Its own ways to work with Mobius (Mail's Triage), read by the engine alone; what each says is in docs/agent/<app>-<id>.md. */
  modes?: { id: string; readOnly?: boolean; reads?: { tool: string; arguments: object }[]; finish?: boolean; tools?: string[]; effort?: string; caps?: Record<string, number> }[];
  mobius?: {
    read: { can: string; in?: string }[];
    change: { can: string; in?: string }[];
    /** What is never asked about, as it changes nothing, or nothing until the person takes it (a draft). Off blocks it. */
    free?: string[];
    guideNone?: string;
    tools: { own: string[]; with: string[] };
    checks?: { tool: string; after: string[]; in: string; runs: string }[];
    checksNone?: string;
  };
  mobiusNone?: string;
}

/** What work can be on its way from one app to another. */
export type HandForm = 'picture' | 'lines' | 'words' | 'table' | 'film' | 'sound' | 'shape';

/** Something an app keeps, in a workspace folder of its own. */
export interface AppThing {
  kind: string;
  /** What a changed one is called where changes are listed ("Circuit"). */
  label: string;
  one: string;
  many: string;
  folder: string;
  /** Each is a folder of such files there, as a workbook is of its sheets. */
  isFolder?: boolean;
  ends: string[];
  /** Files kept beside one, under its name with one of these endings: a change there is a change of it. */
  beside?: string[];
  /** Much of one is in the `<name> files` folder beside it (a game's kinds and rules): a change there is a change of it. */
  inFiles?: boolean;
  /** Kept as <folder>/<notebook>/<page>, and opened by that path. */
  page: boolean;
  calls: string;
  tells: string;
  /** The event names the folder one is in (`folder`), or none of them (`any`), and not the thing. */
  tellsOf?: string;
  sync: boolean;
}

/** Every card there is. The agent, Files, Passwords and the Terminal have none: they keep nothing that is Mobius's to work on. */
export const APP_CARDS: readonly AppCard[] = [
  board, browser, cad, calendar, canvas, cards, circuits, code, contacts, database, design, docs, forms, health, lab, maps, mail, media, messages, money, motion,
  notebook, notes, pdf, photo, play, publish, reader, recorder, research, rooms, scene, sheets, skills, slides, studio, tasks, typefaces, video, views, wiki,
];
