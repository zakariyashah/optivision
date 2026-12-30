from __future__ import annotations

import io
from datetime import datetime
from zoneinfo import ZoneInfo

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

from app.core.config import get_settings
from app.models.core import Store
from app.models.crm import Customer, Prescription, PrescriptionVersion
from app.models.sales import Invoice

IST = ZoneInfo(get_settings().APP_TIMEZONE)


def fmt_ist(dt: datetime | None) -> str:
    if dt is None:
        return "-"
    if dt.tzinfo is None:
        return dt.strftime("%d/%m/%Y %H:%M")
    return dt.astimezone(IST).strftime("%d/%m/%Y %H:%M")


def fmt_date_ddmmyyyy(d) -> str:
    if d is None:
        return "-"
    return d.strftime("%d/%m/%Y")


def build_invoice_pdf(invoice: Invoice, store: Store, customer: Customer, thermal: bool = False) -> bytes:
    buf = io.BytesIO()
    if thermal:
        width = 80 * mm
        height = max(170 * mm, (110 + len(invoice.items) * 14) * mm)
        c = canvas.Canvas(buf, pagesize=(width, height))
        y = height - 10 * mm
        c.setFont("Helvetica-Bold", 11)
        c.drawCentredString(width / 2, y, store.name[:34])
        y -= 4.5 * mm
        c.setFont("Helvetica", 7.5)
        if store.address:
            c.drawCentredString(width / 2, y, store.address[:45])
            y -= 4 * mm
        if store.gstin:
            c.drawCentredString(width / 2, y, f"GSTIN: {store.gstin}")
            y -= 4 * mm
        c.drawCentredString(width / 2, y, f"Tax Invoice: {invoice.invoice_number}")
        y -= 4 * mm
        c.drawCentredString(width / 2, y, f"Date: {fmt_ist(invoice.invoice_date)}")
        y -= 5 * mm
        c.line(4 * mm, y, width - 4 * mm, y)
        y -= 4.5 * mm
        c.setFont("Helvetica-Bold", 8)
        c.drawString(4 * mm, y, f"Customer: {customer.full_name[:28]}")
        y -= 3.8 * mm
        c.setFont("Helvetica", 7.5)
        c.drawString(4 * mm, y, f"Mobile: {customer.mobile}")
        y -= 4.5 * mm
        c.line(4 * mm, y, width - 4 * mm, y)
        y -= 4 * mm
        for item in invoice.items:
            c.setFont("Helvetica-Bold", 7.5)
            c.drawString(4 * mm, y, item.description[:34])
            y -= 3.6 * mm
            c.setFont("Helvetica", 7.2)
            c.drawString(4 * mm, y, f"{item.quantity} x INR {item.unit_price:.2f} (GST {item.gst_rate:.0f}%)")
            c.drawRightString(width - 4 * mm, y, f"INR {item.line_total:.2f}")
            y -= 4.5 * mm
        c.line(4 * mm, y, width - 4 * mm, y)
        y -= 4.5 * mm
        c.setFont("Helvetica", 7.8)
        c.drawString(4 * mm, y, "Taxable Value:")
        c.drawRightString(width - 4 * mm, y, f"INR {invoice.subtotal_taxable:.2f}")
        y -= 4 * mm
        c.drawString(4 * mm, y, "Total GST:")
        c.drawRightString(width - 4 * mm, y, f"INR {invoice.tax_total:.2f}")
        y -= 4.5 * mm
        c.setFont("Helvetica-Bold", 9)
        c.drawString(4 * mm, y, "Grand Total:")
        c.drawRightString(width - 4 * mm, y, f"INR {invoice.grand_total:.2f}")
        y -= 4.5 * mm
        c.setFont("Helvetica", 8)
        c.drawString(4 * mm, y, "Paid:")
        c.drawRightString(width - 4 * mm, y, f"INR {invoice.amount_paid:.2f}")
        y -= 4 * mm
        c.drawString(4 * mm, y, "Balance:")
        c.drawRightString(width - 4 * mm, y, f"INR {invoice.outstanding_amount:.2f}")
        y -= 7 * mm
        c.setFont("Helvetica-Oblique", 7.2)
        c.drawCentredString(width / 2, y, "Thank you for choosing OPTIVISION")
        c.save()
        return buf.getvalue()

    # Standard A4 Tax Invoice
    c = canvas.Canvas(buf, pagesize=A4)
    w, h = A4
    margin = 18 * mm
    y = h - margin

    c.setFillColor(colors.HexColor("#0f2744"))
    c.setFont("Helvetica-Bold", 18)
    c.drawString(margin, y, store.name)
    c.setFont("Helvetica-Bold", 14)
    c.drawRightString(w - margin, y, "TAX INVOICE")
    y -= 6 * mm
    c.setFillColor(colors.HexColor("#334155"))
    c.setFont("Helvetica", 9)
    c.drawString(margin, y, f"{store.address or ''} {store.city or ''} {store.state or ''}".strip() or "India")
    c.drawRightString(w - margin, y, f"Invoice No: {invoice.invoice_number}")
    y -= 4.5 * mm
    c.drawString(margin, y, f"Phone: {store.phone or '-'} | GSTIN: {store.gstin or 'Unregistered'}")
    c.drawRightString(w - margin, y, f"Date: {fmt_ist(invoice.invoice_date)} IST")
    y -= 7 * mm
    c.setStrokeColor(colors.HexColor("#cbd5e1"))
    c.line(margin, y, w - margin, y)
    y -= 7 * mm

    c.setFillColor(colors.HexColor("#0f172a"))
    c.setFont("Helvetica-Bold", 10)
    c.drawString(margin, y, "Bill To:")
    c.drawRightString(w - margin, y, f"Supply Type: {invoice.supply_type.replace('_', ' ')}")
    y -= 5 * mm
    c.setFont("Helvetica", 9.5)
    c.drawString(margin, y, f"{customer.full_name} ({customer.customer_code})")
    c.drawRightString(w - margin, y, f"Payment Status: {invoice.payment_status}")
    y -= 4.5 * mm
    c.drawString(margin, y, f"Mobile: {customer.mobile} | Email: {customer.email or '-'}")
    y -= 8 * mm

    # Table header
    c.setFillColor(colors.HexColor("#f1f5f9"))
    c.rect(margin, y - 2 * mm, w - 2 * margin, 7 * mm, fill=1, stroke=0)
    c.setFillColor(colors.HexColor("#0f2744"))
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(margin + 2 * mm, y, "Description")
    c.drawRightString(margin + 90 * mm, y, "Qty")
    c.drawRightString(margin + 114 * mm, y, "Rate (INR)")
    c.drawRightString(margin + 138 * mm, y, "Taxable")
    c.drawRightString(margin + 156 * mm, y, "GST %")
    c.drawRightString(w - margin - 2 * mm, y, "Total (INR)")
    y -= 7 * mm

    c.setFont("Helvetica", 8.5)
    c.setFillColor(colors.HexColor("#1e293b"))
    for item in invoice.items:
        c.drawString(margin + 2 * mm, y, item.description[:46])
        c.drawRightString(margin + 90 * mm, y, str(item.quantity))
        c.drawRightString(margin + 114 * mm, y, f"{item.unit_price:.2f}")
        c.drawRightString(margin + 138 * mm, y, f"{item.taxable_value:.2f}")
        c.drawRightString(margin + 156 * mm, y, f"{item.gst_rate:.1f}%")
        c.drawRightString(w - margin - 2 * mm, y, f"{item.line_total:.2f}")
        y -= 5.5 * mm

    y -= 3 * mm
    c.line(margin, y, w - margin, y)
    y -= 6 * mm

    totals_x_label = w - margin - 58 * mm
    totals_x_val = w - margin - 2 * mm
    rows = [
        ("Subtotal Taxable", f"INR {invoice.subtotal_taxable:.2f}"),
        ("Discount", f"INR {invoice.discount_total:.2f}"),
        ("CGST", f"INR {invoice.cgst_total:.2f}"),
        ("SGST", f"INR {invoice.sgst_total:.2f}"),
        ("IGST", f"INR {invoice.igst_total:.2f}"),
        ("Additional Charges", f"INR {invoice.additional_charges:.2f}"),
        ("Grand Total", f"INR {invoice.grand_total:.2f}"),
        ("Amount Paid", f"INR {invoice.amount_paid:.2f}"),
        ("Outstanding Balance", f"INR {invoice.outstanding_amount:.2f}"),
    ]
    for label, val in rows:
        bold = label in ("Grand Total", "Outstanding Balance")
        c.setFont("Helvetica-Bold" if bold else "Helvetica", 9.5 if bold else 8.8)
        c.drawString(totals_x_label, y, label)
        c.drawRightString(totals_x_val, y, val)
        y -= 5 * mm

    y -= 6 * mm
    c.setFont("Helvetica-Oblique", 8)
    c.setFillColor(colors.HexColor("#64748b"))
    c.drawString(margin, y, "Computer-generated GST Tax Invoice · Currency: INR (₹) · Timezone: Asia/Kolkata")
    c.save()
    return buf.getvalue()


