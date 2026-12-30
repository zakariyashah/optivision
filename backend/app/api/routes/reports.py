from __future__ import annotations

import csv
import io
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.database import get_db
from app.models.core import User
from app.models.crm import Customer
from app.models.inventory import Brand, Inventory, Product, PurchaseOrder, Supplier
from app.models.sales import Expense, ExpenseCategory, Invoice, InvoiceItem, Order, Payment

router = APIRouter(prefix="/reports", tags=["Reports & Analytics"])
IST = ZoneInfo("Asia/Kolkata")


def _to_csv_response(filename: str, rows: list[dict]) -> Response:
    buf = io.StringIO()
    if rows:
        writer = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{report_type}")
def generate_report(
    report_type: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    export: Optional[str] = None,
    cu: CurrentUser = Depends(require_permission("reports:view")),
    db: Session = Depends(get_db),
):
    s_utc = datetime(start_date.year, start_date.month, start_date.day, tzinfo=IST).astimezone(timezone.utc) if start_date else None
    e_utc = datetime(end_date.year, end_date.month, end_date.day, 23, 59, 59, tzinfo=IST).astimezone(timezone.utc) if end_date else None

    rows: list[dict] = []

    if report_type in ("sales", "invoices"):
        stmt = select(Invoice, Customer.full_name).join(Customer, Customer.id == Invoice.customer_id).where(Invoice.store_id == cu.store_id)
        if report_type == "sales":
            stmt = stmt.where(Invoice.status == "ISSUED")
        if s_utc:
            stmt = stmt.where(Invoice.invoice_date >= s_utc)
        if e_utc:
            stmt = stmt.where(Invoice.invoice_date <= e_utc)
        for inv, cname in db.execute(stmt.order_by(Invoice.invoice_date.desc())).all():
            rows.append({
                "invoice_number": inv.invoice_number,
                "date": inv.invoice_date.astimezone(IST).strftime("%d/%m/%Y") if inv.invoice_date.tzinfo else inv.invoice_date.strftime("%d/%m/%Y"),
                "customer": cname,
                "status": inv.status,
                "payment_status": inv.payment_status,
                "taxable_value": str(inv.subtotal_taxable),
                "tax_total": str(inv.tax_total),
                "grand_total": str(inv.grand_total),
                "paid": str(inv.amount_paid),
                "outstanding": str(inv.outstanding_amount),
            })

    elif report_type == "orders":
        stmt = select(Order, Customer.full_name).join(Customer, Customer.id == Order.customer_id).where(Order.store_id == cu.store_id)
        if s_utc:
            stmt = stmt.where(Order.order_date >= s_utc)
        if e_utc:
            stmt = stmt.where(Order.order_date <= e_utc)
        for o, cname in db.execute(stmt.order_by(Order.order_date.desc())).all():
            rows.append({
                "order_number": o.order_number,
                "customer": cname,
                "order_type": o.order_type,
                "status": o.status,
                "total_amount": str(o.total_amount),
                "advance_paid": str(o.advance_paid),
                "balance_due": str(o.balance_due),
                "qc_passed": o.qc_passed,
                "is_overdue": o.is_overdue,
            })

    elif report_type in ("products", "brands"):
        stmt = (
            select(InvoiceItem, Product, Brand)
            .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
            .outerjoin(Product, Product.id == InvoiceItem.product_id)
            .outerjoin(Brand, Brand.id == Product.brand_id)
            .where(Invoice.store_id == cu.store_id, Invoice.status == "ISSUED")
        )
        if s_utc:
            stmt = stmt.where(Invoice.invoice_date >= s_utc)
        if e_utc:
            stmt = stmt.where(Invoice.invoice_date <= e_utc)
        agg: dict[str, dict] = {}
        for it, p, b in db.execute(stmt).all():
            key = (b.name if b else "Unbranded") if report_type == "brands" else (p.sku if p else it.description)
            if key not in agg:
                agg[key] = {"name": key if report_type == "brands" else (p.name if p else it.description), "units_sold": 0, "taxable_sales": Decimal("0.00"), "total_sales": Decimal("0.00")}
            agg[key]["units_sold"] += it.quantity
            agg[key]["taxable_sales"] += it.taxable_value
            agg[key]["total_sales"] += it.line_total
        rows = [{"key": k, "name": v["name"], "units_sold": v["units_sold"], "taxable_sales": str(v["taxable_sales"]), "total_sales": str(v["total_sales"])} for k, v in agg.items()]

    elif report_type in ("inventory", "valuation"):
        for p, inv in db.execute(select(Product, Inventory).join(Inventory, Inventory.product_id == Product.id).where(Product.store_id == cu.store_id)).all():
            rows.append({
                "sku": p.sku,
                "name": p.name,
                "on_hand": inv.quantity_on_hand,
                "reserved": inv.quantity_reserved,
                "available": inv.quantity_available,
                "min_stock": p.min_stock,
                "cost_price": str(p.purchase_price),
                "selling_price": str(p.selling_price),
                "cost_valuation": str(p.purchase_price * max(inv.quantity_on_hand, 0)),
                "retail_valuation": str(p.selling_price * max(inv.quantity_on_hand, 0)),
            })

    elif report_type == "purchases":
        sups = {s.id: s.company_name for s in db.execute(select(Supplier).where(Supplier.store_id == cu.store_id)).scalars().all()}
        for po in db.execute(select(PurchaseOrder).where(PurchaseOrder.store_id == cu.store_id).order_by(PurchaseOrder.order_date.desc())).scalars().all():
            rows.append({
                "po_number": po.po_number,
                "supplier": sups.get(po.supplier_id, "-"),
                "order_date": po.order_date.strftime("%d/%m/%Y"),
                "status": po.status,
                "total_amount": str(po.total_amount),
            })

    elif report_type == "suppliers":
        for s in db.execute(select(Supplier).where(Supplier.store_id == cu.store_id)).scalars().all():
            rows.append({
                "supplier_code": s.supplier_code,
                "company_name": s.company_name,
                "phone": s.phone,
                "gstin": s.gstin or "-",
                "is_laboratory": s.is_laboratory,
                "outstanding_balance": str(s.outstanding_balance),
            })

    elif report_type == "customers":
        for c in db.execute(select(Customer).where(Customer.store_id == cu.store_id, Customer.deleted_at.is_(None))).scalars().all():
            rows.append({
                "customer_code": c.customer_code,
                "full_name": c.full_name,
                "mobile": c.mobile,
                "category": c.category,
                "city": c.city or "-",
                "whatsapp_opt_in": c.whatsapp_opt_in,
                "loyalty_points": str(c.loyalty_account.points_balance) if c.loyalty_account else "0.00",
            })

    elif report_type == "payments":
        stmt = select(Payment, Customer.full_name).join(Customer, Customer.id == Payment.customer_id).where(Payment.store_id == cu.store_id)
        if s_utc:
            stmt = stmt.where(Payment.paid_at >= s_utc)
        if e_utc:
            stmt = stmt.where(Payment.paid_at <= e_utc)
        for p, cname in db.execute(stmt.order_by(Payment.paid_at.desc())).all():
            rows.append({
                "receipt_number": p.receipt_number,
                "customer": cname,
                "method": p.payment_method,
                "kind": p.payment_kind,
                "amount": str(p.amount),
                "date": p.paid_at.strftime("%d/%m/%Y"),
            })

    elif report_type == "outstanding":
        for inv, cname in db.execute(
            select(Invoice, Customer.full_name)
            .join(Customer, Customer.id == Invoice.customer_id)
            .where(Invoice.store_id == cu.store_id, Invoice.status == "ISSUED", Invoice.outstanding_amount > Decimal("0.00"))
        ).all():
            rows.append({"invoice_number": inv.invoice_number, "customer": cname, "grand_total": str(inv.grand_total), "paid": str(inv.amount_paid), "outstanding": str(inv.outstanding_amount)})

    elif report_type == "expenses":
        stmt = select(Expense, ExpenseCategory.name).outerjoin(ExpenseCategory, ExpenseCategory.id == Expense.category_id).where(Expense.store_id == cu.store_id)
        if start_date:
            stmt = stmt.where(Expense.expense_date >= start_date)
        if end_date:
            stmt = stmt.where(Expense.expense_date <= end_date)
        for ex, cname in db.execute(stmt.order_by(Expense.expense_date.desc())).all():
            rows.append({"date": ex.expense_date.strftime("%d/%m/%Y"), "type": ex.entry_type, "category": cname or "Misc", "title": ex.title, "method": ex.payment_method, "amount": str(ex.amount)})

    elif report_type == "profitability":
        invs = db.execute(select(Invoice).where(Invoice.store_id == cu.store_id, Invoice.status == "ISSUED")).scalars().all()
        exps = db.execute(select(Expense).where(Expense.store_id == cu.store_id, Expense.entry_type == "EXPENSE")).scalars().all()
        taxable = sum((i.subtotal_taxable for i in invs), Decimal("0.00"))
        cogs = sum((i.estimated_cost_total for i in invs), Decimal("0.00"))
        opex = sum((e.amount for e in exps), Decimal("0.00"))
        rows = [{"metric": "Taxable Net Revenue (excl. GST)", "amount": str(taxable)}, {"metric": "Estimated COGS", "amount": str(cogs)}, {"metric": "Estimated Gross Profit", "amount": str(taxable - cogs)}, {"metric": "Operating Expenses", "amount": str(opex)}, {"metric": "Estimated Net Operating Result", "amount": str(taxable - cogs - opex)}]

    elif report_type == "staff":
        users = {u.id: u.full_name for u in db.execute(select(User).where(User.store_id == cu.store_id)).scalars().all()}
        agg_s: dict[str, dict] = defaultdict(lambda: {"invoices": 0, "sales": Decimal("0.00")})
        for inv in db.execute(select(Invoice).where(Invoice.store_id == cu.store_id, Invoice.status == "ISSUED")).scalars().all():
            k = users.get(inv.created_by or "", "System")
            agg_s[k]["invoices"] += 1
            agg_s[k]["sales"] += inv.grand_total
        rows = [{"staff": k, "invoices": v["invoices"], "sales": str(v["sales"])} for k, v in agg_s.items()]

    else:
        raise HTTPException(status_code=404, detail=f"Unknown report type: {report_type}")

    if export == "csv":
        return _to_csv_response(f"optivision-{report_type}-report.csv", rows)
    return {"report_type": report_type, "count": len(rows), "rows": rows}
