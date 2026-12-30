from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, Field


class ExpenseCreate(BaseModel):
    category_name: str = Field(min_length=2, max_length=80)
    entry_type: str = Field(default="EXPENSE")  # EXPENSE or INCOME
    title: str = Field(min_length=2, max_length=160)
    amount: Decimal = Field(gt=Decimal("0.00"))
    payment_method: str = Field(default="CASH")
    expense_date: date
    reference_no: Optional[str] = None
    notes: Optional[str] = None


class CashClosingCreate(BaseModel):
    closing_date: date
    opening_cash: Decimal = Field(ge=Decimal("0.00"))
    actual_counted_cash: Decimal = Field(ge=Decimal("0.00"))
    notes: Optional[str] = None
