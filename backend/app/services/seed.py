from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.models.automation import CommunicationTemplate
from app.models.core import (
    Permission,
    Role,
    RolePermission,
    Store,
    StoreSetting,
    TaxCategory,
    User,
    UserRole,
)
from app.models.crm import (
    Coupon,
    Customer,
    LoyaltyAccount,
    Prescription,
    PrescriptionVersion,
)
from app.models.inventory import (
    Brand,
    Inventory,
    Product,
    ProductCategory,
    StockMovement,
    Supplier,
)
from app.models.sales import Expense, ExpenseCategory, Order, OrderItem, OrderStatusHistory


ROLE_DEFINITIONS = {
    "OWNER": "Full access across financials, reports, staff, inventory, CRM, settings, integrations, and audit logs",
    "MANAGER": "Operational management across orders, inventory, customers, sales, staff supervision, and operational reports",
    "CASHIER": "Point of sale, customer registration, quotations, invoices, payments, and receipts",
    "OPTOMETRIST": "Eye examination records, prescription creation, immutable prescription history, and customer consultations",
    "INVENTORY_MANAGER": "Stock adjustments, purchase orders, goods receiving, supplier ledger, and product catalog",
}

PERMISSION_CODES = [
    ("dashboard:view", "dashboard", "View dashboard"),
    ("finance:view", "finance", "View sensitive financial & P&L reports"),
    ("finance:manage", "finance", "Manage expenses and cash closings"),
    ("customers:view", "crm", "View customers"),
    ("customers:manage", "crm", "Create, edit, merge customers"),
    ("prescriptions:view", "prescriptions", "View customer prescriptions"),
    ("prescriptions:write", "prescriptions", "Create and version clinical prescriptions"),
    ("inventory:view", "inventory", "View products and stock"),
    ("inventory:manage", "inventory", "Manage products, stock adjustments, overrides"),
    ("purchases:manage", "purchases", "Manage suppliers, POs, GRNs"),
    ("pos:operate", "pos", "Operate POS, quotations, invoices, payments"),
    ("invoices:cancel", "pos", "Cancel invoices, issue credit notes & refunds"),
    ("orders:view", "orders", "View optical orders"),
    ("orders:manage", "orders", "Create and advance optical orders"),
    ("orders:deliver_override", "orders", "Override delivery QC/payment guard"),
    ("staff:manage", "staff", "Manage staff accounts and roles"),
    ("reports:view", "reports", "View analytical reports"),
    ("communications:manage", "communications", "Manage templates and send customer messages"),
    ("automations:manage", "automations", "Manage and run automation workflows & backups"),
    ("settings:manage", "settings", "Modify store settings and tax categories"),
    ("audit:view", "audit", "Inspect security audit logs"),
]

ROLE_PERMISSION_MAP = {
    "OWNER": [p[0] for p in PERMISSION_CODES],
    "MANAGER": [
        "dashboard:view", "finance:view", "finance:manage", "customers:view", "customers:manage",
        "prescriptions:view", "inventory:view", "inventory:manage", "purchases:manage",
        "pos:operate", "invoices:cancel", "orders:view", "orders:manage", "orders:deliver_override",
        "staff:manage", "reports:view", "communications:manage", "automations:manage",
    ],
    "CASHIER": [
        "dashboard:view", "customers:view", "customers:manage", "prescriptions:view",
        "inventory:view", "pos:operate", "orders:view", "orders:manage", "communications:manage",
    ],
    "OPTOMETRIST": [
        "dashboard:view", "customers:view", "customers:manage", "prescriptions:view",
        "prescriptions:write", "orders:view",
    ],
    "INVENTORY_MANAGER": [
        "dashboard:view", "inventory:view", "inventory:manage", "purchases:manage", "orders:view", "reports:view",
    ],
}

