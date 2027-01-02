import base64
import hashlib
import hmac
import secrets
from decimal import Decimal, ROUND_HALF_UP

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist, PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone

from .models import (
    Account, AuditLog, Company, FinancialYear, GLEntry, InventoryItem, InventoryLot, Membership,
    StockMovement, Voucher, VoucherLine, VoucherLotAllocation,
)

CENT = Decimal("0.01")
RESTRICTED_BANK_ROLES = {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA}


def _vault_keys():
    secret = str(settings.SECRET_KEY).encode("utf-8")
    enc_key = hashlib.sha256(b"unitbiz-vault-enc:" + secret).digest()
    mac_key = hashlib.sha256(b"unitbiz-vault-mac:" + secret).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        out.extend(hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest())
        counter += 1
    return bytes(out[:length])


def encrypt_login_secret(plain_password: str) -> str:
    """Encrypt a user's login password at rest for Admin-only recovery/audit viewing."""
    if not plain_password:
        return ""
    enc_key, mac_key = _vault_keys()
    raw = plain_password.encode("utf-8")
    nonce = secrets.token_bytes(16)
    stream = _keystream(enc_key, nonce, len(raw))
    cipher = bytes(a ^ b for a, b in zip(raw, stream))
    tag = hmac.new(mac_key, nonce + cipher, hashlib.sha256).digest()
    return "v1:" + ":".join(base64.urlsafe_b64encode(part).decode("ascii") for part in (nonce, cipher, tag))


def decrypt_login_secret(token: str) -> str:
    """Decrypt a vaulted login password; returns empty string if missing or invalid."""
    if not token or not token.startswith("v1:"):
        return ""
    try:
        _, nonce_b64, cipher_b64, tag_b64 = token.split(":", 3)
        nonce = base64.urlsafe_b64decode(nonce_b64.encode("ascii"))
        cipher = base64.urlsafe_b64decode(cipher_b64.encode("ascii"))
        tag = base64.urlsafe_b64decode(tag_b64.encode("ascii"))
        enc_key, mac_key = _vault_keys()
        expected = hmac.new(mac_key, nonce + cipher, hashlib.sha256).digest()
        if not hmac.compare_digest(tag, expected):
            return ""
        stream = _keystream(enc_key, nonce, len(cipher))
        return bytes(a ^ b for a, b in zip(cipher, stream)).decode("utf-8")
    except Exception:
        return ""


def can_view_restricted_banks(membership):
    return bool(membership and membership.role in RESTRICTED_BANK_ROLES)


def _money(value):
    try:
        amount = Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)
    except (ValueError, TypeError, ArithmeticError) as exc:
        raise ValidationError("Amounts must be valid decimal numbers.") from exc
    if not amount.is_finite() or amount < 0:
        raise ValidationError("Amounts must be finite and non-negative.")
    return amount


def _check_fiscal_year(company, voucher_date):
    year = FinancialYear.objects.select_for_update().filter(
        company=company, start_date__lte=voucher_date, end_date__gte=voucher_date
    ).first()
    if year and year.is_locked:
        raise ValidationError("This financial year is locked; backdated vouchers cannot be changed.")


def _next_serial_for_prefix(company, prefixes, *, posted_only=False):
    import re as _re
    qs = Voucher.objects.filter(company=company)
    if posted_only:
        qs = qs.filter(status=Voucher.Status.POSTED)
    q_filter = Q()
    for p in prefixes:
        q_filter |= Q(number__startswith=p)
    max_num = 0
    for num in qs.filter(q_filter).values_list("number", flat=True):
        m = _re.search(r"-(\d+)$", str(num or "").strip())
        if m:
            max_num = max(max_num, int(m.group(1)))
    return max_num + 1


def _merge_lot_allocations(company, lot_allocations):
    """Validate and aggregate duplicate (lot_id, direction) allocations to prevent unique-constraint 500 errors."""
    merged = {}
    for allocation in lot_allocations:
        try:
            lot = InventoryLot.objects.get(company=company, pk=allocation["lot_id"])
            quantity = Decimal(str(allocation["quantity"]))
            direction = allocation["direction"]
        except (InventoryLot.DoesNotExist, KeyError, ValueError, TypeError, ArithmeticError) as exc:
            raise ValidationError("Select valid stock lots and positive quantities.") from exc
        if not quantity.is_finite() or quantity <= 0 or direction not in VoucherLotAllocation.Direction.values:
            raise ValidationError("Stock allocation quantity and direction are invalid.")
        key = (lot.id, direction)
        if key in merged:
            merged[key] = (lot, merged[key][1] + quantity, direction)
        else:
            merged[key] = (lot, quantity, direction)
    return list(merged.values())


