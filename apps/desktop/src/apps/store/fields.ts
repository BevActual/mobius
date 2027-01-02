import type { AppId } from '../../apps';

/**
 * Fields of work: the apps that suit a line of work, from any of the groups in apps.ts, added together from Store. They
 * are named for the people who do it, so none is mistaken for a group. An app may be in several, and each says what the
 * app is for there.
 */
export interface Field {
  id: string;
  name: string;
  /** What the work comes to, in one line. */
  line: string;
  /** The apps made for this work, then the ones that go with them. */
  main: readonly (readonly [AppId, string])[];
  beside: readonly (readonly [AppId, string])[];
}

export const FIELDS: readonly Field[] = [
  {
    id: 'engineers', name: 'Engineers', line: 'Design a part, work out the numbers, and get it made.',
    main: [['cad', 'Parts and machines, a stress check and workshop drawings.'], ['circuits', 'Circuits drawn, checked and tried out.']],
    beside: [['sheets', 'Sizes, loads and costs worked out.'], ['database', 'Parts, suppliers and stock.'], ['docs', 'Specs and test reports, with equations.'], ['board', 'Sketches and how a system fits together.'], ['code', 'Scripts and notebooks.'], ['scene', 'Finished pictures of a product.']],
  },
  {
    id: 'architects', name: 'Architects', line: 'Plan a home or a room, and show how it will be.',
    main: [['rooms', 'Walls, doors and windows, a plan to print, and the home in 3D.'], ['cad', 'Furniture and fittings, to size.']],
    beside: [['scene', 'Pictures of a room, lit as it will be.'], ['sheets', 'Areas, quantities and costs.'], ['docs', 'Briefs and specifications.'], ['board', 'First sketches, and ideas side by side.'], ['photo', 'Pictures of the site.']],
  },
  {
    id: 'developers', name: 'Developers', line: 'Write software and look after its data.',
    main: [['code', 'An editor with git, a terminal and notebooks.'], ['database', 'SQL on your data, forms and dashboards.']],
    beside: [['browser', 'What you build, and the docs for it.'], ['docs', 'Specs and write-ups.'], ['board', 'How a system fits together.'], ['design', 'Screens before they are built.']],
  },
  {
    id: 'scientists', name: 'Scientists', line: 'Collect data, work out what it says, and write it up.',
    main: [['code', 'Notebooks in Python, JavaScript or SQL, with charts.'], ['database', 'Samples, measurements and forms to collect them.'], ['sheets', 'Tables, formulas and charts.']],
    beside: [['docs', 'Papers with sources and equations.'], ['notes', 'A lab book, linked by subject.'], ['slides', 'Talks and posters.'], ['board', 'An experiment drawn out.']],
  },
  {
    id: 'owners', name: 'Business owners', line: 'Win work, do it, and know where the money goes.',
    main: [['money', 'What comes in and goes out, by category and month.'], ['docs', 'Offers, contracts and letters, and PDFs to sign.'], ['sheets', 'Prices, plans and forecasts.']],
    beside: [['mail', 'Customers, sorted, with replies drafted.'], ['calendar', 'Meetings and deadlines.'], ['contacts', 'Customers and suppliers.'], ['slides', 'A pitch or a report.'], ['database', 'Orders and stock, and forms to fill in.']],
  },
  {
    id: 'designers', name: 'Designers', line: 'From a first idea to something ready to print or build.',
    main: [['design', 'Screens, logos and typefaces, in frames and layers.'], ['photo', 'Pictures corrected and cut out.'], ['canvas', 'Drawing, painting and retouching.']],
    beside: [['scene', 'Products and scenes in 3D.'], ['play', 'Small games, made and shared.'], ['video', 'Animations and short films.'], ['board', 'Ideas and references side by side.'], ['docs', 'Pages laid out for print.']],
  },
  {
    id: 'makers', name: 'Film makers and musicians', line: 'Cut a film, write a song, and finish both.',
    main: [['video', 'Cutting, titles and animation on a timeline.'], ['studio', 'Songs and scores: tracks, piano roll and mixer.'], ['recorder', 'Your screen, camera or voice, and screenshots you mark up.']],
    beside: [['photo', 'Stills and thumbnails.'], ['scene', '3D shots and titles.'], ['docs', 'Scripts and shot lists.'], ['media', 'Your films and music, played.']],
  },
  {
    id: 'learners', name: 'Teachers and students', line: 'Prepare it, teach it, and make it stick.',
    main: [['notes', 'Notes linked by subject, and flashcards made from them.'], ['slides', 'Lessons, with notes for the speaker.'], ['docs', 'Handouts and essays, with sources.']],
    beside: [['board', 'Explaining something by drawing it.'], ['sheets', 'Marks, and what they come to.'], ['calendar', 'The week, with what is due.'], ['tasks', 'Homework and what to prepare.']],
  },
];
export const appsOf = (f: Field): AppId[] => [...f.main, ...f.beside].map(([id]) => id);
