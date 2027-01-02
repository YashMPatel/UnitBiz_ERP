from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


def default_approval_limits():
    return {
        "MANAGER": "25000.00",
        "GM": "100000.00",
        "CEO": "500000.00",
        "CA": "1000000.00",
    }


def default_company_features():
    return {
        "packing_details": True,
        "qc_and_month_color": True,
        "sub_lot_pieces": False,
        "a4_stickers": True,
        "default_stickers_per_page": 6,
        # Invoice display & style preferences
        "invoice_style": "classic",
        "inv_show_logo": True,
        "inv_show_phone_email": True,
        "inv_show_factory_address": False,
        "inv_show_pan": False,
        "inv_show_msme": False,
        "inv_show_cin": False,
        "inv_show_bank_qr": True,
        "inv_show_hsn_summary": True,
        "hsn_digits": 8,
        "business_preset": "custom",
        "crm_enabled": True,
        "crm_sources": [
            "IndiaMART", "TradeIndia", "Justdial", "WhatsApp", "Email",
            "Website", "Walk-in", "Reference", "Exhibition", "Cold Call",
        ],
    }


def default_party_print_prefs():
    return {
        "show_phone": True,
        "show_email": False,
        "show_pan": False,
        "show_contact_person": False,
    }


class Company(models.Model):
    class Currency(models.TextChoices):
        INR = "INR", "INR - Indian Rupee"
        CAD = "CAD", "CAD - Canadian Dollar"
        USD = "USD", "USD - US Dollar"

    class NumberingFormat(models.TextChoices):
        INDIAN = "INDIAN", "Lakhs / Crores"
        INTERNATIONAL = "INTERNATIONAL", "Millions"

    class TaxRegime(models.TextChoices):
        GST = "GST", "GST"
        HST_VAT = "HST_VAT", "HST / VAT"

    code = models.CharField(max_length=8, unique=True, null=True, blank=True)
    name = models.CharField(max_length=180)
    country = models.CharField(max_length=80)
    currency = models.CharField(max_length=3, choices=Currency.choices)
    numbering_format = models.CharField(max_length=16, choices=NumberingFormat.choices, default=NumberingFormat.INDIAN)
    tax_regime = models.CharField(max_length=12, choices=TaxRegime.choices)
    fy_start_month = models.PositiveSmallIntegerField(
        default=4, validators=[MinValueValidator(1), MaxValueValidator(12)]
    )
    approval_limits = models.JSONField(default=default_approval_limits, blank=True)
    features = models.JSONField(default=default_company_features, blank=True)
    bank_name = models.CharField(max_length=120, blank=True, default="")
    bank_branch = models.CharField(max_length=120, blank=True, default="")
    bank_account_name = models.CharField(max_length=180, blank=True, default="")
    bank_account_no = models.CharField(max_length=60, blank=True, default="")
    bank_ifsc = models.CharField(max_length=24, blank=True, default="")
    upi_id = models.CharField(max_length=120, blank=True, default="")
    # Optional Seller Profile & Invoice Branding
    logo_data_url = models.TextField(blank=True, default="")
    address = models.CharField(max_length=320, blank=True, default="")
    factory_address = models.CharField(max_length=320, blank=True, default="")
    phone = models.CharField(max_length=60, blank=True, default="")
    email = models.CharField(max_length=120, blank=True, default="")
    gstin = models.CharField(max_length=24, blank=True, default="")
    pan = models.CharField(max_length=16, blank=True, default="")
    state = models.CharField(max_length=80, blank=True, default="")
    msme_no = models.CharField(max_length=60, blank=True, default="")
    cin_no = models.CharField(max_length=40, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class CostCentre(models.Model):
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="cost_centres")
    code = models.CharField(max_length=24)
    name = models.CharField(max_length=80)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "code"], name="unique_cost_centre_code")]
        ordering = ["code"]

    def __str__(self):
        return f"{self.name} ({self.code})"


class Membership(models.Model):
    class Role(models.TextChoices):
        ADMIN = "ADMIN", "Admin"
        ACCOUNTANT = "ACCOUNTANT", "Accountant"
        CA = "CA", "Chartered Accountant"
        OWNER = "OWNER", "Owner"
        CEO = "CEO", "CEO"
        GM = "GM", "General Manager"
        MANAGER = "MANAGER", "Manager"
        STAFF = "STAFF", "Staff"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="company_memberships")
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="memberships")
    role = models.CharField(max_length=16, choices=Role.choices, default=Role.STAFF)
    default_cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT, null=True, blank=True)
    phone_number = models.CharField(max_length=40, blank=True)
    address = models.CharField(max_length=300, blank=True)
    permissions = models.JSONField(default=list, blank=True)
    approval_limit = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    encrypted_login_secret = models.TextField(blank=True, default="")
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "company"], name="unique_company_membership")]

    @property
    def can_approve(self):
        return self.role in {
            self.Role.ADMIN, self.Role.OWNER, self.Role.ACCOUNTANT, self.Role.CA,
            self.Role.MANAGER, self.Role.GM, self.Role.CEO,
        }


