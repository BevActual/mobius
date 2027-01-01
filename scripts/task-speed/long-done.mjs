// The longer jobs (long-tasks.mjs) done right, as the tool calls that do them: what the stand-in model makes, and what
// the self-test applies by hand to see that each job's own check passes.
const call = (tool, args) => ({ tool, args });
const file = (path, content) => call('files.write', { path, content: typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n` });
const edit = (path, old, to) => call('files.edit', { path, old, new: to });
const tasks = (list, ...all) => call('tasks.add', { list, tasks: all.map(([text, due]) => ({ text, ...(due ? { due } : {}) })) });
const sheet = (workbook, table) => call('sheets.write', { workbook, cells: Object.fromEntries(table.flatMap((r, y) => r.map((v, x) => [`${'ABCDEF'[x]}${y + 1}`, String(v)]))) });
const read = (path) => call('files.read', { path });
const event = (title, start, end) => call('calendar.add', { calendar: 'Calendar', title, start, ...(end ? { end } : {}) });

/** A full bar of a part, over and over: [pitch, beat, length] for each bar. */
const clip = (id, bars) => ({ id, start: 0, length: 32, notes: bars.flatMap((bar, i) => bar.map(([pitch, beat, length]) => ({ pitch, start: i * 4 + beat, length, velocity: 0.8 }))) });
const CHORDS = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
const eight = (f) => Array.from({ length: 8 }, (_, i) => f(CHORDS[i % 4]));
const RETRO = [['Went well', ['Shipped on the day', 'Two new customers', 'Calm release week']], ['Went badly', ['Late test data', 'Too many meetings']], ['To try', ['Freeze the plan on Monday', 'Write the notes first', 'One meeting-free day']]];
const WORDS = [['la llave', 'key'], ['el puente', 'bridge'], ['la manzana', 'apple'], ['el sombrero', 'hat'], ['la lluvia', 'rain'], ['el cuchillo', 'knife'], ['la ventana', 'window'], ['el zapato', 'shoe'], ['la nieve', 'snow'], ['el pan', 'bread']];
const wall = (id, a, b, thickness = 0.25) => ({ id, level: 'l1', a, b, thickness });
const door = (id, on, at) => ({ id, wall: on, kind: 'door', at, width: 0.9, height: 2.1, sill: 0 });
const window = (id, on, at) => ({ id, wall: on, kind: 'window', at, width: 1.2, height: 1.2, sill: 0.9 });

/** Each job's rounds: a round is a list of tool calls made side by side; the last one is what is said. */
export const LONG_DONE = {
  'launch-moves': [
    [read('docs/Launch/Press release.md'), call('sheets.read', { workbook: 'Launch plan' }), call('tasks.list', { list: 'Kestrel' }), call('calendar.list', { from: '2027-03-03', to: '2027-03-10' })],
    [edit('docs/Launch/Press release.md', 'on 3 March', 'on 10 March'), edit('docs/Launch/Press release.md', 'From 3 March', 'From 10 March'), call('sheets.write', { workbook: 'Launch plan', cells: { B3: '2027-03-10' } }), call('tasks.update', { list: 'Kestrel', task: 'Open the launch stand', due: '2027-03-10' }), call('calendar.update', { calendar: 'Calendar', id: 'long-0@mobius', start: '2027-03-10T10:00', end: '2027-03-10T12:00' })],
    'Moved the launch to 10 March in the document, the sheet, the task and the calendar.',
  ],
  'owed-list': [
    [call('files.search', { query: 'Due', path: 'Invoices' }), call('files.search', { query: 'Amount', path: 'Invoices' })],
    [sheet('Owed', [['From', 'Amount', 'Due'], ['Birch and Co', 385.5, '2027-06-02'], ['City Power', 212.75, '2027-06-09'], ['Elm Studio', 1100, '2027-06-15'], ['Fern Cleaning', 148.25, '2027-06-20'], ['Total', '=SUM(B2:B5)']]), tasks('Inbox', ['Pay Birch and Co', '2027-06-02'], ['Pay City Power', '2027-06-09'], ['Pay Elm Studio', '2027-06-15'], ['Pay Fern Cleaning', '2027-06-20'])],
    'You owe 1,846.50 on four invoices. They are in Owed, with a task for each.',
  ],
  'review-deck': [
    [read('Reports/Q3 review.txt')],
    [file('slides/Work/Q3 review.md', '## Q3 review\n\n---\n\n## Revenue grew 18%\n- 2.4 million, mostly from Porto\n\n---\n\n## Margins held at 31%\n- Costs rose 6%\n\n---\n\n## The app slipped to November\n- The payment provider changed its rules\n- Support answered 92% within a day\n\n---\n\n## Next quarter\n- Open the Lyon office\n- Ship the app\n- Hire four engineers\n'), file('notes/Work/Q3 talking points.md', '# Q3 talking points\n\n- Why this quarter mattered\n- Porto brought the growth\n- Margins held\n- Why the app is late\n- Lyon is next\n'), tasks('Inbox', ['Rehearse the Q3 review', '2027-06-08'])],
    'Made the presentation, the note and the task.',
  ],
  'club-form': [
    [read('notes/Club/Club evening.md')],
    [file('forms/Club/Club evening.json', { version: 1, description: '18 June 2027, 19:00 to 22:00, at the boat house.', questions: [{ id: 'q1', kind: 'text', title: 'Your name', required: true }, { id: 'q2', kind: 'text', title: 'Your email', required: true, check: { kind: 'email' } }, { id: 'q3', kind: 'one', title: 'Which starter would you like?', choices: ['Soup', 'Salad', 'Smoked trout'] }, { id: 'q4', kind: 'yesno', title: 'Do you bring a guest?' }, { id: 'q5', kind: 'long', title: 'Any allergies?' }] }), event('Club evening', '2027-06-18T19:00', '2027-06-18T22:00'), tasks('Inbox', ['Send the Club evening form out', '2027-06-04'])],
    'Made the form, the event and the task.',
  ],
  'word-cards': [
    [read('docs/Spanish/Lesson 4.md')],
    [file('cards/Spanish/Lesson 4.json', { version: 1, cards: WORDS.map(([front, back], i) => ({ id: `c${i + 1}`, front, back })) }), tasks('Inbox', ['Practise the Lesson 4 words', '2027-06-07'])],
    'Made 10 cards and the task.',
  ],
  'retro-board': [
    [read('notes/Work/Retro.md')],
    [file('boards/Work/Retro.json', { version: 1, items: RETRO.flatMap(([head, points], x) => [{ id: `h${x}`, type: 'text', x: x * 220, y: 0, w: 180, h: 40, text: head, size: 24 }, ...points.map((text, y) => ({ id: `s${x}${y}`, type: 'sticky', x: x * 220, y: 60 + y * 180, w: 160, h: 160, color: 'yellow', text }))]) }), tasks('Retro', ...RETRO[2][1].map((t) => [t]))],
    'Made the whiteboard and the list.',
  ],
  'flat-plan': [
    [read('notes/Home/Flat.md')],
    [file('rooms/Home/Flat.json', {
      version: 1, levels: [{ id: 'l1', name: 'Ground floor', z: 0, height: 2.7 }],
      walls: [wall('w1', [0, 0], [8, 0]), wall('w2', [8, 0], [8, 6]), wall('w3', [8, 6], [0, 6]), wall('w4', [0, 6], [0, 0]), wall('w5', [5, 0], [5, 6], 0.1), wall('w6', [5, 3.5], [8, 3.5], 0.1)],
      openings: [door('o1', 'w1', 2), door('o2', 'w5', 1.5), door('o3', 'w5', 4.5), window('o4', 'w4', 3), window('o5', 'w2', 1.75)],
      rooms: [{ id: 'r1', level: 'l1', name: 'Living room', at: [2.5, 3] }, { id: 'r2', level: 'l1', name: 'Bedroom', at: [6.5, 1.75] }, { id: 'r3', level: 'l1', name: 'Bathroom', at: [6.5, 4.75] }],
    }), tasks('Flat', ['Measure the windows for blinds'], ['Ask for a quote for the floor'], ['Order the bath'])],
    'Drew the flat and made the list.',
  ],
  'porch-light': [
    [read('notes/Home/Porch light.md')],
    [file('circuits/Home/Porch light.json', {
      version: 1, parts: [{ id: 'J1', kind: 'supply', at: [0, 6], value: 9, name: 'Battery' }, { id: 'S1', kind: 'switch', at: [4, 2], on: true }, { id: 'R1', kind: 'resistor', at: [10, 2], value: 470 }, { id: 'D1', kind: 'led', at: [14, 6], turn: 90, color: 'red' }, { id: 'GND1', kind: 'ground', at: [0, 10] }],
      wires: [{ id: 'w1', from: 'J1.+', to: 'S1.1' }, { id: 'w2', from: 'S1.2', to: 'R1.1' }, { id: 'w3', from: 'R1.2', to: 'D1.A' }, { id: 'w4', from: 'D1.K', to: 'GND1.1' }, { id: 'w5', from: 'J1.-', to: 'GND1.1' }],
    }), tasks('Shopping', ['Red LED'], ['Switch'], ['Resistor, 470 ohm'])],
    'Drew it with a 470 ohm resistor and put three parts on your Shopping list.',
  ],
  'sales-notebook': [
    [read('notebooks/Work/sales.csv')],
    [file('notebooks/Work/Sales.ipynb', {
      cells: [{ id: 'intro', cell_type: 'markdown', metadata: {}, source: ['# Sales by month'] }, { id: 'load', cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: ['import pandas as pd\n', "df = pd.read_csv('sales.csv')\n", "df['month'] = df['sold'].str[:7]"] }, { id: 'sum', cell_type: 'code', metadata: { mobius: { chart: { kind: 'column', x: 'month', y: ['amount'] } } }, execution_count: null, outputs: [], source: ["df.groupby('month', as_index=False)['amount'].sum()"] }],
      metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5,
    }), file('notes/Work/Best month.md', '# Best month\n\nApril 2027 sold the most: 445.\n')],
    'Made the notebook and the note: April sold the most, 445.',
  ],
  'porch-song': [
    [file('studio/Songs/Porch.json', {
      version: 2, tempo: 96, key: 'A minor', bars: 8, tracks: [
        { id: 't1', name: 'Drums', instrument: 'drums', color: 'blue', volume: 0.8, pan: 0, clips: [clip('c1', eight(() => [[36, 0, 0.5], [42, 1, 0.5], [38, 2, 0.5], [42, 3, 0.5]]))] },
        { id: 't2', name: 'Bass', instrument: 'bass', color: 'green', volume: 0.8, pan: 0, clips: [clip('c2', eight((c) => [[c[0] - 12, 0, 2], [c[0] - 12, 2, 2]]))] },
        { id: 't3', name: 'Piano', instrument: 'piano', color: 'amber', volume: 0.7, pan: 0, clips: [clip('c3', eight((c) => c.map((p) => [p, 0, 3.5])))] },
      ],
    }), file('notes/Music/Porch chords.md', '# Porch chords\n\n1. Am\n2. F\n3. C\n4. G\n5. Am\n6. F\n7. C\n8. G\n')],
    'Made the song, and its chords are in a note.',
  ],
  'supplier-spend': [
    [call('sheets.read', { workbook: 'Payments' })],
    [sheet('Suppliers', [['Supplier', 'Paid'], ['Northwind', 1920], ['Contoso', 1585], ['Fabrikam', 238], ['Tailspin', 152]]), tasks('Inbox', ['Ask Northwind for a discount'])],
    'Northwind comes first, at 1,920.',
  ],
  'trip-ready': [
    [read('notes/Travel/Porto trip.md')],
    [event('Porto trip', '2027-06-11', '2027-06-14'), sheet('Porto budget', [['What', 'Cost'], ['Casa do Rio, 3 nights', 285], ['Flights', 168], ['Day on the river, for two', 84], ['Food, 4 days', 240], ['Total', '=SUM(B2:B5)']]), tasks('Porto packing', ['Passports'], ['Sun cream'], ['Walking shoes'], ['The small camera'], ['A charger'])],
    'The trip is in your calendar, it comes to 777, and the packing list is made.',
  ],
};
