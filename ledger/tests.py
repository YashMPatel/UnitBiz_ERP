from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from .models import (
    Account, CapitalContribution, Company, CompanyPartner, CostCentre, FinancialYear,
    FixedAsset, GLEntry, InventoryItem, InventoryLot, Membership, Party, PayrollLine,
    PendingSignup, Voucher, VoucherLine,
)
from .services import create_draft, ledger_totals, post_voucher


class UnifiedLedgerTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.admin = user_model.objects.create_user(username="admin", password="test-pass")
        self.staff = user_model.objects.create_user(username="staff", password="test-pass")
        self.company = Company.objects.create(name="Ledger Test", country="India", currency="INR", tax_regime="GST")
        self.ho = CostCentre.objects.create(company=self.company, code="HO", name="Head Office")
        self.factory = CostCentre.objects.create(company=self.company, code="FACTORY", name="Factory")
        self.admin_member = Membership.objects.create(user=self.admin, company=self.company, role="ADMIN")
        Membership.objects.create(user=self.staff, company=self.company, role="STAFF", default_cost_centre=self.factory)
        self.bank = Account.objects.create(company=self.company, code="1000", name="Bank", account_type="ASSET", is_cash_or_bank=True)
        self.capital = Account.objects.create(company=self.company, code="3000", name="Partner Capital", account_type="EQUITY")

    def draft(self, actor=None, centre=None, amount="0.00", credit_amount=None, voucher_date=None):
        amount = Decimal(amount)
        credit_amount = Decimal(credit_amount) if credit_amount is not None else amount
        return create_draft(
            company=self.company, actor=actor or self.staff, voucher_type="CAP",
            voucher_date=voucher_date or date(2026, 4, 1), cost_centre=centre or self.factory,
            narration="Opening capital contribution",
            lines=[
                {"account_code": "1000", "debit": str(amount), "credit": "0"},
                {"account_code": "3000", "debit": "0", "credit": str(credit_amount)},
            ],
        )

    def test_company_starts_with_zero_ledger_and_balanced_post_creates_unified_gl(self):
        self.assertEqual(ledger_totals(self.company)["debit"], Decimal("0.00"))
        voucher = self.draft(amount="2500.00")
        self.assertEqual(voucher.number, "TMP-CAP-0001")
        self.assertEqual(GLEntry.objects.count(), 0)
        post_voucher(voucher_id=voucher.id, actor=self.admin)
        self.assertEqual(voucher.__class__.objects.get(pk=voucher.id).number, "#CAP-0001")
        totals = ledger_totals(self.company)
        self.assertEqual(totals["debit"], totals["credit"])
        self.assertEqual(totals["variance"], Decimal("0.00"))

    def test_unbalanced_voucher_is_rejected_without_persisting_draft(self):
        with self.assertRaises(ValidationError):
            self.draft(amount="100.00", credit_amount="50.00")
        self.assertEqual(Voucher.objects.count(), 0)
        self.assertEqual(GLEntry.objects.count(), 0)

    def test_staff_cost_centre_lock_is_enforced_server_side(self):
        with self.assertRaises(PermissionDenied):
            self.draft(actor=self.staff, centre=self.ho, amount="100.00")

    def test_only_accounting_roles_can_approve_drafts(self):
        voucher = self.draft(amount="75.00")
        with self.assertRaises(PermissionDenied):
            post_voucher(voucher_id=voucher.id, actor=self.staff)
        self.assertEqual(GLEntry.objects.count(), 0)
        owner = get_user_model().objects.create_user(username="co-owner", password="test-pass")
        Membership.objects.create(user=owner, company=self.company, role=Membership.Role.OWNER, active=True)
        posted = post_voucher(voucher_id=voucher.id, actor=owner)
        self.assertEqual(posted.status, Voucher.Status.POSTED)

    def test_accountant_approval_limit_is_enforced(self):
        accountant = get_user_model().objects.create_user(username="limited-ca", password="test-pass")
        membership = Membership.objects.create(
            user=accountant, company=self.company, role=Membership.Role.ACCOUNTANT,
            permissions=["approvals"], approval_limit=Decimal("100.00"),
        )
        voucher = self.draft(actor=self.admin, centre=self.ho, amount="101.00")
        with self.assertRaises(PermissionDenied):
            post_voucher(voucher_id=voucher.id, actor=membership.user)
        self.assertEqual(GLEntry.objects.count(), 0)

    def test_locked_financial_year_blocks_backdated_voucher(self):
        FinancialYear.objects.create(
            company=self.company, start_date=date(2026, 4, 1), end_date=date(2027, 3, 31), is_locked=True
        )
        with self.assertRaises(ValidationError):
            self.draft(actor=self.admin, centre=self.ho, amount="100.00")
        self.assertEqual(Voucher.objects.count(), 0)

    def test_cash_payment_cannot_exceed_live_bank_balance(self):
        voucher = create_draft(
            company=self.company, actor=self.staff, voucher_type="PAY",
            voucher_date=date(2026, 4, 1), cost_centre=self.factory,
            narration="Supplier payment",
            lines=[
                {"account_code": "3000", "debit": "50.00", "credit": "0"},
                {"account_code": "1000", "debit": "0", "credit": "50.00"},
            ],
        )
        with self.assertRaises(ValidationError):
            post_voucher(voucher_id=voucher.id, actor=self.admin)
        self.assertEqual(GLEntry.objects.count(), 0)

    def test_fifo_allocation_changes_stock_only_when_balanced_voucher_posts(self):
        extra_accounts = [
            ("1100", "Receivables", "ASSET"), ("1200", "Inventory", "ASSET"),
            ("2200", "GST Payable", "LIABILITY"), ("4000", "Sales", "INCOME"),
            ("5300", "COGS", "EXPENSE"),
        ]
        for code, name, kind in extra_accounts:
            Account.objects.create(company=self.company, code=code, name=name, account_type=kind)
        item = InventoryItem.objects.create(
            company=self.company, sku="ITEM-1", name="Test item", created_by=self.staff
        )
        lot = InventoryLot.objects.create(
            company=self.company, item=item, lot_number="LOT-1",
            received_date=date(2026, 1, 1), available_quantity=Decimal("2.000"),
            unit_cost=Decimal("5.0000"), created_by=self.staff,
        )
        voucher = create_draft(
            company=self.company, actor=self.staff, voucher_type="SAL",
            voucher_date=date(2026, 4, 1), cost_centre=self.factory,
            narration="FIFO sale", metadata={"item_id": item.id, "quantity": "1", "stock_direction": "OUT"},
            gross_amount="22", base_amount="20", tax_amount="2",
            lines=[
                {"account_code": "1100", "debit": "22", "credit": "0"},
                {"account_code": "4000", "debit": "0", "credit": "20"},
                {"account_code": "2200", "debit": "0", "credit": "2"},
                {"account_code": "5300", "debit": "5", "credit": "0"},
                {"account_code": "1200", "debit": "0", "credit": "5"},
            ],
            lot_allocations=[{"lot_id": lot.id, "quantity": "1", "direction": "OUT"}],
        )
        self.assertEqual(GLEntry.objects.count(), 0)
        self.assertEqual(lot.available_quantity, Decimal("2.000"))
        post_voucher(voucher_id=voucher.id, actor=self.admin)
        lot.refresh_from_db()
        self.assertEqual(lot.available_quantity, Decimal("1.000"))
        self.assertEqual(voucher.stock_movements.count(), 1)
        self.assertEqual(ledger_totals(self.company)["variance"], Decimal("0.00"))

    def test_fifo_posting_failure_rolls_back_gl_and_stock(self):
        Account.objects.create(company=self.company, code="1100", name="Receivables", account_type="ASSET")
        Account.objects.create(company=self.company, code="1200", name="Inventory", account_type="ASSET")
        Account.objects.create(company=self.company, code="4000", name="Sales", account_type="INCOME")
        item = InventoryItem.objects.create(
            company=self.company, sku="ITEM-2", name="Test item", created_by=self.staff
        )
        lot = InventoryLot.objects.create(
            company=self.company, item=item, lot_number="LOT-2",
            received_date=date(2026, 1, 1), available_quantity=Decimal("0.500"),
            unit_cost=Decimal("2.0000"), created_by=self.staff,
        )
        voucher = create_draft(
            company=self.company, actor=self.staff, voucher_type="SAL",
            voucher_date=date(2026, 4, 1), cost_centre=self.factory, narration="Overdraw lot",
            metadata={"item_id": item.id, "quantity": "1", "stock_direction": "OUT"},
            lines=[
                {"account_code": "1100", "debit": "10", "credit": "0"},
                {"account_code": "4000", "debit": "0", "credit": "10"},
            ],
            lot_allocations=[{"lot_id": lot.id, "quantity": "1", "direction": "OUT"}],
        )
        with self.assertRaises(ValidationError):
            post_voucher(voucher_id=voucher.id, actor=self.admin)
        lot.refresh_from_db()
        self.assertEqual(lot.available_quantity, Decimal("0.500"))
        self.assertEqual(GLEntry.objects.count(), 0)

    def test_purchase_bill_creates_distinct_lot_that_moves_on_approval(self):
        for code, name, kind in [
            ("1200", "Inventory", "ASSET"), ("2100", "Payables", "LIABILITY"),
            ("1310", "CGST Input", "ASSET"), ("1320", "SGST Input", "ASSET"),
        ]:
            Account.objects.create(company=self.company, code=code, name=name, account_type=kind)
        item = InventoryItem.objects.create(
            company=self.company, sku="PUR-1", name="Purchased item", created_by=self.staff
        )
        supplier = Party.objects.create(
            company=self.company, party_type="SUPPLIER", name="Supplier One", created_by=self.staff
        )
        client = APIClient()
        client.force_authenticate(self.staff)
        response = client.post(f"/api/companies/{self.company.id}/lots/", {
            "voucher_type": "PUR", "party_id": supplier.id, "item_id": item.id,
            "lot_number": "PUR-LOT-1", "received_date": "2026-04-10",
            "quantity": "2", "unit_cost": "5.00", "tax_amount": "1.00",
            "tax_lines": [
                {"account_code": "1310", "amount": "0.50"},
                {"account_code": "1320", "amount": "0.50"},
            ],
            "cost_centre": "FACTORY",
        }, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        lot = InventoryLot.objects.get(pk=response.json()["lot_id"])
        voucher = Voucher.objects.get(pk=response.json()["voucher_id"])
        self.assertEqual(voucher.voucher_type, Voucher.VoucherType.PURCHASE)
        self.assertEqual(lot.available_quantity, Decimal("0.000"))
        self.assertEqual(GLEntry.objects.count(), 0)
        post_voucher(voucher_id=voucher.id, actor=self.admin)
        lot.refresh_from_db()
        self.assertEqual(lot.available_quantity, Decimal("2.000"))
        self.assertEqual(ledger_totals(self.company)["variance"], Decimal("0.00"))

    def test_salary_sheet_creates_balanced_drafts_without_zero_lines_or_gl(self):
        for code, name, kind, is_cash in [
            ("1010", "Cash", "ASSET", True), ("1400", "Staff Advances", "ASSET", False),
            ("2200", "Tax payable", "LIABILITY", False), ("5200", "Wages", "EXPENSE", False),
        ]:
            Account.objects.create(
                company=self.company, code=code, name=name, account_type=kind, is_cash_or_bank=is_cash
            )
        worker = Party.objects.create(
            company=self.company, party_type="WORKER", name="Worker One", created_by=self.staff
        )
        client = APIClient()
        client.force_authenticate(self.staff)
        response = client.post(f"/api/companies/{self.company.id}/payroll/", {
            "period_start": "2026-04-01", "period_end": "2026-04-30",
            "cost_centre": "FACTORY", "pay_from_account": "1010",
            "workers": [{
                "worker_id": worker.id, "gross_amount": "100.00",
                "tax_amount": "10.00", "other_cuts": "15.00",
            }],
        }, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        line = PayrollLine.objects.get()
        voucher = line.paid_voucher
        self.assertEqual(voucher.status, Voucher.Status.DRAFT)
        self.assertEqual(voucher.lines.count(), 4)
        self.assertEqual(sum(row.debit for row in voucher.lines.all()), Decimal("100.00"))
        self.assertEqual(sum(row.credit for row in voucher.lines.all()), Decimal("100.00"))
        self.assertFalse(voucher.lines.filter(debit=0, credit=0).exists())
        self.assertEqual(GLEntry.objects.count(), 0)

    def test_company_backup_restore_round_trip_preserves_company_membership(self):
        self.company.code = "TEST01"
        self.company.save(update_fields=["code"])
        Account.objects.create(company=self.company, code="1500", name="Fixed Assets", account_type="ASSET")
        partner = CompanyPartner.objects.create(
            company=self.company, partner_name="Backup Partner", share_percentage=Decimal("40.00")
        )
        contribution_voucher = self.draft(actor=self.admin, centre=self.ho, amount="50.00")
        CapitalContribution.objects.create(partner=partner, voucher=contribution_voucher, amount=Decimal("50.00"))
        asset_voucher = create_draft(
            company=self.company, actor=self.admin, voucher_type="JRN",
            voucher_date=date(2026, 4, 2), cost_centre=self.ho, narration="Asset register backup",
            lines=[
                {"account_code": "1500", "debit": "75.00", "credit": "0"},
                {"account_code": "1000", "debit": "0", "credit": "75.00"},
            ],
        )
        FixedAsset.objects.create(
            company=self.company, voucher=asset_voucher, cost_centre=self.ho,
            asset_name="Backup machine", category="Machinery", purchase_value=Decimal("75.00"),
            depreciation_rate=Decimal("10.00"), purchase_date=date(2026, 4, 2),
        )
        client = APIClient()
        client.force_authenticate(self.admin)
        backup = client.get(f"/api/companies/{self.company.id}/backup/")
        self.assertEqual(backup.status_code, 200, backup.content)
        uploaded = SimpleUploadedFile("company.json", backup.content, content_type="application/json")
        restored = client.post(f"/api/companies/{self.company.id}/restore/", {"file": uploaded}, format="multipart")
        self.assertEqual(restored.status_code, 200, restored.content)
        self.assertTrue(Membership.objects.filter(
            company=self.company, user=self.admin, role=Membership.Role.ADMIN, active=True
        ).exists())
        self.assertEqual(CompanyPartner.objects.filter(company=self.company).count(), 1)
        self.assertEqual(CapitalContribution.objects.filter(partner__company=self.company).count(), 1)
        self.assertEqual(FixedAsset.objects.filter(company=self.company).count(), 1)


class DemoSignupApiTests(TestCase):
    def test_signup_creates_company_with_zero_opening_ledger(self):
        response = APIClient().post("/api/auth/signup/", {
            "username": "newadmin", "email": "newadmin@example.com",
            "password": "New-Strong-Passphrase-2030!",
            "name": "UnitBiz Test Inc", "code": "UBTEST",
            "country": "Canada", "currency": "CAD", "tax_regime": "HST_VAT",
            "numbering_format": "INTERNATIONAL", "fy_start_month": "1",
        }, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        company = Company.objects.get(code="UBTEST")
        self.assertEqual(company.gl_entries.count(), 0)
        self.assertEqual(company.cost_centres.count(), 3)
        self.assertEqual(company.accounts.count(), 26)
        self.assertTrue(company.accounts.get(code="1005").is_restricted)
        self.assertFalse(company.accounts.get(code="1000").is_restricted)

    def test_request_company_access_is_queued_for_admin_review(self):
        company = Company.objects.create(
            name="Access Request Test", code="ACCESS1", country="India", currency="INR", tax_regime="GST"
        )
        CostCentre.objects.create(company=company, code="TRADING", name="Trading")
        response = APIClient().post("/api/auth/request-access/", {
            "company_code": "access1", "username": "newstaff", "email": "newstaff@example.com",
            "password": "New-Strong-Passphrase-2031!", "cost_centre": "TRADING",
        }, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        signup = PendingSignup.objects.get(company=company)
        self.assertEqual(signup.status, PendingSignup.Status.PENDING)
        self.assertEqual(signup.requested_cost_centre.code, "TRADING")
        self.assertNotEqual(signup.password_hash, "New-Strong-Passphrase-2031!")
        admin = get_user_model().objects.create_user(username="company-admin", password="test-pass")
        Membership.objects.create(user=admin, company=company, role=Membership.Role.ADMIN)
        client = APIClient()
        client.force_authenticate(admin)
        reviewed = client.post(
            f"/api/companies/{company.id}/signups/{signup.id}/review/",
            {"action": "APPROVE"}, format="json",
        )
        self.assertEqual(reviewed.status_code, 200, reviewed.content)
        created_user = get_user_model().objects.get(username="newstaff")
        self.assertTrue(Membership.objects.filter(
            user=created_user, company=company, default_cost_centre=signup.requested_cost_centre
        ).exists())

    def test_staff_api_cannot_change_assigned_cost_centre(self):
        user_model = get_user_model()
        staff = user_model.objects.create_user(username="lockedstaff", password="test-pass")
        company = Company.objects.create(name="API Test", country="India", currency="INR", tax_regime="GST")
        factory = CostCentre.objects.create(company=company, code="FACTORY", name="Factory")
        CostCentre.objects.create(company=company, code="HO", name="Head Office")
        Membership.objects.create(
            user=staff, company=company, role="STAFF",
            default_cost_centre=factory, permissions=["capital"],
        )
        Account.objects.create(company=company, code="1000", name="Bank", account_type="ASSET")
        Account.objects.create(company=company, code="3000", name="Capital", account_type="EQUITY")
        client = APIClient()
        client.force_authenticate(staff)
        response = client.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "CAP", "date": "2026-04-01", "cost_centre": "HO",
            "narration": "Staff draft",
            "lines": [
                {"account_code": "1000", "debit": "25.00", "credit": "0"},
                {"account_code": "3000", "debit": "0", "credit": "25.00"},
            ],
        }, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        voucher = Voucher.objects.get(pk=response.json()["id"])
        self.assertEqual(voucher.cost_centre, factory)
        self.assertEqual(voucher.number, "TMP-CAP-0001")
        self.assertEqual(GLEntry.objects.filter(company=company).count(), 0)


class JwtAndCapitalRegisterApiTests(TestCase):
    def setUp(self):
        from django.core.cache import cache
        cache.clear()  # login throttle counters outlive each test
        user_model = get_user_model()
        self.admin = user_model.objects.create_user(username="register-admin", password="Strong-test-pass-2026!")
        self.company = Company.objects.create(
            name="Register Test", code="REGTEST", country="India", currency="INR", tax_regime="GST"
        )
        self.centres = {
            code: CostCentre.objects.create(company=self.company, code=code, name=name)
            for code, name in [("HO", "Head Office"), ("TRADING", "Trading"), ("FACTORY", "Factory")]
        }
        Membership.objects.create(user=self.admin, company=self.company, role=Membership.Role.ADMIN)
        for code, name, kind, is_bank in [
            ("1000", "Bank", "ASSET", True), ("1010", "Cash", "ASSET", True),
            ("1100", "Receivables", "ASSET", False), ("1200", "Inventory", "ASSET", False),
            ("1500", "Fixed Assets", "ASSET", False), ("2000", "Loans Payable", "LIABILITY", False),
            ("2100", "Payables", "LIABILITY", False), ("3000", "Partner Capital", "EQUITY", False),
        ]:
            Account.objects.create(
                company=self.company, code=code, name=name, account_type=kind, is_cash_or_bank=is_bank,
            )

    def authenticated_client(self):
        client = APIClient()
        response = client.post("/api/auth/login/", {
            "username": "register-admin", "password": "Strong-test-pass-2026!",
        }, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
        return client

    def test_jwt_authenticates_all_company_rbac_routes_and_missing_token_is_401(self):
        path = f"/api/ledger/companies/{self.company.id}"
        anonymous = APIClient()
        self.assertEqual(anonymous.get(f"{path}/users/").status_code, 401)
        login = APIClient().post("/api/auth/login/", {
            "username": "register-admin", "password": "Strong-test-pass-2026!",
        }, format="json")
        refreshed = APIClient().post("/api/token/refresh/", {
            "refresh": login.json()["refresh"],
        }, format="json")
        self.assertEqual(refreshed.status_code, 200, refreshed.content)
        self.assertIn("access", refreshed.json())
        client = self.authenticated_client()
        self.assertEqual(client.get(f"{path}/users/").status_code, 200)
        self.assertEqual(client.get(f"{path}/approval-limits/").status_code, 200)
        self.assertEqual(client.get(f"{path}/signups/").status_code, 200)
        self.assertEqual(client.get(f"{path}/cross-company-access/").status_code, 200)

    def test_admin_register_entries_post_with_permanent_numbers_and_balanced_ledger(self):
        client = self.authenticated_client()
        contribution = client.post(f"/api/companies/{self.company.id}/capital-register/", {
            "action": "partner_contribution", "partner_name": "Manish Patel",
            "share_percentage": "60", "amount": "2500.00", "bank_account": "1000",
            "capital_account": "3000", "voucher_date": "2026-04-01",
            "cost_centre": "HO", "narration": "Verified partner contribution",
        }, format="json")
        self.assertEqual(contribution.status_code, 201, contribution.content)
        record = CapitalContribution.objects.get()
        self.assertEqual(record.partner.partner_name, "Manish Patel")
        self.assertEqual(record.partner.share_percentage, Decimal("60"))
        self.assertEqual(record.voucher.status, Voucher.Status.POSTED)
        self.assertEqual(record.voucher.number, "#CAP-0001")
        self.assertEqual(record.voucher.lines.count(), 2)
        self.assertEqual(GLEntry.objects.filter(company=self.company, voucher=record.voucher).count(), 2)

        asset = client.post(f"/api/companies/{self.company.id}/capital-register/", {
            "action": "fixed_asset", "asset_name": "Factory Computer", "category": "Computers",
            "purchase_value": "5000.00", "depreciation_rate": "20", "asset_account": "1500",
            "bank_account": "3000", "voucher_date": "2026-04-02", "cost_centre": "FACTORY",
            "narration": "Approved asset opening value",
        }, format="json")
        self.assertEqual(asset.status_code, 201, asset.content)
        fixed_asset = FixedAsset.objects.get()
        self.assertEqual(fixed_asset.cost_centre.code, "FACTORY")
        self.assertEqual(fixed_asset.voucher.status, Voucher.Status.POSTED)
        self.assertEqual(fixed_asset.voucher.number, "#AST-0001")
        self.assertEqual(GLEntry.objects.filter(company=self.company, voucher=fixed_asset.voucher).count(), 2)

        opening = client.post(f"/api/companies/{self.company.id}/capital-register/", {
            "action": "opening_balance", "entry_type": "LOAN_PAYABLE", "reference": "Equipment lender",
            "amount": "1000.00", "debit_account": "1000", "credit_account": "2000",
            "voucher_date": "2026-04-03", "cost_centre": "HO", "narration": "Verified opening loan",
        }, format="json")
        self.assertEqual(opening.status_code, 201, opening.content)
        opening_voucher = Voucher.objects.get(metadata__entry_kind="LOAN_PAYABLE")
        self.assertEqual(opening_voucher.status, Voucher.Status.POSTED)
        self.assertEqual(opening_voucher.number, "#OPN-0001")
        self.assertEqual(GLEntry.objects.filter(company=self.company).count(), 6)
        register = client.get(f"/api/companies/{self.company.id}/capital-register/")
        self.assertEqual(register.status_code, 200, register.content)
        self.assertEqual(len(register.json()["contributions"]), 1)
        self.assertEqual(len(register.json()["assets"]), 1)
        self.assertEqual(register.json()["contributions"][0]["status"], Voucher.Status.POSTED)
        self.assertEqual(register.json()["assets"][0]["status"], Voucher.Status.POSTED)

    def test_admin_register_posting_failure_rolls_back_temporary_voucher(self):
        client = self.authenticated_client()
        failed = client.post(f"/api/companies/{self.company.id}/capital-register/", {
            "action": "fixed_asset", "asset_name": "Unfunded Vehicle", "category": "Vehicles",
            "purchase_value": "5000.00", "depreciation_rate": "20", "asset_account": "1500",
            "bank_account": "1000", "voucher_date": "2026-04-02", "cost_centre": "FACTORY",
            "narration": "Insufficient bank balance",
        }, format="json")
        self.assertEqual(failed.status_code, 400, failed.content)
        self.assertFalse(Voucher.objects.filter(company=self.company, metadata__entry_kind="fixed_asset").exists())
        self.assertFalse(FixedAsset.objects.filter(company=self.company).exists())
        self.assertEqual(GLEntry.objects.filter(company=self.company).count(), 0)

    def test_staff_cannot_use_executive_cross_company_access(self):
        staff = get_user_model().objects.create_user(username="locked-staff", password="Strong-test-pass-2026!")
        Membership.objects.create(
            user=staff, company=self.company, role=Membership.Role.STAFF,
            default_cost_centre=self.centres["FACTORY"],
        )
        client = APIClient()
        response = client.post("/api/auth/login/", {
            "username": "locked-staff", "password": "Strong-test-pass-2026!",
        }, format="json")
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
        denied = client.get(f"/api/companies/{self.company.id}/cross-company-access/")
        self.assertEqual(denied.status_code, 403)

    def test_staff_membership_cannot_be_granted_to_a_second_company(self):
        staff = get_user_model().objects.create_user(username="one-company-staff", password="Strong-test-pass-2026!")
        Membership.objects.create(
            user=staff, company=self.company, role=Membership.Role.STAFF,
            default_cost_centre=self.centres["FACTORY"],
        )
        other = Company.objects.create(
            name="Second Company", code="SECOND1", country="India", currency="INR", tax_regime="GST"
        )
        CostCentre.objects.create(company=other, code="HO", name="Head Office")
        Membership.objects.create(user=self.admin, company=other, role=Membership.Role.ADMIN)
        client = self.authenticated_client()
        response = client.post(f"/api/companies/{other.id}/users/", {
            "username": "one-company-staff", "full_name": "Staff Person",
            "email": "staff@example.com", "role": "STAFF",
            "cost_centre": "HO", "temporary_password": "UB@ABCD",
            "permissions": ["selling"],
        }, format="json")
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(Membership.objects.filter(user=staff, active=True).count(), 1)

    def test_role_approval_limit_is_enforced_during_posting(self):
        admin_client = self.authenticated_client()
        saved = admin_client.post(f"/api/companies/{self.company.id}/approval-limits/", {
            "limits": {"MANAGER": "25000", "GM": "100000", "CEO": "500000", "CA": "0"},
        }, format="json")
        self.assertEqual(saved.status_code, 200, saved.content)
        ca = get_user_model().objects.create_user(username="limited-ca", password="Strong-test-pass-2026!")
        Membership.objects.create(user=ca, company=self.company, role=Membership.Role.CA, permissions=["approvals"])
        voucher = create_draft(
            company=self.company, actor=self.admin, voucher_type="CAP",
            voucher_date=date(2026, 4, 1), cost_centre=self.centres["HO"], narration="Test approval threshold",
            lines=[
                {"account_code": "1000", "debit": "50", "credit": "0"},
                {"account_code": "3000", "debit": "0", "credit": "50"},
            ],
        )
        ca_client = APIClient()
        ca_client.force_authenticate(ca)
        response = ca_client.post(f"/api/vouchers/{voucher.id}/approve/", {}, format="json")
        self.assertEqual(response.status_code, 403, response.content)

    def test_admin_profile_updates_immediately_and_staff_queues_for_approval(self):
        admin_client = self.authenticated_client()
        bad_phone = admin_client.put(f"/api/auth/profile/?company_id={self.company.id}", {
            "full_name": "Chief Admin",
            "phone": "12345",
            "email": "chief@example.com",
        }, format="json")
        self.assertEqual(bad_phone.status_code, 400)

        admin_res = admin_client.put(f"/api/auth/profile/?company_id={self.company.id}", {
            "full_name": "Chief Admin",
            "phone": "9876543210",
            "email": "chief@example.com",
            "address": "HQ Tower, Mumbai",
        }, format="json")
        self.assertEqual(admin_res.status_code, 200, admin_res.content)
        self.assertFalse(admin_res.json()["pending_approval"])
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.first_name, "Chief")
        self.assertEqual(self.admin.last_name, "Admin")
        self.assertEqual(self.admin.email, "chief@example.com")

        staff = get_user_model().objects.create_user(username="profile-staff", password="Strong-test-pass-2026!")
        Membership.objects.create(
            user=staff, company=self.company, role=Membership.Role.STAFF,
            default_cost_centre=self.centres["FACTORY"],
        )
        staff_client = APIClient()
        staff_client.force_authenticate(staff)
        staff_res = staff_client.put(f"/api/auth/profile/?company_id={self.company.id}", {
            "full_name": "Factory Lead",
            "phone": "9999900000",
            "email": "factory.lead@example.com",
            "address": "Plant 2, Pune",
        }, format="json")
        self.assertEqual(staff_res.status_code, 200, staff_res.content)
        self.assertTrue(staff_res.json()["pending_approval"])
        staff.refresh_from_db()
        self.assertNotEqual(staff.first_name, "Factory")

        queue = admin_client.get(f"/api/companies/{self.company.id}/signups/")
        self.assertEqual(queue.status_code, 200)
        pending_items = [item for item in queue.json() if item["request_type"] == "PROFILE_UPDATE"]
        self.assertEqual(len(pending_items), 1)
        approve = admin_client.post(
            f"/api/companies/{self.company.id}/signups/{pending_items[0]['id']}/review/",
            {"action": "APPROVE"},
            format="json",
        )
        self.assertEqual(approve.status_code, 200, approve.content)
        staff.refresh_from_db()
        self.assertEqual(staff.first_name, "Factory")
        self.assertEqual(staff.last_name, "Lead")
        self.assertEqual(staff.email, "factory.lead@example.com")
        staff_member = Membership.objects.get(user=staff, company=self.company)
        self.assertEqual(staff_member.phone_number, "9999900000")
        self.assertEqual(staff_member.address, "Plant 2, Pune")

        # Verify PATCH /users/<user_id>/ enforces 10-digit / +91|+1 phone and saves email & address
        bad_patch = admin_client.patch(f"/api/companies/{self.company.id}/users/{staff.id}/", {
            "phone": "+44 9999900000",
        }, format="json")
        self.assertEqual(bad_patch.status_code, 400)
        good_patch = admin_client.patch(f"/api/companies/{self.company.id}/users/{staff.id}/", {
            "role": "STAFF",
            "cost_centre": "FACTORY",
            "phone": "+91 9876501234",
            "email": "updated.lead@example.com",
            "address": "Unit 4 Industrial Estate, Ahmedabad",
            "permissions": ["buying", "stock"],
        }, format="json")
        self.assertEqual(good_patch.status_code, 200, good_patch.content)
        self.assertEqual(good_patch.json()["phone"], "+91 9876501234")
        self.assertEqual(good_patch.json()["email"], "updated.lead@example.com")
        self.assertEqual(good_patch.json()["address"], "Unit 4 Industrial Estate, Ahmedabad")

    def test_change_password_and_gl_capital_status_and_reports_bifurcation(self):
        client = self.authenticated_client()
        bad_pw = client.post("/api/auth/change-password/", {
            "current_password": "wrong-password",
            "new_password": "NewStrongPass#2026",
        }, format="json")
        self.assertEqual(bad_pw.status_code, 400)
        good_pw = client.post("/api/auth/change-password/", {
            "current_password": "Strong-test-pass-2026!",
            "new_password": "NewStrongPass#2026",
        }, format="json")
        self.assertEqual(good_pw.status_code, 200, good_pw.content)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.check_password("NewStrongPass#2026"))

        # Post a capital contribution and ensure GL returns POSTED (never UNPAID)
        cap = client.post(f"/api/companies/{self.company.id}/capital-register/", {
            "action": "partner_contribution",
            "partner_name": "Partner A",
            "share_percentage": "100",
            "amount": "50000.00",
            "bank_account": "1000",
            "capital_account": "3000",
            "voucher_date": "2026-04-01",
            "cost_centre": "HO",
            "narration": "Initial capital",
        }, format="json")
        self.assertEqual(cap.status_code, 201, cap.content)
        gl_all = client.get(f"/api/companies/{self.company.id}/ledger/")
        self.assertEqual(gl_all.status_code, 200)
        self.assertTrue(all(row["payment_status"] == "POSTED" for row in gl_all.json()["entries"]))
        gl_unpaid = client.get(f"/api/companies/{self.company.id}/ledger/?payment_status=UNPAID")
        self.assertEqual(gl_unpaid.status_code, 200)
        self.assertEqual(len(gl_unpaid.json()["entries"]), 0)

        rep = client.get(f"/api/companies/{self.company.id}/reports/?view=reports")
        self.assertEqual(rep.status_code, 200)
        body = rep.json()
        self.assertIn("pnl_accounts", body)
        self.assertIn("cost_centre_pnl", body)
        self.assertGreaterEqual(len(body["cost_centre_pnl"]), 2)


class FullBusinessCycleE2ETest(TestCase):
    def _setup_company_and_roles(self, code="E2EIND", username_prefix="e2e"):
        signup = APIClient().post("/api/auth/signup/", {
            "username": f"{username_prefix}_admin",
            "email": f"{username_prefix}_admin@example.com",
            "password": "Strong-E2E-Password-2026!",
            "name": f"{code} Industries Ltd",
            "code": code,
            "country": "India",
            "currency": "INR",
            "tax_regime": "GST",
            "numbering_format": "INDIAN",
            "fy_start_month": "4",
        }, format="json")
        self.assertEqual(signup.status_code, 201, signup.content)
        company = Company.objects.get(code=code)
        centres = {cc.code: cc for cc in company.cost_centres.all()}
        user_model = get_user_model()
        admin = user_model.objects.get(username=f"{username_prefix}_admin")
        factory_staff = user_model.objects.create_user(username=f"{username_prefix}_factory_staff", password="Strong-E2E-Password-2026!")
        sales_staff = user_model.objects.create_user(username=f"{username_prefix}_sales_staff", password="Strong-E2E-Password-2026!")
        accountant = user_model.objects.create_user(username=f"{username_prefix}_accountant", password="Strong-E2E-Password-2026!")

        Membership.objects.create(
            user=factory_staff, company=company, role=Membership.Role.STAFF,
            default_cost_centre=centres["FACTORY"],
            permissions=["buying", "suppliers", "stock", "stock_ledger", "production", "petty_cash"],
        )
        Membership.objects.create(
            user=sales_staff, company=company, role=Membership.Role.STAFF,
            default_cost_centre=centres["TRADING"],
            permissions=["selling", "customers", "returns", "stock", "stock_ledger"],
        )
        Membership.objects.create(
            user=accountant, company=company, role=Membership.Role.ACCOUNTANT,
            approval_limit=Decimal("500000.00"),
            permissions=["approvals", "petty_cash", "payments", "ledger", "reports", "tax", "stock_ledger"],
        )

        def auth_as(u):
            c = APIClient()
            res = c.post("/api/auth/login/", {"username": u.username, "password": "Strong-E2E-Password-2026!"}, format="json")
            self.assertEqual(res.status_code, 200, res.content)
            c.credentials(HTTP_AUTHORIZATION=f"Bearer {res.json()['access']}")
            return c

        return admin, company, auth_as(admin), auth_as(accountant), auth_as(sales_staff), auth_as(factory_staff), centres

    def test_full_maker_checker_business_cycle_and_accounting_invariants(self):
        # 0. Sign up company with clean 0.00 opening balance
        admin, company, admin_c, acc_c, sales_c, factory_c, _ = self._setup_company_and_roles()

        # 1. Admin posts Partner Capital (#CAP-0001 = 100,000) + Fixed Asset (#AST-0001 = 20,000)
        cap_res = admin_c.post(f"/api/companies/{company.id}/capital-register/", {
            "action": "partner_contribution",
            "partner_name": "Founder Partner",
            "share_percentage": "100",
            "amount": "100000.00",
            "bank_account": "1000",
            "capital_account": "3000",
            "voucher_date": "2026-04-01",
            "cost_centre": "HO",
            "narration": "Initial capital",
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-cap-1")
        self.assertEqual(cap_res.status_code, 201, cap_res.content)
        self.assertEqual(cap_res.json()["number"], "#CAP-0001")

        ast_res = admin_c.post(f"/api/companies/{company.id}/capital-register/", {
            "action": "fixed_asset",
            "asset_name": "CNC Machine",
            "category": "Machinery",
            "depreciation_rate": "10",
            "purchase_value": "20000.00",
            "bank_account": "1000",
            "asset_account": "1500",
            "voucher_date": "2026-04-02",
            "cost_centre": "HO",
            "narration": "Factory CNC purchase",
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-ast-1")
        self.assertEqual(ast_res.status_code, 201, ast_res.content)
        self.assertEqual(ast_res.json()["number"], "#AST-0001")

        # 2. factory_staff creates items, supplier, and TMP-PUR-0001 / TMP-PUR-0002
        rm_res = factory_c.post(f"/api/companies/{company.id}/items/", {
            "sku": "RM-01", "name": "Steel Sheet", "unit": "Kg", "batch_specs": "Grade 304",
        }, format="json")
        self.assertEqual(rm_res.status_code, 201, rm_res.content)
        rm_id = rm_res.json()["id"]

        fg_res = factory_c.post(f"/api/companies/{company.id}/items/", {
            "sku": "FG-01", "name": "Finished Panel", "unit": "Nos", "batch_specs": "Standard",
        }, format="json")
        self.assertEqual(fg_res.status_code, 201, fg_res.content)
        fg_id = fg_res.json()["id"]

        sup_res = factory_c.post(f"/api/companies/{company.id}/parties/", {
            "party_type": "SUPPLIER", "name": "Vendor A", "tax_id": "24AAAAA0000A1Z5",
        }, format="json")
        self.assertEqual(sup_res.status_code, 201, sup_res.content)
        sup_id = sup_res.json()["id"]

        pur1 = factory_c.post(f"/api/companies/{company.id}/lots/", {
            "voucher_type": "PUR", "party_id": sup_id, "item_id": rm_id,
            "lot_number": "LOT-001", "received_date": "2026-04-03",
            "quantity": "10", "unit_cost": "100.00", "tax_amount": "180.00",
            "tax_lines": [
                {"account_code": "1310", "amount": "90.00"},
                {"account_code": "1320", "amount": "90.00"},
            ],
            "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-pur-1")
        self.assertEqual(pur1.status_code, 201, pur1.content)
        self.assertEqual(pur1.json()["number"], "TMP-PUR-0001")

        # Duplicate Idempotency-Key must be blocked
        dup_pur = factory_c.post(f"/api/companies/{company.id}/lots/", {
            "voucher_type": "PUR", "party_id": sup_id, "item_id": rm_id,
            "lot_number": "LOT-DUP", "received_date": "2026-04-03",
            "quantity": "10", "unit_cost": "100.00", "tax_amount": "0.00",
            "tax_lines": [], "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-pur-1")
        self.assertEqual(dup_pur.status_code, 400)

        pur2 = factory_c.post(f"/api/companies/{company.id}/lots/", {
            "voucher_type": "PUR", "party_id": sup_id, "item_id": rm_id,
            "lot_number": "LOT-002", "received_date": "2026-04-04",
            "quantity": "10", "unit_cost": "120.00", "tax_amount": "0.00",
            "tax_lines": [], "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-pur-2")
        self.assertEqual(pur2.status_code, 201, pur2.content)
        self.assertEqual(pur2.json()["number"], "TMP-PUR-0002")

        gl_before_pur = GLEntry.objects.filter(company=company).count()
        self.assertEqual(InventoryLot.objects.get(pk=pur1.json()["lot_id"]).available_quantity, Decimal("0.000"))

        # Accountant approves both purchases
        app_pur1 = acc_c.post(f"/api/vouchers/{pur1.json()['voucher_id']}/approve/", {}, format="json")
        self.assertEqual(app_pur1.status_code, 200, app_pur1.content)
        self.assertEqual(app_pur1.json()["number"], "#PUR-0001")
        app_pur2 = acc_c.post(f"/api/vouchers/{pur2.json()['voucher_id']}/approve/", {}, format="json")
        self.assertEqual(app_pur2.status_code, 200, app_pur2.content)
        self.assertEqual(app_pur2.json()["number"], "#PUR-0002")

        # Anti-double-approval guard: re-approving #PUR-0001 fails with 400 and adds zero GL rows
        gl_after_pur = GLEntry.objects.filter(company=company).count()
        self.assertGreater(gl_after_pur, gl_before_pur)
        reapprove = acc_c.post(f"/api/vouchers/{pur1.json()['voucher_id']}/approve/", {}, format="json")
        self.assertEqual(reapprove.status_code, 400)
        self.assertEqual(GLEntry.objects.filter(company=company).count(), gl_after_pur)

        # Rejected voucher cannot be approved later
        rej_draft = factory_c.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "EXP", "date": "2026-04-05", "cost_centre": "FACTORY",
            "narration": "To reject", "gross_amount": "10", "base_amount": "10",
            "lines": [
                {"account_code": "5100", "debit": "10.00", "credit": "0"},
                {"account_code": "1000", "debit": "0", "credit": "10.00"},
            ],
        }, format="json")
        self.assertEqual(rej_draft.status_code, 201)
        rej_res = acc_c.post(f"/api/vouchers/{rej_draft.json()['id']}/reject/", {}, format="json")
        self.assertEqual(rej_res.status_code, 200)
        self.assertEqual(rej_res.json()["status"], "REJECTED")
        self.assertEqual(acc_c.post(f"/api/vouchers/{rej_draft.json()['id']}/approve/", {}, format="json").status_code, 400)

        # 3. Factory BOM consumes 8 units of LOT-001 and produces 4 units of FG-LOT-01 (unit cost = 200)
        bom_res = factory_c.post(f"/api/companies/{company.id}/boms/", {
            "code": "BOM-01", "name": "Panel BOM", "output_item_id": fg_id,
            "cost_centre": "FACTORY",
            "lines": [{"item_id": rm_id, "quantity": "2"}],
        }, format="json")
        self.assertEqual(bom_res.status_code, 201, bom_res.content)
        order_res = factory_c.post(f"/api/companies/{company.id}/production-orders/", {
            "bom_id": bom_res.json()["id"], "order_number": "PO-001",
            "output_lot": "FG-LOT-01", "output_quantity": "4",
            "materials": [{"lot_id": pur1.json()["lot_id"], "quantity": "8"}],
            "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-prod-1")
        self.assertEqual(order_res.status_code, 201, order_res.content)
        app_prod = acc_c.post(f"/api/vouchers/{order_res.json()['voucher_id']}/approve/", {}, format="json")
        self.assertEqual(app_prod.status_code, 200, app_prod.content)
        fg_lot = InventoryLot.objects.get(company=company, lot_number="FG-LOT-01")
        self.assertEqual(fg_lot.available_quantity, Decimal("4.000"))
        self.assertEqual(InventoryLot.objects.get(pk=pur1.json()["lot_id"]).available_quantity, Decimal("2.000"))

        # 4. sales_staff (locked to TRADING) creates TMP-INV-0001 selling 2 units of FG-LOT-01 @ 500 + 18% GST
        cust_res = sales_c.post(f"/api/companies/{company.id}/parties/", {
            "party_type": "CUSTOMER", "name": "Buyer A", "tax_id": "24BBBBB0000B1Z5",
        }, format="json")
        self.assertEqual(cust_res.status_code, 201, cust_res.content)
        cust_id = cust_res.json()["id"]

        inv1 = sales_c.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "SAL", "date": "2026-04-10", "cost_centre": "TRADING",
            "party_id": cust_id, "narration": "Sale of 2 Finished Panels",
            "gross_amount": "1180.00", "base_amount": "1000.00", "tax_amount": "180.00",
            "payment_status": "UNPAID",
            "metadata": {"item_id": fg_id, "quantity": "2", "stock_direction": "OUT"},
            "lot_allocations": [{"lot_id": fg_lot.id, "quantity": "2", "direction": "OUT"}],
            "lines": [
                {"account_code": "1100", "debit": "1180.00", "credit": "0"},
                {"account_code": "4000", "debit": "0", "credit": "1000.00"},
                {"account_code": "2210", "debit": "0", "credit": "90.00"},
                {"account_code": "2220", "debit": "0", "credit": "90.00"},
                {"account_code": "5300", "debit": "400.00", "credit": "0"},
                {"account_code": "1200", "debit": "0", "credit": "400.00"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-inv-1")
        self.assertEqual(inv1.status_code, 201, inv1.content)
        self.assertEqual(inv1.json()["number"], "TMP-INV-0001")
        app_inv1 = acc_c.post(f"/api/vouchers/{inv1.json()['id']}/approve/", {}, format="json")
        self.assertEqual(app_inv1.status_code, 200, app_inv1.content)
        self.assertEqual(app_inv1.json()["number"], "#INV-0001")
        fg_lot.refresh_from_db()
        self.assertEqual(fg_lot.available_quantity, Decimal("2.000"))

        # 5. Credit Note returns 1 unit back to FG-LOT-01 (500 + 90 GST = 590, COGS rev 200)
        ret1 = sales_c.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "RET", "date": "2026-04-12", "cost_centre": "TRADING",
            "party_id": cust_id, "narration": "Credit Note for 1 Panel",
            "gross_amount": "590.00", "base_amount": "500.00", "tax_amount": "90.00",
            "metadata": {"item_id": fg_id, "quantity": "1", "stock_direction": "IN"},
            "lot_allocations": [{"lot_id": fg_lot.id, "quantity": "1", "direction": "IN"}],
            "lines": [
                {"account_code": "4000", "debit": "500.00", "credit": "0"},
                {"account_code": "1100", "debit": "0", "credit": "590.00"},
                {"account_code": "2210", "debit": "45.00", "credit": "0"},
                {"account_code": "2220", "debit": "45.00", "credit": "0"},
                {"account_code": "1200", "debit": "200.00", "credit": "0"},
                {"account_code": "5300", "debit": "0", "credit": "200.00"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-ret-1")
        self.assertEqual(ret1.status_code, 201, ret1.content)
        self.assertEqual(ret1.json()["number"], "TMP-RET-0001")
        app_ret1 = acc_c.post(f"/api/vouchers/{ret1.json()['id']}/approve/", {}, format="json")
        self.assertEqual(app_ret1.status_code, 200, app_ret1.content)
        fg_lot.refresh_from_db()
        self.assertEqual(fg_lot.available_quantity, Decimal("3.000"))

        # 6. Bank -> Cash Contra (20,000), Petty Cash Expense (500 in FACTORY), Salary Sheet (5,000 gross / 500 tax / 4,500 net)
        contra = factory_c.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "PAY", "date": "2026-04-13", "cost_centre": "FACTORY",
            "narration": "Bank to Cash Contra", "gross_amount": "20000.00", "base_amount": "20000.00",
            "metadata": {"is_contra": True},
            "lines": [
                {"account_code": "1010", "debit": "20000.00", "credit": "0"},
                {"account_code": "1000", "debit": "0", "credit": "20000.00"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-contra-1")
        self.assertEqual(contra.status_code, 201, contra.content)
        self.assertEqual(acc_c.post(f"/api/vouchers/{contra.json()['id']}/approve/", {}, format="json").status_code, 200)

        petty = factory_c.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "EXP", "date": "2026-04-14", "cost_centre": "FACTORY",
            "narration": "Factory tea and consumables", "gross_amount": "500.00", "base_amount": "500.00",
            "lines": [
                {"account_code": "5100", "debit": "500.00", "credit": "0"},
                {"account_code": "1010", "debit": "0", "credit": "500.00"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-exp-1")
        self.assertEqual(petty.status_code, 201, petty.content)
        self.assertEqual(acc_c.post(f"/api/vouchers/{petty.json()['id']}/approve/", {}, format="json").status_code, 200)

        worker_res = factory_c.post(f"/api/companies/{company.id}/parties/", {
            "party_type": "WORKER", "name": "Operator One",
        }, format="json")
        self.assertEqual(worker_res.status_code, 201, worker_res.content)
        payrun = factory_c.post(f"/api/companies/{company.id}/payroll/", {
            "period_start": "2026-04-01", "period_end": "2026-04-30",
            "cost_centre": "FACTORY", "pay_from_account": "1010",
            "workers": [{"worker_id": worker_res.json()["id"], "gross_amount": "5000.00", "tax_amount": "500.00", "other_cuts": "0.00"}],
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-sal-1")
        self.assertEqual(payrun.status_code, 201, payrun.content)
        pay_sal = acc_c.post(f"/api/companies/{company.id}/payroll/{payrun.json()['id']}/pay/", {}, format="json")
        self.assertEqual(pay_sal.status_code, 200, pay_sal.content)

        # 7. Customer Receipt (590) & Vendor Payment (1180) + Bank Reconciliation
        rec1 = acc_c.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "REC", "date": "2026-04-18", "cost_centre": "HO",
            "party_id": cust_id, "narration": "Receipt from Buyer A",
            "gross_amount": "590.00", "base_amount": "590.00",
            "lines": [
                {"account_code": "1000", "debit": "590.00", "credit": "0"},
                {"account_code": "1100", "debit": "0", "credit": "590.00"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-rec-1")
        self.assertEqual(rec1.status_code, 201, rec1.content)
        app_rec1 = acc_c.post(f"/api/vouchers/{rec1.json()['id']}/approve/", {}, format="json")
        self.assertEqual(app_rec1.status_code, 200, app_rec1.content)

        pay_v = acc_c.post(f"/api/companies/{company.id}/vouchers/", {
            "voucher_type": "PAY", "date": "2026-04-19", "cost_centre": "HO",
            "party_id": sup_id, "narration": "Payment to Vendor A",
            "gross_amount": "1180.00", "base_amount": "1180.00",
            "lines": [
                {"account_code": "2100", "debit": "1180.00", "credit": "0"},
                {"account_code": "1000", "debit": "0", "credit": "1180.00"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="e2e-payv-1")
        self.assertEqual(pay_v.status_code, 201, pay_v.content)
        app_pay_v = acc_c.post(f"/api/vouchers/{pay_v.json()['id']}/approve/", {}, format="json")
        self.assertEqual(app_pay_v.status_code, 200, app_pay_v.content)

        reco = acc_c.post(f"/api/companies/{company.id}/bank-reconciliation/", {
            "voucher_id": pay_v.json()["id"],
            "bank_account": "1000",
            "utr_or_cheque": "UTR-998877",
            "cleared_date": "2026-04-20",
        }, format="json")
        self.assertEqual(reco.status_code, 200, reco.content)
        self.assertEqual(reco.json()["status"], "CLEARED")

        # 8. Assert Trial Balance (Dr == Cr), P&L, Balance Sheet, Cost-Centre P&L, Lot Balances & Zero Duplicate GL
        self.assertEqual(
            GLEntry.objects.filter(company=company).count(),
            VoucherLine.objects.filter(voucher__company=company, voucher__status=Voucher.Status.POSTED).count(),
        )
        totals = ledger_totals(company)
        self.assertEqual(totals["variance"], Decimal("0.00"))

        rep = acc_c.get(f"/api/companies/{company.id}/reports/?view=reports")
        self.assertEqual(rep.status_code, 200, rep.content)
        data = rep.json()
        self.assertEqual(Decimal(data["profit_and_loss"]["income"]), Decimal("500.00"))
        self.assertEqual(Decimal(data["profit_and_loss"]["expenses"]), Decimal("5700.00"))
        self.assertEqual(Decimal(data["profit_and_loss"]["net"]), Decimal("-5200.00"))

        bs = data["balance_sheet"]
        self.assertEqual(Decimal(bs["ASSET"]), Decimal(bs["LIABILITY"]) + Decimal(bs["EQUITY"]))

        cc_map = {row["code"]: row for row in data["cost_centre_pnl"]}
        self.assertEqual(Decimal(cc_map["HO"]["net"]), Decimal("0.00"))
        self.assertEqual(Decimal(cc_map["TRADING"]["income"]), Decimal("500.00"))
        self.assertEqual(Decimal(cc_map["TRADING"]["expenses"]), Decimal("200.00"))
        self.assertEqual(Decimal(cc_map["TRADING"]["net"]), Decimal("300.00"))
        self.assertEqual(Decimal(cc_map["FACTORY"]["expenses"]), Decimal("5500.00"))
        self.assertEqual(Decimal(cc_map["FACTORY"]["net"]), Decimal("-5500.00"))

        self.assertEqual(InventoryLot.objects.get(pk=pur1.json()["lot_id"]).available_quantity, Decimal("2.000"))
        self.assertEqual(InventoryLot.objects.get(pk=pur2.json()["lot_id"]).available_quantity, Decimal("10.000"))
        self.assertEqual(InventoryLot.objects.get(company=company, lot_number="FG-LOT-01").available_quantity, Decimal("3.000"))

    def test_treasury_counters_lumpsum_scrap_multiline_lots_and_split_salary(self):
        admin_user, company, admin_c, acc_c, _, factory_c, _ = self._setup_company_and_roles(code="TREAS", username_prefix="tr")

        # Fund bank with 50,000 Partner Capital (#CAP-0001)
        self.assertEqual(
            admin_c.post(f"/api/companies/{company.id}/capital-register/", {
                "action": "partner_contribution", "partner_name": "Founder A", "share_percentage": "100",
                "amount": "50000.00", "voucher_date": "2026-04-01", "cost_centre": "HO",
                "bank_account": "1000", "capital_account": "3000", "narration": "Initial Bank Funding",
            }, format="json", HTTP_IDEMPOTENCY_KEY="tr-cap-1").status_code,
            201,
        )

        # Factory Staff tries Counter Expense via CASH when Factory Cash Counter is 0 -> draft created as TMP-PCR-0001
        exp_bad = factory_c.post(f"/api/companies/{company.id}/treasury/", {
            "action": "COUNTER_EXPENSE", "cost_centre": "FACTORY", "date": "2026-04-02",
            "amount": "500.00", "payment_mode": "CASH", "expense_head": "Factory Consumables",
        }, format="json", HTTP_IDEMPOTENCY_KEY="tr-bad-cash")
        self.assertEqual(exp_bad.status_code, 201, exp_bad.content)
        self.assertEqual(exp_bad.json()["number"], "TMP-PCR-0001")
        # Checker approval MUST fail because Factory Cash Counter balance is 0.00
        self.assertEqual(acc_c.post(f"/api/vouchers/{exp_bad.json()['id']}/approve/", {}, format="json").status_code, 400)

        # Factory Staff submits Lumpsum request (TMP-LMP-0001) & Bank Withdrawal (TMP-CWD-0001) -> approved to #LMP-0001 / #CWD-0001
        lmp = factory_c.post(f"/api/companies/{company.id}/treasury/", {
            "action": "LUMPSUM_REQUEST", "cost_centre": "FACTORY", "date": "2026-04-03",
            "amount": "10000.00", "bank_account": "1000",
        }, format="json", HTTP_IDEMPOTENCY_KEY="tr-lmp-1")
        self.assertEqual(lmp.json()["number"], "TMP-LMP-0001")
        self.assertEqual(acc_c.post(f"/api/vouchers/{lmp.json()['id']}/approve/", {}, format="json").json()["number"], "#LMP-0001")

        cwd = factory_c.post(f"/api/companies/{company.id}/treasury/", {
            "action": "BANK_WITHDRAWAL", "cost_centre": "FACTORY", "date": "2026-04-03",
            "amount": "5000.00", "bank_account": "1000",
        }, format="json", HTTP_IDEMPOTENCY_KEY="tr-cwd-1")
        self.assertEqual(cwd.json()["number"], "TMP-CWD-0001")
        self.assertEqual(acc_c.post(f"/api/vouchers/{cwd.json()['id']}/approve/", {}, format="json").json()["number"], "#CWD-0001")

        # Now approving TMP-PCR-0001 succeeds as #PCR-0001; double approval rejected
        app_pcr = acc_c.post(f"/api/vouchers/{exp_bad.json()['id']}/approve/", {}, format="json")
        self.assertEqual(app_pcr.status_code, 200)
        self.assertEqual(app_pcr.json()["number"], "#PCR-0001")
        self.assertEqual(acc_c.post(f"/api/vouchers/{exp_bad.json()['id']}/approve/", {}, format="json").status_code, 400)

        # Scrap Cash (+) -> TMP-PCR-0002 -> #PCR-0002 (+1,200 to Factory Cash Counter)
        scrap = factory_c.post(f"/api/companies/{company.id}/treasury/", {
            "action": "SCRAP_INCOME", "cost_centre": "FACTORY", "date": "2026-04-04",
            "amount": "1200.00", "payee": "City Metals",
        }, format="json", HTTP_IDEMPOTENCY_KEY="tr-scrap-1")
        self.assertEqual(scrap.json()["number"], "TMP-PCR-0002")
        self.assertEqual(acc_c.post(f"/api/vouchers/{scrap.json()['id']}/approve/", {}, format="json").json()["number"], "#PCR-0002")

        # Verify Factory live Cash Counter = 10000 + 5000 - 500 + 1200 = 15700.00
        tr_get = factory_c.get(f"/api/companies/{company.id}/treasury/")
        self.assertEqual(tr_get.status_code, 200)
        factory_bal = tr_get.json()["unit_balances"][0]
        self.assertEqual(factory_bal["code"], "FACTORY")
        self.assertEqual(Decimal(factory_bal["available_cash"]), Decimal("15700.00"))

        # Multi-line Purchase Bill creating 2 distinct lots in 1 TMP-PUR-0001 draft
        sup_id = factory_c.post(f"/api/companies/{company.id}/parties/", {"party_type": "SUPPLIER", "name": "Multi Vendor"}, format="json").json()["id"]
        it1_id = factory_c.post(f"/api/companies/{company.id}/items/", {"sku": "M-1", "name": "Mat A", "unit": "kg"}, format="json").json()["id"]
        it2_id = factory_c.post(f"/api/companies/{company.id}/items/", {"sku": "M-2", "name": "Mat B", "unit": "kg"}, format="json").json()["id"]
        ml_pur = factory_c.post(f"/api/companies/{company.id}/lots/", {
            "voucher_type": "PUR", "party_id": sup_id, "received_date": "2026-04-05",
            "tax_amount": "180.00", "cost_centre": "FACTORY",
            "tax_lines": [{"account_code": "1310", "amount": "90.00"}, {"account_code": "1320", "amount": "90.00"}],
            "items": [
                {"item_id": it1_id, "lot_number": "ML-LOT-1", "quantity": "5", "unit_cost": "100.00"},
                {"item_id": it2_id, "lot_number": "ML-LOT-2", "quantity": "5", "unit_cost": "100.00"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="tr-mlpur-1")
        self.assertEqual(ml_pur.status_code, 201, ml_pur.content)
        self.assertEqual(ml_pur.json()["number"], "TMP-PUR-0001")
        self.assertEqual(acc_c.post(f"/api/vouchers/{ml_pur.json()['voucher_id']}/approve/", {}, format="json").json()["number"], "#PUR-0001")
        self.assertEqual(InventoryLot.objects.get(company=company, lot_number="ML-LOT-1").available_quantity, Decimal("5.000"))
        self.assertEqual(InventoryLot.objects.get(company=company, lot_number="ML-LOT-2").available_quantity, Decimal("5.000"))

        # Split Bank + Cash Salary Sheet with Regional Statutory Deductions
        w1 = factory_c.post(f"/api/companies/{company.id}/parties/", {"party_type": "WORKER", "name": "Worker Bank"}, format="json").json()["id"]
        w2 = factory_c.post(f"/api/companies/{company.id}/parties/", {"party_type": "WORKER", "name": "Worker Cash"}, format="json").json()["id"]
        pay_res = factory_c.post(f"/api/companies/{company.id}/payroll/", {
            "title": "April Split Salary", "period_start": "2026-04-01", "period_end": "2026-04-30",
            "cost_centre": "FACTORY", "pay_from_account": "1000",
            "workers": [
                {"worker_id": w1, "gross_amount": "10000.00", "tax_amount": "1275.00", "other_cuts": "0.00", "payout_mode": "BANK", "pf": "1200.00", "esi": "75.00"},
                {"worker_id": w2, "gross_amount": "4000.00", "tax_amount": "300.00", "other_cuts": "0.00", "payout_mode": "CASH"},
            ],
        }, format="json", HTTP_IDEMPOTENCY_KEY="tr-sal-1")
        self.assertEqual(pay_res.status_code, 201, pay_res.content)
        self.assertEqual(acc_c.post(f"/api/companies/{company.id}/payroll/{pay_res.json()['id']}/pay/", {}, format="json").status_code, 200)
        self.assertEqual(ledger_totals(company)["variance"], Decimal("0.00"))

    def test_role_based_bank_visibility_and_two_tier_bank_control(self):
        _, company, admin_c, acc_c, _, factory_c, _ = self._setup_company_and_roles(code="BANK2", username_prefix="bk")
        User = get_user_model()
        ca_user = User.objects.create_user(username="bk_ca", password="Strong-E2E-Password-2026!", email="bk_ca@example.com")
        Membership.objects.create(user=ca_user, company=company, role=Membership.Role.CA)
        ca_c = APIClient()
        login_ca = ca_c.post("/api/auth/login/", {"username": "bk_ca", "password": "Strong-E2E-Password-2026!"}, format="json")
        self.assertEqual(login_ca.status_code, 200)
        ca_c.credentials(HTTP_AUTHORIZATION=f"Bearer {login_ca.json()['access']}")

        # Staff sees only assigned FACTORY Cash Counter and ZERO bank_accounts or restricted banks
        staff_tr = factory_c.get(f"/api/companies/{company.id}/treasury/")
        self.assertEqual(staff_tr.status_code, 200)
        self.assertEqual(staff_tr.json()["bank_accounts"], [])
        self.assertEqual([u["code"] for u in staff_tr.json()["unit_balances"]], ["FACTORY"])
        self.assertEqual([c["code"] for c in staff_tr.json()["operating_bank_choices"]], ["1000"])
        self.assertEqual(factory_c.get(f"/api/companies/{company.id}/bank-accounts/").json(), [])
        staff_acc_codes = {a["code"] for a in factory_c.get(f"/api/companies/{company.id}/").json()["accounts"]}
        self.assertIn("1000", staff_acc_codes)
        self.assertNotIn("1005", staff_acc_codes)

        # Admin funds 1005 (Capital & Reserve Bank) and adds a restricted bank 1006; Accountant cannot create bank accounts
        self.assertEqual(
            admin_c.post(f"/api/companies/{company.id}/capital-register/", {
                "action": "partner_contribution", "partner_name": "Founder Reserve", "share_percentage": "100",
                "amount": "500000.00", "voucher_date": "2026-04-01", "cost_centre": "HO",
                "bank_account": "1005", "capital_account": "3000", "narration": "Reserve Bank Funding",
            }, format="json", HTTP_IDEMPOTENCY_KEY="bk-cap-1005").status_code,
            201,
        )
        self.assertEqual(
            acc_c.post(f"/api/companies/{company.id}/bank-accounts/", {
                "code": "1006", "name": "Unauthorized Bank", "is_restricted": False,
            }, format="json").status_code,
            403,
        )
        create_1006 = admin_c.post(f"/api/companies/{company.id}/bank-accounts/", {
            "code": "1006", "name": "ICICI Reserve Bank", "is_restricted": True,
        }, format="json")
        self.assertEqual(create_1006.status_code, 201, create_1006.content)

        # Admin & CA see all banks (1000, 1005, 1006) + 1005 GL rows & balance
        for priv_c in (admin_c, ca_c):
            priv_tr_banks = {b["code"]: Decimal(b["balance"]) for b in priv_c.get(f"/api/companies/{company.id}/treasury/").json()["bank_accounts"]}
            self.assertEqual(set(priv_tr_banks.keys()), {"1000", "1005", "1006"})
            self.assertEqual(priv_tr_banks["1005"], Decimal("500000.00"))
            priv_ledger_accounts = {row["account"] for row in priv_c.get(f"/api/companies/{company.id}/ledger/").json()["entries"]}
            self.assertIn("Capital & Reserve Bank (Admin/CA Only)", priv_ledger_accounts)

        # Accountant sees ONLY operating bank 1000 in company_detail, treasury, bank-accounts, ledger, and gets 403 on 1005 voucher
        self.assertEqual(
            [b["code"] for b in acc_c.get(f"/api/companies/{company.id}/treasury/").json()["bank_accounts"]],
            ["1000"],
        )
        self.assertEqual(
            [b["code"] for b in acc_c.get(f"/api/companies/{company.id}/bank-accounts/").json()],
            ["1000"],
        )
        acc_codes = {a["code"] for a in acc_c.get(f"/api/companies/{company.id}/").json()["accounts"]}
        self.assertIn("1000", acc_codes)
        self.assertNotIn("1005", acc_codes)
        self.assertNotIn("1006", acc_codes)
        acc_ledger_accounts = {row["account"] for row in acc_c.get(f"/api/companies/{company.id}/ledger/").json()["entries"]}
        self.assertNotIn("Capital & Reserve Bank (Admin/CA Only)", acc_ledger_accounts)

        blocked_exp = acc_c.post(f"/api/companies/{company.id}/treasury/", {
            "action": "COUNTER_EXPENSE", "cost_centre": "HO", "date": "2026-04-02",
            "amount": "100.00", "payment_mode": "BANK", "bank_account": "1005", "expense_head": "Restricted Try",
        }, format="json")
        self.assertEqual(blocked_exp.status_code, 403)

        # Admin switches 1006 to Operating Bank and renames it -> Accountant now sees 1000 & 1006 (still never 1005)
        patch_1006 = admin_c.patch(f"/api/companies/{company.id}/bank-accounts/", {
            "id": create_1006.json()["id"], "name": "ICICI Operating Current", "is_restricted": False,
        }, format="json")
        self.assertEqual(patch_1006.status_code, 200)
        self.assertEqual(patch_1006.json()["name"], "ICICI Operating Current")
        self.assertEqual(
            [b["code"] for b in acc_c.get(f"/api/companies/{company.id}/bank-accounts/").json()],
            ["1000", "1006"],
        )

        # Multi-company checkbox access grant/revoke for CA & automatic cleanup when downgraded to ACCOUNTANT
        other = Company.objects.create(
            name="Canada Subsidiary", code="UNCA", country="Canada", currency="CAD", tax_regime="HST_VAT"
        )
        CostCentre.objects.create(company=other, code="HO", name="Head Office")
        Membership.objects.create(user=self.admin if hasattr(self, "admin") else get_user_model().objects.get(username="bk_admin"), company=other, role=Membership.Role.ADMIN)

        grant_ca = admin_c.patch(f"/api/companies/{company.id}/users/{ca_user.id}/", {
            "role": "CA",
            "permissions": ["approvals", "ledger", "reports"],
            "company_ids": [company.id, other.id],
        }, format="json")
        self.assertEqual(grant_ca.status_code, 200, grant_ca.content)
        self.assertEqual(grant_ca.json()["company_ids"], sorted([company.id, other.id]))
        self.assertTrue(Membership.objects.filter(user=ca_user, company=other, active=True).exists())

        downgrade_acc = admin_c.patch(f"/api/companies/{company.id}/users/{ca_user.id}/", {
            "role": "ACCOUNTANT",
            "permissions": ["approvals", "ledger", "reports"],
            "company_ids": [company.id, other.id],
        }, format="json")
        self.assertEqual(downgrade_acc.status_code, 200, downgrade_acc.content)
        self.assertEqual(downgrade_acc.json()["company_ids"], [company.id])
        self.assertEqual(Membership.objects.filter(user=ca_user, active=True).count(), 1)

        # Bank to Bank Transfer (CONTRA): same-bank rejected, Admin transfers 1005 -> 1006 cleanly
        same_bank = admin_c.post(f"/api/companies/{company.id}/treasury/", {
            "action": "BANK_TO_BANK", "cost_centre": "HO", "date": "2026-04-06",
            "amount": "10000.00", "bank_account": "1005", "to_bank_account": "1005",
        }, format="json")
        self.assertEqual(same_bank.status_code, 400)
        b2b = admin_c.post(f"/api/companies/{company.id}/treasury/", {
            "action": "BANK_TO_BANK", "cost_centre": "HO", "date": "2026-04-06",
            "amount": "25000.00", "bank_account": "1005", "to_bank_account": "1006",
        }, format="json", HTTP_IDEMPOTENCY_KEY="bk-b2b-1")
        self.assertEqual(b2b.status_code, 201, b2b.content)
        b2b_post = admin_c.post(f"/api/vouchers/{b2b.json()['id']}/approve/", {}, format="json")
        self.assertEqual(b2b_post.status_code, 200, b2b_post.content)
        banks_after = {b["code"]: Decimal(b["balance"]) for b in admin_c.get(f"/api/companies/{company.id}/treasury/").json()["bank_accounts"]}
        self.assertEqual(banks_after["1005"], Decimal("475000.00"))
        self.assertEqual(banks_after["1006"], Decimal("25000.00"))
        self.assertEqual(ledger_totals(company)["variance"], Decimal("0.00"))

        # Gateway kpis.cash_bank_balance excludes restricted bank 1005 (only Operating 1000 + 1006 + Cash)
        rep = admin_c.get(f"/api/companies/{company.id}/reports/")
        self.assertEqual(rep.status_code, 200)
        self.assertEqual(Decimal(rep.json()["kpis"]["cash_bank_balance"]), Decimal("25000.00"))
        tb_codes = {row["code"] for row in rep.json()["trial_balance"]}
        self.assertIn("1005", tb_codes)

        # Admin edits posted Capital Contribution & Fixed Asset amounts with GL & AuditLog sync; Accountant gets 403
        reg = admin_c.get(f"/api/companies/{company.id}/capital-register/").json()
        contrib_id = reg["contributions"][0]["id"]
        self.assertEqual(
            acc_c.patch(f"/api/companies/{company.id}/capital-register/{contrib_id}/", {
                "entry_type": "contribution", "amount": "600000.00",
            }, format="json").status_code,
            403,
        )
        edit_cap = admin_c.patch(f"/api/companies/{company.id}/capital-register/{contrib_id}/", {
            "entry_type": "contribution",
            "partner_name": "Founder Reserve Updated",
            "share_percentage": "80.00",
            "amount": "600000.00",
            "voucher_date": "2026-04-02",
            "narration": "Corrected Partner Contribution",
        }, format="json")
        self.assertEqual(edit_cap.status_code, 200, edit_cap.content)
        self.assertEqual(Decimal(edit_cap.json()["amount"]), Decimal("600000.00"))
        self.assertEqual(ledger_totals(company)["variance"], Decimal("0.00"))
        banks_edited = {b["code"]: Decimal(b["balance"]) for b in admin_c.get(f"/api/companies/{company.id}/treasury/").json()["bank_accounts"]}
        self.assertEqual(banks_edited["1005"], Decimal("575000.00"))

        ast_create = admin_c.post(f"/api/companies/{company.id}/capital-register/", {
            "action": "fixed_asset", "asset_name": "Lathe", "category": "Machinery",
            "quantity": "2", "unit_rate": "5000.00",
            "acquisition_mode": "PURCHASED", "vendor_or_source": "Bharat Heavy Machines",
            "invoice_ref": "BILL-FA-101",
            "depreciation_rate": "10",
            "bank_account": "1006", "asset_account": "1500",
            "voucher_date": "2026-04-07", "cost_centre": "HO", "narration": "Initial Lathe entry",
        }, format="json", HTTP_IDEMPOTENCY_KEY="bk-ast-edit-1")
        self.assertEqual(ast_create.status_code, 201, ast_create.content)
        created_asset = admin_c.get(f"/api/companies/{company.id}/capital-register/").json()["assets"][0]
        self.assertEqual(Decimal(created_asset["purchase_value"]), Decimal("10000.00"))
        self.assertEqual(Decimal(created_asset["quantity"]), Decimal("2.000"))
        self.assertEqual(Decimal(created_asset["unit_rate"]), Decimal("5000.00"))
        self.assertEqual(created_asset["acquisition_mode"], "PURCHASED")
        self.assertEqual(created_asset["vendor_or_source"], "Bharat Heavy Machines")
        self.assertEqual(created_asset["invoice_ref"], "BILL-FA-101")
        asset_id = created_asset["id"]
        edit_ast = admin_c.patch(f"/api/companies/{company.id}/capital-register/{asset_id}/", {
            "entry_type": "asset",
            "asset_name": "CNC Lathe Pro",
            "quantity": "3",
            "unit_rate": "5000.00",
            "acquisition_mode": "PARTNER_CONTRIBUTION",
            "vendor_or_source": "Partner A",
            "invoice_ref": "BILL-FA-901",
            "depreciation_rate": "15.00",
            "voucher_date": "2026-04-08",
            "narration": "Corrected Lathe Value",
        }, format="json")
        self.assertEqual(edit_ast.status_code, 200, edit_ast.content)
        self.assertEqual(Decimal(edit_ast.json()["amount"]), Decimal("15000.00"))
        edited_asset = admin_c.get(f"/api/companies/{company.id}/capital-register/").json()["assets"][0]
        self.assertEqual(Decimal(edited_asset["quantity"]), Decimal("3.000"))
        self.assertEqual(Decimal(edited_asset["unit_rate"]), Decimal("5000.00"))
        self.assertEqual(edited_asset["acquisition_mode"], "PARTNER_CONTRIBUTION")
        self.assertEqual(edited_asset["vendor_or_source"], "Partner A")
        self.assertEqual(edited_asset["invoice_ref"], "BILL-FA-901")
        self.assertEqual(ledger_totals(company)["variance"], Decimal("0.00"))
        self.assertTrue(company.audit_logs.filter(action="CAPITAL_ENTRY_UPDATED").exists())

        cors_res = APIClient().options(
            f"/api/companies/{company.id}/treasury/",
            HTTP_ORIGIN="http://localhost:5173",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="authorization,content-type,idempotency-key",
        )
        self.assertEqual(cors_res.status_code, 200)
        self.assertIn("idempotency-key", cors_res.headers.get("Access-Control-Allow-Headers", "").lower())

    def test_party_and_stock_master_edit_and_unit_transfer(self):
        _, company, admin_c, acc_c, _, factory_c, _ = self._setup_company_and_roles(code="MAST1", username_prefix="mst")

        # Customer create + PATCH edit with full GST/City/Postal fields + outstanding balance check
        cust = admin_c.post(f"/api/companies/{company.id}/parties/", {
            "party_type": "CUSTOMER",
            "entity_type": "B2B",
            "gst_category": "REGISTERED_REGULAR",
            "name": "Apex Retail Pvt Ltd",
            "tax_id": "24AABCA1111A1Z5",
            "phone": "+91 9876543210",
            "email": "apex@example.com",
            "city": "Ahmedabad",
            "postal_code": "380015",
            "address": "SG Highway",
        }, format="json")
        self.assertEqual(cust.status_code, 201, cust.content)
        cust_id = cust.json()["id"]
        cust_patch = admin_c.patch(f"/api/companies/{company.id}/parties/{cust_id}/", {
            "name": "Apex Retail Enterprise",
            "entity_type": "PROPRIETORSHIP",
            "gst_category": "SEZ",
            "city": "Surat",
            "postal_code": "395007",
            "phone": "+91 9876500001",
            "email": "billing@apex.com",
            "tax_id": "24AABCA1111A1Z5",
            "address": "Diamond Bourse Road",
        }, format="json")
        self.assertEqual(cust_patch.status_code, 200, cust_patch.content)
        self.assertEqual(cust_patch.json()["city"], "Surat")
        self.assertEqual(cust_patch.json()["gst_category"], "SEZ")

        # Supplier create + edit
        sup = admin_c.post(f"/api/companies/{company.id}/parties/", {
            "party_type": "SUPPLIER",
            "entity_type": "B2B",
            "gst_category": "REGISTERED_REGULAR",
            "name": "Steel Mills Co",
            "city": "Vadodara",
        }, format="json")
        self.assertEqual(sup.status_code, 201, sup.content)
        sup_id = sup.json()["id"]

        # Stock Item create + PATCH edit via /stock-items/ alias + FIFO Lot + Unit-to-Unit transfer
        it = admin_c.post(f"/api/companies/{company.id}/stock-items/", {
            "sku": "STL-01",
            "name": "Steel Sheet",
            "category": "RAW_MATERIAL",
            "unit": "kg",
            "hsn_code": "7219",
            "gst_rate": "18.00",
            "alt_unit": "Sheet",
            "alt_unit_factor": "2.5",
            "purchase_rate": "100.00",
            "selling_rate": "140.00",
            "batch_specs": "Grade 304",
        }, format="json")
        self.assertEqual(it.status_code, 201, it.content)
        item_id = it.json()["id"]

        it_edit = admin_c.patch(f"/api/companies/{company.id}/stock-items/{item_id}/", {
            "sku": "STL-01",
            "name": "SS 304 Sheet",
            "category": "FINISHED_GOODS",
            "unit": "kg",
            "hsn_code": "721990",
            "gst_rate": "12.00",
            "alt_unit": "Sheet",
            "alt_unit_factor": "2.0",
            "purchase_rate": "110.00",
            "selling_rate": "165.00",
            "batch_specs": "2mm Polished",
        }, format="json")
        self.assertEqual(it_edit.status_code, 200, it_edit.content)
        self.assertEqual(it_edit.json()["name"], "SS 304 Sheet")
        self.assertEqual(Decimal(it_edit.json()["gst_rate"]), Decimal("12.00"))
        self.assertEqual(Decimal(it_edit.json()["selling_rate"]), Decimal("165.00"))

        # Receive FIFO Lot (10 kg @ 100 = 1000) -> stock_value = 1000.00 & Supplier outstanding = 1000.00
        pur = factory_c.post(f"/api/companies/{company.id}/lots/", {
            "voucher_type": "PUR", "party_id": sup_id, "item_id": item_id,
            "lot_number": "MST-LOT-1", "received_date": "2026-04-02",
            "quantity": "10", "unit_cost": "100.00", "tax_amount": "0.00",
            "tax_lines": [], "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="mst-pur-1")
        self.assertEqual(pur.status_code, 201, pur.content)
        self.assertEqual(acc_c.post(f"/api/vouchers/{pur.json()['voucher_id']}/approve/", {}, format="json").status_code, 200)

        items_list = admin_c.get(f"/api/companies/{company.id}/items/").json()
        self.assertEqual(Decimal(items_list[0]["available_stock"]), Decimal("10.000"))
        self.assertEqual(Decimal(items_list[0]["stock_value"]), Decimal("1000.00"))
        sup_list = admin_c.get(f"/api/companies/{company.id}/parties/?type=SUPPLIER").json()
        self.assertEqual(Decimal(sup_list[0]["outstanding_balance"]), Decimal("1000.00"))

        # Unit-to-Unit Stock Transfer (FACTORY -> TRADING for 4 kg) keeps total qty=10 & Dr==Cr
        trf = admin_c.post(f"/api/companies/{company.id}/stock-transfers/", {
            "from_cost_centre": "FACTORY",
            "to_cost_centre": "TRADING",
            "lot_id": pur.json()["lot_id"],
            "quantity": "4",
            "date": "2026-04-03",
        }, format="json", HTTP_IDEMPOTENCY_KEY="mst-trf-1")
        self.assertEqual(trf.status_code, 201, trf.content)
        self.assertEqual(trf.json()["status"], "POSTED")
        self.assertEqual(InventoryLot.objects.get(pk=pur.json()["lot_id"]).available_quantity, Decimal("6.000"))
        self.assertEqual(InventoryLot.objects.get(company=company, lot_number=trf.json()["dest_lot"]).available_quantity, Decimal("4.000"))
        self.assertEqual(ledger_totals(company)["variance"], Decimal("0.00"))

        # BOM recipe with batch output_quantity, wastage %, labour/overhead, UTILITY component, and distinct batch lots
        rm_yarn = admin_c.post(f"/api/companies/{company.id}/stock-items/", {
            "sku": "RM-YRN", "name": "Cotton Yarn", "category": "RAW_MATERIAL",
            "unit": "Kg", "purchase_rate": "100.00", "selling_rate": "0.00",
        }, format="json").json()["id"]
        utl_water = admin_c.post(f"/api/companies/{company.id}/stock-items/", {
            "sku": "UTL-WTR", "name": "Water", "category": "UTILITY",
            "unit": "Ltr", "purchase_rate": "0.00", "selling_rate": "0.00",
        }, format="json").json()["id"]
        fg_fabric = admin_c.post(f"/api/companies/{company.id}/stock-items/", {
            "sku": "FG-FAB", "name": "Cotton Fabrics", "category": "FINISHED_GOODS",
            "unit": "Mtr", "alt_unit": "Kg", "alt_unit_factor": "0.1960",
            "purchase_rate": "55.40", "selling_rate": "110.00",
        }, format="json").json()["id"]
        yarn_lot = factory_c.post(f"/api/companies/{company.id}/lots/", {
            "voucher_type": "PUR", "party_id": sup_id, "item_id": rm_yarn,
            "lot_number": "YARN-LOT-01", "received_date": "2026-04-04",
            "quantity": "10.000", "unit_cost": "100.00", "tax_amount": "0.00",
            "tax_lines": [], "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="mst-yarn-1")
        self.assertEqual(yarn_lot.status_code, 201, yarn_lot.content)
        self.assertEqual(acc_c.post(f"/api/vouchers/{yarn_lot.json()['voucher_id']}/approve/", {}, format="json").status_code, 200)

        bom_res = admin_c.post(f"/api/companies/{company.id}/boms/", {
            "code": "BOM-001",
            "name": "Cotton Fabrics(196gm) BOM",
            "output_item_id": fg_fabric,
            "output_quantity": "5.000",
            "alt_output_quantity": "0.980",
            "labor_cost": "20.00",
            "overhead_cost": "15.00",
            "cost_centre": "FACTORY",
            "lines": [
                {"item_id": rm_yarn, "quantity": "1.000", "wastage_percent": "2.00"},
                {"item_id": utl_water, "quantity": "0.500", "wastage_percent": "0.00"},
            ],
        }, format="json")
        self.assertEqual(bom_res.status_code, 201, bom_res.content)
        bom_id = bom_res.json()["id"]
        self.assertEqual(Decimal(bom_res.json()["raw_material_cost"]), Decimal("102.00"))
        self.assertEqual(Decimal(bom_res.json()["unit_cost"]), Decimal("55.40"))

        # Edit BOM via PUT
        bom_put = admin_c.put(f"/api/companies/{company.id}/boms/{bom_id}/", {
            "code": "BOM-001",
            "name": "Cotton Fabrics(196gm) BOM v2",
            "output_item_id": fg_fabric,
            "output_quantity": "5.000",
            "alt_output_quantity": "0.980",
            "labor_cost": "20.00",
            "overhead_cost": "15.00",
            "lines": [
                {"item_id": rm_yarn, "quantity": "1.000", "wastage_percent": "2.00"},
                {"item_id": utl_water, "quantity": "0.500", "wastage_percent": "0.00"},
            ],
        }, format="json")
        self.assertEqual(bom_put.status_code, 200, bom_put.content)
        self.assertEqual(bom_put.json()["name"], "Cotton Fabrics(196gm) BOM v2")

        # Run the SAME BOM twice -> auto-generates TWO DISTINCT output lots (never pooled)
        yarn_lot_id = yarn_lot.json()["lot_id"]
        run1 = factory_c.post(f"/api/companies/{company.id}/production-orders/", {
            "bom_id": bom_id,
            "output_quantity": "5.000",
            "labor_cost": "100.00",
            "overhead_cost": "75.00",
            "posting_date": "2026-04-05",
            "materials": [{"lot_id": yarn_lot_id, "quantity": "1.020"}],
            "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="mst-prod-run1")
        self.assertEqual(run1.status_code, 201, run1.content)
        self.assertEqual(acc_c.post(f"/api/vouchers/{run1.json()['voucher_id']}/approve/", {}, format="json").status_code, 200)

        run2 = factory_c.post(f"/api/companies/{company.id}/production-orders/", {
            "bom_id": bom_id,
            "output_quantity": "5.000",
            "labor_cost": "100.00",
            "overhead_cost": "75.00",
            "posting_date": "2026-04-06",
            "materials": [{"lot_id": yarn_lot_id, "quantity": "1.020"}],
            "cost_centre": "FACTORY",
        }, format="json", HTTP_IDEMPOTENCY_KEY="mst-prod-run2")
        self.assertEqual(run2.status_code, 201, run2.content)
        self.assertEqual(acc_c.post(f"/api/vouchers/{run2.json()['voucher_id']}/approve/", {}, format="json").status_code, 200)

        self.assertNotEqual(run1.json()["output_lot"], run2.json()["output_lot"])
        fg_lots = [lt for lt in admin_c.get(f"/api/companies/{company.id}/lots/").json() if lt["item_id"] == fg_fabric]
        self.assertEqual(len(fg_lots), 2)
        self.assertEqual(fg_lots[0]["lot_number"], run1.json()["output_lot"])  # Oldest first (FIFO)
        self.assertEqual(fg_lots[1]["lot_number"], run2.json()["output_lot"])

        # Stock movement ledger ?item= returns both distinct batch movements
        movs = admin_c.get(f"/api/companies/{company.id}/stock-movements/?item={fg_fabric}").json()
        self.assertEqual(len(movs), 2)
        self.assertEqual({m["lot"] for m in movs}, {run1.json()["output_lot"], run2.json()["output_lot"]})
        self.assertEqual(ledger_totals(company)["variance"], Decimal("0.00"))

        # Admin resets accountant password -> accountant logs in immediately (case-insensitive username + padded password)
        acc_user_id = get_user_model().objects.get(username="mst_accountant").id
        rst = admin_c.patch(f"/api/companies/{company.id}/users/", {
            "user_id": acc_user_id,
            "reset_password": " UB@7K9Q ",
        }, format="json")
        self.assertEqual(rst.status_code, 200, rst.content)
        self.assertTrue(company.audit_logs.filter(action="USER_PASSWORD_RESET").exists())
        view_pw = admin_c.get(f"/api/companies/{company.id}/users/{acc_user_id}/view-password/")
        self.assertEqual(view_pw.status_code, 200, view_pw.content)
        self.assertTrue(view_pw.json()["has_password"])
        self.assertEqual(view_pw.json()["password"], "UB@7K9Q")
        self.assertTrue(company.audit_logs.filter(action="ADMIN_VIEWED_PASSWORD").exists())
        self.assertEqual(acc_c.get(f"/api/companies/{company.id}/users/{acc_user_id}/view-password/").status_code, 403)
        login_res = APIClient().post("/api/auth/login/", {
            "username": "MST_ACCOUNTANT",
            "password": "UB@7K9Q",
        }, format="json")
        self.assertEqual(login_res.status_code, 200, login_res.content)
        self.assertIn("access", login_res.json())

    def test_factory_dispatch_requires_lr_and_exact_lot_quantities(self):
        company = Company.objects.create(
            code="DISP", name="Dispatch Guard Co", country="India", currency="INR",
            tax_regime="GST", fy_start_month=4,
            approval_limits={"MANAGER": "500000.00", "ACCOUNTANT": "500000.00"},
        )
        FinancialYear.objects.create(company=company, start_date=date(2026, 4, 1), end_date=date(2027, 3, 31))
        factory_cc = CostCentre.objects.create(company=company, code="FACTORY", name="Factory")
        user_model = get_user_model()
        owner = user_model.objects.create_user(username="disp_owner", password="StrongPassword123!")
        Membership.objects.create(company=company, user=owner, role="ADMIN", active=True)
        ar = Account.objects.create(company=company, code="1100", name="AR", account_type="ASSET")
        inv = Account.objects.create(company=company, code="1200", name="Inventory", account_type="ASSET")
        rev = Account.objects.create(company=company, code="4100", name="Sales", account_type="INCOME")
        cogs = Account.objects.create(company=company, code="5300", name="COGS", account_type="EXPENSE")
        party = Party.objects.create(company=company, party_type="CUSTOMER", name="Buyer One")
        item_a = InventoryItem.objects.create(
            company=company, created_by=owner, sku="FG-A", name="Item A",
            category="FINISHED_GOODS", unit="Mtr", selling_rate=Decimal("100.00"),
        )
        item_b = InventoryItem.objects.create(
            company=company, created_by=owner, sku="FG-B", name="Item B",
            category="FINISHED_GOODS", unit="Kg", selling_rate=Decimal("200.00"),
        )
        lot_a = InventoryLot.objects.create(
            company=company, item=item_a, created_by=owner, lot_number="LOT-A1",
            received_date=date(2026, 4, 1), available_quantity=Decimal("100.000"), unit_cost=Decimal("50.0000"),
        )
        lot_b = InventoryLot.objects.create(
            company=company, item=item_b, created_by=owner, lot_number="LOT-B1",
            received_date=date(2026, 4, 1), available_quantity=Decimal("50.000"), unit_cost=Decimal("100.0000"),
        )
        voucher = create_draft(
            company=company, actor=owner, voucher_type="SAL", voucher_date=date(2026, 4, 10),
            cost_centre=factory_cc, narration="Factory challan test",
            party=party, gross_amount=Decimal("1000.00"), base_amount=Decimal("1000.00"),
            lines=[
                {"account_code": ar.code, "debit": "1000.00", "credit": "0.00"},
                {"account_code": rev.code, "debit": "0.00", "credit": "1000.00"},
                {"account_code": cogs.code, "debit": "500.00", "credit": "0.00"},
                {"account_code": inv.code, "debit": "0.00", "credit": "500.00"},
            ],
            metadata={
                "doc_type": "CHALLAN",
                "line_items": [{"item_id": item_a.id, "quantity": "10.000", "unit": "Mtr", "rate": "100.00"}],
            },
            lot_allocations=[{"lot_id": lot_a.id, "quantity": "10.000", "direction": "OUT"}],
        )
        client = APIClient()
        client.force_authenticate(user=owner)

        # 1) Mismatched qty (9.999 instead of 10.000) rejected on dispatch_only PATCH
        r_short = client.patch(f"/api/vouchers/{voucher.id}/", {
            "dispatch_only": True,
            "metadata": {"dispatch_status": "DISPATCHED", "transport_ref": "LR-101"},
            "lot_allocations": [{"lot_id": lot_a.id, "quantity": "9.999"}],
        }, format="json")
        self.assertEqual(r_short.status_code, 400, r_short.content)

        # 2) Unexpected extra lot item rejected
        r_extra = client.patch(f"/api/vouchers/{voucher.id}/", {
            "dispatch_only": True,
            "metadata": {"dispatch_status": "DISPATCHED", "transport_ref": "LR-101"},
            "lot_allocations": [
                {"lot_id": lot_a.id, "quantity": "10.000"},
                {"lot_id": lot_b.id, "quantity": "1.000"},
            ],
        }, format="json")
        self.assertEqual(r_extra.status_code, 400, r_extra.content)

        # 3) Missing LR rejected when marking DISPATCHED
        r_no_lr = client.patch(f"/api/vouchers/{voucher.id}/", {
            "dispatch_only": True,
            "metadata": {"dispatch_status": "DISPATCHED", "transport_ref": ""},
        }, format="json")
        self.assertEqual(r_no_lr.status_code, 400, r_no_lr.content)

        # 4) post_voucher rejects approval when dispatch_status=DISPATCHED lacks LR (even if tampered in DB)
        Voucher.objects.filter(pk=voucher.id).update(metadata={
            **(voucher.metadata or {}), "dispatch_status": "DISPATCHED", "transport_ref": "",
        })
        r_app_no_lr = client.post(f"/api/vouchers/{voucher.id}/approve/", {}, format="json")
        self.assertEqual(r_app_no_lr.status_code, 400, r_app_no_lr.content)

        # 5) post_voucher rejects approval when persisted OUT lot qty doesn't match line_items
        Voucher.objects.filter(pk=voucher.id).update(metadata={
            **(voucher.metadata or {}), "dispatch_status": "DISPATCHED", "transport_ref": "LR-999",
        })
        from .models import VoucherLotAllocation
        VoucherLotAllocation.objects.filter(voucher=voucher).update(quantity=Decimal("8.000"))
        r_app_bad_qty = client.post(f"/api/vouchers/{voucher.id}/approve/", {}, format="json")
        self.assertEqual(r_app_bad_qty.status_code, 400, r_app_bad_qty.content)

        # 6) Exact quantity + valid LR succeeds on both PATCH and approve
        r_ok = client.patch(f"/api/vouchers/{voucher.id}/", {
            "dispatch_only": True,
            "metadata": {"dispatch_status": "DISPATCHED", "transport_ref": "LR-999 GJ-01-AA-1111"},
            "lot_allocations": [{"lot_id": lot_a.id, "quantity": "10.000"}],
        }, format="json")
        self.assertEqual(r_ok.status_code, 200, r_ok.content)
        r_approve = client.post(f"/api/vouchers/{voucher.id}/approve/", {}, format="json")
        self.assertEqual(r_approve.status_code, 200, r_approve.content)
        lot_a.refresh_from_db()
        self.assertEqual(lot_a.available_quantity, Decimal("90.000"))


class EmailOTPRecoveryTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model
        from django.core.cache import cache
        cache.clear()
        self.user_model = get_user_model()
        self.company = Company.objects.create(
            code="OTPCO", name="OTP Test Co", country="India", currency="INR", tax_regime="GST"
        )
        self.user = self.user_model.objects.create_user(
            username="otp_alice", email="alice@example.com", password="OldPassword#2026",
            first_name="Alice",
        )
        Membership.objects.create(user=self.user, company=self.company, role=Membership.Role.ADMIN)
        self.client = APIClient()

    def test_unconfigured_smtp_returns_503_and_status_false(self):
        with self.settings(EMAIL_HOST="", EMAIL_HOST_USER=""):
            st = self.client.get("/api/auth/email-status/")
            self.assertEqual(st.status_code, 200)
            self.assertFalse(st.json()["smtp_configured"])

            r1 = self.client.post("/api/auth/forgot-password/", {"identifier": "otp_alice"}, format="json")
            self.assertEqual(r1.status_code, 503)

            r2 = self.client.post("/api/auth/forgot-email/", {"identifier": "alice@example.com"}, format="json")
            self.assertEqual(r2.status_code, 503)

    def test_email_otp_full_flow_and_security_guards(self):
        import re
        from datetime import timedelta
        from django.core import mail
        from django.utils import timezone
        from .models import AuditLog, EmailOTP

        with self.settings(
            EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
            EMAIL_HOST="smtp.test.local",
            EMAIL_HOST_USER="noreply@test.local",
            DEFAULT_FROM_EMAIL="noreply@test.local",
        ):
            st = self.client.get("/api/auth/email-status/")
            self.assertTrue(st.json()["smtp_configured"])

            # Non-existent user gets identical generic 200 response with 0 emails sent
            r_missing = self.client.post("/api/auth/forgot-password/", {"identifier": "nobody@x.com"}, format="json")
            self.assertEqual(r_missing.status_code, 200)
            self.assertEqual(len(mail.outbox), 0)

            # Real user receives 6-digit OTP email; OTP is hashed in DB and absent from API response
            r_send = self.client.post("/api/auth/forgot-password/", {"identifier": "otp_alice"}, format="json")
            self.assertEqual(r_send.status_code, 200)
            self.assertEqual(r_send.json()["message"], r_missing.json()["message"])
            self.assertEqual(len(mail.outbox), 1)
            match = re.search(r"OTP Code:\s*(\d{6})", mail.outbox[0].body)
            self.assertIsNotNone(match)
            code = match.group(1)
            self.assertNotIn(code, str(r_send.json()))
            otp_row = EmailOTP.objects.filter(user=self.user, purpose=EmailOTP.Purpose.PASSWORD_RESET).first()
            self.assertIsNotNone(otp_row)
            self.assertNotEqual(otp_row.code_hash, code)

            # Cooldown prevents duplicate OTP email inside 60s
            r_dup = self.client.post("/api/auth/forgot-password/", {"identifier": "alice@example.com"}, format="json")
            self.assertEqual(r_dup.status_code, 200)
            self.assertEqual(len(mail.outbox), 1)

            # Wrong OTP increments attempts and rejects
            bad_code = "000000" if code != "000000" else "999999"
            r_bad = self.client.post("/api/auth/reset-password/", {
                "identifier": "otp_alice", "otp": bad_code, "new_password": "NewStrong#Password99",
            }, format="json")
            self.assertEqual(r_bad.status_code, 400)
            otp_row.refresh_from_db()
            self.assertEqual(otp_row.attempts, 1)

            # Valid OTP resets password and marks OTP used (no replay)
            r_ok = self.client.post("/api/auth/reset-password/", {
                "identifier": "otp_alice", "otp": code, "new_password": "NewStrong#Password99",
            }, format="json")
            self.assertEqual(r_ok.status_code, 200, r_ok.content)
            r_replay = self.client.post("/api/auth/reset-password/", {
                "identifier": "otp_alice", "otp": code, "new_password": "Another#Password99",
            }, format="json")
            self.assertEqual(r_replay.status_code, 400)

            # Login works with new password and fails with old password
            self.assertEqual(
                self.client.post("/api/auth/login/", {"username": "otp_alice", "password": "OldPassword#2026"}, format="json").status_code,
                400,
            )
            self.assertEqual(
                self.client.post("/api/auth/login/", {"username": "otp_alice", "password": "NewStrong#Password99"}, format="json").status_code,
                200,
            )
            self.assertTrue(
                AuditLog.objects.filter(company=self.company, action="PASSWORD_RESET_EMAIL_OTP").exists()
            )

            # Expired OTP rejected
            r_send2 = self.client.post("/api/auth/forgot-password/", {"identifier": "otp_alice"}, format="json")
            self.assertEqual(r_send2.status_code, 200)
            code2 = re.search(r"OTP Code:\s*(\d{6})", mail.outbox[-1].body).group(1)
            EmailOTP.objects.filter(user=self.user, used_at__isnull=True).update(
                expires_at=timezone.now() - timedelta(minutes=1)
            )
            r_exp = self.client.post("/api/auth/reset-password/", {
                "identifier": "otp_alice", "otp": code2, "new_password": "Expired#Password99",
            }, format="json")
            self.assertEqual(r_exp.status_code, 400)

            # Max-attempts lockout (5 wrong attempts) — clear throttle bucket to test DB lockout directly
            from django.core.cache import cache
            cache.clear()
            EmailOTP.objects.filter(user=self.user).delete()
            r_send3 = self.client.post("/api/auth/forgot-password/", {"identifier": "otp_alice"}, format="json")
            self.assertEqual(r_send3.status_code, 200)
            code3 = re.search(r"OTP Code:\s*(\d{6})", mail.outbox[-1].body).group(1)
            wrong3 = "111111" if code3 != "111111" else "222222"
            for _ in range(5):
                r_w = self.client.post("/api/auth/reset-password/", {
                    "identifier": "otp_alice", "otp": wrong3, "new_password": "Lockout#Password99",
                }, format="json")
                self.assertEqual(r_w.status_code, 400)
            r_locked = self.client.post("/api/auth/reset-password/", {
                "identifier": "otp_alice", "otp": code3, "new_password": "Lockout#Password99",
            }, format="json")
            self.assertEqual(r_locked.status_code, 400)

            # Forgot Username / Email reminder emails username
            mail.outbox.clear()
            r_rem = self.client.post("/api/auth/forgot-email/", {"identifier": "alice@example.com"}, format="json")
            self.assertEqual(r_rem.status_code, 200)
            self.assertEqual(len(mail.outbox), 1)
            self.assertIn("otp_alice", mail.outbox[0].body)


class UniversalWorkflowUpgradeTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model
        from .models import BillOfMaterials, BOMLine, LotPiece, ProformaInvoice
        self.company = Company.objects.create(
            code="UPG1", name="Upgrade Test Co", country="India", currency="INR", tax_regime="GST"
        )
        self.factory_cc = CostCentre.objects.create(company=self.company, code="FACTORY", name="Factory")
        self.ho_cc = CostCentre.objects.create(company=self.company, code="HO", name="Head Office")
        self.admin = get_user_model().objects.create_user(username="upg_admin", email="upg@x.com", password="Strong#Password123")
        Membership.objects.create(user=self.admin, company=self.company, role=Membership.Role.ADMIN)
        self.fy = FinancialYear.objects.create(
            company=self.company, start_date=date(2026, 4, 1), end_date=date(2027, 3, 31)
        )
        for code, name, kind, is_bank in [
            ("1000", "Bank", "ASSET", True),
            ("1100", "Accounts Receivable", "ASSET", False),
            ("1200", "Inventory", "ASSET", False),
            ("2210", "CGST Payable", "LIABILITY", False),
            ("2220", "SGST Payable", "LIABILITY", False),
            ("4000", "Sales", "INCOME", False),
            ("5100", "Operating Expenses", "EXPENSE", False),
            ("5200", "Salaries & Wages", "EXPENSE", False),
            ("5300", "COGS", "EXPENSE", False),
        ]:
            Account.objects.create(company=self.company, code=code, name=name, account_type=kind, is_cash_or_bank=is_bank)
        self.rm = InventoryItem.objects.create(
            company=self.company, created_by=self.admin, sku="RM-1", name="Steel Sheet",
            category="RAW_MATERIAL", unit="Kg",
        )
        self.scrap = InventoryItem.objects.create(
            company=self.company, created_by=self.admin, sku="SCR-1", name="Steel Scrap",
            category="RAW_MATERIAL", unit="Kg",
        )
        self.fg = InventoryItem.objects.create(
            company=self.company, created_by=self.admin, sku="FG-1", name="Steel Box",
            category="FINISHED_GOODS", unit="Nos", selling_rate=Decimal("1000.00"),
        )
        self.rm_lot = InventoryLot.objects.create(
            company=self.company, item=self.rm, created_by=self.admin, lot_number="RM-LOT-1",
            received_date=date(2026, 4, 1), available_quantity=Decimal("50.000"), unit_cost=Decimal("100.0000"),
        )
        self.fg_lot = InventoryLot.objects.create(
            company=self.company, item=self.fg, created_by=self.admin, lot_number="FG-LOT-1",
            received_date=date(2026, 4, 1), available_quantity=Decimal("20.000"), unit_cost=Decimal("500.0000"),
        )
        self.piece = LotPiece.objects.create(
            company=self.company, lot=self.fg_lot, piece_no=1, quantity=Decimal("20.000"), status=LotPiece.Status.IN_STOCK,
        )
        self.bom = BillOfMaterials.objects.create(
            company=self.company, cost_centre=self.factory_cc, created_by=self.admin, code="BOM-UPG", name="Steel Box BOM",
            output_item=self.fg, output_quantity=Decimal("1.000"), labor_cost=Decimal("50.00"), overhead_cost=Decimal("50.00"),
        )
        BOMLine.objects.create(bom=self.bom, item=self.rm, quantity=Decimal("10.000"), wastage_percent=Decimal("0.00"))
        self.party = Party.objects.create(company=self.company, party_type="CUSTOMER", name="Acme Buyer")
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        self.ProformaInvoice = ProformaInvoice
        self.LotPiece = LotPiece

    def test_mrp_check_and_scrap_recovery_gl(self):
        # MRP check for 3 units -> needs 30 Kg (avail 50) -> OK, max producible 5
        r_ok = self.client.get(f"/api/companies/{self.company.id}/mrp-check/?bom_id={self.bom.id}&quantity=3")
        self.assertEqual(r_ok.status_code, 200, r_ok.content)
        data = r_ok.json()
        self.assertTrue(data["ready_to_produce"])
        self.assertEqual(Decimal(data["max_producible_qty"]), Decimal("5.000"))

        # MRP check for 8 units -> needs 80 Kg (avail 50) -> shortage 30 Kg
        r_short = self.client.get(f"/api/companies/{self.company.id}/mrp-check/?bom_id={self.bom.id}&quantity=8")
        self.assertEqual(r_short.status_code, 200)
        self.assertFalse(r_short.json()["ready_to_produce"])
        self.assertEqual(Decimal(r_short.json()["components"][0]["shortage_qty"]), Decimal("30.000"))

        # Production order for 1 unit with scrap recovery (1000 RM + 50 lab + 50 OH - 200 scrap = 900 FG cost)
        r_po = self.client.post(f"/api/companies/{self.company.id}/production-orders/", {
            "bom_id": self.bom.id,
            "output_quantity": "1.000",
            "posting_date": "2026-04-05",
            "labor_cost": "50.00",
            "overhead_cost": "50.00",
            "scrap_item_id": self.scrap.id,
            "scrap_qty": "2.000",
            "scrap_value": "200.00",
            "materials": [{"lot_id": self.rm_lot.id, "quantity": "10.000"}],
        }, format="json")
        self.assertEqual(r_po.status_code, 201, r_po.content)
        v_id = r_po.json()["voucher_id"]
        r_app = self.client.post(f"/api/vouchers/{v_id}/approve/", {}, format="json")
        self.assertEqual(r_app.status_code, 200, r_app.content)
        self.assertEqual(ledger_totals(self.company)["variance"], Decimal("0.00"))
        fg_out_lot = InventoryLot.objects.get(company=self.company, lot_number=r_po.json()["output_lot"])
        self.assertEqual(fg_out_lot.unit_cost, Decimal("900.0000"))
        self.assertTrue(InventoryLot.objects.filter(company=self.company, item=self.scrap, available_quantity=Decimal("2.000")).exists())

    def test_three_stage_pi_challan_gl_cut_piece_and_invoice(self):
        from .models import AuditLog, GLEntry
        # Stage 1: Create & Approve Proforma Invoice
        r_pi = self.client.post(f"/api/companies/{self.company.id}/proformas/", {
            "party_id": self.party.id, "cost_centre_id": self.factory_cc.id, "date": "2026-04-10",
            "base_amount": "10000.00", "tax_amount": "1800.00", "gross_amount": "11800.00",
            "line_items": [{"item_id": self.fg.id, "quantity": "10.000", "unit_price": "1000.00"}],
        }, format="json")
        self.assertEqual(r_pi.status_code, 201, r_pi.content)
        pi_id = r_pi.json()["id"]
        r_pi_app = self.client.patch(f"/api/companies/{self.company.id}/proformas/{pi_id}/", {"status": "APPROVED"}, format="json")
        self.assertEqual(r_pi_app.status_code, 200, r_pi_app.content)
        self.assertEqual(r_pi_app.json()["status"], "APPROVED")
        self.assertTrue(AuditLog.objects.filter(company=self.company, action="PROFORMA_APPROVED").exists())

        # Stage 2: Create Factory Challan & dispatch with CUT piece (10 out of 20) + post_challan_gl=True
        v = create_draft(
            company=self.company, actor=self.admin, voucher_type="SAL", voucher_date=date(2026, 4, 11),
            cost_centre=self.factory_cc, narration="From PI cut box test", party=self.party,
            gross_amount=Decimal("11800.00"), base_amount=Decimal("10000.00"), tax_amount=Decimal("1800.00"),
            lines=[
                {"account_code": "1100", "debit": "11800.00", "credit": "0.00"},
                {"account_code": "4000", "debit": "0.00", "credit": "10000.00"},
                {"account_code": "2210", "debit": "0.00", "credit": "900.00"},
                {"account_code": "2220", "debit": "0.00", "credit": "900.00"},
                {"account_code": "5300", "debit": "5000.00", "credit": "0.00"},
                {"account_code": "1200", "debit": "0.00", "credit": "5000.00"},
            ],
            metadata={
                "doc_type": "CHALLAN",
                "source_proforma_id": pi_id,
                "line_items": [{"item_id": self.fg.id, "quantity": "10.000", "unit": "Nos"}],
            },
            lot_allocations=[{"lot_id": self.fg_lot.id, "quantity": "10.000", "direction": "OUT"}],
        )
        r_disp = self.client.patch(f"/api/vouchers/{v.id}/", {
            "dispatch_only": True,
            "post_challan_gl": True,
            "metadata": {
                "dispatch_status": "DISPATCHED",
                "transport_ref": "LR-CUT-001 GJ-01-XX-9999",
                "total_parcels": "1",
                "selected_pieces": {str(self.fg_lot.id): [1]},
                "cut_pieces": {str(self.fg_lot.id): {"1": "10.000"}},
            },
            "lot_allocations": [{"lot_id": self.fg_lot.id, "quantity": "10.000"}],
        }, format="json")
        self.assertEqual(r_disp.status_code, 200, r_disp.content)
        self.fg_lot.refresh_from_db()
        self.piece.refresh_from_db()
        self.assertEqual(self.fg_lot.available_quantity, Decimal("10.000"))
        self.assertEqual(self.piece.status, self.LotPiece.Status.IN_STOCK)
        self.assertEqual(self.piece.quantity, Decimal("10.000"))
        # COGS/Inventory GL posted immediately at Challan stage & balanced!
        self.assertEqual(GLEntry.objects.filter(voucher=v).count(), 2)
        self.assertEqual(ledger_totals(self.company)["variance"], Decimal("0.00"))

        # Stage 3: Final Tax Invoice Approval posts AR/Sales/GST without double-deducting stock or COGS!
        r_inv = self.client.post(f"/api/vouchers/{v.id}/approve/", {}, format="json")
        self.assertEqual(r_inv.status_code, 200, r_inv.content)
        self.fg_lot.refresh_from_db()
        self.assertEqual(self.fg_lot.available_quantity, Decimal("10.000"))
        self.assertEqual(GLEntry.objects.filter(voucher=v).count(), 6)
        self.assertEqual(ledger_totals(self.company)["variance"], Decimal("0.00"))
        self.assertEqual(self.ProformaInvoice.objects.get(pk=pi_id).status, "CONVERTED")

    def test_copilot_fixes_tax_returns_proforma_bypass_and_loan_restore(self):
        from .models import CompanyLoan, LoanRepayment
        # 1) Proforma create ignores client-supplied status="APPROVED" (always forces OPEN)
        r_pi = self.client.post(f"/api/companies/{self.company.id}/proformas/", {
            "party_id": self.party.id, "cost_centre_id": self.factory_cc.id, "date": "2026-04-10",
            "status": "APPROVED",
            "base_amount": "1000.00", "tax_amount": "180.00", "gross_amount": "1180.00",
        }, format="json")
        self.assertEqual(r_pi.status_code, 201, r_pi.content)
        self.assertEqual(r_pi.json()["status"], "OPEN")

        # 2) Tax Return subtracts posted Credit Note (Sales ₹5000+₹900 GST - CN ₹1000+₹180 GST = ₹4000+₹720)
        sal = create_draft(
            company=self.company, actor=self.admin, voucher_type="SAL", voucher_date=date(2026, 4, 12),
            cost_centre=self.ho_cc, narration="Sale for GST return test", party=self.party,
            gross_amount=Decimal("5900.00"), base_amount=Decimal("5000.00"), tax_amount=Decimal("900.00"),
            lines=[
                {"account_code": "1100", "debit": "5900.00", "credit": "0.00"},
                {"account_code": "4000", "debit": "0.00", "credit": "5000.00"},
                {"account_code": "2210", "debit": "0.00", "credit": "450.00"},
                {"account_code": "2220", "debit": "0.00", "credit": "450.00"},
            ],
            metadata={"tax_type": "CGST_SGST", "tax_rate": "18", "line_items": [{"item_id": self.fg.id, "item_name": "Steel Box", "unit": "Nos", "quantity": "5.000", "line_total": "5000.00"}]},
            lot_allocations=[{"lot_id": self.fg_lot.id, "quantity": "5.000", "direction": "OUT"}],
        )
        cn = create_draft(
            company=self.company, actor=self.admin, voucher_type="RET", voucher_date=date(2026, 4, 13),
            cost_centre=self.ho_cc, narration="Credit Note for return", party=self.party,
            gross_amount=Decimal("1180.00"), base_amount=Decimal("1000.00"), tax_amount=Decimal("180.00"),
            lines=[
                {"account_code": "4000", "debit": "1000.00", "credit": "0.00"},
                {"account_code": "2210", "debit": "90.00", "credit": "0.00"},
                {"account_code": "2220", "debit": "90.00", "credit": "0.00"},
                {"account_code": "1100", "debit": "0.00", "credit": "1180.00"},
            ],
            metadata={"return_kind": "CUSTOMER", "tax_type": "CGST_SGST", "tax_rate": "18", "line_items": [{"item_id": self.fg.id, "item_name": "Steel Box", "unit": "Nos", "quantity": "1.000", "line_total": "1000.00"}]},
            lot_allocations=[{"lot_id": self.fg_lot.id, "quantity": "1.000", "direction": "IN"}],
        )
        self.assertEqual(self.client.post(f"/api/vouchers/{sal.id}/approve/", {}, format="json").status_code, 200)
        self.assertEqual(self.client.post(f"/api/vouchers/{cn.id}/approve/", {}, format="json").status_code, 200)
        tr = self.client.get(f"/api/companies/{self.company.id}/tax-returns/")
        self.assertEqual(tr.status_code, 200, tr.content)
        summary = tr.json()["summary"]
        self.assertEqual(Decimal(summary["out_taxable"]), Decimal("4000.00"))
        self.assertEqual(Decimal(summary["out_total_tax"]), Decimal("720.00"))
        self.assertEqual(Decimal(summary["out_cgst"]), Decimal("360.00"))
        self.assertEqual(Decimal(summary["out_sgst"]), Decimal("360.00"))

        # 3) Company backup & restore succeeds cleanly when CompanyLoan + LoanRepayment exist
        loan = CompanyLoan.objects.create(
            company=self.company, loan_code="LN-001", lender_name="Test Bank",
            principal_amount=Decimal("100000.00"), start_date=date(2026, 4, 1), created_by=self.admin,
        )
        LoanRepayment.objects.create(
            company=self.company, loan=loan, payment_date=date(2026, 4, 15),
            principal_paid=Decimal("10000.00"), interest_paid=Decimal("500.00"), created_by=self.admin,
        )
        bk = self.client.get(f"/api/companies/{self.company.id}/backup/")
        self.assertEqual(bk.status_code, 200, bk.content)
        from django.core.files.uploadedfile import SimpleUploadedFile
        upload = SimpleUploadedFile("backup.json", bk.content, content_type="application/json")
        res_restore = self.client.post(f"/api/companies/{self.company.id}/restore/", {"file": upload}, format="multipart")
        self.assertEqual(res_restore.status_code, 200, res_restore.content)
        self.assertEqual(CompanyLoan.objects.filter(company=self.company).count(), 1)
        self.assertEqual(LoanRepayment.objects.filter(company=self.company).count(), 1)

    def test_factory_inward_grn_to_purchase_bill_flow(self):
        from .models import GLEntry, GoodsReceiptNote
        Account.objects.get_or_create(company=self.company, code="2100", defaults={"name": "Accounts Payable", "account_type": "LIABILITY"})
        Account.objects.get_or_create(company=self.company, code="1310", defaults={"name": "Input CGST", "account_type": "ASSET"})
        Account.objects.get_or_create(company=self.company, code="1320", defaults={"name": "Input SGST", "account_type": "ASSET"})
        supplier = Party.objects.create(
            company=self.company, party_type=Party.PartyType.SUPPLIER,
            name="Gujarat Steel Corp", tax_id="24ABCDE1234F1Z5",
        )
        # 1) Factory records Challan-wise Inward GRN with NO rates & auto-generated /1../4 stickers
        r_grn = self.client.post(f"/api/companies/{self.company.id}/grns/", {
            "date": "2026-04-20",
            "supplier_id": supplier.id,
            "supplier_name": supplier.name,
            "challan_no": "DC-2026-099",
            "challan_date": "2026-04-19",
            "vehicle_lr_no": "GJ-01-XX-4321",
            "cost_centre": "FACTORY",
            "remarks": "Weighbridge slip attached",
            "line_items": [{
                "item_id": self.rm.id,
                "lot_category": "FG",
                "pack_type": "Roll",
                "qty_per_pack": "25",
                "pack_count": 4,
                "loose_qty": "0",
                "quantity": "100",
                "rack_location": "RACK-A1",
                "qc_status": "OK",
                "generate_pieces": True,
            }],
        }, format="json")
        self.assertEqual(r_grn.status_code, 201, r_grn.content)
        grn_data = r_grn.json()
        self.assertEqual(grn_data["status"], "PENDING_BILL")
        self.assertEqual(grn_data["challan_date"], "2026-04-19")
        self.assertFalse(grn_data["is_approved"])
        self.assertEqual(len(grn_data["line_items"]), 1)
        lot_id = grn_data["line_items"][0]["lot_id"]
        lot_number = grn_data["line_items"][0]["lot_number"]
        self.assertEqual(grn_data["line_items"][0]["pieces_created"], 4)
        self.assertEqual(grn_data["line_items"][0]["lot_category"], "FG")

        # 1b) Maker-Checker GRN verification: Staff blocked, Accountant/Manager/Owner approves & stamps FIFO lot notes!
        staff_user = get_user_model().objects.create_user(username="grn_staff", password="StrongPassword123!")
        Membership.objects.create(company=self.company, user=staff_user, role=Membership.Role.STAFF, default_cost_centre=self.factory_cc, permissions=["stock", "production"], active=True)
        self.client.force_authenticate(user=staff_user)
        r_staff_app = self.client.patch(f"/api/companies/{self.company.id}/grns/{grn_data['id']}/", {"action": "APPROVE"}, format="json")
        self.assertEqual(r_staff_app.status_code, 403)
        self.client.force_authenticate(user=self.admin)
        r_grn_app = self.client.patch(f"/api/companies/{self.company.id}/grns/{grn_data['id']}/", {"action": "APPROVE"}, format="json")
        self.assertEqual(r_grn_app.status_code, 200, r_grn_app.content)
        self.assertTrue(r_grn_app.json()["is_approved"])

        # Placeholder lot starts at 0 qty / 0 cost, Challan # & Approved-By preserved & 0 GL entries
        lot = InventoryLot.objects.get(pk=lot_id)
        self.assertEqual(lot.available_quantity, Decimal("0.000"))
        self.assertEqual(lot.unit_cost, Decimal("0.0000"))
        self.assertEqual(lot.lot_category, "FG")
        self.assertEqual(lot.bill_ref, "DC-2026-099")
        self.assertIn("GRN Approved by", lot.notes)
        self.assertIn("19-04-26", lot.batch_specs)
        self.assertEqual(self.LotPiece.objects.filter(lot=lot).count(), 4)
        gl_count_before = GLEntry.objects.filter(company=self.company).count()
        lot_count_before = InventoryLot.objects.filter(company=self.company).count()

        # 2) Accounts converts GRN -> Purchase Bill reusing the EXACT placeholder lot & stickers
        r_bill = self.client.post(f"/api/companies/{self.company.id}/lots/", {
            "voucher_type": "PUR",
            "party_id": supplier.id,
            "received_date": "2026-04-20",
            "due_date": "2026-05-20",
            "supplier_bill_no": "INV-GSC-555",
            "cost_centre": "FACTORY",
            "tax_rate": "18",
            "tax_type": "CGST_SGST",
            "tax_amount": "1800.00",
            "tax_lines": [
                {"account_code": "1310", "amount": "900.00"},
                {"account_code": "1320", "amount": "900.00"},
            ],
            "source_grn_id": grn_data["id"],
            "items": [{
                "item_id": self.rm.id,
                "lot_number": lot_number,
                "quantity": "100.000",
                "unit_cost": "100.0000",
                "rack_location": "RACK-A1",
                "qc_status": "OK",
            }],
        }, format="json")
        self.assertEqual(r_bill.status_code, 201, r_bill.content)
        self.assertEqual(InventoryLot.objects.filter(company=self.company).count(), lot_count_before)
        self.assertEqual(r_bill.json()["lot_ids"], [lot_id])
        self.assertEqual(GLEntry.objects.filter(company=self.company).count(), gl_count_before)

        # 3) Approving the Purchase Bill posts stock, unit_cost, GL & marks GRN BILLED
        v_id = r_bill.json()["voucher_id"]
        r_app = self.client.post(f"/api/vouchers/{v_id}/approve/", {}, format="json")
        self.assertEqual(r_app.status_code, 200, r_app.content)
        lot.refresh_from_db()
        self.assertEqual(lot.available_quantity, Decimal("100.000"))
        self.assertEqual(lot.unit_cost, Decimal("100.0000"))
        self.assertEqual(lot.bill_ref, "DC-2026-099 / INV-GSC-555")
        self.assertIn("GRN Approved by", lot.notes)
        self.assertEqual(self.LotPiece.objects.filter(lot=lot).count(), 4)
        grn_obj = GoodsReceiptNote.objects.get(pk=grn_data["id"])
        self.assertEqual(grn_obj.status, GoodsReceiptNote.Status.BILLED)
        self.assertEqual(grn_obj.converted_voucher_id, v_id)
        self.assertEqual(ledger_totals(self.company)["variance"], Decimal("0.00"))

        # 4) Deleting a billed GRN is blocked; deleting a pending GRN removes its unused placeholder lot
        r_del_billed = self.client.delete(f"/api/companies/{self.company.id}/grns/{grn_data['id']}/")
        self.assertEqual(r_del_billed.status_code, 400)
        r_grn2 = self.client.post(f"/api/companies/{self.company.id}/grns/", {
            "date": "2026-04-21", "supplier_name": supplier.name, "cost_centre": "FACTORY",
            "line_items": [{"item_id": self.rm.id, "quantity": "10", "generate_pieces": False}],
        }, format="json")
        self.assertEqual(r_grn2.status_code, 201, r_grn2.content)
        lot2_id = r_grn2.json()["line_items"][0]["lot_id"]
        r_del_pending = self.client.delete(f"/api/companies/{self.company.id}/grns/{r_grn2.json()['id']}/")
        self.assertEqual(r_del_pending.status_code, 200)
        self.assertFalse(InventoryLot.objects.filter(pk=lot2_id).exists())