DEFAULT_CATEGORIES = [
    ("FRAMES", "Eyeglass Frames", "Optical frames and spectacle mounts"),
    ("LENSES", "Prescription Lenses", "Single vision, bifocal, progressive ophthalmic lenses"),
    ("SUNGLASSES", "Sunglasses", "Polarized and UV-protective sunglasses"),
    ("CONTACT_LENSES", "Contact Lenses", "Daily, monthly and toric contact lenses"),
    ("READING_GLASSES", "Reading Glasses", "Ready-to-wear near vision glasses"),
    ("ACCESSORIES", "Accessories", "Cases, microfiber cloths, nose pads, chains"),
    ("SOLUTIONS", "Cleaning Solutions", "Lens sprays and contact lens solutions"),
    ("OTHER", "Other Optical Products", "Other retail optical items"),
]

DEFAULT_TAX_SLABS = [
    ("GST_0", "GST 0% (Exempt)", "9001", Decimal("0.00"), False),
    ("GST_5", "GST 5% (Corrective Spectacles)", "9004", Decimal("5.00"), False),
    ("GST_12", "GST 12% (Optical Frames & Lenses)", "9003", Decimal("12.00"), True),
    ("GST_18", "GST 18% (Sunglasses & Accessories)", "9004", Decimal("18.00"), False),
]

DEFAULT_EXPENSE_CATEGORIES = [
    "Rent", "Electricity", "Salary", "Transportation", "Maintenance", "Marketing", "Internet", "Miscellaneous"
]

DEFAULT_TEMPLATES = [
    ("CUSTOMER_WELCOME", "Customer Registration Confirmation", "WHATSAPP", "Hello {{customer_name}}, welcome to {{store_name}}! Your customer profile {{customer_code}} is now registered."),
    ("ORDER_CONFIRMATION", "Order Confirmation", "WHATSAPP", "Hello {{customer_name}}, your optical order {{order_id}} has been confirmed at {{store_name}}. Total: ₹{{total}}, Advance: ₹{{advance}}, Balance: ₹{{balance}}."),
    ("ADVANCE_RECEIPT", "Advance Payment Receipt", "WHATSAPP", "Hello {{customer_name}}, we received an advance payment of ₹{{amount}} (Receipt {{receipt_number}}) for order {{order_id}} at {{store_name}}."),
    ("ORDER_PROCESSING", "Order Processing Update", "WHATSAPP", "Hello {{customer_name}}, your order {{order_id}} is currently in {{status}} stage at {{store_name}}."),
    ("ORDER_DELAY", "Order Delay Notification", "WHATSAPP", "Hello {{customer_name}}, your order {{order_id}} at {{store_name}} is slightly delayed. We will update you shortly."),
    ("ORDER_READY", "Glasses Ready for Pickup", "WHATSAPP", "Hello {{customer_name}},\n\nYour spectacle order {{order_id}} is now ready for pickup at {{store_name}}.\n\nRemaining balance: ₹{{balance}}\n\nThank you for choosing {{store_name}}."),
    ("ORDER_DELIVERED", "Final Delivery Confirmation", "WHATSAPP", "Hello {{customer_name}}, thank you for collecting order {{order_id}} from {{store_name}}. Enjoy clear vision!"),
    ("PAYMENT_REMINDER", "Payment Reminder", "WHATSAPP", "Hello {{customer_name}}, a reminder from {{store_name}} regarding pending balance ₹{{balance}} on invoice {{invoice_number}}."),
    ("BIRTHDAY_GREETING", "Birthday Greeting", "WHATSAPP", "Warm birthday wishes from {{store_name}}, {{customer_name}}! Enjoy special privilege care on your next visit."),
    ("REVIEW_REQUEST", "Review Request", "WHATSAPP", "Hello {{customer_name}}, thank you for visiting {{store_name}}. We would love your feedback on your new eyewear!"),
    ("FOLLOW_UP_REMINDER", "Follow-up Reminder", "WHATSAPP", "Hello {{customer_name}}, checking in from {{store_name}} to ensure your eyewear is comfortable."),
    ("EYE_CHECKUP_REMINDER", "Periodic Eye Checkup Reminder", "WHATSAPP", "Hello {{customer_name}}, your periodic eye checkup at {{store_name}} is due. Visit us for a vision check!"),
]


