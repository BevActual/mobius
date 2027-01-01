import type { SidebarWords } from './apps/notes/NotesSidebar';

/** The words of the apps that live in another's list. Apart from the apps themselves, so the list does not load them. */
export const CARDS_WORDS: SidebarWords = {
  app: 'Cards', group: 'folder', groups: 'Folders', item: 'deck', items: 'decks', defaultGroup: 'Cards',
  about: 'A deck is its cards; each review is kept beside it, and each card comes back just before you would forget it.',
};
export const PDF_WORDS: SidebarWords = {
  app: 'PDF', group: 'folder', groups: 'Folders', item: 'PDF', items: 'PDFs', defaultGroup: 'PDFs',
  about: 'Each PDF is kept as it is, a file any reader opens, with your highlights, notes, filled-in fields and signatures in it.',
};
export const FORMS_WORDS: SidebarWords = {
  app: 'Forms', group: 'folder', groups: 'Folders', item: 'form', items: 'forms', defaultGroup: 'Forms',
  about: 'A form is its questions; the answers are kept beside it as a CSV, a row an answer, so they open in Sheets. A form can also send each answer to a sheet or a database table.',
};
export const PUBLISH_WORDS: SidebarWords = {
  app: 'Page layout', group: 'folder', groups: 'Folders', item: 'publication', items: 'publications', defaultGroup: 'Publications',
  about: 'Publications are kept as JSON files in your workspace: the pages, the frames on them and the words as Markdown, so Mobius can read and change them too.',
};
export const NOTEBOOK_WORDS: SidebarWords = {
  app: 'Notebook', group: 'folder', groups: 'Folders', item: 'notebook', items: 'notebooks', defaultGroup: 'Notebooks',
  about: 'Notebooks are Jupyter files (.ipynb) in your workspace, so they open in Jupyter or VS Code as they are. Code runs in your own Python or Node.js, in the notebook\'s folder.',
};
export const TYPE_WORDS: SidebarWords = {
  app: 'Type', group: 'folder', groups: 'Folders', item: 'typeface', items: 'typefaces', defaultGroup: 'Fonts',
  about: 'A typeface is its letters, drawn as outlines, with their spacing and kerning; export makes a font that installs.',
};
export const MOTION_WORDS: SidebarWords = {
  app: 'Motion', group: 'folder', groups: 'Folders', item: 'animation', items: 'animations', defaultGroup: 'Animations',
  about: 'Animations are kept as JSON files in your workspace: the layers, and the keyframes that move them, so Mobius can read and change them too.',
};
