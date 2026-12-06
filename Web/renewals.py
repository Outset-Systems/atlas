import csv
import hashlib
import io
import json
import re
import secrets
from datetime import date, datetime, timedelta, timezone

import settings
from jsonio import iso_utc
from jsonstore import JsonStore

CATEGORIES = ("subscription", "saas", "licence", "domain", "certificate", "support",
              "insurance", "warranty", "hardware", "other")
CYCLES = ("monthly", "annual", "multi_year", "one_time")
STATUSES = ("active", "watch", "cancelled", "expired")
COSTING = ("active", "watch")

MAX_RECORDS = 2000
MAX_HISTORY = 24
MAX_IMPORT_BYTES = 512 * 1024
DEFAULT_NOTICE_DAYS = 30
HIKE_PCT = 5.0

_TEXT = {"name": 120, "vendor": 120, "notes": 1000, "url": 500, "external_id": 120}
_FIELDS = ("id", "name", "vendor", "category", "cost", "currency", "quantity", "cycle",
           "renews", "term_years", "auto_renews", "notice_days", "status", "url", "notes",
           "source", "external_id", "history", "created_at", "updated_at")
_PERSONS = ("status", "notes", "notice_days", "url")

_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
_CURRENCY = re.compile(r"^[A-Z]{3}$")
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class StaleError(Exception):
    pass


class Refused(Exception):

    def __init__(self, problems):
        super().__init__("; ".join(problems))
        self.problems = list(problems)


