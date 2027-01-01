"""Reads the CSV files in data/ as tables, the way this notebook's SQL cells did in Mobius.

Needs Python and nothing else. Each sheet a query names is a table: its first filled row names the columns.
"""
import csv
import html
import re
import sqlite3
from pathlib import Path


def _data():
    here = Path(__file__).resolve().parent
    for folder in (here, *here.parents):
        if (folder / "data").is_dir():
            return folder / "data"
    raise FileNotFoundError("the data folder isn't here: keep it beside this notebook")


class Table(list):
    """Rows as dictionaries, shown as a table in Jupyter."""

    def __init__(self, columns, rows):
        super().__init__(dict(zip(columns, r)) for r in rows)
        self.columns = list(columns)

    def _repr_html_(self):
        say = lambda v: "" if v is None else html.escape(str(v))
        head = "".join(f"<th>{say(c)}</th>" for c in self.columns)
        body = "".join("<tr>" + "".join(f"<td>{say(r[c])}</td>" for c in self.columns) + "</tr>" for r in self)
        return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


def _letters(n):
    out = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        out = chr(65 + r) + out
    return out


def _number(cell):
    m = re.fullmatch(r"\$?([A-Za-z]{1,3})\$?(\d+)", cell.strip())
    if not m:
        return None
    col = 0
    for c in m[1].upper():
        col = col * 26 + ord(c) - 64
    return int(m[2]) - 1, col - 1


def _typed(v):
    t = v.strip()
    if not t:
        return None
    if re.fullmatch(r"[+-]?[0-9]+", t) and -(2**63) <= int(t) < 2**63:
        return int(t)
    if re.fullmatch(r"[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?", t) and abs(float(t)) != float("inf"):
        return float(t)
    return v


def _table(rows, first_col=0):
    filled = [r for r in rows if any(v.strip() for v in r)]
    width = max((max(i + 1 for i, v in enumerate(r) if v.strip()) for r in filled), default=0)
    columns = []
    for c in range(width):
        base = (filled[0][c].strip() if c < len(filled[0]) else "") or _letters(first_col + c)
        name, n = base, 2
        while name.lower() in (k.lower() for k in columns):
            name, n = f"{base} {n}", n + 1
        columns.append(name)
    return columns or ["A"], [[_typed(r[c]) if c < len(r) else None for c in range(width)] for r in filled[1:]]


def _rows(file):
    with open(file, newline="", encoding="utf-8") as f:
        return list(csv.reader(f))


def sheet_sql(workbook, query):
    """The rows of a query on a workbook's sheets, each a CSV file in data/<workbook>/."""
    sheets = {f.stem: _rows(f) for f in sorted((_data() / workbook).glob("*.csv"))}
    tables = {name: _table(rows) for name, rows in sheets.items() if name.lower() in query.lower()}
    # A part of a sheet: "Sheet!A1:D40", [Sheet!A1:D40] or `Sheet!A1:D40`.
    for m in re.finditer(r"'[^']*'|\"([^\"]*)\"|\[([^\]]*)\]|`([^`]*)`", query):
        name = m[1] or m[2] or m[3] or ""
        sheet, _, cells = name.rpartition("!")
        a, _, b = cells.partition(":")
        a, b = _number(a), _number(b) if b else None
        found = next((s for s in sheets if s.lower() == sheet.strip().strip("'").lower()), None)
        if not a or not b or found is None:
            continue
        (r0, r1), (c0, c1) = sorted((a[0], b[0])), sorted((a[1], b[1]))
        tables[name] = _table([r[c0 : c1 + 1] for r in sheets[found][r0 : r1 + 1]], c0)
    quoted = lambda s: '"' + s.replace('"', '""') + '"'
    with sqlite3.connect(":memory:") as db:
        for name, (columns, rows) in tables.items():
            db.execute(f"CREATE TABLE {quoted(name)} ({', '.join(map(quoted, columns))})")
            db.executemany(f"INSERT INTO {quoted(name)} VALUES ({', '.join('?' * len(columns))})", [r or [None] for r in rows])
        got = db.execute(query)
        return Table([d[0] for d in got.description], got.fetchall())


def kept_rows(file):
    """Rows a query gave from a database that isn't in this folder, kept in data/."""
    rows = _rows(_data() / file)
    return Table(rows[0], [[_typed(v) for v in r] for r in rows[1:]])