def build_prescription_pdf(
    rx: Prescription,
    ver: PrescriptionVersion,
    store: Store,
    customer: Customer,
) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    w, h = A4
    margin = 18 * mm
    y = h - margin

    c.setFillColor(colors.HexColor("#0f2744"))
    c.setFont("Helvetica-Bold", 17)
    c.drawString(margin, y, store.name)
    c.setFont("Helvetica-Bold", 13)
    c.drawRightString(w - margin, y, "OPTICAL PRESCRIPTION")
    y -= 6 * mm
    c.setFillColor(colors.HexColor("#475569"))
    c.setFont("Helvetica", 9)
    c.drawString(margin, y, f"Rx Code: {rx.prescription_code} · Version {ver.version_number}")
    c.drawRightString(w - margin, y, f"Rx Date: {fmt_date_ddmmyyyy(ver.prescription_date)}")
    y -= 5 * mm
    c.drawString(margin, y, f"Patient: {customer.full_name} ({customer.customer_code}) · Mobile: {customer.mobile}")
    c.drawRightString(w - margin, y, f"Exam Date: {fmt_date_ddmmyyyy(ver.examination_date)}")
    y -= 7 * mm
    c.line(margin, y, w - margin, y)
    y -= 9 * mm

    # Clinical Grid
    headers = ["Eye", "SPH", "CYL", "AXIS", "ADD", "PRISM", "BASE", "Dist VA", "Near VA"]
    col_x = [margin + 2 * mm, margin + 24 * mm, margin + 44 * mm, margin + 64 * mm, margin + 82 * mm,
             margin + 100 * mm, margin + 120 * mm, margin + 140 * mm, margin + 162 * mm]
    c.setFillColor(colors.HexColor("#f1f5f9"))
    c.rect(margin, y - 2 * mm, w - 2 * margin, 7 * mm, fill=1, stroke=0)
    c.setFillColor(colors.HexColor("#0f2744"))
    c.setFont("Helvetica-Bold", 8.5)
    for x, label in zip(col_x, headers):
        c.drawString(x, y, label)
    y -= 8 * mm

    def fmt_num(v, signed=False):
        if v is None:
            return "-"
        s = f"{v:+.2f}" if signed else f"{v}"
        return s

    eyes = [
        ("OD (Right)", fmt_num(ver.od_sph, True), fmt_num(ver.od_cyl, True), str(ver.od_axis) if ver.od_axis is not None else "-",
         fmt_num(ver.od_add, True), fmt_num(ver.od_prism), ver.od_base or "-", ver.distance_vision_od or "-", ver.near_vision_od or "-"),
        ("OS (Left)", fmt_num(ver.os_sph, True), fmt_num(ver.os_cyl, True), str(ver.os_axis) if ver.os_axis is not None else "-",
         fmt_num(ver.os_add, True), fmt_num(ver.os_prism), ver.os_base or "-", ver.distance_vision_os or "-", ver.near_vision_os or "-"),
    ]
    c.setFont("Helvetica", 9)
    c.setFillColor(colors.HexColor("#0f172a"))
    for row in eyes:
        for x, val in zip(col_x, row):
            c.drawString(x, y, val)
        y -= 7 * mm

    y -= 4 * mm
    c.line(margin, y, w - margin, y)
    y -= 7 * mm
    c.setFont("Helvetica-Bold", 9.5)
    c.drawString(margin, y, "Pupillary Distance (PD) & Clinical Notes")
    y -= 5.5 * mm
    c.setFont("Helvetica", 9)
    c.drawString(
        margin,
        y,
        f"Binocular PD: {ver.binocular_pd or '-'} mm | Monocular OD/OS: {ver.monocular_pd_od or '-'} / {ver.monocular_pd_os or '-'} mm | Near PD: {ver.near_pd or '-'} mm",
    )
    y -= 5.5 * mm
    c.drawString(margin, y, f"Prescribing Professional: {ver.prescribing_professional}")
    y -= 5.5 * mm
    c.drawString(margin, y, f"Review Recommended Date: {fmt_date_ddmmyyyy(ver.review_recommended_date)}")
    y -= 6.5 * mm
    c.drawString(margin, y, f"Notes: {ver.notes or 'None'}")

    y -= 14 * mm
    c.setFont("Helvetica-Oblique", 8)
    c.setFillColor(colors.HexColor("#64748b"))
    c.drawString(margin, y, "CONFIDENTIAL HEALTH RECORD · Protected under applicable Indian data protection standards.")
    c.save()
    return buf.getvalue()
