/** The notebooks offered where there is none yet: each works out something of use, and needs nothing but Python itself. */
export interface NotebookStart { id: string; name: string; /** What its chart looks like, small. */ bars: readonly number[]; content: string }

type Cell = { text: string } | { code: string; chart?: { kind: 'column' | 'line' | 'area'; x: string; y: string[] } };
const lines = (s: string) => s.split('\n').map((l, i, all) => (i < all.length - 1 ? `${l}\n` : l));
const notebook = (cells: readonly Cell[]): string => `${JSON.stringify({
  cells: cells.map((c, i) => ('text' in c
    ? { id: `cell-${i + 1}`, cell_type: 'markdown', metadata: {}, source: lines(c.text) }
    : { id: `cell-${i + 1}`, cell_type: 'code', metadata: c.chart ? { mobius: { chart: c.chart } } : {}, execution_count: null, outputs: [], source: lines(c.code) })),
  metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python' } },
  nbformat: 4, nbformat_minor: 5,
}, null, 1)}\n`;

export const NOTEBOOK_STARTS: readonly NotebookStart[] = [
  { id: 'savings', name: 'How savings grow', bars: [20, 27, 35, 44, 54, 66, 80, 96], content: notebook([
    { text: '# How savings grow\n\nChoose **Run all**, then drag a number: the chart follows.' },
    { code: 'start = 1000      # what you have now, 0 to 20000\nmonthly = 200     # what you put by each month, 0 to 1000\ninterest = 4      # percent a year, 0 to 12\nyears = 15        # years, 1 to 40' },
    { text: 'Each year: what you paid in, and what it is worth with interest.' },
    { code: "rows, total, paid = [], start, start\nfor year in range(1, years + 1):\n    for month in range(12):\n        total = total * (1 + interest / 100 / 12) + monthly\n        paid += monthly\n    rows.append({'year': f'Year {year}', 'paid in': round(paid), 'worth': round(total)})\nrows", chart: { kind: 'line', x: 'year', y: ['paid in', 'worth'] } },
  ]) },
  { id: 'survey', name: 'Sum up a list', bars: [90, 55, 70, 30, 45], content: notebook([
    { text: '# Sum up a list\n\nPut your own words between the quotes, one to a line, then choose **Run all**.' },
    { code: "answers = '''\nVegetarian\nNo nuts\nVegetarian\nVegan\nGluten free\nVegetarian\nVegan\n'''.split('\\n')" },
    { text: 'How often each one comes up, most first.' },
    { code: "from collections import Counter\ncounts = Counter(a.strip() for a in answers if a.strip())\n[{'answer': a, 'times': n} for a, n in counts.most_common()]", chart: { kind: 'column', x: 'answer', y: ['times'] } },
  ]) },
  { id: 'loan', name: 'Pay off a loan', bars: [96, 86, 75, 63, 50, 36, 20, 6], content: notebook([
    { text: '# Pay off a loan\n\nWhat you owe, and what you pay each month. Choose **Run all**, then drag them.' },
    { code: 'owed = 12000      # what is left to pay, 0 to 50000\ninterest = 6      # percent a year, 0 to 25\npayment = 350     # paid each month, 50 to 2000' },
    { text: 'What is left after each three months.' },
    { code: "left, month, cost, rows = owed, 0, 0, []\nif payment <= owed * interest / 100 / 12:\n    print('That payment does not cover the interest: try a bigger one.')\nelse:\n    while left > 0:\n        month += 1\n        charge = left * interest / 100 / 12\n        cost += charge\n        left = max(0, left + charge - payment)\n        if month % 3 == 0 or left == 0:\n            rows.append({'month': str(month), 'left': round(left)})\n    print(f'Paid off in {month} months, with {cost:,.0f} of interest.')\nrows", chart: { kind: 'area', x: 'month', y: ['left'] } },
  ]) },
];