class Account(models.Model):
    class AccountType(models.TextChoices):
        ASSET = "ASSET", "Asset"
        LIABILITY = "LIABILITY", "Liability"
        EQUITY = "EQUITY", "Equity"
        INCOME = "INCOME", "Income"
        EXPENSE = "EXPENSE", "Expense"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="accounts")
    code = models.CharField(max_length=24)
    name = models.CharField(max_length=120)
    account_type = models.CharField(max_length=12, choices=AccountType.choices)
    is_cash_or_bank = models.BooleanField(default=False)
    is_restricted = models.BooleanField(default=False)
    is_invoice_default = models.BooleanField(default=False)
    bank_branch = models.CharField(max_length=120, blank=True, default="")
    bank_account_name = models.CharField(max_length=180, blank=True, default="")
    bank_account_no = models.CharField(max_length=60, blank=True, default="")
    bank_ifsc = models.CharField(max_length=24, blank=True, default="")
    upi_id = models.CharField(max_length=120, blank=True, default="")
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "code"], name="unique_account_code")]
        ordering = ["code"]

    def __str__(self):
        return f"{self.code} - {self.name}"


class Party(models.Model):
    class PartyType(models.TextChoices):
        CUSTOMER = "CUSTOMER", "Customer / Debtor"
        SUPPLIER = "SUPPLIER", "Supplier / Creditor"
        WORKER = "WORKER", "Staff / Worker"

    class EntityType(models.TextChoices):
        B2B = "B2B", "B2B"
        PROPRIETORSHIP = "PROPRIETORSHIP", "Proprietorship"
        INDIVIDUAL = "INDIVIDUAL", "Individual"

    class GstCategory(models.TextChoices):
        REGISTERED_REGULAR = "REGISTERED_REGULAR", "Registered Regular"
        COMPOSITION = "COMPOSITION", "Composition"
        UNREGISTERED = "UNREGISTERED", "Unregistered"
        SEZ = "SEZ", "SEZ"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="parties")
    party_type = models.CharField(max_length=12, choices=PartyType.choices)
    entity_type = models.CharField(max_length=20, choices=EntityType.choices, default=EntityType.INDIVIDUAL)
    gst_category = models.CharField(max_length=24, choices=GstCategory.choices, default=GstCategory.UNREGISTERED)
    name = models.CharField(max_length=180)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=40, blank=True)
    tax_id = models.CharField(max_length=40, blank=True)
    city = models.CharField(max_length=100, blank=True)
    postal_code = models.CharField(max_length=24, blank=True)
    address = models.CharField(max_length=300, blank=True)
    pan_no = models.CharField(max_length=16, blank=True, default="")
    state = models.CharField(max_length=80, blank=True, default="")
    contact_person = models.CharField(max_length=120, blank=True, default="")
    print_prefs = models.JSONField(default=default_party_print_prefs, blank=True)
    active = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "party_type", "name"], name="unique_company_party_name")
        ]
        ordering = ["name"]


class FinancialYear(models.Model):
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="financial_years")
    start_date = models.DateField()
    end_date = models.DateField()
    is_locked = models.BooleanField(default=False)
    locked_at = models.DateTimeField(null=True, blank=True)
    locked_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "start_date"], name="unique_company_fy_start")]


class Voucher(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        POSTED = "POSTED", "Posted"
        REJECTED = "REJECTED", "Rejected"

    class VoucherType(models.TextChoices):
        CAPITAL = "CAP", "Partner Capital"
        PAYMENT = "PAY", "Payment"
        RECEIPT = "REC", "Receipt"
        JOURNAL = "JRN", "Journal"
        SALES = "SAL", "Sales"
        PURCHASE = "PUR", "Purchase"
        INVENTORY = "INV", "Inventory"
        EXPENSE = "EXP", "Expense"
        RETURN = "RET", "Credit / Debit Note"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="vouchers")
    voucher_type = models.CharField(max_length=3, choices=VoucherType.choices)
    number = models.CharField(max_length=32)
    reference = models.CharField(max_length=80, null=True, blank=True)
    voucher_date = models.DateField()
    narration = models.CharField(max_length=500, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    party = models.ForeignKey(Party, on_delete=models.PROTECT, null=True, blank=True, related_name="vouchers")
    gross_amount = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    base_amount = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    tax_amount = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    other_cuts = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    payment_status = models.CharField(max_length=8, choices=[("UNPAID", "Unpaid"), ("PARTIAL", "Partial"), ("PAID", "Paid")], default="UNPAID")
    utr_or_cheque = models.CharField(max_length=80, blank=True)
    cleared_date = models.DateField(null=True, blank=True)
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT, related_name="vouchers")
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.DRAFT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_vouchers")
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="approved_vouchers")
    created_at = models.DateTimeField(auto_now_add=True)
    posted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_voucher_number"),
            models.UniqueConstraint(fields=["company", "reference"], name="unique_voucher_reference"),
        ]
        ordering = ["-voucher_date", "-id"]


