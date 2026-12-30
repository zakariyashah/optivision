from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.audit import record_audit_log
from app.core.database import get_db
from app.models.crm import Customer
from app.models.inventory import Supplier, SupplierPayment
from app.models.sales import DailyCashClosing, Expense, ExpenseCategory, Invoice, Payment, Refund
from app.schemas.finance import CashClosingCreate, ExpenseCreate
from app.services.tax import d2

router = APIRouter(prefix="/expenses", tags=["Finance & Expenses"])
IST = ZoneInfo("Asia/Kolkata")


@router.get("/categories")
def list_expense_categories(cu: CurrentUser = Depends(require_permission("finance:view")), db: Session = Depends(get_db)):
    cats = db.execute(select(ExpenseCategory).where(ExpenseCategory.store_id == cu.store_id).order_by(ExpenseCategory.name)).scalars().all()
    return [{"id": c.id, "name": c.name} for c in cats]


@router.get("")
def list_expenses(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    cu: CurrentUser = Depends(require_permission("finance:view")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Expense, ExpenseCategory.name)
        .outerjoin(ExpenseCategory, ExpenseCategory.id == Expense.category_id)
        .where(Expense.store_id == cu.store_id)
    )
    if start_date:
        stmt = stmt.where(Expense.expense_date >= start_date)
    if end_date:
        stmt = stmt.where(Expense.expense_date <= end_date)
    rows = db.execute(stmt.order_by(Expense.expense_date.desc(), Expense.created_at.desc())).all()
    return [
        {
            "id": ex.id,
            "entry_type": ex.entry_type,
            "category_name": cname or "Miscellaneous",
            "title": ex.title,
            "amount": str(ex.amount),
            "payment_method": ex.payment_method,
            "expense_date": ex.expense_date.isoformat(),
            "reference_no": ex.reference_no,
            "notes": ex.notes,
        }
        for ex, cname in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_expense(
    payload: ExpenseCreate,
    cu: CurrentUser = Depends(require_permission("finance:manage")),
    db: Session = Depends(get_db),
):
    cat = db.execute(
        select(ExpenseCategory).where(
            ExpenseCategory.store_id == cu.store_id, ExpenseCategory.name == payload.category_name.strip()
        )
    ).scalar_one_or_none()
    if not cat:
        cat = ExpenseCategory(id=str(uuid.uuid4()), store_id=cu.store_id, name=payload.category_name.strip())
        db.add(cat)
        db.flush()

    ex = Expense(
        id=str(uuid.uuid4()),
        store_id=cu.store_id,
        category_id=cat.id,
        entry_type=payload.entry_type,
        title=payload.title.strip(),
        amount=d2(payload.amount),
        payment_method=payload.payment_method,
        expense_date=payload.expense_date,
        reference_no=payload.reference_no,
        notes=payload.notes,
        recorded_by=cu.user.id,
    )
    db.add(ex)
    record_audit_log(
        db,
        store_id=cu.store_id,
        user_id=cu.user.id,
        action="FINANCE_ENTRY_CREATED",
        entity_type="expense",
        entity_id=ex.id,
        details={"entry_type": ex.entry_type, "amount": str(ex.amount), "title": ex.title},
    )
    db.commit()
    return {"id": ex.id, "title": ex.title, "amount": str(ex.amount)}


@router.get("/cashbook")
def cashbook(cu: CurrentUser = Depends(require_permission("finance:view")), db: Session = Depends(get_db)):
    pays = db.execute(select(Payment).where(Payment.store_id == cu.store_id).order_by(Payment.paid_at.desc()).limit(100)).scalars().all()
    exps = db.execute(select(Expense).where(Expense.store_id == cu.store_id).order_by(Expense.expense_date.desc()).limit(100)).scalars().all()
    refs = db.execute(select(Refund).where(Refund.store_id == cu.store_id).order_by(Refund.refunded_at.desc()).limit(50)).scalars().all()
    sup_pays = db.execute(select(SupplierPayment).where(SupplierPayment.store_id == cu.store_id).order_by(SupplierPayment.paid_at.desc()).limit(50)).scalars().all()

    entries = []
    for p in pays:
        entries.append({"date": p.paid_at.isoformat(), "type": "INFLOW", "source": f"Customer Receipt {p.receipt_number}", "method": p.payment_method, "amount": str(p.amount)})
    for e in exps:
        entries.append({"date": e.expense_date.isoformat(), "type": "INFLOW" if e.entry_type == "INCOME" else "OUTFLOW", "source": e.title, "method": e.payment_method, "amount": str(e.amount)})
    for r in refs:
        entries.append({"date": r.refunded_at.isoformat(), "type": "OUTFLOW", "source": f"Refund {r.refund_number}", "method": r.refund_method, "amount": str(r.amount)})
    for sp in sup_pays:
        entries.append({"date": sp.paid_at.isoformat(), "type": "OUTFLOW", "source": "Supplier Payment", "method": sp.payment_method, "amount": str(sp.amount)})

    entries.sort(key=lambda x: x["date"], reverse=True)
    return entries


@router.get("/closings")
def list_closings(cu: CurrentUser = Depends(require_permission("finance:view")), db: Session = Depends(get_db)):
    rows = db.execute(select(DailyCashClosing).where(DailyCashClosing.store_id == cu.store_id).order_by(DailyCashClosing.closing_date.desc())).scalars().all()
    return [
        {
            "id": c.id,
            "closing_date": c.closing_date.isoformat(),
            "opening_cash": str(c.opening_cash),
            "cash_collections": str(c.cash_collections),
            "cash_expenses": str(c.cash_expenses),
            "cash_refunds": str(c.cash_refunds),
            "expected_closing_cash": str(c.expected_closing_cash),
            "actual_counted_cash": str(c.actual_counted_cash),
            "variance": str(c.variance),
            "notes": c.notes,
        }
        for c in rows
    ]


@router.post("/closings", status_code=status.HTTP_201_CREATED)
def close_daily_cash(
    payload: CashClosingCreate,
    cu: CurrentUser = Depends(require_permission("finance:manage")),
    db: Session = Depends(get_db),
):
    s_utc = datetime(payload.closing_date.year, payload.closing_date.month, payload.closing_date.day, tzinfo=IST).astimezone(timezone.utc)
    e_utc = s_utc + timedelta(days=1)

    cash_in = db.execute(
        select(func.coalesce(func.sum(Payment.amount), Decimal("0.00"))).where(
            Payment.store_id == cu.store_id, Payment.payment_method == "CASH", Payment.paid_at >= s_utc, Payment.paid_at < e_utc
        )
    ).scalar_one()
    cash_exp = db.execute(
        select(func.coalesce(func.sum(Expense.amount), Decimal("0.00"))).where(
            Expense.store_id == cu.store_id, Expense.entry_type == "EXPENSE", Expense.payment_method == "CASH", Expense.expense_date == payload.closing_date
        )
    ).scalar_one()
    cash_ref = db.execute(
        select(func.coalesce(func.sum(Refund.amount), Decimal("0.00"))).where(
            Refund.store_id == cu.store_id, Refund.refund_method == "CASH", Refund.refunded_at >= s_utc, Refund.refunded_at < e_utc
        )
    ).scalar_one()

    expected = d2(payload.opening_cash + cash_in - cash_exp - cash_ref)
    variance = d2(payload.actual_counted_cash - expected)

    existing = db.execute(
        select(DailyCashClosing).where(DailyCashClosing.store_id == cu.store_id, DailyCashClosing.closing_date == payload.closing_date)
    ).scalar_one_or_none()
    if existing:
        existing.opening_cash = payload.opening_cash
        existing.cash_collections = cash_in
        existing.cash_expenses = cash_exp
        existing.cash_refunds = cash_ref
        existing.expected_closing_cash = expected
        existing.actual_counted_cash = payload.actual_counted_cash
        existing.variance = variance
        existing.notes = payload.notes
        existing.closed_by = cu.user.id
        cl = existing
    else:
        cl = DailyCashClosing(
            id=str(uuid.uuid4()),
            store_id=cu.store_id,
            closing_date=payload.closing_date,
            opening_cash=payload.opening_cash,
            cash_collections=cash_in,
            cash_expenses=cash_exp,
            cash_refunds=cash_ref,
            expected_closing_cash=expected,
            actual_counted_cash=payload.actual_counted_cash,
            variance=variance,
            notes=payload.notes,
            closed_by=cu.user.id,
        )
        db.add(cl)

    record_audit_log(db, store_id=cu.store_id, user_id=cu.user.id, action="DAILY_CASH_CLOSED", entity_type="daily_cash_closing", entity_id=cl.id, details={"date": payload.closing_date.isoformat(), "variance": str(variance)})
    db.commit()
    return {"id": cl.id, "expected_closing_cash": str(expected), "actual_counted_cash": str(payload.actual_counted_cash), "variance": str(variance)}


@router.get("/balances")
def outstanding_balances(cu: CurrentUser = Depends(require_permission("finance:view")), db: Session = Depends(get_db)):
    cust_rows = db.execute(
        select(Invoice.customer_id, Customer.full_name, Customer.mobile, func.sum(Invoice.outstanding_amount))
        .join(Customer, Customer.id == Invoice.customer_id)
        .where(Invoice.store_id == cu.store_id, Invoice.status == "ISSUED", Invoice.outstanding_amount > Decimal("0.00"))
        .group_by(Invoice.customer_id, Customer.full_name, Customer.mobile)
    ).all()
    sup_rows = db.execute(
        select(Supplier).where(Supplier.store_id == cu.store_id, Supplier.outstanding_balance > Decimal("0.00"))
    ).scalars().all()
    return {
        "customer_receivables": [
            {"customer_id": cid, "customer_name": cname, "mobile": mob, "outstanding_amount": str(amt)}
            for cid, cname, mob, amt in cust_rows
        ],
        "supplier_payables": [
            {"supplier_id": s.id, "company_name": s.company_name, "outstanding_balance": str(s.outstanding_balance)}
            for s in sup_rows
        ],
    }


@router.get("/pnl")
def profit_and_loss(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    cu: CurrentUser = Depends(require_permission("finance:view")),
    db: Session = Depends(get_db),
):
    inv_stmt = select(Invoice).where(Invoice.store_id == cu.store_id, Invoice.status == "ISSUED")
    exp_stmt = select(Expense).where(Expense.store_id == cu.store_id)
    pay_stmt = select(Payment).where(Payment.store_id == cu.store_id)

    if start_date:
        s_utc = datetime(start_date.year, start_date.month, start_date.day, tzinfo=IST).astimezone(timezone.utc)
        inv_stmt = inv_stmt.where(Invoice.invoice_date >= s_utc)
        pay_stmt = pay_stmt.where(Payment.paid_at >= s_utc)
        exp_stmt = exp_stmt.where(Expense.expense_date >= start_date)
    if end_date:
        e_utc = datetime(end_date.year, end_date.month, end_date.day, 23, 59, 59, tzinfo=IST).astimezone(timezone.utc)
        inv_stmt = inv_stmt.where(Invoice.invoice_date <= e_utc)
        pay_stmt = pay_stmt.where(Payment.paid_at <= e_utc)
        exp_stmt = exp_stmt.where(Expense.expense_date <= end_date)

    invoices = db.execute(inv_stmt).scalars().all()
    expenses = db.execute(exp_stmt).scalars().all()
    payments = db.execute(pay_stmt).scalars().all()

    taxable_revenue = sum((i.subtotal_taxable for i in invoices), Decimal("0.00"))
    gross_billed_with_gst = sum((i.grand_total for i in invoices), Decimal("0.00"))
    gst_collected = sum((i.tax_total for i in invoices), Decimal("0.00"))
    est_cogs = sum((i.estimated_cost_total for i in invoices), Decimal("0.00"))
    est_gross_profit = taxable_revenue - est_cogs
    other_income = sum((e.amount for e in expenses if e.entry_type == "INCOME"), Decimal("0.00"))
    operating_expenses = sum((e.amount for e in expenses if e.entry_type == "EXPENSE"), Decimal("0.00"))
    cash_collected = sum((p.amount for p in payments), Decimal("0.00"))
    est_net_profit = est_gross_profit + other_income - operating_expenses

    return {
        "gross_billed_revenue_incl_gst": str(gross_billed_with_gst),
        "taxable_net_revenue_excl_gst": str(taxable_revenue),
        "gst_collected": str(gst_collected),
        "total_payment_collections": str(cash_collected),
        "estimated_cost_of_goods_sold": str(est_cogs),
        "estimated_gross_margin": str(est_gross_profit),
        "other_income": str(other_income),
        "operating_expenses": str(operating_expenses),
        "estimated_net_operating_result": str(est_net_profit),
        "note": "Gross margin and net operating result are clearly labelled estimates based on configured product purchase costs.",
    }