def ensure_bootstrap_data(db: Session) -> Store:
    settings = get_settings()

    # 1. Roles & Permissions
    perm_map: dict[str, Permission] = {}
    for code, module, desc in PERMISSION_CODES:
        p = db.execute(select(Permission).where(Permission.code == code)).scalar_one_or_none()
        if not p:
            p = Permission(id=str(uuid.uuid4()), code=code, module=module, description=desc)
            db.add(p)
            db.flush()
        perm_map[code] = p

    role_map: dict[str, Role] = {}
    for r_name, r_desc in ROLE_DEFINITIONS.items():
        r = db.execute(select(Role).where(Role.name == r_name)).scalar_one_or_none()
        if not r:
            r = Role(id=str(uuid.uuid4()), name=r_name, description=r_desc)
            db.add(r)
            db.flush()
        role_map[r_name] = r

    for r_name, perm_codes in ROLE_PERMISSION_MAP.items():
        role = role_map[r_name]
        existing_pids = set(
            db.execute(select(RolePermission.permission_id).where(RolePermission.role_id == role.id)).scalars().all()
        )
        for pcode in perm_codes:
            p = perm_map[pcode]
            if p.id not in existing_pids:
                db.add(RolePermission(id=str(uuid.uuid4()), role_id=role.id, permission_id=p.id))

    # 2. Primary Store
    store = db.execute(select(Store).where(Store.code == settings.INITIAL_STORE_CODE)).scalar_one_or_none()
    if not store:
        store = Store(
            id=str(uuid.uuid4()),
            code=settings.INITIAL_STORE_CODE,
            name=settings.INITIAL_STORE_NAME,
            city="Mumbai",
            state="Maharashtra",
            state_code="27",
            currency="INR",
            timezone=settings.APP_TIMEZONE,
            is_active=True,
            is_primary=True,
        )
        db.add(store)
        db.flush()

    st_settings = db.execute(select(StoreSetting).where(StoreSetting.store_id == store.id)).scalar_one_or_none()
    if not st_settings:
        db.add(StoreSetting(id=str(uuid.uuid4()), store_id=store.id))

    # 3. Default Categories, Tax Slabs, Expense Categories, Communication Templates
    for code, name, desc in DEFAULT_CATEGORIES:
        if not db.execute(
            select(ProductCategory).where(ProductCategory.store_id == store.id, ProductCategory.code == code)
        ).scalar_one_or_none():
            db.add(ProductCategory(id=str(uuid.uuid4()), store_id=store.id, code=code, name=name, description=desc))

    for code, name, hsn, rate, is_def in DEFAULT_TAX_SLABS:
        if not db.execute(
            select(TaxCategory).where(TaxCategory.store_id == store.id, TaxCategory.code == code)
        ).scalar_one_or_none():
            db.add(
                TaxCategory(
                    id=str(uuid.uuid4()), store_id=store.id, code=code, name=name, hsn_sac=hsn, gst_rate=rate, is_default=is_def
                )
            )

    for ename in DEFAULT_EXPENSE_CATEGORIES:
        if not db.execute(
            select(ExpenseCategory).where(ExpenseCategory.store_id == store.id, ExpenseCategory.name == ename)
        ).scalar_one_or_none():
            db.add(ExpenseCategory(id=str(uuid.uuid4()), store_id=store.id, name=ename))

    for code, name, channel, body in DEFAULT_TEMPLATES:
        if not db.execute(
            select(CommunicationTemplate).where(
                CommunicationTemplate.store_id == store.id, CommunicationTemplate.code == code
            )
        ).scalar_one_or_none():
            db.add(
                CommunicationTemplate(
                    id=str(uuid.uuid4()),
                    store_id=store.id,
                    code=code,
                    name=name,
                    channel=channel,
                    whatsapp_template_name=code.lower(),
                    body=body,
                )
            )

    # 4. Initial Owner account
    owner = db.execute(select(User).where(User.email == settings.INITIAL_OWNER_EMAIL)).scalar_one_or_none()
    if not owner:
        from app.services.numbering import next_sequence_number
        emp_code = next_sequence_number(db, store.id, "EMPLOYEE", "EMP", include_period=False)
        owner = User(
            id=str(uuid.uuid4()),
            store_id=store.id,
            employee_code=emp_code,
            full_name=settings.INITIAL_OWNER_NAME,
            email=settings.INITIAL_OWNER_EMAIL,
            password_hash=hash_password(settings.INITIAL_OWNER_PASSWORD),
            designation="Owner",
            is_active=True,
        )
        db.add(owner)
        db.flush()
        db.add(UserRole(id=str(uuid.uuid4()), user_id=owner.id, role_id=role_map["OWNER"].id))

    db.commit()
    if settings.SEED_DEMO_DATA:
        load_demo_data(db, store.id)
    return store