class VoucherLine(models.Model):
    voucher = models.ForeignKey(Voucher, on_delete=models.CASCADE, related_name="lines")
    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="voucher_lines")
    debit = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    credit = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    description = models.CharField(max_length=240, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(debit__gte=0), name="voucher_line_debit_nonnegative"),
            models.CheckConstraint(condition=models.Q(credit__gte=0), name="voucher_line_credit_nonnegative"),
            models.CheckConstraint(
                condition=(models.Q(debit__gt=0, credit=0) | models.Q(credit__gt=0, debit=0)),
                name="voucher_line_exactly_one_side",
            ),
        ]


class CompanyPartner(models.Model):
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="partners")
    partner_name = models.CharField(max_length=150)
    share_percentage = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "partner_name"], name="unique_company_partner_name")
        ]
        ordering = ["partner_name"]


class CapitalContribution(models.Model):
    partner = models.ForeignKey(CompanyPartner, on_delete=models.PROTECT, related_name="contributions")
    voucher = models.OneToOneField(Voucher, on_delete=models.PROTECT, related_name="capital_contribution")
    amount = models.DecimalField(max_digits=16, decimal_places=2)


class FixedAsset(models.Model):
    class AcquisitionMode(models.TextChoices):
        PURCHASED = "PURCHASED", "Direct Purchase (Vendor Bill)"
        PARTNER_CONTRIBUTION = "PARTNER_CONTRIBUTION", "Partner Contribution (In-Kind)"
        OPENING_BALANCE = "OPENING_BALANCE", "Opening Balance"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="fixed_assets")
    voucher = models.OneToOneField(Voucher, on_delete=models.PROTECT, related_name="fixed_asset")
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT, related_name="fixed_assets")
    asset_name = models.CharField(max_length=160)
    category = models.CharField(max_length=80)
    quantity = models.DecimalField(
        max_digits=12, decimal_places=3, default=Decimal("1.000"), validators=[MinValueValidator(Decimal("0.001"))]
    )
    unit_rate = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))]
    )
    purchase_value = models.DecimalField(max_digits=16, decimal_places=2)
    depreciation_rate = models.DecimalField(
        max_digits=5, decimal_places=2, validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))]
    )
    purchase_date = models.DateField()
    acquisition_mode = models.CharField(
        max_length=24, choices=AcquisitionMode.choices, default=AcquisitionMode.PURCHASED
    )
    vendor_or_source = models.CharField(max_length=180, blank=True)
    invoice_ref = models.CharField(max_length=80, blank=True)

    class Meta:
        ordering = ["asset_name"]


class GLEntry(models.Model):
    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="gl_entries")
    voucher = models.ForeignKey(Voucher, on_delete=models.PROTECT, related_name="gl_entries")
    line = models.OneToOneField(VoucherLine, on_delete=models.PROTECT, related_name="gl_entry")
    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="gl_entries")
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT, related_name="gl_entries")
    debit = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    credit = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(debit__gte=0), name="gl_debit_nonnegative"),
            models.CheckConstraint(condition=models.Q(credit__gte=0), name="gl_credit_nonnegative"),
            models.CheckConstraint(
                condition=(models.Q(debit__gt=0, credit=0) | models.Q(credit__gt=0, debit=0)),
                name="gl_exactly_one_side",
            ),
        ]
        ordering = ["created_at", "id"]


class InventoryItem(models.Model):
    class Category(models.TextChoices):
        RAW_MATERIAL = "RAW_MATERIAL", "Raw Material"
        FINISHED_GOODS = "FINISHED_GOODS", "Finished Goods"
        PACKAGING = "PACKAGING", "Packaging"
        CONSUMABLES = "CONSUMABLES", "Consumables"
        UTILITY = "UTILITY", "Utility"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="inventory_items")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    sku = models.CharField(max_length=40)
    name = models.CharField(max_length=120)
    category = models.CharField(max_length=24, choices=Category.choices, default=Category.RAW_MATERIAL)
    unit = models.CharField(max_length=16, default="pcs")
    alt_unit = models.CharField(max_length=16, blank=True)
    alt_unit_factor = models.DecimalField(max_digits=16, decimal_places=4, default=Decimal("1.0000"))
    hsn_code = models.CharField(max_length=24, blank=True)
    gst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("18.00"))
    purchase_rate = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    selling_rate = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    batch_specs = models.CharField(max_length=240, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "sku"], name="unique_inventory_sku")]


