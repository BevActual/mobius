# Money files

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
  ]
}
```

- Amounts in the book are whole **cents** (`45000` is 450.00). `opening` is the balance before the first transaction.
- `kind` is `checking`, `savings`, `credit`, `cash` or `other`. `currency` is a three-letter code.
- A category is spending unless it says `"income":true` (salary) or `"transfer":true` (money between the person's own
  accounts, counted as neither). `budget` is what may go out each month; leave it out for no budget.
- A rule's `match` is the payee's first words, lowercase, with card numbers and "POS"/"VISA" noise taken out
  (`"POS 1234 CORNER SHOP #3"` is `corner shop`). `learned` rules came from the person's own changes: keep them.
- Keep one account, category or rule a line, as above. New ones get new ids (lowercase words with `-`).

## A year's transactions

```csv
id,date,account,payee,amount,category,memo,ref
t1,2026-03-01,a1,ACME PAYROLL,3000.00,salary,,FIT0091
t2,2026-03-02,a1,Corner Shop #3,-12.40,groceries,milk and bread,
```

- One file a year, named by the year of `date` (YYYY-MM-DD). Rows in date order.
- `amount` is a decimal here: money out is negative. `account` is an account id; `category` a category id, or empty
  when it is not filed yet.
- `ref` is the bank's own id (OFX FITID); leave it as it is, so importing the same file again adds nothing.
- To file transactions, change only their `category`; never change dates or amounts the bank gave.

## Helping with money

- To file what is not filed: set `category` on those rows, and add a rule to the book for payees that will come back.
- To set budgets from what was spent: average the last three months per category and round up to a whole 10.
- To explain spending: read the CSV rows of the months asked about and answer with totals by category; say which
  payees made the most of it. Do not move money, sign in to banks, or give investment advice.
