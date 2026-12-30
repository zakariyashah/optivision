from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    auth,
    automations,
    communications,
    customers,
    dashboard,
    expenses,
    inventory,
    invoices,
    notifications,
    orders,
    payments,
    prescriptions,
    products,
    purchases,
    quotations,
    refunds,
    reports,
    settings,
    staff,
    suppliers,
)
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
from app.services.seed import ensure_bootstrap_data
import app.models  # noqa: F401


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        ensure_bootstrap_data(db)
    yield


app_settings = get_settings()

app = FastAPI(
    title="OPTIVISION Optical Store ERP, POS & Automation API",
    version="1.0.0",
    description="Enterprise Optical Retail Management Platform for India (INR ₹ · IST · GST · Clinical Prescriptions · Optical Orders · Automation)",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=app_settings.cors_origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["Health"])
@app.get("/api/health", tags=["Health"])
def health_check():
    return {
        "status": "healthy",
        "service": "optivision-api",
        "currency": app_settings.DEFAULT_CURRENCY,
        "timezone": app_settings.APP_TIMEZONE,
        "whatsapp_configured": app_settings.whatsapp_configured,
        "n8n_configured": app_settings.n8n_configured,
    }


for router in [
    auth.router,
    dashboard.router,
    customers.router,
    prescriptions.router,
    products.router,
    inventory.router,
    suppliers.router,
    purchases.router,
    quotations.router,
    orders.router,
    invoices.router,
    payments.router,
    refunds.router,
    expenses.router,
    staff.router,
    reports.router,
    communications.router,
    communications.webhook_router,
    automations.router,
    settings.router,
    notifications.router,
]:
    app.include_router(router, prefix="/api")