class InventoryLot(models.Model):
    class WorkType(models.TextChoices):
        MFG = "MFG", "Manufacturing"
        JOB = "JOB", "Jobwork"
        TD = "TD", "Trading"
        FAB = "FAB", "Fabrication"
        ASM = "ASM", "Assembly"

    class LotCategory(models.TextChoices):
        TDR = "TDR", "Trading / Direct Stock"
        RM = "RM", "Raw Material"
        WIP = "WIP", "Work in Progress"
        FG = "FG", "Finished Goods"

    class QCStatus(models.TextChoices):
        OK = "OK", "QC OK (Ready to Use)"
        HOLD = "HOLD", "QC Hold"
        PENDING = "PENDING", "QC Pending"
        REJECT = "REJECT", "Rejected"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="inventory_lots")
    item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT, related_name="lots")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    lot_number = models.CharField(max_length=40)
    received_date = models.DateField()
    available_quantity = models.DecimalField(max_digits=16, decimal_places=3, default=Decimal("0.000"))
    unit_cost = models.DecimalField(max_digits=16, decimal_places=4, default=Decimal("0.0000"))
    batch_specs = models.CharField(max_length=240, blank=True)
    # Optional warehouse, packing, workflow & QC fields (enabled per company via Company.features)
    work_type = models.CharField(max_length=8, choices=WorkType.choices, blank=True, default="")
    lot_category = models.CharField(max_length=8, choices=LotCategory.choices, blank=True, default="")
    qc_status = models.CharField(max_length=12, choices=QCStatus.choices, blank=True, default="OK")
    pack_type = models.CharField(max_length=24, blank=True, default="")
    qty_per_pack = models.DecimalField(max_digits=16, decimal_places=3, null=True, blank=True)
    pack_count = models.PositiveIntegerField(null=True, blank=True)
    loose_qty = models.DecimalField(max_digits=16, decimal_places=3, null=True, blank=True)
    packing_text = models.CharField(max_length=160, blank=True, default="")
    rack_location = models.CharField(max_length=60, blank=True, default="")
    supplier_name = models.CharField(max_length=160, blank=True, default="")
    bill_ref = models.CharField(max_length=80, blank=True, default="")
    notes = models.TextField(blank=True, default="")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "lot_number"], name="unique_company_lot_number")]
        ordering = ["received_date", "lot_number"]


class LotPiece(models.Model):
    class Status(models.TextChoices):
        IN_STOCK = "IN_STOCK", "In Stock"
        DISPATCHED = "DISPATCHED", "Dispatched"
        VOID = "VOID", "Void"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="lot_pieces")
    lot = models.ForeignKey(InventoryLot, on_delete=models.CASCADE, related_name="pieces")
    piece_no = models.PositiveIntegerField()
    quantity = models.DecimalField(max_digits=16, decimal_places=3, validators=[MinValueValidator(Decimal("0.001"))])
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.IN_STOCK)
    dispatched_voucher = models.ForeignKey(
        Voucher, on_delete=models.SET_NULL, null=True, blank=True, related_name="dispatched_pieces"
    )
    dispatched_date = models.DateField(null=True, blank=True)
    notes = models.CharField(max_length=160, blank=True, default="")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["lot", "piece_no"], name="unique_lot_piece_no")]
        ordering = ["piece_no"]


class VoucherLotAllocation(models.Model):
    class Direction(models.TextChoices):
        IN = "IN", "Stock In"
        OUT = "OUT", "Stock Out"

    voucher = models.ForeignKey(Voucher, on_delete=models.CASCADE, related_name="lot_allocations")
    lot = models.ForeignKey(InventoryLot, on_delete=models.PROTECT, related_name="voucher_allocations")
    quantity = models.DecimalField(max_digits=16, decimal_places=3, validators=[MinValueValidator(Decimal("0.001"))])
    direction = models.CharField(max_length=3, choices=Direction.choices)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["voucher", "lot", "direction"], name="unique_voucher_lot_direction")
        ]