def _shape(raw):
    raw = raw if isinstance(raw, dict) else {}
    rows = raw.get("renewals")
    return {"renewals": [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []}


_STORE = JsonStore(lambda: settings.RENEWALS_PATH, _shape)


def _stamp_of(doc):
    return hashlib.sha256(json.dumps(doc, sort_keys=True).encode()).hexdigest()[:16]


def read():
    doc = _STORE.load()
    return doc["renewals"], _stamp_of(doc)


def _write(mutate, expect):
    with _STORE.locked():
        doc = _STORE.load()
        if expect is not None and expect != _stamp_of(doc):
            raise StaleError("the renewals changed since they were read")
        rows = mutate([dict(r) for r in doc["renewals"]])
        if len(rows) > MAX_RECORDS:
            raise Refused([f"at most {MAX_RECORDS} renewals"])
        _STORE.save({"renewals": rows})
        return _stamp_of(_STORE.load())


def parse_day(value):
    if not isinstance(value, str) or not _DAY.match(value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _whole(value, low, high):
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def clean(record):
    record = record if isinstance(record, dict) else {}
    out, problems = {}, []
    for field, limit in _TEXT.items():
        value = record.get(field)
        if value is None or value == "":
            continue
        if not isinstance(value, str):
            problems.append(f"{field}: must be text")
        elif len(value.strip()) > limit:
            problems.append(f"{field}: at most {limit} characters")
        elif value.strip():
            out[field] = value.strip()
    if "name" not in out and not any(p.startswith("name:") for p in problems):
        problems.append("name: it needs a name")
    url = out.get("url")
    if url and not re.match(r"^https?://[^\s]+$", url):
        problems.append("url: an address starts with http:// or https://")

    for field, options, default in (("category", CATEGORIES, "other"), ("cycle", CYCLES, "annual"),
                                    ("status", STATUSES, "active")):
        value = record.get(field)
        if value is None or value == "":
            out[field] = default
        elif value in options:
            out[field] = value
        else:
            problems.append(f"{field}: one of {', '.join(options)}")

    cost = record.get("cost", 0)
    cost = 0 if cost is None or cost == "" else cost
    if _number(cost) and 0 <= cost <= 1e9:
        out["cost"] = round(float(cost), 2)
    else:
        problems.append("cost: a number, zero or more")
    currency = record.get("currency") or "USD"
    if isinstance(currency, str) and _CURRENCY.match(currency.strip().upper()):
        out["currency"] = currency.strip().upper()
    else:
        problems.append("currency: three letters, as USD")
    quantity = record.get("quantity", 1)
    quantity = 1 if quantity is None or quantity == "" else quantity
    if _whole(quantity, 0, 1_000_000):
        out["quantity"] = quantity
    else:
        problems.append("quantity: a whole number, zero or more")
    notice = record.get("notice_days")
    notice = DEFAULT_NOTICE_DAYS if notice is None or notice == "" else notice
    if _whole(notice, 0, 730):
        out["notice_days"] = notice
    else:
        problems.append("notice_days: a whole number of days from 0 to 730")
    term = record.get("term_years")
    if term is not None and term != "":
        if _whole(term, 1, 50):
            out["term_years"] = term
        else:
            problems.append("term_years: a whole number of years from 1 to 50")
    renews = record.get("renews")
    if renews is not None and renews != "":
        if parse_day(renews):
            out["renews"] = renews
        else:
            problems.append("renews: a day, as 2027-01-31")
    auto = record.get("auto_renews", False)
    if isinstance(auto, bool):
        out["auto_renews"] = auto
    else:
        problems.append("auto_renews: true or false")
    return out, problems


def _new_id(taken):
    while True:
        rid = "r-" + secrets.token_hex(5)
        if rid not in taken:
            return rid


def _with_history(was, now_row, at):
    history = [h for h in was.get("history") or [] if isinstance(h, dict)]
    if _number(was.get("cost")) and was["cost"] != now_row.get("cost"):
        history.append({"cost": was["cost"], "renews": was.get("renews"), "at": at})
    if history:
        now_row["history"] = history[-MAX_HISTORY:]
    return now_row


def put(record, expect=None, now=None):
    fields, problems = clean(record)
    rid = record.get("id") if isinstance(record, dict) else None
    if rid is not None and not (isinstance(rid, str) and _ID.match(rid)):
        problems.append("id: not a renewal's id")
    if problems:
        raise Refused(problems)
    at = iso_utc(now)
    saved = {}

    def mutate(rows):
        if rid is None:
            row = {"id": _new_id({r.get("id") for r in rows}), **fields, "source": "manual",
                   "created_at": at, "updated_at": at}
            rows.append(row)
        else:
            i = next((n for n, r in enumerate(rows) if r.get("id") == rid), -1)
            if i < 0:
                raise Refused(["that renewal is no longer there"])
            was = rows[i]
            row = {"id": rid, **fields, "source": was.get("source") or "manual",
                   "created_at": was.get("created_at") or at, "updated_at": at}
            if was.get("external_id") and "external_id" not in row:
                row["external_id"] = was["external_id"]
            rows[i] = row = _with_history(was, row, at)
        saved.update(row)
        return rows

    stamp = _write(mutate, expect)
    return saved, stamp


def remove(rid, expect=None):
    def mutate(rows):
        kept = [r for r in rows if r.get("id") != rid]
        if len(kept) == len(rows):
            raise Refused(["that renewal is no longer there"])
        return kept
    return _write(mutate, expect)


def _today(now=None):
    return (datetime.fromtimestamp(now, timezone.utc) if now is not None
            else datetime.now(timezone.utc)).date()


def _prev_cost(row):
    history = [h for h in row.get("history") or [] if isinstance(h, dict) and _number(h.get("cost"))]
    return history[-1]["cost"] if history else None


def price_change_pct(row):
    prev = _prev_cost(row)
    if prev is None or not prev or not _number(row.get("cost")):
        return None
    return round((row["cost"] - prev) / prev * 100, 1)


def annotate(rows, now=None):
    today = _today(now)
    out = []
    for row in rows:
        day = parse_day(row.get("renews"))
        days = (day - today).days if day else None
        notice = row.get("notice_days") if _whole(row.get("notice_days"), 0, 730) else DEFAULT_NOTICE_DAYS
        out.append({**{k: row[k] for k in _FIELDS if k in row},
                    "days_left": days,
                    "attention": bool(day and row.get("status") in COSTING and days <= notice),
                    "price_change_pct": price_change_pct(row)})
    out.sort(key=lambda r: (r["days_left"] is None, r["days_left"] if r["days_left"] is not None else 0,
                            str(r.get("name") or "").lower()))
    return out


def _line(row):
    cost = row.get("cost") if _number(row.get("cost")) else 0
    quantity = row.get("quantity") if _whole(row.get("quantity"), 0, 1_000_000) else 1
    return cost * quantity


def summary(rows, now=None):
    today = _today(now)
    costing = [r for r in rows if r.get("status") in COSTING]
    by_currency = {}
    for row in costing:
        cur = row.get("currency") if isinstance(row.get("currency"), str) else "USD"
        box = by_currency.setdefault(cur, {
            "windows": {str(d): {"count": 0, "at_stake": 0.0} for d in (30, 60, 90)},
            "monthly": 0.0, "yearly": 0.0, "committed": 0.0})
        line = _line(row)
        day = parse_day(row.get("renews"))
        for days in (30, 60, 90):
            if day and today <= day <= today + timedelta(days=days):
                box["windows"][str(days)]["count"] += 1
                box["windows"][str(days)]["at_stake"] += line
        cycle = row.get("cycle")
        if cycle == "monthly":
            box["yearly"] += line * 12
        elif cycle == "annual":
            box["yearly"] += line
        elif cycle == "multi_year" and _whole(row.get("term_years"), 1, 50):
            box["yearly"] += line / row["term_years"]
        else:
            box["committed"] += line
    for box in by_currency.values():
        box["monthly"] = round(box["yearly"] / 12, 2)
        box["yearly"] = round(box["yearly"], 2)
        box["committed"] = round(box["committed"], 2)
        for w in box["windows"].values():
            w["at_stake"] = round(w["at_stake"], 2)
    noted = annotate(costing, now)
    hikes = sorted(({"id": r["id"], "name": r.get("name"), "pct": r["price_change_pct"]}
                    for r in noted if (r["price_change_pct"] or 0) >= HIKE_PCT),
                   key=lambda h: -h["pct"])
    horizon = today + timedelta(days=30)
    unreviewed = sum(1 for r in costing if r.get("auto_renews") is True and r.get("status") == "active"
                     and parse_day(r.get("renews")) and today <= parse_day(r["renews"]) <= horizon)
    return {"tracked": len(rows), "costing": len(costing),
            "attention": sum(1 for r in noted if r["attention"]),
            "lapsed": sum(1 for r in noted if r["days_left"] is not None and r["days_left"] < 0),
            "auto_renews_unreviewed": unreviewed, "price_hikes": hikes,
            "by_currency": dict(sorted(by_currency.items())), "as_of": today.isoformat()}


def due_keys(now=None):
    rows, _ = read()
    return [f"{r['id']}@{r.get('renews')}" for r in annotate(rows, now) if r["attention"]]


def attention_count(now=None):
    rows, _ = read()
    return sum(1 for r in annotate(rows, now) if r["attention"])


_HEADERS = {
    "name": {"name", "item", "service", "title", "subscription", "product"},
    "vendor": {"vendor", "provider", "company", "supplier", "publisher"},
    "category": {"category", "type", "kind"},
    "cost": {"cost", "price", "amount", "fee"},
    "currency": {"currency", "curr"},
    "quantity": {"quantity", "qty", "seats", "units", "count", "licenses", "licences"},
    "cycle": {"cycle", "billing_cycle", "billing", "frequency", "term", "billing_period", "period"},
    "renews": {"renews", "renewal_date", "renewal", "renews_on", "expires", "expiry", "expiration",
               "expiration_date", "due_date", "next_renewal", "end_date"},
    "term_years": {"term_years", "contract_years", "contract_term_years", "years"},
    "auto_renews": {"auto_renews", "auto_renew", "autorenew", "autorenews", "auto_renewal",
                    "renews_automatically"},
    "notice_days": {"notice_days", "notice_window_days", "notice_window", "reminder_days",
                    "lead_time_days"},
    "status": {"status", "state"},
    "url": {"url", "evidence_url", "link", "portal", "evidence"},
    "notes": {"notes", "note", "comment", "comments", "description"},
    "external_id": {"external_id", "id", "key", "sku", "license_key", "licence_key", "contract_id"},
}
_HEADER_OF = {alias: field for field, aliases in _HEADERS.items() for alias in aliases}
_CYCLE_OF = {"monthly": "monthly", "month": "monthly", "mo": "monthly",
             "annual": "annual", "annually": "annual", "yearly": "annual", "year": "annual",
             "multi_year": "multi_year", "multiyear": "multi_year", "multi": "multi_year",
             "one_time": "one_time", "onetime": "one_time", "once": "one_time",
             "one_off": "one_time", "perpetual": "one_time"}
_CATEGORY_OF = {"license": "licence", "licenses": "licence", "cert": "certificate",
                "consumer": "subscription", "contract": "support"}
_STATUS_OF = {"canceled": "cancelled"}
_TRUE = {"1", "true", "yes", "y", "x", "on"}
_DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%Y/%m/%d", "%d-%b-%Y", "%B %d, %Y")
_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def _slug(text):
    return re.sub(r"[^a-z0-9]+", "_", str(text or "").strip().lower()).strip("_")


def _amount(text):
    cleaned = re.sub(r"[^0-9.\-]", "", str(text or ""))
    try:
        return float(cleaned) if cleaned not in ("", "-", ".") else None
    except ValueError:
        return None


def _day_of(text):
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(text.strip(), fmt).date().isoformat()
        except ValueError:
            continue
    return None


def parse_csv(text):
    notes = []
    reader = csv.DictReader(io.StringIO(text or ""))
    if not reader.fieldnames:
        raise Refused(["the file has no header row"])
    columns = {raw: _HEADER_OF.get(_slug(raw), "") for raw in reader.fieldnames}
    if "name" not in columns.values():
        raise Refused(["the file has no name column (name, item, service, product…)"])
    records = []
    for number, raw in enumerate(reader, start=2):
        row = {}
        for column, field in columns.items():
            value = raw.get(column)
            if field and isinstance(value, str) and value.strip():
                row.setdefault(field, value.strip())
        if not row.get("name"):
            notes.append(f"line {number}: no name, skipped")
            continue
        if "cost" in row:
            amount = _amount(row["cost"])
            row["cost"] = amount if amount is not None and amount >= 0 else 0
        for field in ("quantity", "notice_days", "term_years"):
            if field in row:
                amount = _amount(row[field])
                if amount is None or amount < 0 or (field == "term_years" and amount < 1):
                    row.pop(field)
                else:
                    row[field] = int(amount)
        if "renews" in row:
            day = _day_of(row["renews"])
            if day:
                row["renews"] = day
            else:
                notes.append(f"line {number}: the date could not be read, left blank")
                row.pop("renews")
        if "auto_renews" in row:
            row["auto_renews"] = row["auto_renews"].lower() in _TRUE
        if "cycle" in row:
            row["cycle"] = _CYCLE_OF.get(_slug(row["cycle"]), "annual")
        if "category" in row:
            cat = _slug(row["category"])
            cat = _CATEGORY_OF.get(cat, cat)
            row["category"] = cat if cat in CATEGORIES else "other"
        if "status" in row:
            status = _STATUS_OF.get(row["status"].lower(), row["status"].lower())
            if status in STATUSES:
                row["status"] = status
            else:
                row.pop("status")
        if "currency" in row:
            row["currency"] = row["currency"].upper()
        if not row.get("external_id"):
            stable = f"{row['name'].lower()}|{(row.get('vendor') or '').lower()}"
            row["external_id"] = "csv-" + hashlib.sha1(stable.encode()).hexdigest()[:16]
        records.append(row)
    return records, notes


def import_csv(text, expect=None, now=None):
    if len((text or "").encode("utf-8", "replace")) > MAX_IMPORT_BYTES:
        raise Refused([f"the file is over {MAX_IMPORT_BYTES // 1024} KB"])
    parsed, notes = parse_csv(text)
    if not parsed:
        raise Refused(["the file has no rows to import"] + notes)
    at = iso_utc(now)
    counts = {"added": 0, "changed": 0, "unchanged": 0}

    def mutate(rows):
        by_ext = {r.get("external_id"): i for i, r in enumerate(rows)
                  if r.get("source") == "csv" and r.get("external_id")}
        taken = {r.get("id") for r in rows}
        problems = []
        for number, incoming in enumerate(parsed, start=1):
            i = by_ext.get(incoming["external_id"], -1)
            if i >= 0:
                was = rows[i]
                merged = {**was, **{k: v for k, v in incoming.items() if k not in _PERSONS}}
            else:
                was, merged = None, dict(incoming)
            fields, bad = clean(merged)
            if bad:
                problems += [f"row {number} ({str(incoming.get('name'))[:40]}): {p}" for p in bad]
                continue
            fields["external_id"] = incoming["external_id"][:_TEXT["external_id"]]
            if was is None:
                rid = _new_id(taken)
                taken.add(rid)
                rows.append({"id": rid, **fields, "source": "csv", "created_at": at, "updated_at": at})
                by_ext[fields["external_id"]] = len(rows) - 1
                counts["added"] += 1
            else:
                row = {"id": was["id"], **fields, "source": "csv",
                       "created_at": was.get("created_at") or at, "updated_at": was.get("updated_at") or at}
                row = _with_history(was, row, at)
                same = {k: v for k, v in row.items() if k != "updated_at"} == \
                    {k: v for k, v in was.items() if k != "updated_at"}
                if same:
                    counts["unchanged"] += 1
                else:
                    row["updated_at"] = at
                    rows[i] = row
                    counts["changed"] += 1
        if problems:
            raise Refused(problems[:20])
        return rows

    stamp = _write(mutate, expect)
    return {**counts, "notes": notes[:20], "stamp": stamp}


EXPORT_COLUMNS = ("name", "vendor", "category", "cost", "currency", "quantity", "cycle", "renews",
                  "term_years", "auto_renews", "notice_days", "status", "url", "notes", "external_id")


def _cell(value):
    if isinstance(value, bool):
        return "yes" if value else "no"
    text = "" if value is None else str(value)
    return "'" + text if text.startswith(_FORMULA) and not isinstance(value, (int, float)) else text


def export_csv():
    rows, _ = read()
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(EXPORT_COLUMNS)
    for row in annotate(rows):
        writer.writerow([_cell(row.get(c)) for c in EXPORT_COLUMNS])
    return out.getvalue()