@transaction.atomic
def create_draft(
    *, company, actor, voucher_type, voucher_date, cost_centre, narration, lines,
    reference=None, metadata=None, party=None, gross_amount=0, base_amount=0,
    tax_amount=0, other_cuts=0, payment_status="UNPAID", utr_or_cheque="",
    cleared_date=None, lot_allocations=None,
):
    membership = Membership.objects.select_for_update().filter(
        company=company, user=actor, active=True
    ).first()
    if not membership:
        raise PermissionDenied("You do not have access to this company.")
    if membership.role == Membership.Role.STAFF and (
        not membership.default_cost_centre_id or membership.default_cost_centre_id != cost_centre.id
    ):
        raise PermissionDenied("Your assigned cost centre is locked.")
    if cost_centre.company_id != company.id:
        raise ValidationError("Cost centre must belong to this company.")
    if party is not None and party.company_id != company.id:
        raise ValidationError("Party must belong to this company.")
    company = Company.objects.select_for_update().get(pk=company.pk)
    _check_fiscal_year(company, voucher_date)
    if not lines or len(lines) < 2:
        raise ValidationError("A voucher requires at least two ledger lines.")
    if not isinstance(lines, list) or any(not isinstance(row, dict) for row in lines):
        raise ValidationError("Voucher lines must be a list of ledger line objects.")
    if metadata is not None and not isinstance(metadata, dict):
        raise ValidationError("Voucher metadata must be a JSON object.")
    if payment_status not in {"PAID", "UNPAID", "PARTIAL"}:
        raise ValidationError("Payment status must be PAID, UNPAID, or PARTIAL.")
    if lot_allocations is not None and (
        not isinstance(lot_allocations, list) or any(not isinstance(row, dict) for row in lot_allocations)
    ):
        raise ValidationError("Lot allocations must be a list of allocation objects.")

    type_code = Voucher.VoucherType(voucher_type).value
    lot_allocations = lot_allocations or []
    if voucher_type in {"INV", "RET"} and not lot_allocations:
        raise ValidationError("Inventory and return vouchers must include exact lot allocations.")
    if voucher_type == "SAL" and not (metadata or {}).get("payroll_line_id") and (metadata or {}).get("doc_type") not in {"PROFORMA", "JOB_WORK"} and not lot_allocations:
        raise ValidationError("Sales vouchers must include exact lot allocations.")
    if lot_allocations and (metadata or {}).get("item_id"):
        try:
            expected_quantity = Decimal(str(metadata.get("quantity", "0")))
            allocated_quantity = sum(
                (Decimal(str(row.get("quantity", "0"))) for row in lot_allocations),
                Decimal("0.000"),
            )
        except (ValueError, TypeError, ArithmeticError) as exc:
            raise ValidationError("Lot quantities must be valid decimals.") from exc
        expected_direction = metadata.get("stock_direction")
        if not expected_quantity.is_finite() or expected_quantity <= 0 or allocated_quantity != expected_quantity:
            raise ValidationError("Lot quantities must equal the transaction item quantity exactly.")
        if any(row.get("direction") != expected_direction for row in lot_allocations):
            raise ValidationError("Lot direction must match the transaction stock movement.")
    elif lot_allocations and (metadata or {}).get("total_quantity"):
        try:
            expected_quantity = Decimal(str(metadata.get("total_quantity", "0")))
            allocated_quantity = sum(
                (Decimal(str(row.get("quantity", "0"))) for row in lot_allocations),
                Decimal("0.000"),
            )
        except (ValueError, TypeError, ArithmeticError) as exc:
            raise ValidationError("Lot quantities must be valid decimals.") from exc
        expected_direction = metadata.get("stock_direction")
        if not expected_quantity.is_finite() or expected_quantity <= 0 or allocated_quantity != expected_quantity:
            raise ValidationError("Lot quantities must equal the transaction total item quantity exactly.")
        if expected_direction and any(row.get("direction") != expected_direction for row in lot_allocations):
            raise ValidationError("Lot direction must match the transaction stock movement.")
    if reference and Voucher.objects.filter(company=company, reference=reference).exists():
        raise ValidationError("Duplicate submission blocked: this transaction reference has already been used.")
    doc_prefix = (metadata or {}).get("doc_prefix")
    if doc_prefix in {"PCR", "CWD", "LMP"}:
        type_code = doc_prefix
    elif voucher_type == "SAL" and not (metadata or {}).get("payroll_line_id"):
        type_code = "INV"
    elif voucher_type == "SAL":
        type_code = "SAL"
    elif voucher_type == "INV":
        type_code = "STK"
    else:
        type_code = voucher_type
    next_number = _next_serial_for_prefix(company, [f"TMP-{type_code}-", f"#{type_code}-"])
    number = f"TMP-{type_code}-{next_number:04d}"
    voucher = Voucher.objects.create(
        company=company,
        voucher_type=voucher_type,
        number=number,
        reference=reference,
        voucher_date=voucher_date,
        narration=narration,
        metadata=metadata or {},
        party=party,
        gross_amount=_money(gross_amount),
        base_amount=_money(base_amount),
        tax_amount=_money(tax_amount),
        other_cuts=_money(other_cuts),
        payment_status=payment_status,
        utr_or_cheque=utr_or_cheque,
        cleared_date=cleared_date,
        cost_centre=cost_centre,
        created_by=actor,
    )
    actor_membership = Membership.objects.filter(company=company, user=actor, active=True).first()
    debit_total = Decimal("0.00")
    credit_total = Decimal("0.00")
    for row in lines:
        try:
            account = Account.objects.get(company=company, code=row["account_code"], active=True)
        except Account.DoesNotExist as exc:
            raise ValidationError("Select an active account from this company.") from exc
        if account.is_restricted and not can_view_restricted_banks(actor_membership):
            raise PermissionDenied(f"Account {account.code} - {account.name} is restricted to Admin and CA roles.")
        debit, credit = _money(row.get("debit", 0)), _money(row.get("credit", 0))
        if (debit > 0) == (credit > 0):
            raise ValidationError("Each voucher line must have either a debit or a credit.")
        debit_total += debit
        credit_total += credit
        VoucherLine.objects.create(
            voucher=voucher, account=account, debit=debit, credit=credit,
            description=row.get("description", ""),
        )
    for lot, quantity, direction in _merge_lot_allocations(company, lot_allocations):
        VoucherLotAllocation.objects.create(
            voucher=voucher, lot=lot, quantity=quantity, direction=direction
        )
    if debit_total != credit_total:
        raise ValidationError(f"Unbalanced voucher: debits {debit_total} do not equal credits {credit_total}.")
    AuditLog.objects.create(
        company=company, actor=actor, action="DRAFT_CREATED",
        entity_type="Voucher", entity_id=str(voucher.pk),
        details={"number": voucher.number, "type": voucher.voucher_type},
    )
    return voucher