class StockMovement(models.Model):
    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="stock_movements")
    lot = models.ForeignKey(InventoryLot, on_delete=models.PROTECT, related_name="movements")
    voucher = models.ForeignKey(Voucher, on_delete=models.PROTECT, related_name="stock_movements")
    quantity_in = models.DecimalField(max_digits=16, decimal_places=3, default=Decimal("0.000"))
    quantity_out = models.DecimalField(max_digits=16, decimal_places=3, default=Decimal("0.000"))
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.CheckConstraint(
                condition=(models.Q(quantity_in__gt=0, quantity_out=0) | models.Q(quantity_out__gt=0, quantity_in=0)),
                name="stock_movement_one_direction",
            )
        ]


class BillOfMaterials(models.Model):
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="boms")
    code = models.CharField(max_length=40)
    name = models.CharField(max_length=120)
    output_item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT, related_name="boms")
    output_quantity = models.DecimalField(
        max_digits=16, decimal_places=3, default=Decimal("1.000"), validators=[MinValueValidator(Decimal("0.001"))]
    )
    alt_output_quantity = models.DecimalField(
        max_digits=16, decimal_places=3, default=Decimal("0.000"), validators=[MinValueValidator(Decimal("0.000"))]
    )
    labor_cost = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))]
    )
    overhead_cost = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))]
    )
    notes = models.TextField(blank=True, default="")
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "code"], name="unique_company_bom_code")]


class BOMLine(models.Model):
    bom = models.ForeignKey(BillOfMaterials, on_delete=models.CASCADE, related_name="lines")
    item = models.ForeignKey(InventoryItem, on_delete=models.PROTECT)
    quantity = models.DecimalField(max_digits=16, decimal_places=3, validators=[MinValueValidator(Decimal("0.001"))])
    wastage_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("99.99"))],
    )


class ProductionOrder(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        COMPLETED = "COMPLETED", "Completed"

    class OrderType(models.TextChoices):
        OWN = "OWN", "Own Production (Manufacturing)"
        JOB_WORK = "JOB_WORK", "Job Work (Party Material)"
        FABRICATION = "FABRICATION", "Fabrication"
        ASSEMBLY = "ASSEMBLY", "Assembly"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="production_orders")
    order_number = models.CharField(max_length=40)
    bom = models.ForeignKey(BillOfMaterials, on_delete=models.PROTECT, related_name="orders")
    order_type = models.CharField(max_length=16, choices=OrderType.choices, default=OrderType.OWN)
    party_name = models.CharField(max_length=160, blank=True, default="")
    party_challan_no = models.CharField(max_length=80, blank=True, default="")
    posting_date = models.DateField(null=True, blank=True)
    output_lot = models.CharField(max_length=40)
    output_quantity = models.DecimalField(max_digits=16, decimal_places=3, validators=[MinValueValidator(Decimal("0.001"))])
    labor_cost = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))]
    )
    overhead_cost = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))]
    )
    total_raw_cost = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))]
    )
    unit_cost = models.DecimalField(
        max_digits=16, decimal_places=4, default=Decimal("0.0000"), validators=[MinValueValidator(Decimal("0.0000"))]
    )
    remarks = models.TextField(blank=True, default="")
    voucher = models.ForeignKey(
        Voucher, on_delete=models.SET_NULL, null=True, blank=True, related_name="production_orders"
    )
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    completed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="completed_production_orders")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["company", "order_number"], name="unique_company_production_order")]


class ProductionMaterial(models.Model):
    order = models.ForeignKey(ProductionOrder, on_delete=models.CASCADE, related_name="materials")
    lot = models.ForeignKey(InventoryLot, on_delete=models.PROTECT)
    quantity = models.DecimalField(max_digits=16, decimal_places=3, validators=[MinValueValidator(Decimal("0.001"))])


class PayrollRun(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PAID = "PAID", "Paid"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="payroll_runs")
    period_start = models.DateField()
    period_end = models.DateField()
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.DRAFT)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)


class PayrollLine(models.Model):
    run = models.ForeignKey(PayrollRun, on_delete=models.CASCADE, related_name="lines")
    worker = models.ForeignKey(Party, on_delete=models.PROTECT, limit_choices_to={"party_type": "WORKER"})
    gross_amount = models.DecimalField(max_digits=16, decimal_places=2)
    tax_amount = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    other_cuts = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    paid_voucher = models.ForeignKey(Voucher, on_delete=models.PROTECT, null=True, blank=True)


class BankReconciliation(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        CLEARED = "CLEARED", "Cleared"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="bank_reconciliations")
    voucher = models.OneToOneField(Voucher, on_delete=models.CASCADE, related_name="bank_reconciliation")
    bank_account = models.ForeignKey(Account, on_delete=models.PROTECT)
    utr_or_cheque = models.CharField(max_length=80)
    cleared_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PENDING)
    reconciled_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    updated_at = models.DateTimeField(auto_now=True)


