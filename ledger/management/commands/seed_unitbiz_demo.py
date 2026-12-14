from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from ledger.models import Account, Company, CostCentre, InventoryItem, InventoryLot, Membership, Voucher, VoucherLine, GLEntry


class Command(BaseCommand):
    help = "Create idempotent UnitBiz India and Canada demo companies with zero opening balances."

    def add_arguments(self, parser):
        parser.add_argument(
            "--sample-capital-deposit", action="store_true",
            help="Post an explicitly requested INR 25,000 partner-capital bank deposit for UNIN.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        users = {}
        user_model = get_user_model()
        for username, role, centre in [
            ("manis", "ADMIN", None),
            ("accountant", "ACCOUNTANT", None),
            ("factory_staff", "STAFF", "FACTORY"),
            ("sales_staff", "STAFF", "TRADING"),
        ]:
            user, created = user_model.objects.get_or_create(
                username=username,
                defaults={"email": f"{username}@unitbiz.example", "is_active": True},
            )
            user.set_password("Unitbiz@2026")
            user.save(update_fields=["password"])
            users[username] = (user, role, centre)

        companies = [
            ("UNIN", "UnitBiz India Pvt Ltd", "India", "INR", "GST", "INDIAN"),
            ("UNCA", "UnitBiz Canada Inc", "Canada", "CAD", "HST_VAT", "INTERNATIONAL"),
        ]
        created_companies = {}
        for code, name, country, currency, regime, numbering in companies:
            company, _ = Company.objects.get_or_create(
                name=name,
                defaults={
                    "code": code, "country": country, "currency": currency, "tax_regime": regime,
                    "numbering_format": numbering, "fy_start_month": 4 if currency == "INR" else 1,
                },
            )
            if company.code != code:
                company.code = code
                company.save(update_fields=["code"])
            created_companies[code] = company
            centres = {}
            for centre_code, centre_name in [("HO", "Head Office"), ("TRADING", "Trading"), ("FACTORY", "Factory")]:
                centres[centre_code], _ = CostCentre.objects.get_or_create(
                    company=company, code=centre_code, defaults={"name": centre_name}
                )
            account_data = [
                ("1000", "Bank", "ASSET", True), ("1010", "Cash-in-Hand", "ASSET", True),
                ("1100", "Accounts Receivable", "ASSET", False), ("1200", "Inventory", "ASSET", False),
                ("1300", "Input Tax Credit", "ASSET", False), ("1400", "Staff Advances", "ASSET", False),
                ("1500", "Fixed Assets", "ASSET", False),
                ("2000", "Loans Payable", "LIABILITY", False), ("2100", "Accounts Payable", "LIABILITY", False),
                ("2200", "GST / HST Payable", "LIABILITY", False), ("3000", "Partner Capital", "EQUITY", False),
                ("2210", "CGST Payable", "LIABILITY", False), ("2220", "SGST Payable", "LIABILITY", False),
                ("2230", "IGST Payable", "LIABILITY", False),
                ("1310", "CGST Input Tax Credit", "ASSET", False), ("1320", "SGST Input Tax Credit", "ASSET", False),
                ("1330", "IGST Input Tax Credit", "ASSET", False),
                ("4000", "Sales", "INCOME", False), ("4100", "Sales Returns", "INCOME", False),
                ("5000", "Purchases", "EXPENSE", False), ("5100", "Operating Expenses", "EXPENSE", False),
                ("5200", "Salaries & Wages", "EXPENSE", False), ("5300", "Cost of Goods Sold", "EXPENSE", False),
            ]
            for account_code, account_name, account_type, cash_bank in account_data:
                Account.objects.get_or_create(
                    company=company, code=account_code,
                    defaults={"name": account_name, "account_type": account_type, "is_cash_or_bank": cash_bank},
                )
            for username, (user, role, centre_code) in users.items():
                membership, _ = Membership.objects.get_or_create(
                    user=user, company=company,
                    defaults={"role": role, "default_cost_centre": centres.get(centre_code)},
                )
                if membership.role != role or (centre_code and membership.default_cost_centre_id != centres[centre_code].id):
                    membership.role = role
                    membership.default_cost_centre = centres.get(centre_code)
                    membership.save(update_fields=["role", "default_cost_centre"])

        india = created_companies["UNIN"]
        item, _ = InventoryItem.objects.get_or_create(
            company=india, sku="DEMO-ITEM",
            defaults={"name": "Sample inventory item", "unit": "pcs", "created_by": users["manis"][0]},
        )
        if item.created_by_id is None:
            item.created_by = users["manis"][0]
            item.save(update_fields=["created_by"])
        for lot_number, received in [("LOT-001", date(2026, 1, 10)), ("LOT-002", date(2026, 2, 10))]:
            lot, _ = InventoryLot.objects.get_or_create(
                company=india, lot_number=lot_number,
                defaults={
                    "item": item, "received_date": received, "available_quantity": Decimal("0.000"),
                    "batch_specs": "Demo lot; enter actual receipt quantities", "created_by": users["manis"][0],
                },
            )
            if lot.created_by_id is None:
                lot.created_by = users["manis"][0]
                lot.save(update_fields=["created_by"])

        if options["sample_capital_deposit"]:
            voucher, created = Voucher.objects.get_or_create(
                company=india, reference="DEMO-CAPITAL-DEPOSIT",
                defaults={
                    "voucher_type": "CAP", "number": "#CAP-DEMO-0001", "voucher_date": date.today(),
                    "narration": "Optional demo: partner capital contribution deposited to bank",
                    "cost_centre": india.cost_centres.get(code="HO"),
                    "created_by": users["manis"][0], "approved_by": users["manis"][0], "status": "POSTED",
                },
            )
            if created:
                bank = india.accounts.get(code="1000")
                capital = india.accounts.get(code="3000")
                for account, debit, credit in [(bank, Decimal("25000.00"), Decimal("0.00")), (capital, Decimal("0.00"), Decimal("25000.00"))]:
                    line = VoucherLine.objects.create(voucher=voucher, account=account, debit=debit, credit=credit)
                    GLEntry.objects.create(
                        company=india, voucher=voucher, line=line, account=account,
                        cost_centre=voucher.cost_centre, debit=debit, credit=credit,
                    )

        self.stdout.write("UnitBiz demo seed complete. Opening balances remain 0.00.")
        self.stdout.write("Demo users: manis, accountant, factory_staff, sales_staff (password: Unitbiz@2026).")
        if options["sample_capital_deposit"]:
            self.stdout.write("Optional sample capital deposit is present: INR 25,000.00.")