@transaction.atomic
def update_draft(
    *, voucher_id, actor, voucher_date, cost_centre, narration, lines,
    metadata=None, party=None, gross_amount=0, base_amount=0,
    tax_amount=0, other_cuts=0, payment_status="UNPAID", utr_or_cheque="",
    cleared_date=None, lot_allocations=None,
):
    voucher = Voucher.objects.select_for_update().select_related("company").get(pk=voucher_id)
    company = Company.objects.select_for_update().get(pk=voucher.company_id)
    membership = Membership.objects.select_for_update().filter(
        company=company, user=actor, active=True
    ).first()
    if not membership:
        raise PermissionDenied("You do not have access to this company.")
    if membership.role == Membership.Role.STAFF:
        if voucher.created_by_id != actor.id:
            raise PermissionDenied("Staff can only edit their own vouchers.")
        if not membership.default_cost_centre_id or membership.default_cost_centre_id != cost_centre.id:
            raise PermissionDenied("Your assigned cost centre is locked.")
    if voucher.status != Voucher.Status.DRAFT:
        raise ValidationError("Only draft vouchers can be edited. Posted or rejected vouchers are locked.")
    if cost_centre.company_id != company.id:
        raise ValidationError("Cost centre must belong to this company.")
    if party is not None and party.company_id != company.id:
        raise ValidationError("Party must belong to this company.")
    _check_fiscal_year(company, voucher.voucher_date)
    _check_fiscal_year(company, voucher_date)
    if not lines or len(lines) < 2:
        raise ValidationError("A voucher requires at least two ledger lines.")
    if payment_status not in {"PAID", "UNPAID", "PARTIAL"}:
        raise ValidationError("Payment status must be PAID, UNPAID, or PARTIAL.")
    lot_allocations = lot_allocations or []

    old_meta = voucher.metadata or {}
    new_meta = metadata or {}
    old_snapshot = {
        "Date": str(voucher.voucher_date),
        "Cost Centre": voucher.cost_centre.code,
        "Gross Amount": str(voucher.gross_amount),
        "Base Amount": str(voucher.base_amount),
        "Tax Amount": str(voucher.tax_amount),
        "Narration": voucher.narration,
        "Due Date": str(old_meta.get("due_date") or ""),
        "Supplier Inv #": str(old_meta.get("supplier_bill_no") or old_meta.get("supplier_invoice_no") or old_meta.get("invoice_no") or ""),
        "Vehicle / LR No.": str(old_meta.get("vehicle_lr_no") or old_meta.get("vehicle_no") or old_meta.get("lr_number") or ""),
        "Transport Mode": str(old_meta.get("receipt_mode") or old_meta.get("transport_mode") or ""),
    }
    new_snapshot = {
        "Date": str(voucher_date),
        "Cost Centre": cost_centre.code,
        "Gross Amount": str(_money(gross_amount)),
        "Base Amount": str(_money(base_amount)),
        "Tax Amount": str(_money(tax_amount)),
        "Narration": narration,
        "Due Date": str(new_meta.get("due_date") or ""),
        "Supplier Inv #": str(new_meta.get("supplier_bill_no") or new_meta.get("supplier_invoice_no") or new_meta.get("invoice_no") or ""),
        "Vehicle / LR No.": str(new_meta.get("vehicle_lr_no") or new_meta.get("vehicle_no") or new_meta.get("lr_number") or ""),
        "Transport Mode": str(new_meta.get("receipt_mode") or new_meta.get("transport_mode") or ""),
    }
    edit_diff = {
        k: {"old": old_snapshot[k], "new": new_snapshot[k]}
        for k in old_snapshot
        if old_snapshot[k] != new_snapshot[k]
    }
    voucher.voucher_date = voucher_date
    voucher.cost_centre = cost_centre
    voucher.narration = narration
    merged_meta = dict(metadata or {})
    if edit_diff:
        merged_meta['edit_diff'] = edit_diff
    voucher.metadata = merged_meta
    voucher.party = party
    voucher.gross_amount = _money(gross_amount)
    voucher.base_amount = _money(base_amount)
    voucher.tax_amount = _money(tax_amount)
    voucher.other_cuts = _money(other_cuts)
    voucher.payment_status = payment_status
    voucher.utr_or_cheque = utr_or_cheque
    voucher.cleared_date = cleared_date
    voucher.status = Voucher.Status.DRAFT
    voucher.approved_by = None
    voucher.posted_at = None
    voucher.save()

    GLEntry.objects.filter(voucher=voucher).delete()
    voucher.lines.all().delete()
    debit_total = Decimal("0.00")
    credit_total = Decimal("0.00")
    for row in lines:
        try:
            account = Account.objects.get(company=company, code=row["account_code"], active=True)
        except Account.DoesNotExist as exc:
            raise ValidationError("Select an active account from this company.") from exc
        if account.is_restricted and not can_view_restricted_banks(membership):
            raise PermissionDenied(f"Account {account.code} - {account.name} is restricted to Admin and CA roles.")
        debit, credit = _money(row.get("debit", 0)), _money(row.get("credit", 0))
        if (debit > 0) == (credit > 0):
            raise ValidationError("Each voucher line must have either a debit or a credit.")
        debit_total += debit
        credit_total += credit
        VoucherLine.objects.create(
            voucher=voucher, account=account, debit=debit, credit=credit,
            description=row.get("description", ""),
        )
    voucher.lot_allocations.all().delete()
    for lot, quantity, direction in _merge_lot_allocations(company, lot_allocations):
        VoucherLotAllocation.objects.create(
            voucher=voucher, lot=lot, quantity=quantity, direction=direction
        )
    if debit_total != credit_total:
        raise ValidationError(f"Unbalanced voucher: debits {debit_total} do not equal credits {credit_total}.")
    AuditLog.objects.create(
        company=company, actor=actor, action="DRAFT_UPDATED",
        entity_type="Voucher", entity_id=str(voucher.pk),
        details={"number": voucher.number, "type": voucher.voucher_type},
    )
    return voucher