class PendingSignup(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    class RequestType(models.TextChoices):
        SIGNUP = "SIGNUP", "Signup"
        PROFILE_UPDATE = "PROFILE_UPDATE", "Profile Update"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="pending_signups")
    username = models.CharField(max_length=150)
    email = models.EmailField()
    password_hash = models.CharField(max_length=128)
    requested_role = models.CharField(max_length=16, default=Membership.Role.STAFF)
    requested_cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT, null=True, blank=True)
    request_type = models.CharField(max_length=16, choices=RequestType.choices, default=RequestType.SIGNUP)
    profile_data = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PENDING)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class AuditLog(models.Model):
    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="audit_logs")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    action = models.CharField(max_length=40)
    entity_type = models.CharField(max_length=80)
    entity_id = models.CharField(max_length=40)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class ProformaInvoice(models.Model):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open (Pending Check)"
        APPROVED = "APPROVED", "Approved (Ready for Factory)"
        SENT_TO_FACTORY = "SENT_TO_FACTORY", "Sent to Factory"
        CONVERTED = "CONVERTED", "Converted to Tax Invoice"
        CANCELLED = "CANCELLED", "Cancelled"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="proforma_invoices")
    number = models.CharField(max_length=32)
    date = models.DateField()
    due_date = models.DateField(null=True, blank=True)
    party = models.ForeignKey(Party, on_delete=models.PROTECT, related_name="proforma_invoices")
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT, related_name="proforma_invoices")
    payment_mode = models.CharField(max_length=20, default="CREDIT")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("18.00"))
    tax_type = models.CharField(max_length=20, default="CGST_SGST")
    narration = models.CharField(max_length=500, blank=True)
    line_items = models.JSONField(default=list, blank=True)
    base_amount = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    tax_amount = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    gross_amount = models.DecimalField(max_digits=16, decimal_places=2, default=Decimal("0.00"))
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    converted_voucher = models.ForeignKey(
        Voucher, on_delete=models.SET_NULL, null=True, blank=True, related_name="source_proformas"
    )
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_proformas")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_proforma_number"),
        ]
        ordering = ["-date", "-id"]

    def __str__(self):
        return f"{self.number} ({self.party.name})"


class CrmLead(models.Model):
    class Status(models.TextChoices):
        NEW = "NEW", "New Inquiry"
        CONTACTED = "CONTACTED", "Contacted"
        QUOTED = "QUOTED", "Quoted / PI Sent"
        NEGOTIATION = "NEGOTIATION", "Negotiation"
        WON = "WON", "Won / Converted"
        LOST = "LOST", "Lost"

    class Priority(models.TextChoices):
        LOW = "LOW", "Low"
        MEDIUM = "MEDIUM", "Medium"
        HIGH = "HIGH", "High"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="crm_leads")
    lead_no = models.CharField(max_length=32)
    name = models.CharField(max_length=180)
    contact_person = models.CharField(max_length=120, blank=True, default="")
    phone = models.CharField(max_length=40, blank=True, default="")
    email = models.EmailField(blank=True, default="")
    city = models.CharField(max_length=80, blank=True, default="")
    state = models.CharField(max_length=80, blank=True, default="")
    address = models.CharField(max_length=320, blank=True, default="")
    gstin = models.CharField(max_length=32, blank=True, default="")
    source = models.CharField(max_length=60, default="IndiaMART")
    source_ref = models.CharField(max_length=120, blank=True, default="")
    product_interest = models.CharField(max_length=240, blank=True, default="")
    estimated_value = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))]
    )
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.NEW)
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.MEDIUM)
    next_followup_date = models.DateField(null=True, blank=True)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="assigned_crm_leads"
    )
    notes = models.TextField(blank=True, default="")
    converted_party = models.ForeignKey(
        Party, on_delete=models.SET_NULL, null=True, blank=True, related_name="source_crm_leads"
    )
    converted_proforma = models.ForeignKey(
        ProformaInvoice, on_delete=models.SET_NULL, null=True, blank=True, related_name="source_crm_leads"
    )
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_crm_leads")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "lead_no"], name="unique_company_crm_lead_no"),
        ]
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.lead_no} — {self.name} ({self.source})"


