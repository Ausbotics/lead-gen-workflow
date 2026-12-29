"""Google Sheets copy of the leads. SQLite stays the record; a failed sync never changes it.

Rows are matched by lead ID. Columns A to P belong to the worker. Reviewer notes in column Q,
and anything to its right, are never written after the header is created.
"""
import logging
from collections.abc import Callable

from .locks import sheet_lock
from .ports import SheetClient
from .store import Store

log = logging.getLogger("leadgen")
HEADER = ["Lead ID", "Company", "Domain", "Status", "Score", "Team size", "City", "Country", "Founder", "Title",
          "Work email", "Email status", "Signal", "Signal source", "Draft subject", "Draft body"]
LEAD_FIELDS = ["id", "name", "domain", "status", "score", "employees", "city", "country", "contact_name",
               "contact_title", "contact_email", "email_status"]
NOTES = "Reviewer notes"


class GoogleSheet:
    def __init__(self, sheet_id: str, credentials: str):
        import gspread
        self.tab = gspread.service_account(filename=credentials).open_by_key(sheet_id).sheet1

    def read(self):
        return self.tab.get_all_values()

    def update(self, row_number, values):
        # RAW, so text from a web page can never run as a formula
        self.tab.update(range_name=f"A{row_number}", values=[values], value_input_option="RAW")

    def append(self, values):
        self.tab.append_row(values, value_input_option="RAW", table_range="A1")


class SheetSync:
    def __init__(self, store: Store, connect: Callable[[], SheetClient]):
        self.store, self.connect = store, connect

    def sync(self) -> dict:
        """Update each lead's row, or add it once. Safe to run again after any failure."""
        leads, errors = self.store.leads.finished(), []
        with sheet_lock():
            try:
                client = self.connect()
                places = self._places(client)
            except Exception as exc:
                log.exception("Sheet sync failed")
                for lead in leads:
                    self.store.sync.mark(lead["id"], _text(exc))
                return {"synced": 0, "failed": len(leads), "error": _text(exc)}
            for lead in leads:
                error = self._write(client, places.get(lead["id"]), lead)
                self.store.sync.mark(lead["id"], error)
                errors += [error] if error else []
        return {"synced": len(leads) - len(errors), "failed": len(errors), "error": errors[-1] if errors else None}

    @staticmethod
    def _places(client: SheetClient) -> dict[str, int]:
        table = client.read()
        if not any(any(row) for row in table):
            client.update(1, HEADER + [NOTES])
            return {}
        if table[0][: len(HEADER)] != HEADER:
            raise ValueError("The Sheet's first row does not match the expected columns, so nothing was written.")
        return {row[0]: number for number, row in enumerate(table, 1) if row and row[0]}

    def _write(self, client: SheetClient, place: int | None, lead: dict) -> str | None:
        try:
            values = self._row(lead)
            client.update(place, values) if place else client.append(values)
        except Exception as exc:
            return _text(exc)
        return None

    def _row(self, lead: dict) -> list:
        draft = self.store.drafts.of(lead["id"])
        signal = self.store.evidence.get(draft["evidence_id"]) if draft else None
        values = [lead[field] for field in LEAD_FIELDS]
        values += [signal["claim"], signal["url"], draft["subject"], draft["body"]] if draft else [None] * 4
        return ["" if v is None else v for v in values]


def _text(exc) -> str:
    return (str(exc) or type(exc).__name__)[:300]