QTY_QUANT = Decimal("0.001")


def extract_dispatch_lr(meta) -> str:
    """Return the first non-empty LR / vehicle / transport reference from dispatch metadata."""
    if not isinstance(meta, dict):
        return ""
    for key in ("transport_ref", "vehicle_lr_no", "lr_number", "lr_no", "vehicle_no"):
        val = str(meta.get(key) or "").strip()
        if val:
            return val
    return ""


def validate_dispatch_allocations_match_lines(*, company, metadata, alloc_by_item: dict):
    """Ensure allocated OUT lot quantities match invoice/challan line items exactly (0.001 precision)."""
    if not isinstance(metadata, dict):
        return
    req_by_item = {}
    line_items = metadata.get("line_items")
    if isinstance(line_items, list) and line_items:
        for ln in line_items:
            if not isinstance(ln, dict):
                continue
            raw_iid = ln.get("item_id")
            if not raw_iid:
                continue
            try:
                iid = int(raw_iid)
                qty = Decimal(str(ln.get("quantity", "0"))).quantize(QTY_QUANT)
            except (ValueError, TypeError, ArithmeticError) as exc:
                raise ValidationError("Invalid item quantity in dispatch line items.") from exc
            if not qty.is_finite() or qty <= 0:
                continue
            req_by_item[iid] = req_by_item.get(iid, Decimal("0.000")) + qty
    elif metadata.get("item_id") and metadata.get("quantity") is not None:
        try:
            iid = int(metadata["item_id"])
            qty = Decimal(str(metadata["quantity"])).quantize(QTY_QUANT)
        except (ValueError, TypeError, ArithmeticError) as exc:
            raise ValidationError("Invalid item quantity in dispatch metadata.") from exc
        if qty.is_finite() and qty > 0:
            req_by_item[iid] = qty

    if not req_by_item:
        return

    all_ids = set(req_by_item.keys()) | set(alloc_by_item.keys())
    items_map = {
        it.id: it for it in InventoryItem.objects.filter(company=company, pk__in=list(all_ids))
    }
    # Ignore UTILITY items (unlimited stock, no lots required)
    for iid in list(req_by_item.keys()):
        it = items_map.get(iid)
        if it and it.category == InventoryItem.Category.UTILITY:
            req_by_item.pop(iid, None)

    for iid, req_qty in req_by_item.items():
        got_qty = Decimal(str(alloc_by_item.get(iid, Decimal("0.000")))).quantize(QTY_QUANT)
        if got_qty != req_qty:
            it = items_map.get(iid)
            label = f"{it.name} ({it.sku})" if it else f"Item #{iid}"
            unit = f" {it.unit}" if it else ""
            raise ValidationError(
                f"Dispatch quantity mismatch for {label}: allocated {got_qty}{unit} must equal required {req_qty}{unit}."
            )
    extra_ids = set(alloc_by_item.keys()) - set(req_by_item.keys())
    if extra_ids:
        bad = items_map.get(next(iter(extra_ids)))
        label = f"{bad.name} ({bad.sku})" if bad else f"Item #{next(iter(extra_ids))}"
        raise ValidationError(f"Unexpected lot allocated for {label}, which is not on this challan/invoice.")