class CrmActivity(models.Model):
    class ActivityType(models.TextChoices):
        NOTE = "NOTE", "Note"
        CALL = "CALL", "Phone Call"
        WHATSAPP = "WHATSAPP", "WhatsApp"
        EMAIL = "EMAIL", "Email"
        VISIT = "VISIT", "Meeting / Visit"
        QUOTE = "QUOTE", "Quotation / PI"
        STAGE_CHANGE = "STAGE_CHANGE", "Stage Change"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="crm_activities")
    lead = models.ForeignKey(CrmLead, on_delete=models.CASCADE, related_name="activities")
    activity_type = models.CharField(max_length=16, choices=ActivityType.choices, default=ActivityType.NOTE)
    summary = models.CharField(max_length=500)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.lead.lead_no} [{self.activity_type}]: {self.summary[:40]}"


class MonthlyStockCount(models.Model):
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="monthly_stock_counts")
    month = models.CharField(max_length=7)  # YYYY-MM
    item = models.ForeignKey(InventoryItem, on_delete=models.CASCADE, related_name="monthly_counts")
    book_opening = models.DecimalField(max_digits=16, decimal_places=3, default=Decimal("0.000"))
    book_inward = models.DecimalField(max_digits=16, decimal_places=3, default=Decimal("0.000"))
    book_outward = models.DecimalField(max_digits=16, decimal_places=3, default=Decimal("0.000"))
    book_closing = models.DecimalField(max_digits=16, decimal_places=3, default=Decimal("0.000"))
    physical_count = models.DecimalField(max_digits=16, decimal_places=3, null=True, blank=True)
    variance = models.DecimalField(max_digits=16, decimal_places=3, null=True, blank=True)
    notes = models.CharField(max_length=320, blank=True, default="")
    counted_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "month", "item"], name="unique_company_month_item_count"),
        ]
        ordering = ["-month", "item__sku"]

    def __str__(self):
        return f"{self.month} · {self.item.sku}: phys={self.physical_count}"


class JobWorkMaterialEntry(models.Model):
    """Tracks customer/party-owned material for Job Work separately from own stock & GL."""
    class EntryType(models.TextChoices):
        INWARD = "INWARD", "Received from Party (Inward)"
        DISPATCH = "DISPATCH", "Returned / Finished Dispatch"
        WASTAGE = "WASTAGE", "Process Wastage / Scrap"
        RETURN = "RETURN", "Raw Material Returned Unused"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="jobwork_materials")
    entry_no = models.CharField(max_length=32)
    date = models.DateField()
    entry_type = models.CharField(max_length=12, choices=EntryType.choices, default=EntryType.INWARD)
    party = models.ForeignKey(Party, on_delete=models.SET_NULL, null=True, blank=True, related_name="jobwork_materials")
    party_name = models.CharField(max_length=180)
    challan_no = models.CharField(max_length=80, blank=True, default="")
    item_name = models.CharField(max_length=180)
    unit = models.CharField(max_length=24, default="Kg")
    quantity = models.DecimalField(
        max_digits=16, decimal_places=3, validators=[MinValueValidator(Decimal("0.001"))]
    )
    lot_ref = models.CharField(max_length=80, blank=True, default="")
    notes = models.CharField(max_length=320, blank=True, default="")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "entry_no"], name="unique_company_jwm_entry_no"),
        ]
        ordering = ["-date", "-id"]

    def __str__(self):
        return f"{self.entry_no} · {self.party_name} [{self.entry_type}] {self.quantity} {self.unit}"


class CompanyLoan(models.Model):
    """Universal Loans & Borrowed Funds tracker (Bank, Equipment, Director, Private, Credit Line)."""
    class LoanType(models.TextChoices):
        BANK_LOAN = "BANK_LOAN", "Bank Term Loan"
        PRIVATE_LOAN = "PRIVATE_LOAN", "Private / Unsecured Loan"
        EQUIPMENT_FINANCE = "EQUIPMENT_FINANCE", "Equipment / Asset Finance"
        DIRECTOR_LOAN = "DIRECTOR_LOAN", "Owner / Director Loan"
        CREDIT_LINE = "CREDIT_LINE", "Working Capital / Credit Line"
        OTHER = "OTHER", "Other Borrowed Fund"

    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        CLOSED = "CLOSED", "Closed / Settled"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="loans")
    loan_code = models.CharField(max_length=32)
    lender_name = models.CharField(max_length=180)
    loan_type = models.CharField(max_length=24, choices=LoanType.choices, default=LoanType.BANK_LOAN)
    principal_amount = models.DecimalField(
        max_digits=16, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))]
    )
    interest_rate = models.DecimalField(
        max_digits=6, decimal_places=2, default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )
    start_date = models.DateField()
    due_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    notes = models.CharField(max_length=400, blank=True, default="")
    received_voucher = models.ForeignKey(
        Voucher, on_delete=models.SET_NULL, null=True, blank=True, related_name="originating_loans"
    )
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_loans")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "loan_code"], name="unique_company_loan_code"),
        ]
        ordering = ["-start_date", "-id"]

    def __str__(self):
        return f"{self.loan_code} · {self.lender_name} ({self.principal_amount})"


