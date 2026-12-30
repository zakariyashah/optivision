from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentUser, require_permission
from app.core.database import get_db
from app.models.core import User
from app.models.crm import Customer
from app.models.inventory import Brand, Inventory, Product
from app.models.sales import Expense, Invoice, InvoiceItem, Order, Payment

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])
IST = ZoneInfo("Asia/Kolkata")


def _resolve_range(period: str, start_date: Optional[date], end_date: Optional[date]):
    today = datetime.now(IST).date()
    if period == "today":
        s, e = today, today
    elif period == "yesterday":
        s = e = today - timedelta(days=1)
    elif period == "7d":
        s, e = today - timedelta(days=6), today
    elif period == "30d":
        s, e = today - timedelta(days=29), today
    elif period == "month":
        s, e = today.replace(day=1), today
    elif period == "custom" and start_date and end_date:
        s, e = start_date, end_date
    else:
        s, e = today - timedelta(days=29), today
    start_utc = datetime(s.year, s.month, s.day, tzinfo=IST).astimezone(timezone.utc)
    end_utc = datetime(e.year, e.month, e.day, 23, 59, 59, 999999, tzinfo=IST).astimezone(timezone.utc)
    return s, e, start_utc, end_utc


@router.get("")
def get_dashboard(
    period: str = Query(default="30d"),
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    cu: CurrentUser = Depends(require_permission("dashboard:view")),
    db: Session = Depends(get_db),
):
    s_date, e_date, start_utc, end_utc = _resolve_range(period, start_date, end_date)
    today = datetime.now(IST).date()
    today_start_utc = datetime(today.year, today.month, today.day, tzinfo=IST).astimezone(timezone.utc)
    today_end_utc = today_start_utc + timedelta(days=1)

    # Today's revenue (issued, non-cancelled invoices only)
    todays_revenue = db.execute(
        select(func.coalesce(func.sum(Invoice.grand_total), Decimal("0.00"))).where(
            Invoice.store_id == cu.store_id,
            Invoice.status == "ISSUED",
            Invoice.invoice_date >= today_start_utc,
            Invoice.invoice_date < today_end_utc,
        )
    ).scalar_one()

    # Period invoices (never count CANCELLED)
    invoices = db.execute(
        select(Invoice).where(
            Invoice.store_id == cu.store_id,
            Invoice.status == "ISSUED",
            Invoice.invoice_date >= start_utc,
            Invoice.invoice_date <= end_utc,
        )
    ).scalars().all()

    total_sales = sum((inv.grand_total for inv in invoices), Decimal("0.00"))
    est_cogs = sum((inv.estimated_cost_total for inv in invoices), Decimal("0.00"))
    taxable_revenue = sum((inv.subtotal_taxable for inv in invoices), Decimal("0.00"))
    estimated_gross_profit = taxable_revenue - est_cogs

    payments = db.execute(
        select(Payment).where(
            Payment.store_id == cu.store_id,
            Payment.paid_at >= start_utc,
            Payment.paid_at <= end_utc,
        )
    ).scalars().all()
    total_collections = sum((p.amount for p in payments), Decimal("0.00"))

    # Expenses in date range
    expenses_rows = db.execute(
        select(Expense).where(
            Expense.store_id == cu.store_id,
            Expense.entry_type == "EXPENSE",
            Expense.expense_date >= s_date,
            Expense.expense_date <= e_date,
        )
    ).scalars().all()
    total_expenses = sum((ex.amount for ex in expenses_rows), Decimal("0.00"))
    estimated_net_operating = estimated_gross_profit - total_expenses

    # All-time open receivables on issued invoices
    outstanding_payments = db.execute(
        select(func.coalesce(func.sum(Invoice.outstanding_amount), Decimal("0.00"))).where(
            Invoice.store_id == cu.store_id,
            Invoice.status == "ISSUED",
        )
    ).scalar_one()

    # Orders stats (never treat cancelled as active/completed sales)
    all_orders = db.execute(select(Order).where(Order.store_id == cu.store_id)).scalars().all()
    period_orders = [o for o in all_orders if start_utc <= o.order_date.replace(tzinfo=timezone.utc) <= end_utc and o.status != "CANCELLED"]
    pending_statuses = {"QUOTATION", "CONFIRMED", "ADVANCE_PAYMENT", "PROCESSING", "LABORATORY_ORDER", "RECEIVED", "QUALITY_CHECK"}
    pending_orders = sum(1 for o in all_orders if o.status in pending_statuses)
    ready_orders = sum(1 for o in all_orders if o.status == "READY_FOR_PICKUP")
    overdue_orders = sum(1 for o in all_orders if o.is_overdue and o.status in pending_statuses)

    order_status_dist: dict[str, int] = defaultdict(int)
    for o in all_orders:
        order_status_dist[o.status] += 1

    # Customers
    total_customers = db.execute(
        select(func.count(Customer.id)).where(Customer.store_id == cu.store_id, Customer.deleted_at.is_(None))
    ).scalar_one()
    new_customers = db.execute(
        select(func.count(Customer.id)).where(
            Customer.store_id == cu.store_id,
            Customer.deleted_at.is_(None),
            Customer.registered_at >= start_utc,
            Customer.registered_at <= end_utc,
        )
    ).scalar_one()

    # Inventory stock health
    prod_rows = db.execute(
        select(Product, Inventory)
        .join(Inventory, Inventory.product_id == Product.id)
        .where(Product.store_id == cu.store_id, Product.is_active.is_(True))
    ).all()
    low_stock_count = sum(1 for p, inv in prod_rows if 0 < inv.quantity_on_hand <= p.min_stock)
    out_of_stock_count = sum(1 for _, inv in prod_rows if inv.quantity_on_hand <= 0)

    # Daily, Weekly, Monthly sales charts
    daily_map: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    weekly_map: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    monthly_map: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    for inv in invoices:
        dt_ist = inv.invoice_date.replace(tzinfo=timezone.utc).astimezone(IST)
        daily_map[dt_ist.strftime("%d/%m")] += inv.grand_total
        iso_year, iso_wk, _ = dt_ist.isocalendar()
        weekly_map[f"{iso_year}-W{iso_wk:02d}"] += inv.grand_total
        monthly_map[dt_ist.strftime("%m/%Y")] += inv.grand_total

    # Payment method breakdown
    pm_map: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    for p in payments:
        pm_map[p.payment_method] += p.amount

    # Best-selling products & top brands from non-cancelled invoices
    inv_ids = [inv.id for inv in invoices]
    top_products = []
    top_brands = []
    if inv_ids:
        item_rows = db.execute(
            select(InvoiceItem, Product, Brand)
            .outerjoin(Product, Product.id == InvoiceItem.product_id)
            .outerjoin(Brand, Brand.id == Product.brand_id)
            .where(InvoiceItem.invoice_id.in_(inv_ids))
        ).all()
        prod_agg: dict[str, dict] = {}
        brand_agg: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for it, prod, brand in item_rows:
            key = prod.id if prod else it.description
            if key not in prod_agg:
                prod_agg[key] = {"name": prod.name if prod else it.description, "qty": 0, "revenue": Decimal("0.00")}
            prod_agg[key]["qty"] += it.quantity
            prod_agg[key]["revenue"] += it.line_total
            bname = brand.name if brand else "Unbranded / Custom"
            brand_agg[bname] += it.line_total
        top_products = [
            {"name": v["name"], "qty": v["qty"], "revenue": float(v["revenue"])}
            for v in sorted(prod_agg.values(), key=lambda x: x["revenue"], reverse=True)[:5]
        ]
        top_brands = [
            {"brand": k, "revenue": float(v)}
            for k, v in sorted(brand_agg.items(), key=lambda x: x[1], reverse=True)[:5]
        ]

    # Staff performance
    staff_agg: dict[str, dict] = {}
    users_by_id = {u.id: u.full_name for u in db.execute(select(User).where(User.store_id == cu.store_id)).scalars().all()}
    for inv in invoices:
        uid = inv.created_by or "unassigned"
        if uid not in staff_agg:
            staff_agg[uid] = {"staff_name": users_by_id.get(uid, "System"), "invoices": 0, "sales": Decimal("0.00")}
        staff_agg[uid]["invoices"] += 1
        staff_agg[uid]["sales"] += inv.grand_total

    show_finance = cu.has_permission("finance:view")
    return {
        "period": period,
        "start_date": s_date.strftime("%d/%m/%Y"),
        "end_date": e_date.strftime("%d/%m/%Y"),
        "metrics": {
            "todays_revenue": str(todays_revenue),
            "total_sales": str(total_sales),
            "total_collections": str(total_collections),
            "invoice_count": len(invoices),
            "total_orders": len(period_orders),
            "pending_orders": pending_orders,
            "ready_for_pickup_orders": ready_orders,
            "overdue_orders": overdue_orders,
            "outstanding_payments": str(outstanding_payments),
            "total_customers": total_customers,
            "new_customers": new_customers,
            "low_stock_products": low_stock_count,
            "out_of_stock_products": out_of_stock_count,
            "estimated_gross_profit": str(estimated_gross_profit) if show_finance else None,
            "expenses": str(total_expenses) if show_finance else None,
            "estimated_net_operating_result": str(estimated_net_operating) if show_finance else None,
        },
        "charts": {
            "daily_sales": [{"label": k, "sales": float(v)} for k, v in daily_map.items()],
            "weekly_sales": [{"label": k, "sales": float(v)} for k, v in weekly_map.items()],
            "monthly_sales": [{"label": k, "sales": float(v)} for k, v in monthly_map.items()],
            "payment_methods": [{"method": k, "amount": float(v)} for k, v in pm_map.items()],
            "order_status_distribution": [{"status": k, "count": v} for k, v in order_status_dist.items()],
            "best_selling_products": top_products,
            "top_brands": top_brands,
            "staff_performance": [
                {"staff_name": v["staff_name"], "invoices": v["invoices"], "sales": float(v["sales"])}
                for v in sorted(staff_agg.values(), key=lambda x: x["sales"], reverse=True)
            ],
        },
    }