@transaction.atomic
def post_voucher(*, voucher_id, actor):
    voucher = Voucher.objects.select_for_update().select_related("company", "cost_centre").get(pk=voucher_id)
    Company.objects.select_for_update().get(pk=voucher.company_id)
    membership = Membership.objects.filter(company=voucher.company, user=actor, active=True).first()
    if not membership or not membership.can_approve:
        raise PermissionDenied("Your company role does not have voucher approval authority.")
    if voucher.status != Voucher.Status.DRAFT:
        raise ValidationError("Only draft vouchers can be approved; posted or rejected vouchers cannot be re-approved.")
    if voucher.created_by_id == actor.id and membership.role == Membership.Role.STAFF:
        raise PermissionDenied("Staff cannot approve their own drafts.")
    v_meta = voucher.metadata or {}
    if (
        voucher.voucher_type == Voucher.VoucherType.SALES
        and str(v_meta.get("doc_type") or "").upper() == "CHALLAN"
        and voucher.cost_centre.code == "FACTORY"
    ):
        if str(v_meta.get("dispatch_status") or "").upper() != "DISPATCHED":
            raise ValidationError(
                "Factory dispatch not submitted yet. Submit Lot / Rack, Parcels & LR / Vehicle details in Production & BOM → Dispatch Queue before approving Tax Invoice."
            )
        if not extract_dispatch_lr(v_meta):
            raise ValidationError(
                "Factory dispatch LR / Vehicle number is required before approving Tax Invoice."
            )
        persisted_out = {}
        for alloc in voucher.lot_allocations.select_related("lot").filter(direction=VoucherLotAllocation.Direction.OUT):
            iid = alloc.lot.item_id
            persisted_out[iid] = persisted_out.get(iid, Decimal("0.000")) + alloc.quantity.quantize(QTY_QUANT)
        validate_dispatch_allocations_match_lines(
            company=voucher.company, metadata=v_meta, alloc_by_item=persisted_out,
        )
    _check_fiscal_year(voucher.company, voucher.voucher_date)
    lines = list(voucher.lines.select_related("account"))
    if any(line.account.is_restricted for line in lines) and not can_view_restricted_banks(membership):
        raise PermissionDenied("This voucher uses a restricted bank account accessible only to Admin and CA roles.")
    debit_total = sum((line.debit for line in lines), Decimal("0.00"))
    credit_total = sum((line.credit for line in lines), Decimal("0.00"))
    if len(lines) < 2 or debit_total != credit_total or debit_total <= 0:
        raise ValidationError("Voucher must have at least two lines and balance exactly to 0.00 variance.")
    approval_amount = max(voucher.gross_amount or Decimal("0.00"), debit_total)
    role_limit = membership.company.approval_limits.get(membership.role)
    if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
        if role_limit is not None:
            effective_limit = Decimal(str(role_limit))
            if effective_limit <= 0 or approval_amount > effective_limit:
                raise PermissionDenied(
                    f"Voucher amount {approval_amount} exceeds your role approval limit {effective_limit}."
                )
        elif membership.approval_limit > 0:
            if approval_amount > membership.approval_limit:
                raise PermissionDenied(
                    f"Voucher amount {approval_amount} exceeds your approval limit {membership.approval_limit}."
                )
        elif voucher.voucher_type in {"PAY", "EXP"}:
            raise PermissionDenied(
                f"Payment/Expense amount {approval_amount} requires approval from Manager, GM, CEO, CA, or Admin (your approval limit is 0.00)."
            )
    entry_kind = voucher.metadata.get("entry_kind")
    doc_prefix = (voucher.metadata or {}).get("doc_prefix")
    register_prefix = {
        "partner_contribution": "CAP",
        "fixed_asset": "AST",
        "LOAN_PAYABLE": "OPN",
        "LOAN_RECEIVABLE": "OPN",
        "CUSTOMER_OPENING": "OPN",
        "SUPPLIER_OPENING": "OPN",
        "STOCK_OPENING": "OPN",
    }.get(entry_kind)
    # Reverse any prior GL entries & stock movements if this voucher was previously posted & edited
    # (If Inventory/COGS GL was already posted at Dispatch Challan stage, preserve it cleanly!)
    challan_gl_already_posted = bool(v_meta.get("challan_gl_posted"))
    if challan_gl_already_posted:
        GLEntry.objects.filter(voucher=voucher).exclude(account__code__in=["5300", "1200"]).delete()
    else:
        GLEntry.objects.filter(voucher=voucher).delete()
        for prev_mv in StockMovement.objects.select_for_update().filter(voucher=voucher):
            prev_lot = InventoryLot.objects.select_for_update().get(pk=prev_mv.lot_id)
            prev_lot.available_quantity = prev_lot.available_quantity - prev_mv.quantity_in + prev_mv.quantity_out
            if prev_lot.available_quantity < 0:
                raise ValidationError(f"Cannot re-approve: lot {prev_lot.lot_number} stock would become negative.")
            prev_lot.save(update_fields=["available_quantity"])
        StockMovement.objects.filter(voucher=voucher).delete()

    if not voucher.number.startswith("TMP-"):
        pass
    elif register_prefix:
        serial = _next_serial_for_prefix(voucher.company, [f"#{register_prefix}-"], posted_only=True)
        voucher.number = f"#{register_prefix}-{serial:04d}"
    elif doc_prefix in {"PCR", "CWD", "LMP"}:
        serial = _next_serial_for_prefix(voucher.company, [f"#{doc_prefix}-"], posted_only=True)
        voucher.number = f"#{doc_prefix}-{serial:04d}"
    elif voucher.voucher_type == "SAL" and not (voucher.metadata or {}).get("payroll_line_id"):
        serial = _next_serial_for_prefix(voucher.company, ["#INV-"], posted_only=True)
        voucher.number = f"#INV-{serial:04d}"
    elif voucher.voucher_type == "SAL":
        serial = _next_serial_for_prefix(voucher.company, ["#SAL-"], posted_only=True)
        voucher.number = f"#SAL-{serial:04d}"
    elif voucher.voucher_type == "INV":
        serial = _next_serial_for_prefix(voucher.company, ["#STK-"], posted_only=True)
        voucher.number = f"#STK-{serial:04d}"
    else:
        serial = _next_serial_for_prefix(voucher.company, [f"#{voucher.voucher_type}-"], posted_only=True)
        voucher.number = f"#{voucher.voucher_type}-{serial:04d}"
    # Release any pieces previously dispatched by this voucher (if edited & re-approved)
    from .models import LotPiece
    if not challan_gl_already_posted:
        # Release any pieces previously dispatched by this voucher (if edited & re-approved)
        LotPiece.objects.select_for_update().filter(dispatched_voucher=voucher).update(
            status=LotPiece.Status.IN_STOCK, dispatched_voucher=None, dispatched_date=None
        )
        allocations = list(voucher.lot_allocations.select_related("lot").order_by("lot__received_date", "lot__lot_number"))
        selected_pieces_map = v_meta.get("selected_pieces") if isinstance(v_meta, dict) else None
        cut_pieces_map = v_meta.get("cut_pieces") if isinstance(v_meta, dict) else None
        for allocation in allocations:
            lot = InventoryLot.objects.select_for_update().get(pk=allocation.lot_id, company=voucher.company)
            if allocation.direction == VoucherLotAllocation.Direction.OUT:
                if lot.available_quantity < allocation.quantity:
                    raise ValidationError(
                        f"Insufficient quantity in lot {lot.lot_number}; available {lot.available_quantity}."
                    )
                if isinstance(selected_pieces_map, dict):
                    raw_pnos = selected_pieces_map.get(str(lot.id)) or selected_pieces_map.get(lot.id)
                    raw_cuts = (
                        (cut_pieces_map.get(str(lot.id)) or cut_pieces_map.get(lot.id))
                        if isinstance(cut_pieces_map, dict) else None
                    ) or {}
                    if isinstance(raw_pnos, list) and raw_pnos:
                        piece_nos = [int(p) for p in raw_pnos]
                        pieces_qs = list(LotPiece.objects.select_for_update().filter(lot=lot, piece_no__in=piece_nos))
                        if len(pieces_qs) != len(set(piece_nos)):
                            raise ValidationError(f"Some selected piece numbers do not exist in lot {lot.lot_number}.")
                        already_out = [p.piece_no for p in pieces_qs if p.status != LotPiece.Status.IN_STOCK]
                        if already_out:
                            raise ValidationError(
                                f"Pieces {already_out} in lot {lot.lot_number} are already dispatched or void."
                            )
                        piece_qty_sum = Decimal("0.000")
                        piece_updates = []
                        for p in pieces_qs:
                            c_raw = raw_cuts.get(str(p.piece_no)) if isinstance(raw_cuts, dict) else None
                            if c_raw is not None and str(c_raw).strip() != "":
                                c_qty = Decimal(str(c_raw)).quantize(QTY_QUANT)
                                if not c_qty.is_finite() or c_qty <= 0 or c_qty > p.quantity:
                                    raise ValidationError(
                                        f"Invalid cut quantity {c_qty} for piece /{p.piece_no} in lot {lot.lot_number} (available {p.quantity})."
                                    )
                            else:
                                c_qty = p.quantity
                            piece_qty_sum += c_qty
                            piece_updates.append((p, c_qty))
                        if piece_qty_sum != allocation.quantity:
                            raise ValidationError(
                                f"Selected piece total ({piece_qty_sum}) in lot {lot.lot_number} must equal allocated qty ({allocation.quantity})."
                            )
                        for p, c_qty in piece_updates:
                            if c_qty < p.quantity:
                                orig_qty = p.quantity
                                p.quantity = (p.quantity - c_qty).quantize(QTY_QUANT)
                                cut_note = f"OPEN/CUT -{c_qty:g} ({voucher.number}, was {orig_qty:g})"
                                p.notes = f"{p.notes} | {cut_note}".strip(" |")[:200]
                                p.save(update_fields=["quantity", "notes"])
                            else:
                                p.status = LotPiece.Status.DISPATCHED
                                p.dispatched_voucher = voucher
                                p.dispatched_date = voucher.voucher_date
                                p.save(update_fields=["status", "dispatched_voucher", "dispatched_date"])
                lot.available_quantity -= allocation.quantity
                quantity_in, quantity_out = Decimal("0.000"), allocation.quantity
            else:
                lot.available_quantity += allocation.quantity
                quantity_in, quantity_out = allocation.quantity, Decimal("0.000")
            lot.save(update_fields=["available_quantity"])
            StockMovement.objects.create(
                company=voucher.company, lot=lot, voucher=voucher,
                quantity_in=quantity_in, quantity_out=quantity_out, created_by=actor,
            )
    for line in lines:
        if line.account.is_cash_or_bank and line.credit:
            totals = GLEntry.objects.filter(company=voucher.company, account=line.account).aggregate(
                debit=Sum("debit"), credit=Sum("credit")
            )
            balance = (totals["debit"] or Decimal("0.00")) - (totals["credit"] or Decimal("0.00"))
            if balance < line.credit:
                raise ValidationError(
                    f"Insufficient live {line.account.name} balance to pay {line.credit}."
                )
            if line.account.code == "1010" and (voucher.metadata or {}).get("unit_cash_check"):
                cc_totals = GLEntry.objects.filter(
                    company=voucher.company, account=line.account, cost_centre=voucher.cost_centre
                ).aggregate(debit=Sum("debit"), credit=Sum("credit"))
                cc_balance = (cc_totals["debit"] or Decimal("0.00")) - (cc_totals["credit"] or Decimal("0.00"))
                if cc_balance < line.credit:
                    raise ValidationError(
                        f"Insufficient {voucher.cost_centre.name} Cash Counter balance ({cc_balance}) to pay {line.credit}. Withdraw cash from Bank first."
                    )
        if challan_gl_already_posted and line.account.code in {"5300", "1200"}:
            continue
        GLEntry.objects.create(
            company=voucher.company, voucher=voucher, line=line, account=line.account,
            cost_centre=voucher.cost_centre, debit=line.debit, credit=line.credit,
        )
    voucher.status = Voucher.Status.POSTED
    voucher.approved_by = actor
    voucher.posted_at = timezone.now()
    update_fields = ["number", "status", "approved_by", "posted_at"]
    if voucher.voucher_type in {
        Voucher.VoucherType.PAYMENT, Voucher.VoucherType.RECEIPT, Voucher.VoucherType.EXPENSE,
    }:
        voucher.payment_status = "PAID"
        update_fields.append("payment_status")
    voucher.save(update_fields=update_fields)
    production_order_id = voucher.metadata.get("production_order_id")
    if production_order_id:
        from .models import ProductionOrder

        order = ProductionOrder.objects.select_for_update().get(
            pk=production_order_id, company=voucher.company
        )
        order.status = ProductionOrder.Status.COMPLETED
        order.completed_by = actor
        order.save(update_fields=["status", "completed_by"])
    payroll_line_id = voucher.metadata.get("payroll_line_id")
    if payroll_line_id:
        from .models import PayrollLine, PayrollRun

        payroll_line = PayrollLine.objects.select_for_update().select_related("run").get(
            pk=payroll_line_id, run__company=voucher.company
        )
        if not payroll_line.run.lines.filter(
            Q(paid_voucher__isnull=True) | Q(paid_voucher__status=Voucher.Status.DRAFT)
        ).exists():
            payroll_line.run.status = PayrollRun.Status.PAID
            payroll_line.run.save(update_fields=["status"])
    if voucher.voucher_type == Voucher.VoucherType.SALES:
        from .models import ProformaInvoice

        src_pi_id = v_meta.get("source_proforma_id")
        src_pi_num = v_meta.get("source_proforma_number")
        pi_qs = ProformaInvoice.objects.select_for_update().filter(company=voucher.company)
        pi_obj = None
        if src_pi_id:
            pi_obj = pi_qs.filter(pk=src_pi_id).first()
        if not pi_obj and src_pi_num:
            pi_obj = pi_qs.filter(number=src_pi_num).first()
        if pi_obj:
            pi_obj.status = ProformaInvoice.Status.CONVERTED
            pi_obj.converted_voucher = voucher
            pi_obj.save(update_fields=["status", "converted_voucher", "updated_at"])
        ProformaInvoice.objects.filter(
            company=voucher.company, converted_voucher=voucher
        ).exclude(status=ProformaInvoice.Status.CONVERTED).update(
            status=ProformaInvoice.Status.CONVERTED
        )
    if voucher.voucher_type == Voucher.VoucherType.PURCHASE:
        from .models import GoodsReceiptNote
        src_grn_id = v_meta.get("source_grn_id")
        if src_grn_id:
            grn_obj = GoodsReceiptNote.objects.select_for_update().filter(
                company=voucher.company, pk=src_grn_id
            ).first()
            if grn_obj:
                # Apply actual billed unit costs onto the GRN's placeholder FIFO lots
                cost_by_lot = {}
                for ln in (v_meta.get("line_items") or []):
                    if isinstance(ln, dict) and ln.get("lot_id") and ln.get("unit_cost"):
                        try:
                            cost_by_lot[int(ln["lot_id"])] = Decimal(str(ln["unit_cost"])).quantize(Decimal("0.0001"))
                        except (ValueError, TypeError, ArithmeticError):
                            pass
                for lid, u_cost in cost_by_lot.items():
                    if u_cost > 0:
                        lot_obj = InventoryLot.objects.filter(company=voucher.company, pk=lid).first()
                        if lot_obj:
                            new_inv_ref = str(v_meta.get("supplier_bill_no") or voucher.number).strip()
                            prev_ref = str(lot_obj.bill_ref or "").strip()
                            challan_no = str(grn_obj.challan_no or "").strip()
                            if challan_no and challan_no.lower() not in new_inv_ref.lower():
                                merged_ref = f"{challan_no} / {new_inv_ref}"[:80]
                            elif prev_ref and prev_ref.lower() not in new_inv_ref.lower() and new_inv_ref.lower() not in prev_ref.lower() and not prev_ref.startswith("GRN-"):
                                merged_ref = f"{prev_ref} / {new_inv_ref}"[:80]
                            else:
                                merged_ref = new_inv_ref[:80]
                            lot_obj.unit_cost = u_cost
                            lot_obj.bill_ref = merged_ref
                            lot_obj.save(update_fields=["unit_cost", "bill_ref"])
                grn_obj.status = GoodsReceiptNote.Status.BILLED
                grn_obj.converted_voucher = voucher
                grn_obj.save(update_fields=["status", "converted_voucher", "updated_at"])
    AuditLog.objects.create(
        company=voucher.company, actor=actor, action="VOUCHER_POSTED",
        entity_type="Voucher", entity_id=str(voucher.pk),
        details={"number": voucher.number, "type": voucher.voucher_type},
    )
    return voucher


