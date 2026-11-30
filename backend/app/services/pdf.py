"""PDF des devis, factures et avoirs (fpdf2 : Python pur, peu de mémoire, sans bibliothèque système).

Les mentions légales viennent des paramètres de l'entreprise (NIF, STAT, RCS) : elles doivent être
validées par le comptable avant usage réel."""

from pathlib import Path

from fpdf import FPDF

from app.models import Account, Contact, Invoice, Organization, Quote

FONT_DIRS = [Path("/usr/share/fonts/truetype/dejavu"), Path(__file__).resolve().parent.parent / "templates" / "fonts"]


def money(value: int) -> str:
    return f"{value:,.0f}".replace(",", " ") + " Ar"


def fmt_date(d) -> str:
    return d.strftime("%d/%m/%Y") if d else "—"


class _Doc(FPDF):
    def __init__(self, org: Organization, title: str):
        super().__init__(format="A4")
        self.org, self.doc_title = org, title
        self.unicode_font = False
        for d in FONT_DIRS:
            if (d / "DejaVuSans.ttf").exists():
                self.add_font("DejaVu", "", str(d / "DejaVuSans.ttf"))
                self.add_font("DejaVu", "B", str(d / "DejaVuSans-Bold.ttf"))
                self.unicode_font = True
                break
        self.set_auto_page_break(True, margin=22)
        self.alias_nb_pages()

    def font(self, style: str = "", size: int = 10):
        self.set_font("DejaVu" if self.unicode_font else "Helvetica", style, size)

    def txt(self, text: str) -> str:
        if self.unicode_font:
            return text
        return text.replace("—", "-").replace("’", "'").encode("latin-1", "replace").decode("latin-1")

    def header(self):
        self.font("B", 14)
        self.cell(0, 8, self.txt(self.org.name), new_x="LMARGIN", new_y="NEXT")
        self.font("", 8)
        ids = " · ".join(x for x in (f"NIF {self.org.nif}" if self.org.nif else "", f"STAT {self.org.stat}" if self.org.stat else "",
                                      f"RCS {self.org.rcs}" if self.org.rcs else "") if x)
        for line in filter(None, [self.org.address, ids, " · ".join(filter(None, [self.org.email, self.org.phone]))]):
            self.cell(0, 4, self.txt(line), new_x="LMARGIN", new_y="NEXT")
        self.ln(4)

    def footer(self):
        self.set_y(-16)
        self.font("", 7)
        if self.org.footer_note:
            self.multi_cell(0, 3.5, self.txt(self.org.footer_note), align="C")
        self.cell(0, 4, self.txt(f"{self.doc_title} — page {self.page_no()}/{{nb}}"), align="C")


def _render(org: Organization, account: Account, contact: Contact | None, title: str, number: str, meta: list[tuple[str, str]],
            doc, terms: str | None, notes: str | None, extra: list[str] | None = None) -> bytes:
    pdf = _Doc(org, f"{title} {number}")
    pdf.add_page()
    pdf.font("B", 16)
    pdf.cell(0, 10, pdf.txt(f"{title} {number}"), new_x="LMARGIN", new_y="NEXT")
    pdf.font("", 9)
    y = pdf.get_y()
    for label, value in meta:
        pdf.cell(35, 5, pdf.txt(label))
        pdf.cell(55, 5, pdf.txt(value), new_x="LMARGIN", new_y="NEXT")
    pdf.set_xy(115, y)
    pdf.font("B", 10)
    pdf.cell(0, 5, pdf.txt(account.name), new_x="LMARGIN", new_y="NEXT")
    pdf.font("", 9)
    for line in filter(None, [contact.full_name if contact else None, account.address, account.city]):
        pdf.set_x(115)
        pdf.cell(0, 5, pdf.txt(line), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(8)

    widths = [82, 16, 30, 16, 36]
    pdf.font("B", 9)
    for w, h in zip(widths, ["Désignation", "Qté", "Prix unitaire", "Remise", "Total HT"], strict=True):
        pdf.cell(w, 7, pdf.txt(h), border="B", align="L" if h == "Désignation" else "R")
    pdf.ln()
    pdf.font("", 9)
    for li in doc.lines:
        start_y = pdf.get_y()
        pdf.multi_cell(widths[0], 5, pdf.txt(li.description), new_x="RIGHT", new_y="TOP")
        end_y = pdf.get_y() if pdf.get_y() > start_y else start_y + 5
        pdf.set_xy(10 + widths[0], start_y)
        disc = float(li.discount_pct)
        for w, v in zip(widths[1:], [str(li.quantity), money(li.unit_price), f"{disc:g} %" if disc else "—", money(li.line_total)], strict=True):
            pdf.cell(w, 5, pdf.txt(v), align="R")
        pdf.set_y(max(end_y, start_y + 5) + 1)
    pdf.ln(2)
    pdf.set_x(115)
    rows = [("Total brut HT", money(doc.subtotal))]
    if doc.discount_total:
        rows.append(("Remises", "− " + money(doc.discount_total)))
    rows += [("Total HT", money(doc.subtotal - doc.discount_total)), (f"Taxe ({float(doc.tax_rate):g} %)", money(doc.tax_amount))]
    for label, value in rows:
        pdf.set_x(115)
        pdf.cell(45, 6, pdf.txt(label))
        pdf.cell(40, 6, pdf.txt(value), align="R", new_x="LMARGIN", new_y="NEXT")
    pdf.set_x(115)
    pdf.font("B", 11)
    pdf.cell(45, 8, pdf.txt("Total TTC"), border="T")
    pdf.cell(40, 8, pdf.txt(money(doc.total)), border="T", align="R", new_x="LMARGIN", new_y="NEXT")
    pdf.font("", 9)
    for line in extra or []:
        pdf.set_x(115)
        pdf.cell(0, 5, pdf.txt(line), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(6)
    for label, text in (("Conditions", terms), ("Notes", notes)):
        if text:
            pdf.font("B", 9)
            pdf.cell(0, 5, pdf.txt(label), new_x="LMARGIN", new_y="NEXT")
            pdf.font("", 9)
            pdf.multi_cell(0, 4.5, pdf.txt(text))
            pdf.ln(2)
    return bytes(pdf.output())


def quote_pdf(org: Organization, quote: Quote, account: Account, contact: Contact | None) -> bytes:
    meta = [("Date", fmt_date(quote.issued_at)), ("Valable jusqu'au", fmt_date(quote.valid_until)),
            ("Version", str(quote.revision)), ("Statut", quote.status)]
    return _render(org, account, contact, "Devis", quote.number or "", meta, quote, quote.terms, quote.notes)


def invoice_pdf(org: Organization, inv: Invoice, account: Account, contact: Contact | None) -> bytes:
    title = "Avoir" if inv.kind == "avoir" else "Facture"
    meta = [("Date d'émission", fmt_date(inv.issued_at)), ("Échéance", fmt_date(inv.due_at)), ("Statut", inv.status)]
    extra = []
    if inv.kind == "facture" and inv.paid_amount:
        extra = [f"Déjà réglé : {money(inv.paid_amount)}", f"Reste dû : {money(inv.balance)}"]
    return _render(org, account, contact, title, inv.number or "BROUILLON", meta, inv, inv.terms, None, extra)
