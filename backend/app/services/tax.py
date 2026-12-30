from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP


TWO_PLACES = Decimal("0.01")


def d2(val: Decimal | int | float | str | None) -> Decimal:
    if val is None:
        return Decimal("0.00")
    return Decimal(str(val)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


@dataclass
class LineTaxBreakdown:
    gross_amount: Decimal
    discount_amount: Decimal
    taxable_value: Decimal
    gst_rate: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    tax_total: Decimal
    line_total: Decimal


def compute_line_tax(
    *,
    quantity: int,
    unit_price: Decimal,
    discount_amount: Decimal = Decimal("0.00"),
    gst_rate: Decimal = Decimal("12.00"),
    supply_type: str = "INTRA_STATE",
) -> LineTaxBreakdown:
    """
    Calculate GST line totals using exact Decimal arithmetic.
    Unit prices are treated as exclusive of GST (taxable base before GST).
    """
    qty = Decimal(str(quantity))
    unit = d2(unit_price)
    disc = d2(discount_amount)
    rate = d2(gst_rate)

    gross = d2(qty * unit)
    if disc < Decimal("0.00"):
        disc = Decimal("0.00")
    if disc > gross:
        disc = gross

    taxable = d2(gross - disc)
    total_tax = d2(taxable * rate / Decimal("100.00"))

    if supply_type == "INTER_STATE":
        cgst = Decimal("0.00")
        sgst = Decimal("0.00")
        igst = total_tax
    else:
        cgst = d2(total_tax / Decimal("2.00"))
        sgst = d2(total_tax - cgst)
        igst = Decimal("0.00")

    line_total = d2(taxable + cgst + sgst + igst)
    return LineTaxBreakdown(
        gross_amount=gross,
        discount_amount=disc,
        taxable_value=taxable,
        gst_rate=rate,
        cgst_amount=cgst,
        sgst_amount=sgst,
        igst_amount=igst,
        tax_total=d2(cgst + sgst + igst),
        line_total=line_total,
    )