@transaction.atomic
def reject_voucher(*, voucher_id, actor):
    voucher = Voucher.objects.select_for_update().select_related("company").get(pk=voucher_id)
    membership = Membership.objects.filter(company=voucher.company, user=actor, active=True).first()
    if not membership or not membership.can_approve:
        raise PermissionDenied("Your company role does not have voucher rejection authority.")
    if voucher.status != Voucher.Status.DRAFT:
        raise ValidationError("Only draft vouchers can be rejected; posted or rejected vouchers cannot be modified.")
    # Reverse any Inventory/COGS GL & stock deduction that occurred at Dispatch Challan stage
    if (voucher.metadata or {}).get("challan_gl_posted"):
        GLEntry.objects.filter(voucher=voucher).delete()
        for prev_mv in StockMovement.objects.select_for_update().filter(voucher=voucher):
            prev_lot = InventoryLot.objects.select_for_update().get(pk=prev_mv.lot_id)
            prev_lot.available_quantity = prev_lot.available_quantity - prev_mv.quantity_in + prev_mv.quantity_out
            prev_lot.save(update_fields=["available_quantity"])
        StockMovement.objects.filter(voucher=voucher).delete()
        from .models import LotPiece
        LotPiece.objects.select_for_update().filter(dispatched_voucher=voucher).update(
            status=LotPiece.Status.IN_STOCK, dispatched_voucher=None, dispatched_date=None
        )
        # Restore any partially cut piece quantities recorded in metadata.cut_piece_restores
        cut_restores = (voucher.metadata or {}).get("cut_piece_restores") or {}
        if isinstance(cut_restores, dict):
            for lot_key, pc_map in cut_restores.items():
                if not isinstance(pc_map, dict):
                    continue
                for pno_str, add_qty in pc_map.items():
                    try:
                        p = LotPiece.objects.select_for_update().get(lot_id=int(lot_key), piece_no=int(pno_str))
                        p.quantity = (p.quantity + Decimal(str(add_qty))).quantize(QTY_QUANT)
                        p.status = LotPiece.Status.IN_STOCK
                        p.save(update_fields=["quantity", "status"])
                    except (LotPiece.DoesNotExist, ValueError, TypeError):
                        pass
        next_meta = dict(voucher.metadata or {})
        next_meta["challan_gl_posted"] = False
        next_meta["cut_piece_restores"] = {}
        voucher.metadata = next_meta
    voucher.status = Voucher.Status.REJECTED
    voucher.approved_by = actor
    voucher.save(update_fields=["status", "approved_by", "metadata"])
    if voucher.voucher_type == Voucher.VoucherType.SALES:
        from .models import ProformaInvoice
        ProformaInvoice.objects.filter(
            company=voucher.company,
            converted_voucher=voucher,
            status=ProformaInvoice.Status.SENT_TO_FACTORY,
        ).update(status=ProformaInvoice.Status.APPROVED, converted_voucher=None)
    AuditLog.objects.create(
        company=voucher.company, actor=actor, action="VOUCHER_REJECTED",
        entity_type="Voucher", entity_id=str(voucher.pk),
        details={"number": voucher.number, "type": voucher.voucher_type},
    )
    return voucher


def ledger_totals(company):
    totals = GLEntry.objects.filter(company=company).aggregate(
        debit=Sum("debit"), credit=Sum("credit")
    )
    debit = totals["debit"] or Decimal("0.00")
    credit = totals["credit"] or Decimal("0.00")
    return {"debit": debit, "credit": credit, "variance": debit - credit}
