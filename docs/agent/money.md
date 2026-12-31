# Finance files

The app is called Finance. It was called Money, and its folder still is.

A money book is `money/<folder>/<book>.json`: its accounts, its categories (each with a monthly budget) and the rules
that file a payee under a category. Its transactions sit beside it, one CSV a year, in `money/<folder>/<book> files/<year>.csv`,
so they open in Sheets or any spreadsheet as they are.

```json
{
  "version": 1,
  "currency": "USD",
  "accounts": [
    {"id":"a1","name":"Everyday account","kind":"checking","opening":125000}
  ],
  "categories": [
    {"id":"salary","name":"Salary","group":"Income","income":true},
    {"id":"groceries","name":"Groceries","group":"Food","budget":45000},
    {"id":"transfer","name":"Transfers","group":"Transfers","transfer":true}
  ],
  "rules": [
    {"match":"corner shop","category":"groceries","learned":true}
  ],
  "goals": [
    {"id":"g1","name":"Holiday","target":400000,"by":"2027-06","account":"a2"}
  ]
}
```

- Amounts in the book are whole **cents** (`45000` is 450.00). `opening` is the balance before the first transaction.
- `kind` is `checking`, `savings`, `credit`, `cash` or `other`. `currency` is a three-letter code.
- A category is spending unless it says `"income":true` (salary) or `"transfer":true` (money between the person's own
  accounts, counted as neither). `budget` is what may go out each month; leave it out for no budget.
- A rule's `match` is the payee's first words, lowercase, with card numbers and "POS"/"VISA" noise taken out
  (`"POS 1234 CORNER SHOP #3"` is `corner shop`). `learned` rules came from the person's own changes: keep them.
- A goal is something saved up for: `target` in cents, `by` a month (YYYY-MM, optional). With `account` it fills
  from that account's balance; without one, `saved` (cents) is what the person says they have put by. Leave `goals`
  out when there are none.
- `things` is what the person owns or owes that no account holds: `{"id":"w1","name":"House","worth":[{"on":"2026-03-15","amount":30000000}]}`,
  with `"owe":true` for a loan or a mortgage. `worth` lists what it was worth on a day, in cents above zero, oldest first; it
  counts towards net worth from its first day. Add a day for a new worth, never change an old one. Only the person knows
  these figures: never guess one. Leave `things` out when there are none.
- `trades` is shares and funds the person bought or sold, one a line:
  `{"id":"s1","on":"2026-03-02","symbol":"VTI","name":"Vanguard Total Stock Market ETF","shares":20,"amount":242000}`, with
  `"sold":true` for a sale. `shares` is how many on that day, before any later split (Finance works splits in). `amount` is the
  whole of what was paid, or received for a sale, with fees, in US cents. Only the person or their broker's file knows these: never
  guess one. `watching` is `[{"symbol":"VTI","name":"…"}]`. Leave either out when there are none.
- `plans` holds the buying rules of Finance, Investing, one a line (`rules` is something else: it files payees):
  `{"id":"p1","name":"Good company, bad week","of":{"kind":"traded","most":500},"when":[{"kind":"moved","by":-8,"days":5},{"kind":"sales","by":0}],"buy":20000,"limit":100000,"sell":{"days":30,"down":10}}`.
  `of` is the `most` traded US companies (1 to 500), or `{"kind":"these","companies":[{"symbol":"VTI","name":"…"}]}`. Every part of
  `when` must fit: `moved` (`by` percent, negative for a fall, over `days`), `edge` (`high` true or false: at its highest or lowest in `days`),
  `average` (`above` true or false: against its average of `days`), `sales` (grew more than `by` percent in a year), or `monthly` alone.
  `days` there are trading days, 1 to 260: 5 is a week, 21 a month, 252 a year. `buy` (each time) and `limit` (the most in shares at once) are US
  cents. `sell` has any of `days` (calendar days), `down` and `up` (percent); none means never. A rule with a part Finance can't read is left
  out, so keep to these. When asked to change one, change only its line. It starts nothing: the person tests and starts it.
- `"tax":true` on a category means it counts for taxes (gifts to charity, work costs, medical): a year's report
  lists its payments apart. `fine` (a list of transaction ids) holds the charges the person looked at and called fine;
  leave it as it is.
- Keep one account, category, rule or goal a line, as above. New ones get new ids (lowercase words with `-`).

## A year's transactions

```csv
id,date,account,payee,amount,category,memo,ref,splits,receipt
t1,2026-03-01,a1,ACME PAYROLL,3000.00,salary,,FIT0091,,
t2,2026-03-02,a1,Corner Shop #3,-12.40,groceries,milk and bread,,,
t3,2026-03-04,a1,COSTCO WHOLESALE,-120.00,groceries,,,eating-out:-30.00,Receipt 2026-03-04 COSTCO WHOLESALE.png
```

- One file a year, named by the year of `date` (YYYY-MM-DD). Rows in date order.
- `amount` is a decimal here: money out is negative. `account` is an account id; `category` a category id, or empty
  when it is not filed yet.
- `ref` is the bank's own id (OFX FITID); leave it as it is, so importing the same file again adds nothing.
- `splits` spreads one payment over categories: `category:amount` parts joined by `;`, signed like `amount`. The
  rest of the payment (here -90.00) stays under `category`. Parts never add up to more than the payment.
- `receipt` is the name of a file in `<book> files/` (a picture or PDF the person added); leave it as it is.
- Files written before splits and receipts had no last two columns; both read the same.
- To file transactions, change only their `category` (or `splits`); never change dates or amounts the bank gave.

## Helping with money

- To file what is not filed: set `category` on those rows, and add a rule to the book for payees that will come back.
- To set budgets from what was spent: average the last three months per category and round up to a whole 10.
- To explain investments: work from `trades`; what is held cost its average price. Prices and the practice account are not in the
  files, and you cannot place orders: the person does that in Finance, Investing.
- `following` holds questions on a prediction market the person follows (`slug`, `event`, `name`). Leave them as they are. A chance
  there is what people bet, not a fact; you cannot place bets, and do not say whether to. `bets` holds the person's practice bets, with pretend money: a record, so never change it.
- To explain spending: read the CSV rows of the months asked about and answer with totals by category; say which
  payees made the most of it. Do not move money, sign in to banks, or give investment advice.