class LoanRepayment(models.Model):
    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="loan_repayments")
    loan = models.ForeignKey(CompanyLoan, on_delete=models.CASCADE, related_name="repayments")
    payment_date = models.DateField()
    principal_paid = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    interest_paid = models.DecimalField(
        max_digits=16, decimal_places=2, default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    bank_account_code = models.CharField(max_length=24, blank=True, default="1000")
    payment_ref = models.CharField(max_length=120, blank=True, default="")
    notes = models.CharField(max_length=320, blank=True, default="")
    voucher = models.ForeignKey(
        Voucher, on_delete=models.SET_NULL, null=True, blank=True, related_name="loan_repayments"
    )
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-payment_date", "-id"]


class DocumentQueryFlag(models.Model):
    """Maker-Checker query/review flags attached to any voucher without forcing hard rejection."""
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open Query"
        RESOLVED = "RESOLVED", "Resolved"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="document_queries")
    voucher = models.ForeignKey(Voucher, on_delete=models.CASCADE, related_name="query_flags")
    question = models.CharField(max_length=500)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    resolution_note = models.CharField(max_length=500, blank=True, default="")
    raised_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="raised_doc_queries"
    )
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="resolved_doc_queries"
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["status", "-created_at", "-id"]


class PaymentAllocation(models.Model):
    """Bill-by-bill settlement linking a Receipt/Payment voucher to Sales/Purchase invoices."""
    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="payment_allocations")
    payment_voucher = models.ForeignKey(
        Voucher, on_delete=models.CASCADE, related_name="outgoing_allocations"
    )
    invoice_voucher = models.ForeignKey(
        Voucher, on_delete=models.CASCADE, related_name="incoming_allocations"
    )
    allocated_amount = models.DecimalField(
        max_digits=16, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))]
    )
    notes = models.CharField(max_length=240, blank=True, default="")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["payment_voucher", "invoice_voucher"],
                name="unique_payment_invoice_alloc",
            ),
        ]
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.payment_voucher.number} → {self.invoice_voucher.number}: {self.allocated_amount}"


class EmailOTP(models.Model):
    """Short-lived hashed 6-digit OTPs for secure password reset and email verification."""
    class Purpose(models.TextChoices):
        PASSWORD_RESET = "PASSWORD_RESET", "Password Reset"
        EMAIL_VERIFY = "EMAIL_VERIFY", "Email Verification"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="email_otps"
    )
    email = models.CharField(max_length=150)
    purpose = models.CharField(
        max_length=24, choices=Purpose.choices, default=Purpose.PASSWORD_RESET
    )
    code_hash = models.CharField(max_length=128)
    attempts = models.PositiveSmallIntegerField(default=0)
    max_attempts = models.PositiveSmallIntegerField(default=5)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["user", "purpose", "used_at"]),
        ]
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"OTP({self.purpose}) for {self.user_id} expires {self.expires_at}"


class GoodsReceiptNote(models.Model):
    """Factory gate Challan-wise Inward (GRN) with zero rates/GST & zero GL impact until billed in Buying."""
    class Status(models.TextChoices):
        PENDING_BILL = "PENDING_BILL", "Pending Purchase Bill (Awaiting Rate)"
        BILLED = "BILLED", "Converted to Purchase Bill"
        CANCELLED = "CANCELLED", "Cancelled"

    company = models.ForeignKey(Company, on_delete=models.PROTECT, related_name="goods_receipt_notes")
    number = models.CharField(max_length=32)
    date = models.DateField()
    supplier = models.ForeignKey(Party, on_delete=models.SET_NULL, null=True, blank=True, related_name="goods_receipt_notes")
    supplier_name = models.CharField(max_length=180)
    challan_no = models.CharField(max_length=80, blank=True, default="")
    challan_date = models.DateField(null=True, blank=True)
    vehicle_lr_no = models.CharField(max_length=120, blank=True, default="")
    cost_centre = models.ForeignKey(CostCentre, on_delete=models.PROTECT, related_name="goods_receipt_notes")
    qc_status = models.CharField(max_length=16, default="OK")
    line_items = models.JSONField(default=list, blank=True)
    remarks = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING_BILL)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="approved_grns"
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    converted_voucher = models.ForeignKey(
        Voucher, on_delete=models.SET_NULL, null=True, blank=True, related_name="source_grns"
    )
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_grns")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_company_grn_number"),
        ]
        ordering = ["-date", "-id"]

    def __str__(self):
        return f"{self.number} — {self.supplier_name} ({self.challan_no})"