def load_demo_data(db: Session, store_id: str) -> dict:
    """Create clearly labelled demo records (is_demo=True) that can be removed anytime."""
    existing_demo = db.execute(select(Product).where(Product.store_id == store_id, Product.is_demo.is_(True))).first()
    if existing_demo:
        return {"status": "already_loaded"}

    cat_frames = db.execute(
        select(ProductCategory).where(ProductCategory.store_id == store_id, ProductCategory.code == "FRAMES")
    ).scalar_one()
    cat_lenses = db.execute(
        select(ProductCategory).where(ProductCategory.store_id == store_id, ProductCategory.code == "LENSES")
    ).scalar_one()
    cat_sun = db.execute(
        select(ProductCategory).where(ProductCategory.store_id == store_id, ProductCategory.code == "SUNGLASSES")
    ).scalar_one()
    tax12 = db.execute(
        select(TaxCategory).where(TaxCategory.store_id == store_id, TaxCategory.code == "GST_12")
    ).scalar_one()
    tax18 = db.execute(
        select(TaxCategory).where(TaxCategory.store_id == store_id, TaxCategory.code == "GST_18")
    ).scalar_one()

    brand_titan = Brand(id=str(uuid.uuid4()), store_id=store_id, name="[DEMO] Titan Eyeplus")
    brand_essilor = Brand(id=str(uuid.uuid4()), store_id=store_id, name="[DEMO] Essilor")
    for b in (brand_titan, brand_essilor):
        existing_b = db.execute(select(Brand).where(Brand.store_id == store_id, Brand.name == b.name)).scalar_one_or_none()
        if existing_b:
            if "Titan" in b.name:
                brand_titan = existing_b
            else:
                brand_essilor = existing_b
        else:
            db.add(b)
    db.flush()

    sup = Supplier(
        id=str(uuid.uuid4()),
        store_id=store_id,
        supplier_code="SUP-DEMO-01",
        company_name="[DEMO] Bharat Optical Lab & Distributors",
        contact_person="Rajesh Mehta",
        phone="9820011223",
        email="lab@demo-supplier.in",
        gstin="27AAFCB1234K1Z5",
        payment_terms="Net 15 Days",
        is_laboratory=True,
        is_demo=True,
    )
    db.add(sup)
    db.flush()

    demo_products = [
        ("DEMO-FRM-001", "8901000000011", "[DEMO] Titanium Rimless Frame", cat_frames.id, brand_titan.id, tax12.id, Decimal("1200.00"), Decimal("2800.00"), 12, 4),
        ("DEMO-LNS-001", "8901000000028", "[DEMO] Blue-Cut 1.60 Anti-Glare Lens Pair", cat_lenses.id, brand_essilor.id, tax12.id, Decimal("900.00"), Decimal("2200.00"), 20, 5),
        ("DEMO-SUN-001", "8901000000035", "[DEMO] Classic Aviator Polarized Sunglasses", cat_sun.id, brand_titan.id, tax18.id, Decimal("1100.00"), Decimal("2600.00"), 3, 5),
    ]
    for sku, bc, name, cid, bid, tid, pprice, sprice, qty, min_s in demo_products:
        prod = Product(
            id=str(uuid.uuid4()),
            store_id=store_id,
            sku=sku,
            barcode=bc,
            name=name,
            category_id=cid,
            brand_id=bid,
            tax_category_id=tid,
            supplier_id=sup.id,
            purchase_price=pprice,
            selling_price=sprice,
            min_stock=min_s,
            is_demo=True,
        )
        db.add(prod)
        db.flush()
        db.add(Inventory(id=str(uuid.uuid4()), store_id=store_id, product_id=prod.id, quantity_on_hand=qty, quantity_reserved=0))
        db.add(
            StockMovement(
                id=str(uuid.uuid4()),
                store_id=store_id,
                product_id=prod.id,
                movement_type="PURCHASE",
                previous_quantity=0,
                quantity_changed=qty,
                new_quantity=qty,
                reason="[DEMO] Initial opening stock",
            )
        )

    cust = Customer(
        id=str(uuid.uuid4()),
        store_id=store_id,
        customer_code="CUST-DEMO-01",
        full_name="[DEMO] Aarav Sharma",
        mobile="9876543210",
        email="aarav.demo@optivision.in",
        city="Mumbai",
        state="Maharashtra",
        category="VIP",
        referral_code="DEMOAARAV",
        consent_notice_accepted_at=datetime.now(timezone.utc),
        is_demo=True,
    )
    db.add(cust)
    db.flush()
    db.add(LoyaltyAccount(id=str(uuid.uuid4()), store_id=store_id, customer_id=cust.id, points_balance=Decimal("120.00")))

    rx = Prescription(
        id=str(uuid.uuid4()),
        store_id=store_id,
        customer_id=cust.id,
        prescription_code="RX-DEMO-01",
        current_version=1,
        prescribing_professional="Dr. Ananya Kulkarni (Optom)",
        examination_date=date.today(),
        prescription_date=date.today(),
        review_recommended_date=date.today() + timedelta(days=365),
        is_demo=True,
    )
    db.add(rx)
    db.flush()
    ver = PrescriptionVersion(
        id=str(uuid.uuid4()),
        store_id=store_id,
        prescription_id=rx.id,
        version_number=1,
        od_sph=Decimal("-1.50"),
        od_cyl=Decimal("-0.50"),
        od_axis=90,
        os_sph=Decimal("-1.25"),
        os_cyl=Decimal("-0.25"),
        os_axis=85,
        binocular_pd=Decimal("63.00"),
        distance_vision_od="6/6",
        distance_vision_os="6/6",
        examination_date=date.today(),
        prescription_date=date.today(),
        review_recommended_date=date.today() + timedelta(days=365),
        prescribing_professional="Dr. Ananya Kulkarni (Optom)",
        notes="[DEMO] Routine annual checkup",
    )
    db.add(ver)
    db.flush()
    rx.latest_version_id = ver.id

    db.commit()
    return {"status": "loaded", "products": 3, "customers": 1, "prescriptions": 1}


def clear_demo_data(db: Session, store_id: str) -> dict:
    """Safely remove all clearly labelled demo records (is_demo=True) without touching real business data."""
    counts = {}
    for model, name in [
        (Order, "orders"),
        (Expense, "expenses"),
        (Prescription, "prescriptions"),
        (Product, "products"),
        (Customer, "customers"),
        (Supplier, "suppliers"),
        (User, "users"),
    ]:
        res = db.execute(delete(model).where(model.store_id == store_id, model.is_demo.is_(True)))
        counts[name] = res.rowcount or 0
    db.execute(delete(Brand).where(Brand.store_id == store_id, Brand.name.like("[DEMO]%")))
    db.commit()
    return {"status": "cleared", "deleted": counts}
