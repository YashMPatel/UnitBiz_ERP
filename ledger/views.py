from rest_framework.response import Response
import hashlib
import hmac
import json
import logging
import re
import secrets
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.utils.crypto import get_random_string
from django.utils import timezone
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Count, DecimalField, ExpressionWrapper, F, Max, Q, Sum
from django.apps import apps
from django.db.utils import IntegrityError
from django.http import HttpResponse, JsonResponse
from django.core import serializers
from django.forms.models import model_to_dict
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ParseError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework_simplejwt.tokens import RefreshToken

from .models import (
    Account, AuditLog, BankReconciliation, BillOfMaterials, BOMLine, CapitalContribution,
    Company, CompanyLoan, CompanyPartner, CostCentre, CrmActivity, CrmLead, DocumentQueryFlag,
    EmailOTP, FinancialYear, FixedAsset, GLEntry, GoodsReceiptNote, InventoryItem, InventoryLot, JobWorkMaterialEntry,
    LoanRepayment, LotPiece, Membership, MonthlyStockCount, Party, PaymentAllocation, PayrollLine, PayrollRun,
    PendingSignup, ProductionMaterial, ProductionOrder, StockMovement, Voucher,
    ProformaInvoice, VoucherLine, VoucherLotAllocation, default_company_features, default_party_print_prefs,
)

logger = logging.getLogger(__name__)

ALLOWED_STICKERS_PER_PAGE = (6, 8, 10, 12, 14, 15, 16, 18)


def _normalize_company_features(raw):
    defaults = default_company_features()
    if not isinstance(raw, dict):
        return defaults
    out = dict(defaults)
    for key in (
        "packing_details", "qc_and_month_color", "sub_lot_pieces", "a4_stickers",
        "inv_show_logo", "inv_show_phone_email", "inv_show_factory_address",
        "inv_show_pan", "inv_show_msme", "inv_show_cin", "inv_show_bank_qr", "inv_show_hsn_summary",
        "crm_enabled",
    ):
        if key in raw:
            out[key] = bool(raw[key])
    if "crm_sources" in raw and isinstance(raw["crm_sources"], list):
        seen_src = set()
        clean_src = []
        for s in raw["crm_sources"]:
            txt = str(s or "").strip()[:60]
            if txt and txt.lower() not in seen_src:
                seen_src.add(txt.lower())
                clean_src.append(txt)
            if len(clean_src) >= 40:
                break
        if clean_src:
            out["crm_sources"] = clean_src
    if "invoice_style" in raw:
        style = str(raw["invoice_style"] or "classic").strip().lower()
        out["invoice_style"] = style if style in {"classic", "modern"} else "classic"
    if "business_preset" in raw:
        preset = str(raw["business_preset"] or "custom").strip().lower()
        out["business_preset"] = preset if preset in {"trading", "manufacturing", "jobwork", "services", "custom"} else "custom"
    if "hsn_digits" in raw:
        try:
            hd = int(raw["hsn_digits"])
        except (ValueError, TypeError):
            hd = 8
        out["hsn_digits"] = hd if hd in {4, 6, 8} else 8
    if "default_stickers_per_page" in raw:
        try:
            spp = int(raw["default_stickers_per_page"])
        except (ValueError, TypeError):
            spp = defaults["default_stickers_per_page"]
        out["default_stickers_per_page"] = spp if spp in ALLOWED_STICKERS_PER_PAGE else defaults["default_stickers_per_page"]
    return out


def _normalize_party_print_prefs(raw):
    defaults = default_party_print_prefs()
    if not isinstance(raw, dict):
        return defaults
    out = dict(defaults)
    for key in ("show_phone", "show_email", "show_pan", "show_contact_person"):
        if key in raw:
            out[key] = bool(raw[key])
    return out


def _build_packing_text(pack_type, qty_per_pack, pack_count, loose_qty, unit=""):
    parts = []
    unit_label = f" {unit}" if unit else ""
    if pack_type and qty_per_pack is not None and qty_per_pack > 0:
        qpp_str = f"{qty_per_pack.normalize():f}"
        parts.append(f"1 {pack_type} = {qpp_str}{unit_label}")
    breakdown = []
    if pack_type and pack_count is not None and pack_count > 0:
        breakdown.append(f"{pack_count} {pack_type}")
    if loose_qty is not None and loose_qty > 0:
        lq_str = f"{loose_qty.normalize():f}"
        breakdown.append(f"{lq_str} loose")
    if breakdown:
        parts.append(" + ".join(breakdown))
    return " | ".join(parts)[:160]


def _opt_nonneg_decimal(val, label):
    if val is None or str(val).strip() == "":
        return None
    dec = Decimal(str(val).strip())
    if not dec.is_finite() or dec < 0:
        raise ValidationError(f"{label} must be a non-negative number.")
    return dec.quantize(Decimal("0.001"))


def _opt_nonneg_int(val, label):
    if val is None or str(val).strip() == "":
        return None
    raw = str(val).strip()
    dec = Decimal(raw)
    if not dec.is_finite() or dec < 0 or dec != int(dec):
        raise ValidationError(f"{label} must be a non-negative whole number.")
    return int(dec)


def _extract_lot_extras(payload, *, default_supplier="", default_bill_ref="", unit=""):
    work_type = str(payload.get("work_type") or "").strip().upper()
    if work_type and work_type not in InventoryLot.WorkType.values:
        raise ValidationError("Invalid work type. Choose MFG, JOB, TD, FAB, or ASM.")
    lot_category = str(payload.get("lot_category") or "").strip().upper()
    if lot_category and lot_category not in InventoryLot.LotCategory.values:
        raise ValidationError("Invalid lot category. Choose TDR, RM, WIP, or FG.")
    qc_status = str(payload.get("qc_status") or "OK").strip().upper() or "OK"
    if qc_status not in InventoryLot.QCStatus.values:
        raise ValidationError("Invalid QC status. Choose OK, HOLD, PENDING, or REJECT.")
    pack_type = str(payload.get("pack_type") or "").strip()[:24]
    qty_per_pack = _opt_nonneg_decimal(payload.get("qty_per_pack"), "Qty per pack")
    pack_count = _opt_nonneg_int(payload.get("pack_count"), "Full packs count")
    loose_qty = _opt_nonneg_decimal(payload.get("loose_qty"), "Loose qty")
    packing_text = str(payload.get("packing_text") or "").strip()[:160]
    if not packing_text:
        packing_text = _build_packing_text(pack_type, qty_per_pack, pack_count, loose_qty, unit=unit)
    rack_location = str(payload.get("rack_location") or "").strip()[:60]
    supplier_name = str(payload.get("supplier_name") or default_supplier or "").strip()[:160]
    bill_ref = str(payload.get("bill_ref") or default_bill_ref or "").strip()[:80]
    notes = str(payload.get("notes") or "").strip()
    return {
        "work_type": work_type,
        "lot_category": lot_category,
        "qc_status": qc_status,
        "pack_type": pack_type,
        "qty_per_pack": qty_per_pack,
        "pack_count": pack_count,
        "loose_qty": loose_qty,
        "packing_text": packing_text,
        "rack_location": rack_location,
        "supplier_name": supplier_name,
        "bill_ref": bill_ref,
        "notes": notes,
    }


def _lot_to_dict(lot, reserved=Decimal("0.000"), pieces_total=0, pieces_in_stock=0):
    effective_avail = max(Decimal("0.000"), (lot.available_quantity - reserved).quantize(Decimal("0.001")))
    return {
        "id": lot.id, "sku": lot.item.sku, "item": lot.item.name,
        "item_id": lot.item_id, "unit": lot.item.unit, "unit_cost": str(lot.unit_cost),
        "lot_number": lot.lot_number, "received_date": lot.received_date.isoformat(),
        "available_quantity": str(effective_avail),
        "raw_available_quantity": str(lot.available_quantity),
        "reserved_quantity": str(reserved),
        "batch_specs": lot.batch_specs or lot.item.batch_specs,
        "work_type": lot.work_type or "",
        "lot_category": lot.lot_category or "",
        "qc_status": lot.qc_status or "OK",
        "pack_type": lot.pack_type or "",
        "qty_per_pack": str(lot.qty_per_pack) if lot.qty_per_pack is not None else "",
        "pack_count": lot.pack_count if lot.pack_count is not None else "",
        "loose_qty": str(lot.loose_qty) if lot.loose_qty is not None else "",
        "packing_text": lot.packing_text or "",
        "rack_location": lot.rack_location or "",
        "supplier_name": lot.supplier_name or "",
        "bill_ref": lot.bill_ref or "",
        "notes": lot.notes or "",
        "pieces_total": int(pieces_total or 0),
        "pieces_in_stock": int(pieces_in_stock or 0),
    }
from .services import (
    _check_fiscal_year, can_view_restricted_banks, create_draft, update_draft,
    decrypt_login_secret, encrypt_login_secret, extract_dispatch_lr, ledger_totals,
    post_voucher, reject_voucher, validate_dispatch_allocations_match_lines,
)

MODULE_PERMISSIONS = {
    "approvals", "petty_cash", "crm", "selling", "buying", "customers", "suppliers",
    "returns", "stock", "stock_ledger", "production", "payments", "capital",
    "ledger", "reports", "tax", "users", "settings",
}
DEFAULT_CHART = [
    ("1000", "Bank", "ASSET", True),
    ("1005", "Capital & Reserve Bank (Admin/CA Only)", "ASSET", True),
    ("1010", "Cash-in-Hand", "ASSET", True),
    ("1100", "Accounts Receivable", "ASSET", False), ("1200", "Inventory", "ASSET", False),
    ("1300", "Input Tax Credit", "ASSET", False), ("1400", "Staff Advances", "ASSET", False),
    ("1500", "Fixed Assets", "ASSET", False),
    ("2000", "Loans Payable", "LIABILITY", False), ("2100", "Accounts Payable", "LIABILITY", False),
    ("2200", "GST / HST Payable", "LIABILITY", False), ("3000", "Partner Capital", "EQUITY", False),
    ("2300", "Payroll Statutory Payable (PF/PT/ESI/TDS)", "LIABILITY", False),
    ("2210", "CGST Payable", "LIABILITY", False), ("2220", "SGST Payable", "LIABILITY", False),
    ("2230", "IGST Payable", "LIABILITY", False),
    ("1310", "CGST Input Tax Credit", "ASSET", False), ("1320", "SGST Input Tax Credit", "ASSET", False),
    ("1330", "IGST Input Tax Credit", "ASSET", False),
    ("4000", "Sales", "INCOME", False), ("4100", "Sales Returns", "INCOME", False),
    ("5000", "Purchases", "EXPENSE", False), ("5100", "Operating Expenses", "EXPENSE", False),
    ("5200", "Salaries & Wages", "EXPENSE", False), ("5300", "Cost of Goods Sold", "EXPENSE", False),
    ("5400", "Interest & Finance Charges", "EXPENSE", False),
]


def _json(request):
    try:
        return json.loads(request.body or "{}")
    except json.JSONDecodeError as exc:
        raise ParseError("Request body must be valid JSON.") from exc


def _error(exc):
    if isinstance(exc, PermissionDenied):
        return JsonResponse({"error": str(exc)}, status=403)
    if isinstance(exc, ValidationError):
        message = exc.messages[0] if exc.messages else str(exc)
        return JsonResponse({"error": message}, status=400)
    raise exc


def _membership(user, company_id):
    return Membership.objects.select_related("company", "default_cost_centre").get(
        user=user, company_id=company_id, active=True
    )


def _cost_centre_for(membership, code):
    if membership.role == Membership.Role.STAFF:
        if not membership.default_cost_centre_id:
            raise ValidationError("Staff membership has no assigned cost centre.")
        return membership.default_cost_centre
    try:
        return CostCentre.objects.get(company=membership.company, code=code)
    except CostCentre.DoesNotExist as exc:
        raise ValidationError("Select a cost centre from this company.") from exc


def _account(company, code):
    try:
        return Account.objects.get(company=company, code=code, active=True)
    except Account.DoesNotExist as exc:
        raise ValidationError(f"Company chart of accounts is missing active account {code}.") from exc


def _validate_phone(value):
    phone = str(value or "").strip()
    if not phone:
        return ""
    if re.fullmatch(r"(?:\+(?:91|1)\s*)?\d{10}", phone):
        if phone.startswith("+91"):
            return f"+91 {phone[3:].strip()}"
        if phone.startswith("+1"):
            return f"+1 {phone[2:].strip()}"
        return phone
    raise ValidationError("Phone number must use +91 or +1 with exactly 10 numeric digits.")


def _has_module_access(membership, module):
    if membership.role in {Membership.Role.ADMIN, Membership.Role.OWNER}:
        return True
    if membership.permissions:
        return module in membership.permissions
    if membership.role in {Membership.Role.ACCOUNTANT, Membership.Role.CA}:
        return module not in {"users", "settings"}
    if membership.role == Membership.Role.STAFF:
        return module in {
            "petty_cash", "selling", "buying", "customers", "suppliers",
            "returns", "stock", "stock_ledger", "production",
        }
    return module in {"approvals", "ledger", "reports", "tax", "users"}


from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.throttling import AnonRateThrottle


class AuthRateThrottle(AnonRateThrottle):
    scope = "auth"


class EmailOTPRateThrottle(AnonRateThrottle):
    scope = "email_otp"


EMAIL_OTP_TTL_MINUTES = 10
EMAIL_OTP_COOLDOWN_SECONDS = 60
GENERIC_OTP_SENT_MSG = (
    "If an active account matches those details and has a registered email, "
    "a 6-digit OTP has been sent. Please check your inbox (and spam folder) — valid for 10 minutes."
)
GENERIC_REMINDER_SENT_MSG = (
    "If an active account matches those details and has a registered email, "
    "we have emailed a login reminder (including your Username) to that registered inbox."
)


def _smtp_is_configured():
    return bool(
        str(getattr(settings, "EMAIL_HOST", "") or "").strip()
        and str(getattr(settings, "EMAIL_HOST_USER", "") or "").strip()
    )


def _hash_email_otp(user_id, purpose, code):
    key = str(settings.SECRET_KEY).encode("utf-8")
    msg = f"{user_id}:{purpose}:{code}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def _find_user_by_identifier(identifier):
    user_model = get_user_model()
    return user_model.objects.filter(
        Q(username__iexact=identifier) | Q(email__iexact=identifier)
    ).first()


@api_view(["GET"])
@permission_classes([AllowAny])
def auth_email_status(_request):
    return JsonResponse({"smtp_configured": _smtp_is_configured()})


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([EmailOTPRateThrottle])
def forgot_password(request):
    payload = _json(request)
    identifier = str(
        payload.get("identifier") or payload.get("username") or payload.get("email") or ""
    ).strip()
    if not identifier:
        return JsonResponse({"error": "Please enter your Username or Registered Email."}, status=400)

    if not _smtp_is_configured():
        return JsonResponse(
            {
                "error": (
                    "Email OTP service is not configured on this server yet. "
                    "Ask your Company Admin to configure SMTP (EMAIL_HOST / EMAIL_HOST_USER) "
                    "or reset your password from Users & Roles."
                )
            },
            status=503,
        )

    user = _find_user_by_identifier(identifier)
    recipient = (user.email or "").strip() if user else ""
    if not user or not user.is_active or not recipient or "@" not in recipient:
        return JsonResponse(
            {"sent": True, "expires_minutes": EMAIL_OTP_TTL_MINUTES, "message": GENERIC_OTP_SENT_MSG},
            status=200,
        )

    now = timezone.now()
    recent_otp = EmailOTP.objects.filter(
        user=user,
        purpose=EmailOTP.Purpose.PASSWORD_RESET,
        used_at__isnull=True,
        created_at__gte=now - timedelta(seconds=EMAIL_OTP_COOLDOWN_SECONDS),
    ).first()
    if recent_otp:
        return JsonResponse(
            {
                "sent": True,
                "expires_minutes": EMAIL_OTP_TTL_MINUTES,
                "cooldown_seconds": EMAIL_OTP_COOLDOWN_SECONDS,
                "message": GENERIC_OTP_SENT_MSG,
            },
            status=200,
        )

    code = f"{secrets.randbelow(1_000_000):06d}"
    code_hash = _hash_email_otp(user.id, EmailOTP.Purpose.PASSWORD_RESET, code)
    expires_at = now + timedelta(minutes=EMAIL_OTP_TTL_MINUTES)

    with transaction.atomic():
        EmailOTP.objects.filter(
            user=user, purpose=EmailOTP.Purpose.PASSWORD_RESET, used_at__isnull=True
        ).update(used_at=now)
        otp_row = EmailOTP.objects.create(
            user=user,
            email=recipient,
            purpose=EmailOTP.Purpose.PASSWORD_RESET,
            code_hash=code_hash,
            expires_at=expires_at,
        )

    try:
        send_mail(
            subject="UnitBiz ERP — Password Reset OTP",
            message=(
                f"Hello {user.first_name or user.username},\n\n"
                f"Use the 6-digit One-Time Password (OTP) below to reset your UnitBiz ERP password:\n\n"
                f"Username: {user.username}\n"
                f"OTP Code: {code}\n\n"
                f"This OTP expires in {EMAIL_OTP_TTL_MINUTES} minutes and can only be used once.\n\n"
                f"If you did not request a password reset, please ignore this email — your password has NOT changed.\n\n"
                f"— UnitBiz ERP Security"
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[recipient],
            fail_silently=False,
        )
    except Exception:
        logger.exception("Failed to send password reset OTP email for user_id=%s", user.id)
        otp_row.delete()
        return JsonResponse(
            {"error": "Unable to send OTP email right now. Please try again later or contact your Company Admin."},
            status=500,
        )

    return JsonResponse(
        {"sent": True, "expires_minutes": EMAIL_OTP_TTL_MINUTES, "message": GENERIC_OTP_SENT_MSG},
        status=200,
    )


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([EmailOTPRateThrottle])
def reset_password_with_otp(request):
    payload = _json(request)
    identifier = str(
        payload.get("identifier") or payload.get("username") or payload.get("email") or ""
    ).strip()
    otp = str(payload.get("otp") or "").strip()
    new_password = str(payload.get("new_password") or "")

    if not identifier:
        return JsonResponse({"error": "Enter your Username or Registered Email."}, status=400)
    if not re.fullmatch(r"\d{6}", otp):
        return JsonResponse({"error": "Enter the valid 6-digit OTP code from your email."}, status=400)
    if not new_password:
        return JsonResponse({"error": "Enter a new password."}, status=400)

    user = _find_user_by_identifier(identifier)
    if not user or not user.is_active:
        return JsonResponse({"error": "Invalid or expired OTP. Please request a new code."}, status=400)

    now = timezone.now()
    otp_row = (
        EmailOTP.objects.filter(
            user=user,
            purpose=EmailOTP.Purpose.PASSWORD_RESET,
            used_at__isnull=True,
        )
        .order_by("-created_at", "-id")
        .first()
    )
    if not otp_row or otp_row.expires_at < now:
        return JsonResponse({"error": "Invalid or expired OTP. Please request a new code."}, status=400)
    if otp_row.attempts >= otp_row.max_attempts:
        otp_row.used_at = now
        otp_row.save(update_fields=["used_at"])
        return JsonResponse({"error": "Too many incorrect OTP attempts. Please request a new code."}, status=400)

    expected_hash = _hash_email_otp(user.id, EmailOTP.Purpose.PASSWORD_RESET, otp)
    if not hmac.compare_digest(otp_row.code_hash, expected_hash):
        otp_row.attempts += 1
        update_fields = ["attempts"]
        remaining = otp_row.max_attempts - otp_row.attempts
        if remaining <= 0:
            otp_row.used_at = now
            update_fields.append("used_at")
        otp_row.save(update_fields=update_fields)
        if remaining <= 0:
            return JsonResponse({"error": "Too many incorrect OTP attempts. Please request a new code."}, status=400)
        return JsonResponse(
            {"error": f"Incorrect OTP code. {remaining} attempt(s) remaining."},
            status=400,
        )

    try:
        validate_password(new_password, user)
    except ValidationError as exc:
        return _error(exc)

    with transaction.atomic():
        user.set_password(new_password)
        user.save(update_fields=["password"])
        memberships = list(Membership.objects.filter(user=user))
        Membership.objects.filter(user=user).update(
            encrypted_login_secret=encrypt_login_secret(new_password)
        )
        EmailOTP.objects.filter(
            user=user, purpose=EmailOTP.Purpose.PASSWORD_RESET, used_at__isnull=True
        ).update(used_at=now)
        for m in memberships:
            if m.active:
                AuditLog.objects.create(
                    company=m.company,
                    actor=user,
                    action="PASSWORD_RESET_EMAIL_OTP",
                    entity_type="User",
                    entity_id=str(user.id),
                    details={"username": user.username},
                )

    return JsonResponse(
        {
            "username": user.username,
            "message": "Password reset successfully! You can now sign in with your new password.",
        },
        status=200,
    )


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([EmailOTPRateThrottle])
def forgot_email_reminder(request):
    payload = _json(request)
    identifier = str(
        payload.get("identifier") or payload.get("username") or payload.get("email") or ""
    ).strip()
    if not identifier:
        return JsonResponse({"error": "Enter your Username or Registered Email."}, status=400)

    if not _smtp_is_configured():
        return JsonResponse(
            {
                "error": (
                    "Email reminder service is not configured on this server yet. "
                    "Please ask your Company Admin (Users & Roles) to confirm your Username or Email."
                )
            },
            status=503,
        )

    user = _find_user_by_identifier(identifier)
    recipient = (user.email or "").strip() if user else ""
    if not user or not user.is_active or not recipient or "@" not in recipient:
        return JsonResponse({"sent": True, "message": GENERIC_REMINDER_SENT_MSG}, status=200)

    now = timezone.now()
    # Reuse EmailOTP table for cooldown tracking on EMAIL_VERIFY/reminder requests
    recent = EmailOTP.objects.filter(
        user=user,
        purpose=EmailOTP.Purpose.EMAIL_VERIFY,
        created_at__gte=now - timedelta(seconds=EMAIL_OTP_COOLDOWN_SECONDS),
    ).first()
    if recent:
        return JsonResponse({"sent": True, "message": GENERIC_REMINDER_SENT_MSG}, status=200)

    companies_list = list(
        Membership.objects.filter(user=user, active=True)
        .select_related("company")
        .values_list("company__name", flat=True)
    )
    company_text = ", ".join(companies_list) if companies_list else "UnitBiz ERP"
    reminder_row = EmailOTP.objects.create(
        user=user,
        email=recipient,
        purpose=EmailOTP.Purpose.EMAIL_VERIFY,
        code_hash="REMINDER",
        expires_at=now + timedelta(minutes=EMAIL_OTP_TTL_MINUTES),
        used_at=now,
    )
    try:
        send_mail(
            subject="UnitBiz ERP — Login Reminder (Username & Email)",
            message=(
                f"Hello {user.first_name or user.username},\n\n"
                f"Here is your UnitBiz ERP account login reminder:\n\n"
                f"Username: {user.username}\n"
                f"Registered Email: {recipient}\n"
                f"Company Workspace(s): {company_text}\n\n"
                f"If you also forgot your password, use 'Forgot Password?' → Reset Password (OTP).\n\n"
                f"— UnitBiz ERP Security"
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[recipient],
            fail_silently=False,
        )
    except Exception:
        logger.exception("Failed to send login reminder email for user_id=%s", user.id)
        reminder_row.delete()
        return JsonResponse(
            {"error": "Unable to send reminder email right now. Please contact your Company Admin."},
            status=500,
        )

    return JsonResponse({"sent": True, "message": GENERIC_REMINDER_SENT_MSG}, status=200)


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def login(request):
    payload = _json(request)
    identifier = str(payload.get("username", "")).strip()
    raw_password = str(payload.get("password", ""))
    user_model = get_user_model()
    user_match = (
        user_model.objects.filter(email__iexact=identifier).first()
        if "@" in identifier
        else user_model.objects.filter(username__iexact=identifier).first()
    )
    if user_match and not user_match.is_active:
        return JsonResponse({"error": "Your user account is deactivated. Contact your company administrator."}, status=400)
    lookup_username = user_match.username if user_match else identifier
    user = authenticate(request, username=lookup_username, password=raw_password)
    if not user and raw_password != raw_password.strip():
        user = authenticate(request, username=lookup_username, password=raw_password.strip())
    if not user:
        return JsonResponse({"error": "Invalid username/email or password."}, status=400)
    refresh = RefreshToken.for_user(user)
    memberships = Membership.objects.filter(user=user, active=True).select_related("company", "default_cost_centre")
    return JsonResponse({
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": {
            "id": user.id, "username": user.username, "email": user.email,
            "first_name": user.first_name, "last_name": user.last_name,
            "companies": [{
                "id": m.company_id, "role": m.role,
                "default_cost_centre": m.default_cost_centre.code if m.default_cost_centre else None,
                "permissions": m.permissions,
            } for m in memberships],
        },
    })


@api_view(["GET", "PUT"])
@permission_classes([IsAuthenticated])
def user_profile(request):
    try:
        company_id = request.query_params.get("company_id")
        membership = None
        if company_id:
            membership = _membership(request.user, company_id)
        else:
            membership = Membership.objects.select_related("company", "default_cost_centre").filter(
                user=request.user, active=True
            ).first()

        if request.method == "GET":
            pending_req = None
            if membership:
                pending_obj = PendingSignup.objects.filter(
                    company=membership.company,
                    username=request.user.username,
                    request_type=PendingSignup.RequestType.PROFILE_UPDATE,
                    status=PendingSignup.Status.PENDING,
                ).order_by("-created_at").first()
                if pending_obj:
                    pending_req = pending_obj.profile_data
            full_name = f"{request.user.first_name} {request.user.last_name}".strip()
            return JsonResponse({
                "id": request.user.id,
                "username": request.user.username,
                "first_name": request.user.first_name,
                "last_name": request.user.last_name,
                "full_name": full_name,
                "email": request.user.email,
                "phone": membership.phone_number if membership else "",
                "address": membership.address if membership else "",
                "role": membership.role if membership else "",
                "pending_profile_update": pending_req,
            })

        payload = _json(request)
        full_name = str(payload.get("full_name", "")).strip()
        if full_name:
            parts = full_name.split(maxsplit=1)
            first_name = parts[0]
            last_name = parts[1] if len(parts) > 1 else ""
        else:
            first_name = str(payload.get("first_name", request.user.first_name)).strip()
            last_name = str(payload.get("last_name", request.user.last_name)).strip()
            full_name = f"{first_name} {last_name}".strip()
        email = str(payload.get("email", request.user.email)).strip()
        phone = _validate_phone(payload.get("phone", membership.phone_number if membership else ""))
        address = str(payload.get("address", membership.address if membership else "")).strip()
        if email:
            try:
                validate_email(email)
            except ValidationError as exc:
                raise ValidationError("Enter a valid email address.") from exc
        if len(address) > 300:
            raise ValidationError("Address must be 300 characters or fewer.")

        is_admin_actor = bool(
            request.user.is_superuser
            or (membership and membership.role in {Membership.Role.ADMIN, Membership.Role.OWNER})
        )
        if is_admin_actor or not membership:
            request.user.first_name = first_name
            request.user.last_name = last_name
            if email:
                request.user.email = email
            request.user.save(update_fields=["first_name", "last_name", "email"])
            if membership:
                Membership.objects.filter(user=request.user, active=True).update(
                    phone_number=phone, address=address,
                )
                AuditLog.objects.create(
                    company=membership.company, actor=request.user, action="PROFILE_UPDATED",
                    entity_type="Membership", entity_id=str(membership.pk),
                    details={"username": request.user.username, "full_name": full_name, "email": email},
                )
            return JsonResponse({
                "pending_approval": False,
                "message": "Profile updated successfully.",
                "profile": {
                    "first_name": first_name, "last_name": last_name, "full_name": full_name,
                    "email": request.user.email, "phone": phone, "address": address,
                },
            })

        PendingSignup.objects.filter(
            company=membership.company,
            username=request.user.username,
            request_type=PendingSignup.RequestType.PROFILE_UPDATE,
            status=PendingSignup.Status.PENDING,
        ).delete()
        PendingSignup.objects.create(
            company=membership.company,
            username=request.user.username,
            email=email or request.user.email or f"{request.user.username}@example.com",
            password_hash="",
            requested_role=membership.role,
            requested_cost_centre=membership.default_cost_centre,
            request_type=PendingSignup.RequestType.PROFILE_UPDATE,
            profile_data={
                "user_id": request.user.id,
                "full_name": full_name,
                "first_name": first_name,
                "last_name": last_name,
                "phone": phone,
                "email": email,
                "address": address,
            },
        )
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="PROFILE_UPDATE_REQUESTED",
            entity_type="Membership", entity_id=str(membership.pk),
            details={"username": request.user.username, "full_name": full_name},
        )
        return JsonResponse({
            "pending_approval": True,
            "message": "Profile changes queued in Pending Signups / Profile Updates for Admin approval.",
        })
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except ValidationError as exc:
        return _error(exc)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    try:
        payload = _json(request)
        current_password = str(payload.get("current_password", ""))
        new_password = str(payload.get("new_password", ""))
        if not current_password or not new_password:
            raise ValidationError("Enter both your current password and a new password.")
        if not request.user.check_password(current_password):
            raise ValidationError("Current password is incorrect.")
        validate_password(new_password, request.user)
        request.user.set_password(new_password)
        request.user.save(update_fields=["password"])
        Membership.objects.filter(user=request.user).update(
            encrypted_login_secret=encrypt_login_secret(new_password)
        )
        return JsonResponse({"message": "Password changed successfully."})
    except ValidationError as exc:
        return _error(exc)


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def signup(request):
    payload = _json(request)
    user_model = get_user_model()
    username = str(payload.get("username", "")).strip()
    email = str(payload.get("email", "")).strip()
    password = str(payload.get("password", ""))
    name = str(payload.get("name", "")).strip()
    if not username or not email or not name:
        return JsonResponse({"error": "Admin username, email, and company name are required."}, status=400)
    if user_model.objects.filter(username__iexact=username).exists():
        return JsonResponse({"error": "That username is already in use."}, status=400)
    if user_model.objects.filter(email__iexact=email).exists():
        return JsonResponse({"error": "That email is already in use."}, status=400)
    user = user_model(username=username, email=email, is_active=True)
    try:
        validate_password(password, user)
        currency = payload["currency"]
        regime = payload["tax_regime"]
        if currency not in Company.Currency.values or regime not in Company.TaxRegime.values:
            raise ValidationError("Select a supported currency and tax regime.")
        if (currency == "INR") != (regime == "GST"):
            raise ValidationError("INR companies use GST; CAD and USD companies use HST / VAT.")
        fy_start_month = int(payload["fy_start_month"])
        if not 1 <= fy_start_month <= 12:
            raise ValidationError("Financial year start month must be between 1 and 12.")
        with transaction.atomic():
            company_code = str(payload.get("code", "")).strip().upper() or None
            if company_code and (len(company_code) > 8 or not company_code.isalnum()):
                raise ValidationError("Company code must contain at most 8 letters or numbers.")
            if company_code and Company.objects.filter(code=company_code).exists():
                raise ValidationError("That company code is already in use.")
            user.set_password(password)
            user.save()
            company = Company.objects.create(
                code=company_code,
                name=name, country=payload["country"], currency=currency,
                numbering_format=payload["numbering_format"], tax_regime=regime,
                fy_start_month=fy_start_month,
            )
            Membership.objects.create(
                user=user, company=company, role=Membership.Role.ADMIN,
                encrypted_login_secret=encrypt_login_secret(password),
            )
            for code, centre_name in [("HO", "Head Office"), ("TRADING", "Trading"), ("FACTORY", "Factory")]:
                CostCentre.objects.create(company=company, code=code, name=centre_name)
            for code, account_name, account_type, is_cash_bank in DEFAULT_CHART:
                Account.objects.create(
                    company=company, code=code, name=account_name,
                    account_type=account_type, is_cash_or_bank=is_cash_bank,
                    is_restricted=(code == "1005"),
                )
        return JsonResponse({"message": "Company created with a clean 0.00 opening balance. Sign in to continue."}, status=201)
    except IntegrityError:
        return JsonResponse({"error": "That username, email, or company code is already in use."}, status=400)
    except (KeyError, ValueError, ValidationError) as exc:
        return _error(exc if isinstance(exc, ValidationError) else ValidationError("Company details are invalid or incomplete."))


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def request_company_access(request):
    payload = _json(request)
    company_code = str(payload.get("company_code", "")).strip().upper()
    username = str(payload.get("username", "")).strip()
    email = str(payload.get("email", "")).strip()
    password = str(payload.get("password", ""))
    centre_code = str(payload.get("cost_centre", "")).strip().upper()
    if not company_code or not username or not email or not password or not centre_code:
        return _error(ValidationError("Company code, username, email, password, and cost centre are required."))
    try:
        validate_email(email)
        company = Company.objects.get(code=company_code)
        centre = CostCentre.objects.get(company=company, code=centre_code)
        user_model = get_user_model()
        candidate = user_model(username=username, email=email)
        validate_password(password, candidate)
        if user_model.objects.filter(username__iexact=username).exists():
            raise ValidationError("That user ID is already registered.")
        if user_model.objects.filter(email__iexact=email).exists():
            raise ValidationError("That email is already registered.")
        if PendingSignup.objects.filter(company=company, username__iexact=username, status=PendingSignup.Status.PENDING).exists():
            raise ValidationError("A signup request for that user ID is already pending.")
        signup = PendingSignup.objects.create(
            company=company, username=username, email=email, password_hash=make_password(password),
            requested_role=Membership.Role.STAFF, requested_cost_centre=centre,
        )
        return JsonResponse({"id": signup.id, "message": "Request submitted for company Admin approval."}, status=201)
    except Company.DoesNotExist as exc:
        return _error(ValidationError("Company code was not found. Ask the administrator for the exact company code."))
    except CostCentre.DoesNotExist as exc:
        return _error(ValidationError("Select a cost centre available in the requested company."))
    except ValidationError as exc:
        return _error(exc)


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def companies(request):
    if request.method == "GET":
        memberships = Membership.objects.filter(user=request.user, active=True).select_related("company")
        return JsonResponse([{
            "id": m.company_id, "code": m.company.code, "name": m.company.name, "country": m.company.country,
            "currency": m.company.currency, "tax_regime": m.company.tax_regime, "role": m.role,
            "permissions": m.permissions,
        } for m in memberships], safe=False)
    try:
        payload = _json(request)
        if not (request.user.is_superuser or request.user.is_staff or Membership.objects.filter(
            user=request.user, role__in={Membership.Role.OWNER, Membership.Role.ADMIN}, active=True
        ).exists()):
            return JsonResponse({"error": "Only the company owner or administrator can create a company."}, status=403)
        with transaction.atomic():
            company_code = str(payload.get("code", "")).strip().upper() or None
            if company_code and (len(company_code) > 8 or not company_code.isalnum()):
                raise ValidationError("Company code must contain at most 8 letters or numbers.")
            if company_code and Company.objects.filter(code=company_code).exists():
                raise ValidationError("That company code is already in use.")
            if payload["currency"] not in Company.Currency.values or payload["tax_regime"] not in Company.TaxRegime.values:
                raise ValidationError("Select a supported currency and tax regime.")
            if (payload["currency"] == "INR") != (payload["tax_regime"] == "GST"):
                raise ValidationError("INR companies use GST; CAD and USD companies use HST / VAT.")
            fy_start_month = int(payload["fy_start_month"])
            if not 1 <= fy_start_month <= 12:
                raise ValidationError("Financial year start month must be between 1 and 12.")
            company = Company.objects.create(
                code=company_code,
                name=payload["name"].strip(), country=payload["country"],
                currency=payload["currency"], numbering_format=payload["numbering_format"],
                tax_regime=payload["tax_regime"], fy_start_month=fy_start_month,
            )
            for code, name in [("HO", "Head Office"), ("TRADING", "Trading"), ("FACTORY", "Factory")]:
                CostCentre.objects.create(company=company, code=code, name=name)
            Membership.objects.create(user=request.user, company=company, role=Membership.Role.ADMIN)
            for code, name, kind, is_bank in DEFAULT_CHART:
                Account.objects.create(
                    company=company, code=code, name=name, account_type=kind,
                    is_cash_or_bank=is_bank, is_restricted=(code == "1005"),
                )
        return JsonResponse({
            "id": company.id, "code": company.code, "name": company.name,
            "country": company.country, "currency": company.currency,
            "tax_regime": company.tax_regime, "role": Membership.Role.ADMIN,
        }, status=201)
    except (KeyError, ValueError, ValidationError) as exc:
        return _error(ValidationError("Company details are invalid or incomplete."))


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def company_detail(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if request.method == "PATCH":
            if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
                return _error(PermissionDenied("Only company administrators can update company settings."))
            payload = _json(request)
            comp = membership.company
            update_fields = []
            bank_keys = (
                ("bank_name", 120, False),
                ("bank_branch", 120, False),
                ("bank_account_name", 180, False),
                ("bank_account_no", 60, False),
                ("bank_ifsc", 24, True),
                ("upi_id", 120, False),
            )
            bank_changed = False
            for key, max_len, upper in bank_keys:
                if key in payload:
                    val = str(payload.get(key) or "").strip()
                    if upper:
                        val = val.upper()
                    setattr(comp, key, val[:max_len])
                    update_fields.append(key)
                    bank_changed = True
            features_changed = False
            if "features" in payload:
                if not isinstance(payload["features"], dict):
                    return _error(ValidationError("features must be an object."))
                merged = _normalize_company_features({**_normalize_company_features(comp.features), **payload["features"]})
                comp.features = merged
                update_fields.append("features")
                features_changed = True
            profile_keys = (
                ("address", 320, False),
                ("factory_address", 320, False),
                ("phone", 60, False),
                ("email", 120, False),
                ("gstin", 24, True),
                ("pan", 16, True),
                ("state", 80, False),
                ("msme_no", 60, True),
                ("cin_no", 40, True),
            )
            profile_changed = False
            for key, max_len, upper in profile_keys:
                if key in payload:
                    val = str(payload.get(key) or "").strip()
                    if upper:
                        val = val.upper()
                    setattr(comp, key, val[:max_len])
                    update_fields.append(key)
                    profile_changed = True
            if "logo_data_url" in payload:
                raw_logo = str(payload.get("logo_data_url") or "").strip()
                if raw_logo:
                    if not raw_logo.startswith(("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/jpg;base64,", "data:image/webp;base64,")):
                        return _error(ValidationError("Logo must be a PNG, JPG, or WebP image."))
                    if len(raw_logo) > 450_000:
                        return _error(ValidationError("Logo image is too large (max ~300 KB)."))
                comp.logo_data_url = raw_logo
                update_fields.append("logo_data_url")
                profile_changed = True
            if update_fields:
                comp.save(update_fields=update_fields)
            if bank_changed:
                AuditLog.objects.create(
                    company=comp, actor=request.user, action="COMPANY_BANK_DETAILS_UPDATED",
                    entity_type="Company", entity_id=str(comp.id),
                    details={"bank_name": comp.bank_name, "upi_id": comp.upi_id},
                )
            if features_changed:
                AuditLog.objects.create(
                    company=comp, actor=request.user, action="COMPANY_FEATURES_UPDATED",
                    entity_type="Company", entity_id=str(comp.id),
                    details=comp.features,
                )
            if profile_changed:
                AuditLog.objects.create(
                    company=comp, actor=request.user, action="COMPANY_PROFILE_UPDATED",
                    entity_type="Company", entity_id=str(comp.id),
                    details={"gstin": comp.gstin, "pan": comp.pan, "has_logo": bool(comp.logo_data_url)},
                )
            return JsonResponse({
                "bank_name": comp.bank_name,
                "bank_branch": comp.bank_branch,
                "bank_account_name": comp.bank_account_name,
                "bank_account_no": comp.bank_account_no,
                "bank_ifsc": comp.bank_ifsc,
                "upi_id": comp.upi_id,
                "address": comp.address,
                "factory_address": comp.factory_address,
                "phone": comp.phone,
                "email": comp.email,
                "gstin": comp.gstin,
                "pan": comp.pan,
                "state": comp.state,
                "msme_no": comp.msme_no,
                "cin_no": comp.cin_no,
                "logo_data_url": comp.logo_data_url,
                "features": _normalize_company_features(comp.features),
            })
        if membership.role == Membership.Role.STAFF:
            totals = GLEntry.objects.filter(
                company=membership.company, voucher__created_by=request.user,
                cost_centre=membership.default_cost_centre,
            ).aggregate(debit=Sum("debit"), credit=Sum("credit"))
            debit, credit = totals["debit"] or Decimal("0.00"), totals["credit"] or Decimal("0.00")
            totals = {"debit": debit, "credit": credit, "variance": debit - credit}
        elif not (_has_module_access(membership, "ledger") or _has_module_access(membership, "reports")):
            totals = GLEntry.objects.filter(company=membership.company, voucher__created_by=request.user).aggregate(
                debit=Sum("debit"), credit=Sum("credit")
            )
            debit, credit = totals["debit"] or Decimal("0.00"), totals["credit"] or Decimal("0.00")
            totals = {"debit": debit, "credit": credit, "variance": debit - credit}
        else:
            if can_view_restricted_banks(membership):
                totals = ledger_totals(membership.company)
            else:
                agg = GLEntry.objects.filter(
                    company=membership.company, account__is_restricted=False
                ).aggregate(debit=Sum("debit"), credit=Sum("credit"))
                debit, credit = agg["debit"] or Decimal("0.00"), agg["credit"] or Decimal("0.00")
                totals = {"debit": debit, "credit": credit, "variance": debit - credit}
        accounts_qs = membership.company.accounts.filter(active=True)
        if not can_view_restricted_banks(membership):
            accounts_qs = accounts_qs.filter(is_restricted=False)
        invoice_bank = (
            membership.company.accounts.filter(
                active=True, is_cash_or_bank=True, is_restricted=False, is_invoice_default=True
            ).exclude(code="1010").first()
            or membership.company.accounts.filter(
                active=True, is_cash_or_bank=True, is_restricted=False
            ).exclude(code="1010").first()
        )
        use_acc_bank = bool(
            invoice_bank and (
                invoice_bank.is_invoice_default
                or invoice_bank.bank_account_no
                or invoice_bank.upi_id
                or invoice_bank.bank_branch
            )
        )
        return JsonResponse({
            "id": membership.company_id, "code": membership.company.code, "name": membership.company.name,
            "currency": membership.company.currency, "tax_regime": membership.company.tax_regime,
            "fy_start_month": membership.company.fy_start_month,
            "address": membership.company.address,
            "factory_address": membership.company.factory_address,
            "phone": membership.company.phone,
            "email": membership.company.email,
            "gstin": membership.company.gstin,
            "pan": membership.company.pan,
            "state": membership.company.state,
            "msme_no": membership.company.msme_no,
            "cin_no": membership.company.cin_no,
            "logo_data_url": membership.company.logo_data_url,
            "features": _normalize_company_features(membership.company.features),
            "bank_name": invoice_bank.name if use_acc_bank else membership.company.bank_name,
            "bank_branch": invoice_bank.bank_branch if use_acc_bank else membership.company.bank_branch,
            "bank_account_name": (invoice_bank.bank_account_name or membership.company.name) if use_acc_bank else membership.company.bank_account_name,
            "bank_account_no": invoice_bank.bank_account_no if use_acc_bank else membership.company.bank_account_no,
            "bank_ifsc": invoice_bank.bank_ifsc if use_acc_bank else membership.company.bank_ifsc,
            "upi_id": invoice_bank.upi_id if use_acc_bank else membership.company.upi_id,
            "role": membership.role,
            "permissions": membership.permissions,
            "default_cost_centre": membership.default_cost_centre.code if membership.default_cost_centre else None,
            "cost_centres": list(membership.company.cost_centres.values("id", "code", "name")),
            "accounts": list(accounts_qs.values(
                "code", "name", "account_type", "is_cash_or_bank", "is_restricted"
            )),
            "ledger": {key: str(value) for key, value in totals.items()},
        })
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))


def _is_factory_staff_only(membership):
    return (
        membership.role == Membership.Role.STAFF
        and bool(membership.default_cost_centre_id)
        and membership.default_cost_centre.code == "FACTORY"
    )


def _strip_challan_prices_for_factory(meta):
    clean = dict(meta or {})
    if isinstance(clean.get("line_items"), list):
        clean["line_items"] = [
            {
                k: v for k, v in ln.items()
                if k not in {"unit_price", "line_total", "discount_percentage", "gst_rate"}
            } if isinstance(ln, dict) else ln
            for ln in clean["line_items"]
        ]
    clean.pop("round_off", None)
    clean["_prices_hidden"] = True
    return clean


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def vouchers(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if request.method == "GET":
            result = Voucher.objects.filter(company=membership.company)
            factory_staff_only = _is_factory_staff_only(membership)
            if membership.role == Membership.Role.STAFF:
                if factory_staff_only or _has_module_access(membership, "selling"):
                    result = result.filter(
                        Q(created_by=request.user, cost_centre=membership.default_cost_centre)
                        | Q(voucher_type="SAL", metadata__doc_type="CHALLAN")
                    )
                else:
                    result = result.filter(created_by=request.user, cost_centre=membership.default_cost_centre)
            elif membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
                permitted_types = [
                    voucher_type for voucher_type, module in {
                        "CAP": "capital", "PAY": "payments", "REC": "payments", "JRN": "ledger",
                        "SAL": "selling", "PUR": "buying", "INV": "stock", "EXP": "petty_cash", "RET": "returns",
                    }.items() if _has_module_access(membership, module)
                ]
                result = result.filter(
                    Q(voucher_type__in=permitted_types)
                    | (Q(status=Voucher.Status.DRAFT) if _has_module_access(membership, "approvals") else Q(pk__in=[]))
                )
            if not can_view_restricted_banks(membership):
                result = result.exclude(lines__account__is_restricted=True)
            rows = []
            for v in result.select_related("cost_centre", "party", "created_by", "approved_by").prefetch_related("lines__account", "lot_allocations__lot"):
                hide_vals = factory_staff_only and v.voucher_type == "SAL"
                meta_out = _strip_challan_prices_for_factory(v.metadata) if hide_vals else (v.metadata or {})
                rows.append({
                    "id": v.id, "number": v.number, "type": v.voucher_type,
                    "date": v.voucher_date.isoformat(), "status": v.status,
                    "narration": v.narration, "cost_centre": v.cost_centre.code,
                    "party_id": v.party_id,
                    "party": v.party.name if v.party_id else "",
                    "party_tax_id": v.party.tax_id if v.party_id else "",
                    "gross": "0.00" if hide_vals else str(v.gross_amount),
                    "base": "0.00" if hide_vals else str(v.base_amount),
                    "tax": "0.00" if hide_vals else str(v.tax_amount),
                    "other_cuts": "0.00" if hide_vals else str(v.other_cuts),
                    "payment_status": v.payment_status, "utr_or_cheque": v.utr_or_cheque,
                    "cleared_date": v.cleared_date.isoformat() if v.cleared_date else None,
                    "metadata": meta_out,
                    "created_by": v.created_by.username if v.created_by_id else "",
                    "approved_by": v.approved_by.username if v.approved_by_id else "",
                    "lines": [] if hide_vals else [{
                        "account_code": ln.account.code, "account_name": ln.account.name,
                        "debit": str(ln.debit), "credit": str(ln.credit), "description": ln.description,
                    } for ln in v.lines.all()],
                    "lot_allocations": [{
                        "lot_id": alloc.lot_id,
                        "item_id": alloc.lot.item_id,
                        "lot_number": alloc.lot.lot_number,
                        "rack_location": alloc.lot.rack_location or "",
                        "qc_status": alloc.lot.qc_status or "",
                        "quantity": str(alloc.quantity),
                        "direction": alloc.direction,
                    } for alloc in v.lot_allocations.all()],
                })
            return JsonResponse(rows, safe=False)
        payload = _json(request)
        module_by_voucher = {
            "CAP": "capital", "PAY": "payments", "REC": "payments", "JRN": "ledger",
            "SAL": "selling", "PUR": "buying", "INV": "stock", "EXP": "petty_cash", "RET": "returns",
        }
        v_type = payload.get("voucher_type")
        meta = payload.get("metadata") or {}
        is_contra = bool(meta.get("is_contra"))
        is_treasury_rec = meta.get("treasury_kind") == "SCRAP_INCOME"
        module_key = module_by_voucher.get(v_type)
        has_access = bool(module_key and _has_module_access(membership, module_key))
        if ((v_type == "PAY" and is_contra) or (v_type == "REC" and is_treasury_rec)) and _has_module_access(membership, "petty_cash"):
            has_access = True
        if not has_access:
            raise PermissionDenied("Your role does not have permission to create this voucher type.")
        cost_centre = _cost_centre_for(membership, payload.get("cost_centre", "HO"))
        party = None
        if payload.get("party_id"):
            party = Party.objects.get(company=membership.company, pk=payload["party_id"], active=True)
        idempotency_ref = payload.get("reference") or request.headers.get("Idempotency-Key") or None
        voucher = create_draft(
            company=membership.company, actor=request.user,
            voucher_type=payload["voucher_type"], voucher_date=date.fromisoformat(payload["date"]),
            cost_centre=cost_centre, narration=payload.get("narration", ""),
            lines=payload["lines"], reference=idempotency_ref,
            metadata=payload.get("metadata", {}), party=party,
            gross_amount=payload.get("gross_amount", 0), base_amount=payload.get("base_amount", 0),
            tax_amount=payload.get("tax_amount", 0), other_cuts=payload.get("other_cuts", 0),
            payment_status=payload.get("payment_status", "UNPAID"),
            utr_or_cheque=payload.get("utr_or_cheque", ""),
            cleared_date=date.fromisoformat(payload["cleared_date"]) if payload.get("cleared_date") else None,
            lot_allocations=payload.get("lot_allocations", []),
        )
        if voucher.voucher_type == "SAL" and isinstance(meta, dict):
            src_pi_id = meta.get("source_proforma_id")
            src_pi_num = meta.get("source_proforma_number")
            if src_pi_id or src_pi_num:
                pi_qs = ProformaInvoice.objects.filter(company=membership.company)
                pi_obj = pi_qs.filter(pk=src_pi_id).first() if src_pi_id else None
                if not pi_obj and src_pi_num:
                    pi_obj = pi_qs.filter(number=src_pi_num).first()
                if pi_obj and pi_obj.status != ProformaInvoice.Status.CONVERTED:
                    pi_obj.status = ProformaInvoice.Status.SENT_TO_FACTORY if str(meta.get("doc_type") or "").upper() == "CHALLAN" else pi_obj.status
                    pi_obj.converted_voucher = voucher
                    pi_obj.save(update_fields=["status", "converted_voucher", "updated_at"])
        return JsonResponse({"id": voucher.id, "number": voucher.number, "status": voucher.status}, status=201)
    except (Membership.DoesNotExist, CostCentre.DoesNotExist, Party.DoesNotExist, KeyError, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def approve_voucher(request, voucher_id):
    try:
        voucher = Voucher.objects.get(pk=voucher_id)
        membership = _membership(request.user, voucher.company_id)
        if not _has_module_access(membership, "approvals"):
            return _error(PermissionDenied("Your role does not have Maker-Checker approval access."))
        posted = post_voucher(voucher_id=voucher_id, actor=request.user)
        return JsonResponse({"id": posted.id, "number": posted.number, "status": posted.status})
    except Voucher.DoesNotExist:
        return JsonResponse({"error": "Voucher not found."}, status=404)
    except (Membership.DoesNotExist, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else PermissionDenied("You do not have access to this company."))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def reject_voucher_view(request, voucher_id):
    try:
        voucher = Voucher.objects.get(pk=voucher_id)
        membership = _membership(request.user, voucher.company_id)
        if not _has_module_access(membership, "approvals"):
            return _error(PermissionDenied("Your role does not have Maker-Checker approval access."))
        rejected = reject_voucher(voucher_id=voucher_id, actor=request.user)
        return JsonResponse({"id": rejected.id, "number": rejected.number, "status": rejected.status})
    except Voucher.DoesNotExist:
        return JsonResponse({"error": "Voucher not found."}, status=404)
    except (Membership.DoesNotExist, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else PermissionDenied("You do not have access to this company."))


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def delete_voucher_view(request, voucher_id):
    if request.method == "PATCH":
        try:
            voucher = Voucher.objects.get(pk=voucher_id)
            membership = _membership(request.user, voucher.company_id)
            payload = _json(request)
            if payload.get("dispatch_only"):
                if not (_has_module_access(membership, "selling") or _has_module_access(membership, "production") or _has_module_access(membership, "approvals")):
                    return _error(PermissionDenied("You do not have permission to update Factory Dispatch LR details."))
                if membership.role == Membership.Role.STAFF and (
                    not membership.default_cost_centre or membership.default_cost_centre.code != "FACTORY"
                ):
                    return _error(PermissionDenied("Only Factory staff or managers can submit or update Factory Dispatch LR details."))
                import re as _re
                allowed_dispatch_keys = {
                    "vehicle_lr_no", "transport_ref", "receipt_mode", "dispatch_notes",
                    "vehicle_no", "lr_number", "lr_no", "transporter", "eway_bill_no",
                    "dispatch_date", "dispatch_status", "gross_weight", "tare_weight",
                    "net_weight", "transport_mode", "delivery_note", "total_parcels",
                    "dispatched_from", "selected_pieces", "cut_pieces", "parcel_groups",
                    "line_pack_notes",
                }
                with transaction.atomic():
                    voucher = Voucher.objects.select_for_update().get(pk=voucher_id)
                    merged_meta = dict(voucher.metadata or {})
                    raw_meta_in = payload.get("metadata") if isinstance(payload.get("metadata"), dict) else {}
                    filtered = {k: v for k, v in raw_meta_in.items() if k in allowed_dispatch_keys}
                    merged_meta.update(filtered)

                    # Replace picked lots / pieces only while DRAFT and BEFORE challan Inventory GL is posted
                    incoming_allocs = payload.get("lot_allocations")
                    if voucher.status == Voucher.Status.DRAFT and isinstance(incoming_allocs, list) and len(incoming_allocs) > 0:
                        if merged_meta.get("challan_gl_posted"):
                            # Ignore identical unchanged allocations; reject attempts to alter already-posted stock/GL
                            existing_map = {
                                a.lot_id: a.quantity for a in VoucherLotAllocation.objects.filter(
                                    voucher=voucher, direction=VoucherLotAllocation.Direction.OUT
                                )
                            }
                            req_map = {}
                            for row in incoming_allocs:
                                if isinstance(row, dict) and row.get("lot_id"):
                                    lid = int(row["lot_id"])
                                    q = Decimal(str(row.get("quantity", "0"))).quantize(Decimal("0.001"))
                                    req_map[lid] = req_map.get(lid, Decimal("0.000")) + q
                            if req_map != existing_map:
                                raise ValidationError(
                                    "Inventory GL and stock are already posted on this Challan. Reject it to change lots/pieces, or update only LR / Vehicle / Parcels."
                                )
                            incoming_allocs = None
                    if voucher.status == Voucher.Status.DRAFT and isinstance(incoming_allocs, list) and len(incoming_allocs) > 0:
                        from decimal import Decimal as _Dec
                        from .models import LotPiece
                        merged_alloc_map = {}
                        for row in incoming_allocs:
                            if not isinstance(row, dict) or not row.get("lot_id"):
                                continue
                            lid = int(row["lot_id"])
                            qty = _Dec(str(row.get("quantity", "0"))).quantize(_Dec("0.001"))
                            if not qty.is_finite() or qty <= 0:
                                raise ValidationError("Dispatch lot quantities must be greater than zero.")
                            merged_alloc_map[lid] = merged_alloc_map.get(lid, _Dec("0.000")) + qty
                        if not merged_alloc_map:
                            raise ValidationError("Select at least one lot with quantity > 0 to dispatch.")
                        lot_objs = {
                            lt.id: lt for lt in InventoryLot.objects.select_for_update().filter(
                                company=membership.company, pk__in=list(merged_alloc_map.keys())
                            )
                        }
                        if len(lot_objs) != len(merged_alloc_map):
                            raise ValidationError("One or more selected dispatch lots do not belong to this company.")
                        selected_pieces_in = merged_meta.get("selected_pieces") if isinstance(merged_meta.get("selected_pieces"), dict) else {}
                        cut_pieces_in = merged_meta.get("cut_pieces") if isinstance(merged_meta.get("cut_pieces"), dict) else {}
                        for lid, qty in merged_alloc_map.items():
                            lt = lot_objs[lid]
                            if lt.available_quantity < qty:
                                raise ValidationError(
                                    f"Insufficient stock in lot {lt.lot_number}; available {lt.available_quantity} {lt.item.unit}."
                                )
                            raw_pnos = selected_pieces_in.get(str(lid)) or selected_pieces_in.get(lid)
                            raw_cuts = (cut_pieces_in.get(str(lid)) or cut_pieces_in.get(lid) or {}) if isinstance(cut_pieces_in, dict) else {}
                            if isinstance(raw_pnos, list) and raw_pnos:
                                pnos = [int(p) for p in raw_pnos]
                                pcs = list(LotPiece.objects.filter(lot=lt, piece_no__in=pnos))
                                if len(pcs) != len(set(pnos)):
                                    raise ValidationError(f"Some selected sticker/piece numbers do not exist in lot {lt.lot_number}.")
                                bad_pcs = [p.piece_no for p in pcs if p.status != LotPiece.Status.IN_STOCK]
                                if bad_pcs:
                                    raise ValidationError(f"Pieces {bad_pcs} in lot {lt.lot_number} are already dispatched or void.")
                                pc_sum = _Dec("0.000")
                                for p in pcs:
                                    c_raw = raw_cuts.get(str(p.piece_no)) if isinstance(raw_cuts, dict) else None
                                    if c_raw is not None and str(c_raw).strip() != "":
                                        c_qty = _Dec(str(c_raw)).quantize(_Dec("0.001"))
                                        if not c_qty.is_finite() or c_qty <= 0 or c_qty > p.quantity:
                                            raise ValidationError(
                                                f"Cut qty {c_qty} for piece /{p.piece_no} in lot {lt.lot_number} must be between 0 and {p.quantity}."
                                            )
                                        pc_sum += c_qty
                                    else:
                                        pc_sum += p.quantity
                                if pc_sum != qty:
                                    raise ValidationError(
                                        f"Selected sticker qty ({pc_sum}) in lot {lt.lot_number} must equal allocated qty ({qty})."
                                    )
                        alloc_by_item = {}
                        for lid, qty in merged_alloc_map.items():
                            lt = lot_objs[lid]
                            alloc_by_item[lt.item_id] = alloc_by_item.get(lt.item_id, _Dec("0.000")) + qty
                        validate_dispatch_allocations_match_lines(
                            company=membership.company, metadata=merged_meta, alloc_by_item=alloc_by_item,
                        )
                        VoucherLotAllocation.objects.filter(voucher=voucher).delete()
                        new_cogs = _Dec("0.00")
                        item_lot_info = {}
                        for lid, qty in merged_alloc_map.items():
                            lt = lot_objs[lid]
                            VoucherLotAllocation.objects.create(
                                voucher=voucher, lot=lt, quantity=qty, direction=VoucherLotAllocation.Direction.OUT,
                            )
                            new_cogs += (qty * lt.unit_cost).quantize(_Dec("0.01"))
                            raw_pnos = selected_pieces_in.get(str(lid)) or selected_pieces_in.get(lid) or []
                            piece_tag = ""
                            if isinstance(raw_pnos, list) and raw_pnos:
                                piece_tag = f" [Pcs: {','.join(str(p) for p in sorted(set(int(x) for x in raw_pnos)))}]"
                            rack_tag = f" @ {lt.rack_location}" if lt.rack_location else ""
                            item_lot_info.setdefault(lt.item_id, []).append(f"{lt.lot_number}{rack_tag} ({qty:g}){piece_tag}")
                            if raw_pnos:
                                item_lot_info.setdefault(f"pcs_{lt.item_id}", []).extend([int(x) for x in raw_pnos])
                        # Keep COGS GL lines (5300 / 1200) balanced with newly picked lots
                        if new_cogs > 0:
                            cogs_acc = Account.objects.filter(company=membership.company, code="5300").first()
                            inv_acc = Account.objects.filter(company=membership.company, code="1200").first()
                            if cogs_acc and inv_acc:
                                VoucherLine.objects.filter(voucher=voucher, account__code__in=["5300", "1200"]).delete()
                                VoucherLine.objects.create(voucher=voucher, account=cogs_acc, debit=new_cogs, credit=_Dec("0.00"), description="Cost of goods sold")
                                VoucherLine.objects.create(voucher=voucher, account=inv_acc, debit=_Dec("0.00"), credit=new_cogs, description="Inventory cost")
                        # Annotate line_items metadata without altering selling prices
                        if isinstance(merged_meta.get("line_items"), list):
                            updated_lines = []
                            for ln in merged_meta["line_items"]:
                                if not isinstance(ln, dict):
                                    updated_lines.append(ln)
                                    continue
                                nl = dict(ln)
                                iid = int(nl.get("item_id") or 0)
                                if iid in item_lot_info:
                                    nl["lot_summary"] = ", ".join(item_lot_info[iid])
                                    p_list = sorted(set(item_lot_info.get(f"pcs_{iid}", [])))
                                    if p_list:
                                        nl["piece_nos"] = ", ".join(f"/{p}" for p in p_list)
                                updated_lines.append(nl)
                            merged_meta["line_items"] = updated_lines

                    if "narration" in payload:
                        base_narr = _re.sub(r"\s*\[DISPATCHED[^\]]*\]", "", str(payload["narration"])).strip()
                    else:
                        base_narr = _re.sub(r"\s*\[DISPATCHED[^\]]*\]", "", str(voucher.narration or "")).strip()
                    lr_val = extract_dispatch_lr(merged_meta)
                    if str(merged_meta.get("dispatch_status") or "").upper() == "DISPATCHED":
                        if not lr_val:
                            raise ValidationError("LR / Vehicle reference number is required to mark a challan as DISPATCHED.")
                        merged_meta["transport_ref"] = lr_val
                        if voucher.status == Voucher.Status.DRAFT:
                            persisted_out = {}
                            for alloc in VoucherLotAllocation.objects.select_related("lot").filter(
                                voucher=voucher, direction=VoucherLotAllocation.Direction.OUT,
                            ):
                                iid = alloc.lot.item_id
                                persisted_out[iid] = persisted_out.get(iid, Decimal("0.000")) + alloc.quantity
                            validate_dispatch_allocations_match_lines(
                                company=membership.company, metadata=merged_meta, alloc_by_item=persisted_out,
                            )
                        voucher.narration = f"{base_narr} [DISPATCHED: {lr_val}]".strip()
                        # Optional two-stage GL posting: post Inventory/COGS GL right at Dispatch Challan stage
                        if payload.get("post_challan_gl") and voucher.status == Voucher.Status.DRAFT and not merged_meta.get("challan_gl_posted"):
                            from decimal import Decimal as _Dec2
                            from .models import LotPiece as _LP
                            _check_fiscal_year(membership.company, voucher.voucher_date)
                            # Recompute exact COGS from persisted OUT allocations & post 5300/1200 GL atomically
                            out_allocs = list(
                                VoucherLotAllocation.objects.select_related("lot")
                                .filter(voucher=voucher, direction=VoucherLotAllocation.Direction.OUT)
                            )
                            sel_pcs_m = merged_meta.get("selected_pieces") if isinstance(merged_meta.get("selected_pieces"), dict) else {}
                            cut_pcs_m = merged_meta.get("cut_pieces") if isinstance(merged_meta.get("cut_pieces"), dict) else {}
                            cut_restores = {}
                            challan_cogs = _Dec2("0.00")
                            for alloc in out_allocs:
                                lt = InventoryLot.objects.select_for_update().get(pk=alloc.lot_id, company=membership.company)
                                if lt.available_quantity < alloc.quantity:
                                    raise ValidationError(f"Insufficient stock in lot {lt.lot_number}; available {lt.available_quantity}.")
                                raw_pnos = sel_pcs_m.get(str(lt.id)) or sel_pcs_m.get(lt.id)
                                raw_cuts = (cut_pcs_m.get(str(lt.id)) or cut_pcs_m.get(lt.id) or {}) if isinstance(cut_pcs_m, dict) else {}
                                if isinstance(raw_pnos, list) and raw_pnos:
                                    pcs_objs = list(_LP.objects.select_for_update().filter(lot=lt, piece_no__in=[int(x) for x in raw_pnos]))
                                    for p in pcs_objs:
                                        if p.status != _LP.Status.IN_STOCK:
                                            raise ValidationError(f"Piece /{p.piece_no} in lot {lt.lot_number} is already dispatched.")
                                        c_raw = raw_cuts.get(str(p.piece_no)) if isinstance(raw_cuts, dict) else None
                                        c_qty = _Dec2(str(c_raw)).quantize(_Dec2("0.001")) if (c_raw is not None and str(c_raw).strip() != "") else p.quantity
                                        if c_qty <= 0 or c_qty > p.quantity:
                                            raise ValidationError(f"Invalid cut qty {c_qty} for /{p.piece_no} in {lt.lot_number}.")
                                        if c_qty < p.quantity:
                                            orig_q = p.quantity
                                            p.quantity = (p.quantity - c_qty).quantize(_Dec2("0.001"))
                                            p.notes = f"{p.notes} | OPEN/CUT -{c_qty:g} ({voucher.number}, was {orig_q:g})".strip(" |")[:200]
                                            p.save(update_fields=["quantity", "notes"])
                                            cut_restores.setdefault(str(lt.id), {})[str(p.piece_no)] = str(c_qty)
                                        else:
                                            p.status = _LP.Status.DISPATCHED
                                            p.dispatched_voucher = voucher
                                            p.dispatched_date = voucher.voucher_date
                                            p.save(update_fields=["status", "dispatched_voucher", "dispatched_date"])
                                lt.available_quantity -= alloc.quantity
                                lt.save(update_fields=["available_quantity"])
                                StockMovement.objects.create(
                                    company=membership.company, lot=lt, voucher=voucher,
                                    quantity_in=_Dec2("0.000"), quantity_out=alloc.quantity, created_by=request.user,
                                )
                                challan_cogs += (alloc.quantity * lt.unit_cost).quantize(_Dec2("0.01"))
                            # Ensure balanced COGS / Inventory GL entries exist and post immediately
                            if challan_cogs > 0:
                                cogs_line = VoucherLine.objects.filter(voucher=voucher, account__code="5300").first()
                                inv_line = VoucherLine.objects.filter(voucher=voucher, account__code="1200").first()
                                if cogs_line and inv_line:
                                    GLEntry.objects.filter(voucher=voucher, account__code__in=["5300", "1200"]).delete()
                                    GLEntry.objects.create(
                                        company=membership.company, voucher=voucher, line=cogs_line,
                                        account=cogs_line.account, cost_centre=voucher.cost_centre,
                                        debit=cogs_line.debit, credit=cogs_line.credit,
                                    )
                                    GLEntry.objects.create(
                                        company=membership.company, voucher=voucher, line=inv_line,
                                        account=inv_line.account, cost_centre=voucher.cost_centre,
                                        debit=inv_line.debit, credit=inv_line.credit,
                                    )
                            merged_meta["challan_gl_posted"] = True
                            merged_meta["challan_cogs_amount"] = str(challan_cogs)
                            merged_meta["cut_piece_restores"] = cut_restores
                    else:
                        voucher.narration = base_narr
                    voucher.metadata = merged_meta
                    voucher.save(update_fields=["narration", "metadata"])
                    AuditLog.objects.create(
                        company=membership.company, actor=request.user, action="DISPATCH_LR_UPDATED",
                        entity_type="Voucher", entity_id=str(voucher.pk),
                        details={
                            "number": voucher.number,
                            "dispatch_status": merged_meta.get("dispatch_status"),
                            "updated_lots": bool(isinstance(incoming_allocs, list) and len(incoming_allocs) > 0),
                            "updated_keys": list(filtered.keys()),
                        },
                    )
                return JsonResponse({"id": voucher.id, "number": voucher.number, "status": voucher.status})
            cost_centre = _cost_centre_for(membership, payload.get("cost_centre", voucher.cost_centre.code))
            party = voucher.party
            if "party_id" in payload:
                party = Party.objects.get(company=membership.company, pk=payload["party_id"], active=True) if payload.get("party_id") else None
            updated = update_draft(
                voucher_id=voucher_id, actor=request.user,
                voucher_date=date.fromisoformat(payload.get("date") or voucher.voucher_date.isoformat()),
                cost_centre=cost_centre, narration=payload.get("narration", voucher.narration),
                lines=payload["lines"], metadata=payload.get("metadata", voucher.metadata or {}),
                party=party,
                gross_amount=payload.get("gross_amount", voucher.gross_amount),
                base_amount=payload.get("base_amount", voucher.base_amount),
                tax_amount=payload.get("tax_amount", voucher.tax_amount),
                other_cuts=payload.get("other_cuts", voucher.other_cuts),
                payment_status=payload.get("payment_status", voucher.payment_status),
                utr_or_cheque=payload.get("utr_or_cheque", voucher.utr_or_cheque),
                cleared_date=date.fromisoformat(payload["cleared_date"]) if payload.get("cleared_date") else voucher.cleared_date,
                lot_allocations=payload.get("lot_allocations", []),
            )
            return JsonResponse({"id": updated.id, "number": updated.number, "status": updated.status})
        except Voucher.DoesNotExist:
            return JsonResponse({"error": "Voucher not found."}, status=404)
        except (Membership.DoesNotExist, CostCentre.DoesNotExist, Party.DoesNotExist, KeyError, ValueError, TypeError, InvalidOperation, ValidationError, PermissionDenied) as exc:
            return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))
    try:
        from django.db.models import ProtectedError
        voucher = Voucher.objects.get(pk=voucher_id)
        membership = _membership(request.user, voucher.company_id)
        if voucher.status == Voucher.Status.POSTED:
            return _error(ValidationError("Posted vouchers cannot be deleted. Create a reversal / credit-debit note instead."))
        if voucher.created_by_id != request.user.id and not _has_module_access(membership, "approvals"):
            return _error(PermissionDenied("You do not have permission to delete this draft voucher."))
        _check_fiscal_year(membership.company, voucher.voucher_date)
        num = voucher.number
        v_type = voucher.voucher_type
        try:
            voucher.delete()
        except ProtectedError as exc:
            raise ValidationError("This voucher is linked to other records and cannot be deleted.") from exc
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="DRAFT_DELETED",
            entity_type="Voucher", entity_id=str(voucher_id),
            details={"number": num, "type": v_type},
        )
        return JsonResponse({"deleted": True, "number": num})
    except Voucher.DoesNotExist:
        return JsonResponse({"error": "Voucher not found."}, status=404)
    except (Membership.DoesNotExist, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else PermissionDenied("You do not have access to this company."))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def ledger_entries(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "ledger"):
            return _error(PermissionDenied("Your role does not have General Ledger access."))
        entries = GLEntry.objects.filter(company=membership.company).select_related("account", "cost_centre", "voucher")
        if not can_view_restricted_banks(membership):
            entries = entries.filter(account__is_restricted=False)
        if membership.role == Membership.Role.STAFF:
            entries = entries.filter(voucher__created_by=request.user, cost_centre=membership.default_cost_centre)
        centre = request.query_params.get("cost_centre")
        if centre and membership.role != Membership.Role.STAFF:
            entries = entries.filter(cost_centre__code=centre)
        date_from, date_to = request.query_params.get("from"), request.query_params.get("to")
        try:
            if date_from:
                entries = entries.filter(voucher__voucher_date__gte=date.fromisoformat(date_from))
            if date_to:
                entries = entries.filter(voucher__voucher_date__lte=date.fromisoformat(date_to))
        except ValueError as exc:
            raise ValidationError("Ledger date filters must use ISO YYYY-MM-DD dates.") from exc
        folder = request.query_params.get("folder", "ALL").upper()
        if folder == "DEBTORS":
            entries = entries.filter(account__code__startswith="1100")
        elif folder == "CREDITORS":
            entries = entries.filter(account__code__startswith="2100")
        elif folder == "WORKERS":
            entries = entries.filter(voucher__party__party_type=Party.PartyType.WORKER)
        elif folder == "EXPENSES_TAX":
            entries = entries.filter(
                Q(account__account_type=Account.AccountType.EXPENSE)
                | Q(account__code__startswith="13")
                | Q(account__code__startswith="22")
            )
        elif folder == "BANK_CASH":
            entries = entries.filter(account__is_cash_or_bank=True)
        elif folder == "PARTNERS":
            entries = entries.filter(account__account_type=Account.AccountType.EQUITY)
        account_code = request.query_params.get("account")
        if account_code:
            entries = entries.filter(account__code=account_code)
        payment_status = request.query_params.get("payment_status")
        non_payment_q = (
            Q(voucher__voucher_type__in=["CAP", "JRN", "INV"])
            | Q(voucher__number__startswith="#CAP-")
            | Q(voucher__number__startswith="#AST-")
            | Q(voucher__number__startswith="#OPN-")
            | Q(voucher__number__startswith="#JRN-")
            | Q(voucher__number__startswith="CAP-")
            | Q(voucher__number__startswith="AST-")
            | Q(voucher__number__startswith="OPN-")
            | Q(voucher__number__startswith="JRN-")
        )
        if payment_status in {"PAID", "UNPAID", "PARTIAL"}:
            entries = entries.filter(voucher__payment_status=payment_status).exclude(non_payment_q)
        totals = entries.aggregate(debit=Sum("debit"), credit=Sum("credit"))
        debit, credit = totals["debit"] or Decimal("0.00"), totals["credit"] or Decimal("0.00")
        summary = {"debit": debit, "credit": credit, "variance": debit - credit}

        def _entry_status(voucher):
            num = str(voucher.number or "").upper()
            if voucher.voucher_type in {"CAP", "JRN", "INV"} or num.startswith(
                ("#CAP-", "#AST-", "#OPN-", "#JRN-", "CAP-", "AST-", "OPN-", "JRN-")
            ):
                return "POSTED"
            return voucher.payment_status

        return JsonResponse({
            "totals": {key: str(value) for key, value in summary.items()},
            "entries": [{
                "date": entry.voucher.voucher_date.isoformat(), "voucher": entry.voucher.number,
                "voucher_type": entry.voucher.voucher_type,
                "account": entry.account.name, "cost_centre": entry.cost_centre.code,
                "debit": str(entry.debit), "credit": str(entry.credit),
                "gross": str(entry.voucher.gross_amount), "base": str(entry.voucher.base_amount),
                "tax": str(entry.voucher.tax_amount), "other_cuts": str(entry.voucher.other_cuts),
                "payment_status": _entry_status(entry.voucher),
                "party": entry.voucher.party.name if entry.voucher.party_id else "",
                "narration": entry.voucher.narration,
            } for entry in entries.order_by("-voucher__voucher_date", "-id")[:500]],
        })
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def reports(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        report_module = "tax" if request.query_params.get("view") == "tax" else "reports"
        if not _has_module_access(membership, report_module):
            return _error(PermissionDenied("Your role does not have access to this report."))
        entries = GLEntry.objects.filter(company=membership.company).select_related("account", "cost_centre", "voucher", "voucher__party")
        if not can_view_restricted_banks(membership):
            entries = entries.filter(account__is_restricted=False)
        period_entries = entries
        vouchers_qs = Voucher.objects.filter(company=membership.company, status=Voucher.Status.POSTED)
        if membership.role == Membership.Role.STAFF:
            entries = entries.filter(voucher__created_by=request.user)
            period_entries = entries
            vouchers_qs = vouchers_qs.filter(created_by=request.user)
        centre = request.query_params.get("cost_centre")
        if centre and centre != "ALL" and membership.role != Membership.Role.STAFF:
            entries = entries.filter(cost_centre__code=centre)
            period_entries = period_entries.filter(cost_centre__code=centre)
            vouchers_qs = vouchers_qs.filter(cost_centre__code=centre)
        if request.query_params.get("from"):
            start = date.fromisoformat(request.query_params["from"])
            period_entries = period_entries.filter(voucher__voucher_date__gte=start)
            vouchers_qs = vouchers_qs.filter(voucher_date__gte=start)
        if request.query_params.get("to"):
            end = date.fromisoformat(request.query_params["to"])
            entries = entries.filter(voucher__voucher_date__lte=end)
            period_entries = period_entries.filter(voucher__voucher_date__lte=end)
            vouchers_qs = vouchers_qs.filter(voucher_date__lte=end)

        per_account = entries.values("account__code", "account__name", "account__account_type").annotate(
            debit=Sum("debit"), credit=Sum("credit")
        ).order_by("account__code")
        trial_balance = []
        pnl = {"income": Decimal("0.00"), "expenses": Decimal("0.00"), "net": Decimal("0.00")}
        period_pnl = {"income": Decimal("0.00"), "expenses": Decimal("0.00"), "net": Decimal("0.00")}
        balance_sheet = {kind: Decimal("0.00") for kind in ("ASSET", "LIABILITY", "EQUITY")}
        for row in per_account:
            debit, credit = row["debit"] or Decimal("0.00"), row["credit"] or Decimal("0.00")
            kind = row["account__account_type"]
            normal_balance = debit - credit if kind in {"ASSET", "EXPENSE"} else credit - debit
            trial_balance.append({
                "code": row["account__code"], "account": row["account__name"],
                "type": kind, "debit": str(debit), "credit": str(credit),
                "balance": str(normal_balance),
            })
            if kind == "INCOME":
                pnl["income"] += credit - debit
            elif kind == "EXPENSE":
                pnl["expenses"] += debit - credit
            elif kind in balance_sheet:
                balance_sheet[kind] += normal_balance
        pnl["net"] = pnl["income"] - pnl["expenses"]
        period_rows = period_entries.values("account__account_type").annotate(
            debit=Sum("debit"), credit=Sum("credit")
        )
        for row in period_rows:
            if row["account__account_type"] == "INCOME":
                period_pnl["income"] += (row["credit"] or Decimal("0.00")) - (row["debit"] or Decimal("0.00"))
            elif row["account__account_type"] == "EXPENSE":
                period_pnl["expenses"] += (row["debit"] or Decimal("0.00")) - (row["credit"] or Decimal("0.00"))
        period_pnl["net"] = period_pnl["income"] - period_pnl["expenses"]
        balance_sheet["EQUITY"] += pnl["net"]
        pnl_account_rows = period_entries.filter(
            account__account_type__in=["INCOME", "EXPENSE"]
        ).values("account__code", "account__name", "account__account_type").annotate(
            debit=Sum("debit"), credit=Sum("credit")
        ).order_by("account__code")
        pnl_accounts = []
        for row in pnl_account_rows:
            kind = row["account__account_type"]
            d_val = row["debit"] or Decimal("0.00")
            c_val = row["credit"] or Decimal("0.00")
            amt = (c_val - d_val) if kind == "INCOME" else (d_val - c_val)
            pnl_accounts.append({
                "code": row["account__code"],
                "account": row["account__name"],
                "type": kind,
                "amount": str(amt),
            })

        centres_qs = CostCentre.objects.filter(company=membership.company).order_by("code")
        if membership.role == Membership.Role.STAFF and membership.default_cost_centre_id:
            centres_qs = centres_qs.filter(pk=membership.default_cost_centre_id)
        elif centre and centre != "ALL":
            centres_qs = centres_qs.filter(code=centre)
        cc_map = {
            cc.code: {"code": cc.code, "name": cc.name, "income": Decimal("0.00"), "expenses": Decimal("0.00")}
            for cc in centres_qs
        }
        cc_rows = period_entries.filter(
            account__account_type__in=["INCOME", "EXPENSE"]
        ).values("cost_centre__code", "account__account_type").annotate(
            debit=Sum("debit"), credit=Sum("credit")
        )
        for row in cc_rows:
            c_code = row["cost_centre__code"]
            if c_code not in cc_map:
                continue
            d_val = row["debit"] or Decimal("0.00")
            c_val = row["credit"] or Decimal("0.00")
            if row["account__account_type"] == "INCOME":
                cc_map[c_code]["income"] += c_val - d_val
            else:
                cc_map[c_code]["expenses"] += d_val - c_val
        cost_centre_pnl = [{
            "code": item["code"],
            "name": item["name"],
            "income": str(item["income"]),
            "expenses": str(item["expenses"]),
            "net": str(item["income"] - item["expenses"]),
        } for item in cc_map.values()]

        tax_rows = period_entries.filter(
            account__code__in=["1300", "1310", "1320", "1330", "2200", "2210", "2220", "2230"]
        ).values("account__code").annotate(debit=Sum("debit"), credit=Sum("credit"))
        tax_by_code = {
            row["account__code"]: {
                "debit": row["debit"] or Decimal("0.00"),
                "credit": row["credit"] or Decimal("0.00"),
            }
            for row in tax_rows
        }
        out_hst = tax_by_code.get("2200", {}).get("credit", Decimal("0.00")) - tax_by_code.get("2200", {}).get("debit", Decimal("0.00"))
        out_cgst = tax_by_code.get("2210", {}).get("credit", Decimal("0.00")) - tax_by_code.get("2210", {}).get("debit", Decimal("0.00"))
        out_sgst = tax_by_code.get("2220", {}).get("credit", Decimal("0.00")) - tax_by_code.get("2220", {}).get("debit", Decimal("0.00"))
        out_igst = tax_by_code.get("2230", {}).get("credit", Decimal("0.00")) - tax_by_code.get("2230", {}).get("debit", Decimal("0.00"))
        in_hst = tax_by_code.get("1300", {}).get("debit", Decimal("0.00")) - tax_by_code.get("1300", {}).get("credit", Decimal("0.00"))
        in_cgst = tax_by_code.get("1310", {}).get("debit", Decimal("0.00")) - tax_by_code.get("1310", {}).get("credit", Decimal("0.00"))
        in_sgst = tax_by_code.get("1320", {}).get("debit", Decimal("0.00")) - tax_by_code.get("1320", {}).get("credit", Decimal("0.00"))
        in_igst = tax_by_code.get("1330", {}).get("debit", Decimal("0.00")) - tax_by_code.get("1330", {}).get("credit", Decimal("0.00"))
        total_out_tax = out_hst + out_cgst + out_sgst + out_igst
        total_in_tax = in_hst + in_cgst + in_sgst + in_igst
        tax_summary = {
            "output_tax": str(total_out_tax),
            "input_itc": str(total_in_tax),
            "net_payable": str(max(Decimal("0.00"), total_out_tax - total_in_tax)),
            "itc_carry_forward": str(max(Decimal("0.00"), total_in_tax - total_out_tax)),
            "output_cgst": str(out_cgst),
            "output_sgst": str(out_sgst),
            "output_igst": str(out_igst),
            "output_hst": str(out_hst),
            "input_cgst": str(in_cgst),
            "input_sgst": str(in_sgst),
            "input_igst": str(in_igst),
            "input_hst": str(in_hst),
        }

        month_buckets = {}
        for row in period_entries.filter(
            account__code__in=["1300", "1310", "1320", "1330", "2200", "2210", "2220", "2230"]
        ).select_related("voucher"):
            m_key = row.voucher.voucher_date.strftime("%Y-%m")
            bkt = month_buckets.setdefault(m_key, {
                "month": m_key, "output_cgst": Decimal("0.00"), "output_sgst": Decimal("0.00"),
                "output_igst": Decimal("0.00"), "output_hst": Decimal("0.00"),
                "input_cgst": Decimal("0.00"), "input_sgst": Decimal("0.00"),
                "input_igst": Decimal("0.00"), "input_hst": Decimal("0.00"),
            })
            code = row.account.code
            if code == "2210":
                bkt["output_cgst"] += row.credit - row.debit
            elif code == "2220":
                bkt["output_sgst"] += row.credit - row.debit
            elif code == "2230":
                bkt["output_igst"] += row.credit - row.debit
            elif code == "2200":
                bkt["output_hst"] += row.credit - row.debit
            elif code == "1310":
                bkt["input_cgst"] += row.debit - row.credit
            elif code == "1320":
                bkt["input_sgst"] += row.debit - row.credit
            elif code == "1330":
                bkt["input_igst"] += row.debit - row.credit
            elif code == "1300":
                bkt["input_hst"] += row.debit - row.credit
        monthly_tax = []
        for m_key in sorted(month_buckets.keys(), reverse=True):
            bkt = month_buckets[m_key]
            m_out = bkt["output_cgst"] + bkt["output_sgst"] + bkt["output_igst"] + bkt["output_hst"]
            m_in = bkt["input_cgst"] + bkt["input_sgst"] + bkt["input_igst"] + bkt["input_hst"]
            monthly_tax.append({
                "month": m_key,
                "output_tax": str(m_out),
                "input_itc": str(m_in),
                "net_payable": str(max(Decimal("0.00"), m_out - m_in)),
                "itc_carry_forward": str(max(Decimal("0.00"), m_in - m_out)),
                "output_cgst": str(bkt["output_cgst"]),
                "output_sgst": str(bkt["output_sgst"]),
                "output_igst": str(bkt["output_igst"]),
                "output_hst": str(bkt["output_hst"]),
                "input_cgst": str(bkt["input_cgst"]),
                "input_sgst": str(bkt["input_sgst"]),
                "input_igst": str(bkt["input_igst"]),
                "input_hst": str(bkt["input_hst"]),
            })

        cash_bank_totals = entries.filter(
            account__is_cash_or_bank=True, account__is_restricted=False
        ).aggregate(debit=Sum("debit"), credit=Sum("credit"))
        cash_bank_balance = (cash_bank_totals["debit"] or Decimal("0.00")) - (
            cash_bank_totals["credit"] or Decimal("0.00")
        )

        return JsonResponse({
            "currency": membership.company.currency,
            "cost_centre": centre or "ALL",
            "trial_balance": trial_balance,
            "kpis": {
                "cash_bank_balance": str(cash_bank_balance),
            },
            "profit_and_loss": {key: str(value) for key, value in period_pnl.items()},
            "pnl_accounts": pnl_accounts,
            "cost_centre_pnl": cost_centre_pnl,
            "balance_sheet": {key: str(value) for key, value in balance_sheet.items()},
            "tax_summary": tax_summary,
            "monthly_tax": monthly_tax,
            "tax_register": [{
                "date": voucher.voucher_date.isoformat(), "number": voucher.number,
                "type": voucher.voucher_type,
                "tax_direction": (
                    "REVERSAL" if voucher.voucher_type == "RET"
                    else ("INPUT" if voucher.voucher_type in {"PUR", "EXP"} else "OUTPUT")
                ),
                "party": voucher.party.name if voucher.party_id else "",
                "party_tax_id": voucher.party.tax_id if voucher.party_id else "",
                "gross": str(-voucher.gross_amount if voucher.voucher_type == "RET" else voucher.gross_amount),
                "base": str(-voucher.base_amount if voucher.voucher_type == "RET" else voucher.base_amount),
                "tax": str(-voucher.tax_amount if voucher.voucher_type == "RET" else voucher.tax_amount),
                "other_cuts": str(voucher.other_cuts),
                "status": voucher.payment_status,
            } for voucher in vouchers_qs.filter(
                tax_amount__gt=0,
                voucher_type__in={"SAL", "PUR", "RET", "EXP"},
            ).select_related("party").order_by("voucher_date")
              if not (voucher.metadata or {}).get("payroll_line_id")],
        })
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except ValueError as exc:
        return _error(ValidationError("Report date filters must use ISO YYYY-MM-DD dates."))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def financial_years(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "settings"):
            return _error(PermissionDenied("Your role does not have Company Settings access."))
        if request.method == "GET":
            return JsonResponse([{
                "id": year.id, "start_date": year.start_date.isoformat(),
                "end_date": year.end_date.isoformat(), "is_locked": year.is_locked,
                "locked_at": year.locked_at.isoformat() if year.locked_at else None,
            } for year in FinancialYear.objects.filter(company=membership.company).order_by("start_date")], safe=False)
        if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA}:
            return _error(PermissionDenied("Only Admin, Owner or CA can lock financial years."))
        payload = _json(request)
        start, end = date.fromisoformat(payload["start_date"]), date.fromisoformat(payload["end_date"])
        if end < start:
            raise ValidationError("Financial year end date must not precede its start date.")
        year, _ = FinancialYear.objects.get_or_create(
            company=membership.company, start_date=start, defaults={"end_date": end}
        )
        if year.end_date != end:
            raise ValidationError("The financial year dates do not match the existing period.")
        year.is_locked = bool(payload.get("is_locked", True))
        year.locked_at = timezone.now() if year.is_locked else None
        year.locked_by = request.user if year.is_locked else None
        year.save(update_fields=["is_locked", "locked_at", "locked_by"])
        AuditLog.objects.create(
            company=membership.company, actor=request.user,
            action="FINANCIAL_YEAR_LOCKED" if year.is_locked else "FINANCIAL_YEAR_UNLOCKED",
            entity_type="FinancialYear", entity_id=str(year.pk),
            details={"start_date": start.isoformat(), "end_date": end.isoformat()},
        )
        return JsonResponse({"id": year.id, "is_locked": year.is_locked})
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except (KeyError, ValueError, ValidationError) as exc:
        return _error(exc if isinstance(exc, ValidationError) else ValidationError("Financial year dates are invalid."))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def audit_trail(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "settings"):
            return _error(PermissionDenied("Your role does not have Audit Trail access."))
        logs = AuditLog.objects.filter(company=membership.company).select_related("actor")
        if membership.role == Membership.Role.STAFF:
            logs = logs.filter(actor=request.user)
        return JsonResponse([{
            "date": row.created_at.isoformat(), "actor": row.actor.username,
            "action": row.action, "entity": row.entity_type, "entity_id": row.entity_id,
            "details": row.details,
        } for row in logs[:500]], safe=False)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))


@api_view(["GET", "POST", "PATCH"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def company_users(request, company_id, user_id=None):
    try:
        company_membership = _membership(request.user, company_id)
        if company_membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER} and not request.user.is_superuser:
            return _error(PermissionDenied("Only company administrators can manage users."))
        admin_company_ids = (
            set(Company.objects.values_list("id", flat=True))
            if request.user.is_superuser
            else set(
                Membership.objects.filter(
                    user=request.user, active=True, role__in=[Membership.Role.ADMIN, Membership.Role.OWNER]
                ).values_list("company_id", flat=True)
            )
        )
        admin_company_ids.add(int(company_id))
        if request.method == "GET":
            members = list(Membership.objects.filter(company_id=company_id).select_related(
                "user", "default_cost_centre"
            ).order_by("user__username"))
            user_company_map = {}
            for uid, cid in Membership.objects.filter(
                user_id__in=[m.user_id for m in members], active=True, company_id__in=admin_company_ids
            ).values_list("user_id", "company_id"):
                user_company_map.setdefault(uid, set()).add(cid)
            return JsonResponse([{
                "id": member.user_id, "username": member.user.username, "email": member.user.email,
                "first_name": member.user.first_name, "last_name": member.user.last_name,
                "phone": member.phone_number, "address": member.address,
                "role": member.role,
                "cost_centre": member.default_cost_centre.code if member.default_cost_centre else None,
                "approval_limit": str(member.approval_limit), "permissions": member.permissions,
                "company_ids": sorted(user_company_map.get(member.user_id, {int(company_id)})),
                "has_saved_password": bool(member.encrypted_login_secret),
                "active": member.active,
            } for member in members], safe=False)

        payload = _json(request)
        if request.method == "PATCH":
            target_user_id = user_id if user_id is not None else payload.get("user_id")
            try:
                member = Membership.objects.select_related("user", "default_cost_centre").get(
                    user_id=target_user_id, company_id=company_id
                )
            except (KeyError, ValueError, TypeError, Membership.DoesNotExist) as exc:
                raise ValidationError("Select an existing company user.") from exc
            if "reset_password" in payload:
                temporary_password = str(payload["reset_password"]).strip()
                if len(temporary_password) < 6:
                    raise ValidationError("Temporary password must be at least 6 characters.")
                member.user.set_password(temporary_password)
                update_user_fields = ["password"]
                if member.active and not member.user.is_active:
                    member.user.is_active = True
                    update_user_fields.append("is_active")
                member.user.save(update_fields=update_user_fields)
                Membership.objects.filter(user=member.user).update(
                    encrypted_login_secret=encrypt_login_secret(temporary_password)
                )
                AuditLog.objects.create(
                    company_id=company_id, actor=request.user, action="USER_PASSWORD_RESET",
                    entity_type="User", entity_id=str(member.user_id),
                    details={"username": member.user.username},
                )
                return JsonResponse({"message": f"Password reset for {member.user.username}.", "username": member.user.username})
            role = str(payload.get("role", member.role))
            permissions = payload.get("permissions", member.permissions)
            if (
                role not in Membership.Role.values or not isinstance(permissions, list)
                or any(not isinstance(item, str) for item in permissions)
                or set(permissions) - MODULE_PERMISSIONS
            ):
                raise ValidationError("Role or module permissions are invalid.")
            cross_company_roles = {
                Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA,
                Membership.Role.CEO, Membership.Role.GM,
            }
            if member.user_id == request.user.id and payload.get("active") is False:
                raise ValidationError("You cannot deactivate your own administrator account.")
            active = payload.get("active", member.active)
            if not isinstance(active, bool):
                raise ValidationError("Membership active status must be true or false.")
            if (
                member.role == Membership.Role.ADMIN and member.active and payload.get("active") is False
                and not Membership.objects.filter(
                    company_id=company_id, role=Membership.Role.ADMIN, active=True
                ).exclude(pk=member.pk).exists()
            ):
                raise ValidationError("A company must retain at least one active administrator.")
            centre = None
            if role == Membership.Role.STAFF:
                try:
                    centre = CostCentre.objects.get(company_id=company_id, code=payload.get(
                        "cost_centre", member.default_cost_centre.code if member.default_cost_centre_id else ""
                    ))
                except CostCentre.DoesNotExist as exc:
                    raise ValidationError("Staff must be assigned a company cost centre.") from exc
            try:
                limit = Decimal(str(payload.get("approval_limit", member.approval_limit)))
            except (ValueError, TypeError, InvalidOperation) as exc:
                raise ValidationError("Approval limit must be a non-negative amount.") from exc
            if not limit.is_finite() or limit < 0:
                raise ValidationError("Approval limit must be a non-negative amount.")
            phone_number = _validate_phone(payload.get("phone", member.phone_number))
            address = str(payload.get("address", member.address)).strip()
            if len(address) > 300:
                raise ValidationError("Address must be 300 characters or fewer.")
            next_email = str(payload.get("email", member.user.email)).strip()
            if next_email:
                try:
                    validate_email(next_email)
                except ValidationError as exc:
                    raise ValidationError("Enter a valid email address.") from exc
            member.role = role
            member.permissions = permissions
            member.default_cost_centre = centre
            member.phone_number = phone_number
            member.address = address
            member.approval_limit = limit
            member.active = active
            member.save(update_fields=[
                "role", "permissions", "default_cost_centre", "phone_number", "address", "approval_limit", "active",
            ])
            member.user.first_name = str(payload.get("first_name", member.user.first_name)).strip()
            member.user.last_name = str(payload.get("last_name", member.user.last_name)).strip()
            if next_email:
                member.user.email = next_email
            member.user.save(update_fields=["first_name", "last_name", "email"])
            if role not in cross_company_roles:
                extra_memberships = Membership.objects.filter(
                    user=member.user, company_id__in=admin_company_ids
                ).exclude(pk=member.pk).select_related("company")
                for extra in extra_memberships:
                    if (
                        extra.role == Membership.Role.ADMIN and extra.active
                        and not Membership.objects.filter(
                            company_id=extra.company_id, role=Membership.Role.ADMIN, active=True
                        ).exclude(pk=extra.pk).exists()
                    ):
                        raise ValidationError(
                            f"Cannot remove {member.user.username} from {extra.company.name}: a company must retain at least one active administrator."
                        )
                extra_memberships.delete()
            elif "company_ids" in payload:
                raw_ids = payload.get("company_ids")
                if not isinstance(raw_ids, list):
                    raise ValidationError("company_ids must be a list of company IDs.")
                try:
                    target_ids = {int(cid) for cid in raw_ids}
                except (TypeError, ValueError) as exc:
                    raise ValidationError("Selected company IDs must be valid integers.") from exc
                target_ids.add(int(company_id))
                if not target_ids.issubset(admin_company_ids):
                    raise PermissionDenied("You can only grant access to companies you administer.")
                for target_cid in target_ids:
                    if target_cid == int(company_id):
                        continue
                    target_member, created = Membership.objects.get_or_create(
                        user=member.user,
                        company_id=target_cid,
                        defaults={
                            "role": role,
                            "permissions": permissions,
                            "phone_number": phone_number,
                            "address": address,
                            "approval_limit": limit,
                            "active": True,
                        },
                    )
                    if not created:
                        target_member.role = role
                        target_member.permissions = permissions
                        target_member.default_cost_centre = None
                        target_member.phone_number = phone_number
                        target_member.address = address
                        target_member.approval_limit = limit
                        target_member.active = True
                        target_member.save(update_fields=[
                            "role", "permissions", "default_cost_centre",
                            "phone_number", "address", "approval_limit", "active",
                        ])
                revoke_qs = Membership.objects.filter(
                    user=member.user, company_id__in=admin_company_ids
                ).exclude(pk=member.pk).exclude(company_id__in=target_ids).select_related("company")
                for extra in revoke_qs:
                    if (
                        extra.role == Membership.Role.ADMIN and extra.active
                        and not Membership.objects.filter(
                            company_id=extra.company_id, role=Membership.Role.ADMIN, active=True
                        ).exclude(pk=extra.pk).exists()
                    ):
                        raise ValidationError(
                            f"Cannot remove {member.user.username} from {extra.company.name}: a company must retain at least one active administrator."
                        )
                revoke_qs.delete()
            updated_company_ids = sorted(
                Membership.objects.filter(
                    user=member.user, active=True, company_id__in=admin_company_ids
                ).values_list("company_id", flat=True)
            )
            AuditLog.objects.create(
                company_id=company_id, actor=request.user, action="MEMBERSHIP_UPDATED",
                entity_type="Membership", entity_id=str(member.pk),
                details={"username": member.user.username, "role": role, "active": member.active, "company_ids": updated_company_ids},
            )
            return JsonResponse({
                "id": member.user_id, "username": member.user.username, "role": member.role,
                "first_name": member.user.first_name, "last_name": member.user.last_name,
                "phone": member.phone_number, "address": member.address, "email": member.user.email,
                "cost_centre": centre.code if centre else None,
                "approval_limit": str(member.approval_limit), "permissions": member.permissions,
                "company_ids": updated_company_ids,
                "active": member.active,
            })
        username = str(payload.get("username", "")).strip()
        email = str(payload.get("email", "")).strip()
        role = str(payload.get("role", Membership.Role.STAFF))
        centre_code = payload.get("cost_centre")
        permissions = payload.get("permissions", [])
        full_name = str(payload.get("full_name", "")).strip()
        phone_number = _validate_phone(payload.get("phone", ""))
        address = str(payload.get("address", "")).strip()
        if not username or not email or not full_name or role not in Membership.Role.values:
            raise ValidationError("Enter a fixed user ID, full name, email, and valid role.")
        if len(address) > 300:
            raise ValidationError("Address must be 300 characters or fewer.")
        try:
            validate_email(email)
        except ValidationError as exc:
            raise ValidationError("Enter a valid email address.") from exc
        if (
            not isinstance(permissions, list) or any(not isinstance(item, str) for item in permissions)
            or set(permissions) - MODULE_PERMISSIONS
        ):
            raise ValidationError("Permissions must be selected from the 17 company modules.")
        centre = None
        if role == Membership.Role.STAFF:
            try:
                centre = CostCentre.objects.get(company_id=company_id, code=centre_code)
            except CostCentre.DoesNotExist as exc:
                raise ValidationError("Staff must be assigned a cost centre.") from exc
        user_model = get_user_model()
        created = False
        user = user_model.objects.filter(username__iexact=username).first()
        temp_password = ""
        if not user:
            temp_password = str(payload.get("temporary_password") or "").strip()
            if not temp_password:
                temp_password = f"UB@{get_random_string(4, allowed_chars='ACDEFGHJKMNPQRTUVWXY34679')}"
            if len(temp_password) < 6:
                raise ValidationError("Temporary password must be at least 6 characters.")
            user = user_model(username=username, email=email, is_active=True)
            name_parts = full_name.split(maxsplit=1)
            user.first_name = name_parts[0] if name_parts else ""
            user.last_name = name_parts[1] if len(name_parts) > 1 else ""
            user.set_password(temp_password)
            user.save()
            created = True
        elif Membership.objects.filter(user=user, company_id=company_id).exists():
            return _error(ValidationError("That user ID already belongs to this company."))
        elif role not in {
            Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA,
            Membership.Role.CEO, Membership.Role.GM,
        } and Membership.objects.filter(user=user, active=True).exists():
            raise ValidationError("Only ADMIN, CA, CEO, and GM roles may have access to multiple companies.")
        try:
            approval_limit = Decimal(str(payload.get("approval_limit", "0.00")))
        except (ValueError, TypeError, InvalidOperation) as exc:
            raise ValidationError("Approval limit must be a valid non-negative amount.") from exc
        if not approval_limit.is_finite() or approval_limit < 0:
            raise ValidationError("Approval limit must be a valid non-negative amount.")
        existing_secret = (
            ""
            if created
            else (
                Membership.objects.filter(user=user)
                .exclude(encrypted_login_secret="")
                .values_list("encrypted_login_secret", flat=True)
                .first()
                or ""
            )
        )
        membership = Membership.objects.create(
            user=user, company_id=company_id, role=role,
            default_cost_centre=centre, phone_number=phone_number, address=address,
            permissions=permissions, approval_limit=approval_limit,
            encrypted_login_secret=encrypt_login_secret(temp_password) if created else existing_secret,
        )
        return JsonResponse({
            "id": membership.user_id, "username": user.username, "role": membership.role,
            "first_name": user.first_name, "last_name": user.last_name, "email": user.email,
            "phone": membership.phone_number, "address": membership.address,
            "cost_centre": centre.code if centre else None,
            "temporary_password": temp_password,
            "message": "User created. Share the temporary password securely." if created else "Existing user access added to this company.",
        }, status=201)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("Only company administrators can manage users."))
    except (KeyError, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("User details are invalid or incomplete."))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def company_user_view_password(request, company_id, user_id):
    try:
        company_membership = _membership(request.user, company_id)
        if company_membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER} and not request.user.is_superuser:
            return _error(PermissionDenied("Only company administrators can view user login credentials."))
        member = Membership.objects.select_related("user").get(company_id=company_id, user_id=user_id)
        secret_token = member.encrypted_login_secret or (
            Membership.objects.filter(user=member.user)
            .exclude(encrypted_login_secret="")
            .values_list("encrypted_login_secret", flat=True)
            .first()
            or ""
        )
        plain = decrypt_login_secret(secret_token)
        if plain:
            AuditLog.objects.create(
                company_id=company_id, actor=request.user, action="ADMIN_VIEWED_PASSWORD",
                entity_type="User", entity_id=str(member.user_id),
                details={"username": member.user.username},
            )
        return JsonResponse({
            "username": member.user.username,
            "password": plain,
            "has_password": bool(plain),
        })
    except Membership.DoesNotExist:
        return _error(PermissionDenied("User or company access was not found."))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def approval_limits(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
            raise PermissionDenied("Only company administrators can manage approval limits.")
        company = membership.company
        if request.method == "GET":
            return JsonResponse({
                "currency": company.currency,
                "limits": company.approval_limits,
                "owner": "UNLIMITED",
            })
        payload = _json(request)
        keys = ["MANAGER", "GM", "CEO", "CA"]
        values = payload.get("limits", payload)
        if not isinstance(values, dict):
            raise ValidationError("Approval limits must be supplied as a role-to-amount map.")
        normalized = {}
        for role in keys:
            try:
                amount = Decimal(str(values[role]))
            except (KeyError, ValueError, TypeError, InvalidOperation) as exc:
                raise ValidationError(f"Enter a valid {role} approval limit.") from exc
            if not amount.is_finite() or amount < 0:
                raise ValidationError(f"The {role} approval limit cannot be negative.")
            normalized[role] = str(amount.quantize(Decimal("0.01")))
        company.approval_limits = normalized
        company.save(update_fields=["approval_limits"])
        AuditLog.objects.create(
            company=company, actor=request.user, action="APPROVAL_LIMITS_UPDATED",
            entity_type="Company", entity_id=str(company.id), details=normalized,
        )
        return JsonResponse({"currency": company.currency, "limits": normalized, "owner": "UNLIMITED"})
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except (ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Approval limits are invalid."))


def _parse_fixed_asset_fields(payload, *, existing: FixedAsset | None = None, raw_amount: Decimal = Decimal("0.00")):
    """Validate and normalize audit-ready fixed asset quantity, unit rate, total value, and source fields."""
    qty_default = str(existing.quantity) if existing else "1"
    qty_raw = payload.get("quantity", qty_default)
    quantity = Decimal(str(qty_raw if qty_raw not in (None, "") else qty_default)).quantize(Decimal("0.001"))
    if not quantity.is_finite() or quantity <= 0:
        raise ValidationError("Quantity must be greater than 0.")

    unit_rate_supplied = "unit_rate" in payload and str(payload.get("unit_rate", "")).strip() != ""
    if unit_rate_supplied:
        unit_rate = Decimal(str(payload["unit_rate"])).quantize(Decimal("0.01"))
        if not unit_rate.is_finite() or unit_rate < 0:
            raise ValidationError("Unit cost must be 0.00 or greater.")
    elif existing is not None and "amount" not in payload and "purchase_value" not in payload:
        unit_rate = existing.unit_rate
    else:
        unit_rate = None

    amount = raw_amount
    if not amount.is_finite() or amount < 0:
        raise ValidationError("Enter a valid positive purchase value.")
    if amount <= 0:
        if unit_rate is not None and unit_rate > 0:
            amount = (quantity * unit_rate).quantize(Decimal("0.01"))
        elif existing is not None and existing.purchase_value > 0:
            amount = existing.purchase_value
        else:
            raise ValidationError("Enter an amount greater than 0.00.")
    elif unit_rate is None or unit_rate == 0:
        unit_rate = (amount / quantity).quantize(Decimal("0.01"))

    mode_default = existing.acquisition_mode if existing else FixedAsset.AcquisitionMode.PURCHASED
    acq_mode = str(payload.get("acquisition_mode", mode_default)).strip().upper() or mode_default
    if acq_mode not in FixedAsset.AcquisitionMode.values:
        raise ValidationError("Invalid acquisition mode for fixed asset.")

    vendor_or_source = str(
        payload.get("vendor_or_source", existing.vendor_or_source if existing else "")
    ).strip()[:180]
    invoice_ref = str(
        payload.get("invoice_ref", existing.invoice_ref if existing else "")
    ).strip()[:80]
    return quantity, unit_rate, amount, acq_mode, vendor_or_source, invoice_ref


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def capital_register(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "capital"):
            raise PermissionDenied("Your role does not have capital and fixed asset access.")
        company = membership.company
        if request.method == "GET":
            contributions = CapitalContribution.objects.filter(
                partner__company=company
            ).select_related("partner", "voucher").order_by("-voucher__voucher_date", "-id")
            assets = FixedAsset.objects.filter(company=company).select_related(
                "cost_centre", "voucher"
            ).order_by("asset_name")
            return JsonResponse({
                "partners": [{
                    "id": partner.id, "partner_name": partner.partner_name,
                    "share_percentage": str(partner.share_percentage),
                } for partner in CompanyPartner.objects.filter(company=company)],
                "contributions": [{
                    "id": row.id, "partner_name": row.partner.partner_name,
                    "share_percentage": str(row.partner.share_percentage),
                    "amount": str(row.amount), "voucher": row.voucher.number,
                    "voucher_date": row.voucher.voucher_date.isoformat(),
                    "narration": row.voucher.narration,
                    "status": row.voucher.status,
                } for row in contributions[:200]],
                "assets": [{
                    "id": asset.id, "asset_name": asset.asset_name, "category": asset.category,
                    "quantity": str(asset.quantity),
                    "unit_rate": str(asset.unit_rate),
                    "purchase_value": str(asset.purchase_value),
                    "depreciation_rate": str(asset.depreciation_rate),
                    "acquisition_mode": asset.acquisition_mode,
                    "acquisition_mode_label": asset.get_acquisition_mode_display(),
                    "vendor_or_source": asset.vendor_or_source,
                    "invoice_ref": asset.invoice_ref,
                    "cost_centre": asset.cost_centre.code,
                    "voucher": asset.voucher.number,
                    "voucher_date": asset.voucher.voucher_date.isoformat(),
                    "narration": asset.voucher.narration,
                    "status": asset.voucher.status,
                } for asset in assets],
            })

        payload = _json(request)
        idempotency_ref = payload.get("reference") or request.headers.get("Idempotency-Key") or None
        action = payload.get("action")
        auto_post = membership.role in {Membership.Role.ADMIN, Membership.Role.OWNER}
        raw_amount_val = payload.get("amount", payload.get("purchase_value", "0"))
        amount = Decimal(str(raw_amount_val if raw_amount_val not in (None, "") else "0")).quantize(Decimal("0.01"))
        if action != "fixed_asset" and (not amount.is_finite() or amount <= 0):
            raise ValidationError("Enter an amount greater than 0.00.")
        voucher_date = date.fromisoformat(str(payload["voucher_date"]))
        centre = _cost_centre_for(membership, payload.get("cost_centre", "HO"))
        narration = str(payload.get("narration", "")).strip()
        if not narration:
            raise ValidationError("Voucher narration is required.")

        if action == "partner_contribution":
            partner_name = str(payload.get("partner_name", "")).strip()
            if not partner_name:
                raise ValidationError("Partner name is required.")
            share = Decimal(str(payload.get("share_percentage", "0")))
            if not share.is_finite() or share < 0 or share > 100:
                raise ValidationError("Profit / equity share must be between 0 and 100.")
            bank = _account(company, str(payload.get("bank_account", "")))
            capital = _account(company, str(payload.get("capital_account", "3000")))
            if not bank.is_cash_or_bank or capital.account_type != Account.AccountType.EQUITY:
                raise ValidationError("Select a Bank / Cash account and an Equity capital account.")
            with transaction.atomic():
                partner, _ = CompanyPartner.objects.get_or_create(
                    company=company, partner_name=partner_name,
                    defaults={"share_percentage": share},
                )
                if partner.share_percentage != share:
                    partner.share_percentage = share
                    partner.save(update_fields=["share_percentage"])
                voucher = create_draft(
                    company=company, actor=request.user, voucher_type=Voucher.VoucherType.CAPITAL,
                    voucher_date=voucher_date, cost_centre=centre, narration=narration,
                    reference=idempotency_ref,
                    metadata={"entry_kind": action, "partner": partner.partner_name},
                    gross_amount=amount,
                    lines=[
                        {"account_code": bank.code, "debit": str(amount), "credit": "0"},
                        {"account_code": capital.code, "debit": "0", "credit": str(amount)},
                    ],
                )
                if auto_post:
                    voucher = post_voucher(voucher_id=voucher.id, actor=request.user)
                CapitalContribution.objects.create(partner=partner, voucher=voucher, amount=amount)
        elif action == "fixed_asset":
            asset_name = str(payload.get("asset_name", "")).strip()
            category = str(payload.get("category", "")).strip()
            if not asset_name or not category:
                raise ValidationError("Asset name and category are required.")
            quantity, unit_rate, amount, acq_mode, vendor_or_source, invoice_ref = _parse_fixed_asset_fields(
                payload, raw_amount=amount
            )
            depreciation = Decimal(str(payload.get("depreciation_rate", "0")))
            if not depreciation.is_finite() or depreciation < 0 or depreciation > 100:
                raise ValidationError("Depreciation rate must be between 0 and 100.")
            bank = _account(company, str(payload.get("bank_account", "")))
            asset_account = _account(company, str(payload.get("asset_account", "1500")))
            if asset_account.account_type != Account.AccountType.ASSET or bank.account_type not in {
                Account.AccountType.ASSET, Account.AccountType.LIABILITY, Account.AccountType.EQUITY,
            }:
                raise ValidationError("Select an Asset account and a valid Bank / Cash or opening-offset account.")
            with transaction.atomic():
                voucher = create_draft(
                    company=company, actor=request.user, voucher_type=Voucher.VoucherType.JOURNAL,
                    voucher_date=voucher_date, cost_centre=centre, narration=narration,
                    reference=idempotency_ref,
                    metadata={
                        "entry_kind": action, "asset_name": asset_name, "category": category,
                        "quantity": str(quantity), "unit_rate": str(unit_rate),
                        "acquisition_mode": acq_mode, "vendor_or_source": vendor_or_source,
                        "invoice_ref": invoice_ref,
                    },
                    gross_amount=amount,
                    lines=[
                        {"account_code": asset_account.code, "debit": str(amount), "credit": "0"},
                        {"account_code": bank.code, "debit": "0", "credit": str(amount)},
                    ],
                )
                if auto_post:
                    voucher = post_voucher(voucher_id=voucher.id, actor=request.user)
                FixedAsset.objects.create(
                    company=company, voucher=voucher, cost_centre=centre,
                    asset_name=asset_name, category=category,
                    quantity=quantity, unit_rate=unit_rate, purchase_value=amount,
                    depreciation_rate=depreciation, purchase_date=voucher_date,
                    acquisition_mode=acq_mode, vendor_or_source=vendor_or_source,
                    invoice_ref=invoice_ref,
                )
        elif action == "opening_balance":
            debit = _account(company, str(payload.get("debit_account", "")))
            credit = _account(company, str(payload.get("credit_account", "")))
            if debit.pk == credit.pk:
                raise ValidationError("Choose different debit and credit accounts.")
            entry_type = str(payload.get("entry_type", "")).upper()
            allowed_types = {
                "LOAN_PAYABLE", "LOAN_RECEIVABLE", "CUSTOMER_OPENING",
                "SUPPLIER_OPENING", "STOCK_OPENING",
            }
            if entry_type not in allowed_types:
                raise ValidationError("Select a supported loan, party, or stock opening balance type.")
            reference = str(payload.get("reference", "")).strip()
            if not reference:
                raise ValidationError("Enter the party, lender, or stock reference.")
            if entry_type == "LOAN_PAYABLE" and (
                debit.account_type != Account.AccountType.ASSET
                or credit.account_type != Account.AccountType.LIABILITY
            ):
                raise ValidationError("Loan payable openings require an Asset debit and Liability credit.")
            if entry_type == "LOAN_RECEIVABLE" and (
                debit.account_type != Account.AccountType.ASSET
                or credit.account_type != Account.AccountType.EQUITY
            ):
                raise ValidationError("Loan receivable openings require an Asset debit and Equity credit.")
            if entry_type == "CUSTOMER_OPENING" and (
                debit.account_type != Account.AccountType.ASSET or not debit.code.startswith("11")
                or credit.account_type != Account.AccountType.EQUITY
            ):
                raise ValidationError("Customer opening balances require a receivable debit and Equity credit.")
            if entry_type == "SUPPLIER_OPENING" and (
                debit.account_type != Account.AccountType.EQUITY
                or credit.account_type != Account.AccountType.LIABILITY or not credit.code.startswith("21")
            ):
                raise ValidationError("Supplier opening balances require an Equity debit and payable credit.")
            if entry_type == "STOCK_OPENING" and (
                debit.account_type != Account.AccountType.ASSET or not debit.code.startswith("12")
                or credit.account_type != Account.AccountType.EQUITY
            ):
                raise ValidationError("Stock openings require an Inventory debit and Equity credit.")
            with transaction.atomic():
                voucher = create_draft(
                    company=company, actor=request.user, voucher_type=Voucher.VoucherType.JOURNAL,
                    voucher_date=voucher_date, cost_centre=centre, narration=narration,
                    reference=idempotency_ref,
                    metadata={"entry_kind": entry_type, "reference": reference},
                    gross_amount=amount,
                    lines=[
                        {"account_code": debit.code, "debit": str(amount), "credit": "0"},
                        {"account_code": credit.code, "debit": "0", "credit": str(amount)},
                    ],
                )
                if auto_post:
                    voucher = post_voucher(voucher_id=voucher.id, actor=request.user)
        else:
            raise ValidationError("Select a supported capital register entry type.")
        AuditLog.objects.create(
            company=company, actor=request.user,
            action="CAPITAL_REGISTER_POSTED" if voucher.status == Voucher.Status.POSTED else "CAPITAL_REGISTER_DRAFT_CREATED",
            entity_type="Voucher", entity_id=str(voucher.id),
            details={"entry_type": action, "voucher": voucher.number, "amount": str(amount), "status": voucher.status},
        )
        return JsonResponse({"id": voucher.id, "number": voucher.number, "status": voucher.status}, status=201)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except (KeyError, ValueError, InvalidOperation, CompanyPartner.DoesNotExist, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Capital register entry is invalid."))


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def capital_register_detail(request, company_id, entry_id):
    try:
        membership = _membership(request.user, company_id)
        if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
            raise PermissionDenied("Only Admin or Owner can edit Partner Capital or Fixed Asset entries.")
        company = Company.objects.select_for_update().get(pk=membership.company_id)
        payload = _json(request)
        entry_type = str(payload.get("entry_type", "")).strip().lower()
        if entry_type in {"contribution", "partner_contribution"}:
            normalized_type = "contribution"
            contrib = CapitalContribution.objects.select_for_update().select_related("partner", "voucher").get(
                pk=entry_id, partner__company=company
            )
            voucher = Voucher.objects.select_for_update().get(pk=contrib.voucher_id)
        elif entry_type in {"asset", "fixed_asset"}:
            normalized_type = "asset"
            asset = FixedAsset.objects.select_for_update().select_related("voucher").get(
                pk=entry_id, company=company
            )
            voucher = Voucher.objects.select_for_update().get(pk=asset.voucher_id)
        else:
            raise ValidationError("Specify entry_type as contribution or asset.")

        if voucher.status == Voucher.Status.REJECTED:
            raise ValidationError("Rejected vouchers cannot be edited.")
        raw_amount_val = payload.get("amount", payload.get("purchase_value", "0"))
        amount = Decimal(str(raw_amount_val if raw_amount_val not in (None, "") else "0")).quantize(Decimal("0.01"))
        if normalized_type == "asset":
            quantity, unit_rate, amount, acq_mode, vendor_or_source, invoice_ref = _parse_fixed_asset_fields(
                payload, existing=asset, raw_amount=amount
            )
        elif not amount.is_finite() or amount <= 0:
            raise ValidationError("Enter an amount greater than 0.00.")
        voucher_date = date.fromisoformat(str(payload.get("voucher_date") or voucher.voucher_date.isoformat()))
        _check_fiscal_year(company, voucher.voucher_date)
        _check_fiscal_year(company, voucher_date)
        narration = str(payload.get("narration", voucher.narration)).strip()
        if not narration:
            raise ValidationError("Voucher narration is required.")

        lines = list(voucher.lines.select_for_update().select_related("account").order_by("id"))
        debit_lines = [ln for ln in lines if ln.debit > 0]
        credit_lines = [ln for ln in lines if ln.credit > 0]
        if len(debit_lines) != 1 or len(credit_lines) != 1:
            raise ValidationError("Only standard two-line vouchers can be edited here.")
        debit_line, credit_line = debit_lines[0], credit_lines[0]

        if voucher.status == Voucher.Status.POSTED and credit_line.account.is_cash_or_bank:
            totals = GLEntry.objects.filter(company=company, account=credit_line.account).aggregate(
                debit=Sum("debit"), credit=Sum("credit")
            )
            current_bal = (totals["debit"] or Decimal("0.00")) - (totals["credit"] or Decimal("0.00"))
            available_before_entry = current_bal + credit_line.credit
            if available_before_entry < amount:
                raise ValidationError(
                    f"Insufficient live {credit_line.account.name} balance ({available_before_entry}) for {amount}."
                )

        if normalized_type == "contribution":
            partner_name = str(payload.get("partner_name", contrib.partner.partner_name)).strip()
            if not partner_name:
                raise ValidationError("Partner name is required.")
            share = Decimal(str(payload.get("share_percentage", contrib.partner.share_percentage)))
            if not share.is_finite() or share < 0 or share > 100:
                raise ValidationError("Profit / equity share must be between 0 and 100.")
            partner = contrib.partner
            if partner.partner_name != partner_name:
                existing = CompanyPartner.objects.filter(company=company, partner_name=partner_name).first()
                if existing:
                    partner = existing
                elif partner.contributions.count() <= 1:
                    partner.partner_name = partner_name
                    partner.save(update_fields=["partner_name"])
                else:
                    partner = CompanyPartner.objects.create(
                        company=company, partner_name=partner_name, share_percentage=share
                    )
            if partner.share_percentage != share:
                partner.share_percentage = share
                partner.save(update_fields=["share_percentage"])
            contrib.partner = partner
            contrib.amount = amount
            contrib.save(update_fields=["partner", "amount"])
            voucher.metadata = {**(voucher.metadata or {}), "partner": partner.partner_name}
        else:
            asset_name = str(payload.get("asset_name", asset.asset_name)).strip()
            if not asset_name:
                raise ValidationError("Asset name is required.")
            depreciation = Decimal(str(payload.get("depreciation_rate", asset.depreciation_rate)))
            if not depreciation.is_finite() or depreciation < 0 or depreciation > 100:
                raise ValidationError("Depreciation rate must be between 0 and 100.")
            asset.asset_name = asset_name
            asset.depreciation_rate = depreciation
            asset.quantity = quantity
            asset.unit_rate = unit_rate
            asset.purchase_value = amount
            asset.purchase_date = voucher_date
            asset.acquisition_mode = acq_mode
            asset.vendor_or_source = vendor_or_source
            asset.invoice_ref = invoice_ref
            update_asset_fields = [
                "asset_name", "depreciation_rate", "quantity", "unit_rate",
                "purchase_value", "purchase_date", "acquisition_mode",
                "vendor_or_source", "invoice_ref",
            ]
            if "category" in payload and str(payload["category"]).strip():
                asset.category = str(payload["category"]).strip()
                update_asset_fields.append("category")
            asset.save(update_fields=update_asset_fields)
            voucher.metadata = {
                **(voucher.metadata or {}),
                "asset_name": asset_name,
                "category": asset.category,
                "quantity": str(quantity),
                "unit_rate": str(unit_rate),
                "acquisition_mode": acq_mode,
                "vendor_or_source": vendor_or_source,
                "invoice_ref": invoice_ref,
            }

        voucher.voucher_date = voucher_date
        voucher.narration = narration
        voucher.gross_amount = amount
        voucher.save(update_fields=["voucher_date", "narration", "gross_amount", "metadata"])

        debit_line.debit = amount
        debit_line.save(update_fields=["debit"])
        credit_line.credit = amount
        credit_line.save(update_fields=["credit"])
        if sum((ln.debit for ln in (debit_line, credit_line)), Decimal("0.00")) != sum(
            (ln.credit for ln in (debit_line, credit_line)), Decimal("0.00")
        ):
            raise ValidationError("Updated voucher lines failed Dr == Cr check.")

        if voucher.status == Voucher.Status.POSTED:
            for ln in (debit_line, credit_line):
                gl = GLEntry.objects.select_for_update().get(line=ln)
                gl.debit = ln.debit
                gl.credit = ln.credit
                gl.save(update_fields=["debit", "credit"])

        AuditLog.objects.create(
            company=company, actor=request.user, action="CAPITAL_ENTRY_UPDATED",
            entity_type="Voucher", entity_id=str(voucher.pk),
            details={
                "number": voucher.number,
                "entry_type": normalized_type,
                "amount": str(amount),
                "voucher_date": voucher_date.isoformat(),
            },
        )
        return JsonResponse({
            "id": entry_id,
            "entry_type": normalized_type,
            "voucher": voucher.number,
            "amount": str(amount),
            "voucher_date": voucher_date.isoformat(),
            "narration": voucher.narration,
        })
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (CapitalContribution.DoesNotExist, FixedAsset.DoesNotExist):
        return _error(ValidationError("Capital or fixed asset entry not found in this company."))
    except (KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def inventory_lots(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if request.method == "POST":
            payload = _json(request)
            voucher_type = payload.get("voucher_type", "INV")
            if voucher_type not in {"INV", "PUR"}:
                raise ValidationError("Lot receipts must use an Inventory or Purchase voucher.")
            if not _has_module_access(membership, "buying" if voucher_type == "PUR" else "stock"):
                return _error(PermissionDenied("Your role does not have access to this receipt workflow."))
            line_rows = payload.get("items")
            if isinstance(line_rows, list) and line_rows:
                rec_date = date.fromisoformat(payload["received_date"])
                party = None
                if payload.get("party_id"):
                    party = Party.objects.get(
                        company=membership.company, pk=payload["party_id"],
                        party_type=Party.PartyType.SUPPLIER, active=True,
                    )
                if voucher_type == "PUR" and not party:
                    raise ValidationError("A purchase receipt must reference a supplier.")
                created_lots = []
                lot_allocations = []
                total_base = Decimal("0.00")
                total_qty = Decimal("0.000")
                line_meta = []
                seen_lot_nums = set()
                source_grn_id = payload.get("source_grn_id") or None
                grn_obj = None
                grn_lot_ids = set()
                if source_grn_id:
                    grn_obj = GoodsReceiptNote.objects.filter(
                        company=membership.company, pk=int(source_grn_id), status=GoodsReceiptNote.Status.PENDING_BILL
                    ).first()
                    if grn_obj:
                        grn_lot_ids = {int(ln["lot_id"]) for ln in (grn_obj.line_items or []) if ln.get("lot_id")}
                for row in line_rows:
                    item = InventoryItem.objects.get(company=membership.company, pk=row["item_id"])
                    lot_number = str(row["lot_number"]).strip()
                    quantity = Decimal(str(row["quantity"]))
                    is_foc = bool(row.get("is_foc", False))
                    discount_pct = Decimal(str(row.get("discount_percentage", "0") or "0"))
                    unit_cost = Decimal("0.0000") if is_foc else Decimal(str(row.get("unit_cost", "0") or "0"))
                    if (
                        not lot_number or lot_number in seen_lot_nums
                        or not quantity.is_finite() or quantity <= 0
                        or not discount_pct.is_finite() or discount_pct < 0 or discount_pct > 100
                        or not unit_cost.is_finite() or unit_cost < 0 or (not is_foc and unit_cost <= 0)
                    ):
                        raise ValidationError("Each row needs a unique lot number and positive quantity and unit cost.")
                    existing_lot = InventoryLot.objects.filter(company=membership.company, lot_number=lot_number).first()
                    reuse_grn_lot = bool(
                        existing_lot and existing_lot.id in grn_lot_ids and existing_lot.available_quantity == Decimal("0.000")
                    )
                    if existing_lot and not reuse_grn_lot:
                        raise ValidationError(f"Lot number {lot_number} already exists; receive a distinct lot.")
                    seen_lot_nums.add(lot_number)
                    if is_foc:
                        line_total = Decimal("0.00")
                        effective_lot_cost = Decimal("0.0000")
                    else:
                        line_total = (quantity * unit_cost * (Decimal("100") - discount_pct) / Decimal("100")).quantize(Decimal("0.01"))
                        effective_lot_cost = (line_total / quantity).quantize(Decimal("0.0001")) if quantity > 0 else unit_cost
                    row_extras = _extract_lot_extras(
                        row,
                        default_supplier=party.name if party else str(payload.get("supplier_name") or ""),
                        default_bill_ref=str(payload.get("supplier_bill_no") or payload.get("bill_ref") or ""),
                        unit=item.unit,
                    )
                    if reuse_grn_lot and existing_lot:
                        existing_lot.unit_cost = effective_lot_cost
                        new_ref = str(row_extras.get("bill_ref") or "").strip()
                        if new_ref:
                            prev_ref = str(existing_lot.bill_ref or "").strip()
                            if prev_ref and prev_ref.lower() not in new_ref.lower() and new_ref.lower() not in prev_ref.lower():
                                existing_lot.bill_ref = f"{prev_ref} / {new_ref}"[:80]
                            else:
                                existing_lot.bill_ref = new_ref[:80]
                        existing_lot.save(update_fields=["unit_cost", "bill_ref"])
                        lot = existing_lot
                    else:
                        lot = InventoryLot.objects.create(
                            company=membership.company, item=item, lot_number=lot_number,
                            received_date=rec_date, available_quantity=Decimal("0.000"),
                            unit_cost=effective_lot_cost, batch_specs=str(row.get("batch_specs", "")),
                            created_by=request.user,
                            **row_extras,
                        )
                    total_base += line_total
                    total_qty += quantity
                    created_lots.append(lot)
                    lot_allocations.append({"lot_id": lot.id, "quantity": str(quantity), "direction": "IN"})
                    line_meta.append({
                        "item_id": item.id, "item_name": item.name, "sku": item.sku,
                        "unit": item.unit, "hsn_code": item.hsn_code,
                        "billed_unit": str(row.get("billed_unit") or item.unit),
                        "billed_qty": str(row.get("billed_qty") or quantity),
                        "is_foc": is_foc, "discount_percentage": str(discount_pct),
                        "lot_id": lot.id, "lot_number": lot_number, "quantity": str(quantity),
                        "unit_cost": str(unit_cost), "line_total": str(line_total),
                        "batch_specs": str(row.get("batch_specs", "")),
                    })
                tax_amount = Decimal(str(payload.get("tax_amount", "0"))).quantize(Decimal("0.01"))
                if not tax_amount.is_finite() or tax_amount < 0:
                    raise ValidationError("Purchase tax amount is invalid.")
                tax_lines = payload.get("tax_lines", [])
                if not isinstance(tax_lines, list) or any(not isinstance(line, dict) for line in tax_lines):
                    raise ValidationError("Purchase tax lines must be a list.")
                allowed_tax_accounts = {"1300"} if membership.company.tax_regime == Company.TaxRegime.HST_VAT else {"1310", "1320", "1330"}
                tax_total = Decimal("0.00")
                for tax_line in tax_lines:
                    account_code = tax_line.get("account_code")
                    amount = Decimal(str(tax_line.get("amount", "0"))).quantize(Decimal("0.01"))
                    if account_code not in allowed_tax_accounts or not amount.is_finite() or amount < 0:
                        raise ValidationError("Purchase tax must use a supported input tax account and non-negative amount.")
                    tax_total += amount
                if tax_total != tax_amount:
                    raise ValidationError("Input tax lines must exactly equal the purchase tax amount.")
                gross = total_base + tax_amount
                if gross <= 0:
                    raise ValidationError("Purchase bill total must be greater than 0.00; include at least one priced item row.")
                voucher_lines = [{"account_code": "1200", "debit": str(total_base), "credit": "0"}]
                voucher_lines.extend({
                    "account_code": row["account_code"], "debit": str(row["amount"]), "credit": "0",
                } for row in tax_lines if Decimal(str(row["amount"])) > 0)
                voucher_lines.append({"account_code": "2100", "debit": "0", "credit": str(gross)})
                idempotency_ref = payload.get("reference") or request.headers.get("Idempotency-Key") or None
                narration = str(payload.get("narration") or "").strip() or (
                    f"Purchase {len(created_lots)} lots ({created_lots[0].lot_number}{'...' if len(created_lots) > 1 else ''})"
                )
                voucher = create_draft(
                    company=membership.company, actor=request.user, voucher_type=voucher_type,
                    voucher_date=rec_date,
                    cost_centre=_cost_centre_for(membership, payload.get("cost_centre", "FACTORY")),
                    narration=narration, lines=voucher_lines, party=party, reference=idempotency_ref,
                    gross_amount=gross, base_amount=total_base, tax_amount=tax_amount,
                    metadata={
                        "total_quantity": str(total_qty), "stock_direction": "IN",
                        "due_date": payload.get("due_date") or rec_date.isoformat(),
                        "tax_rate": str(payload.get("tax_rate", "0")),
                        "tax_type": str(payload.get("tax_type", "CGST_SGST")),
                        "supplier_bill_no": str(payload.get("supplier_bill_no") or "").strip(),
                        "receipt_mode": str(payload.get("receipt_mode") or "").strip(),
                        "vehicle_lr_no": str(payload.get("vehicle_lr_no") or payload.get("transport_ref") or "").strip(),
                        "transport_ref": str(payload.get("vehicle_lr_no") or payload.get("transport_ref") or "").strip(),
                        "line_items": line_meta,
                        **({"source_grn_id": grn_obj.id, "source_grn_number": grn_obj.number} if grn_obj else {}),
                    },
                    lot_allocations=lot_allocations,
                )
                return JsonResponse({
                    "lot_ids": [lt.id for lt in created_lots],
                    "voucher_id": voucher.id, "number": voucher.number,
                }, status=201)

            item = InventoryItem.objects.get(company=membership.company, pk=payload["item_id"])
            lot_number = str(payload["lot_number"]).strip()
            quantity = Decimal(str(payload["quantity"]))
            unit_cost = Decimal(str(payload["unit_cost"]))
            if not lot_number or not quantity.is_finite() or quantity <= 0 or not unit_cost.is_finite() or unit_cost <= 0:
                raise ValidationError("Enter a unique lot number and positive received quantity and unit cost.")
            if InventoryLot.objects.filter(company=membership.company, lot_number=lot_number).exists():
                raise ValidationError("Lot numbers are unique; receive a different lot instead of pooling stock.")
            lot_party_obj = None
            if payload.get("party_id"):
                lot_party_obj = Party.objects.filter(
                    company=membership.company, pk=payload["party_id"],
                    party_type=Party.PartyType.SUPPLIER, active=True,
                ).first()
            single_extras = _extract_lot_extras(
                payload,
                default_supplier=lot_party_obj.name if lot_party_obj else "",
                default_bill_ref=str(payload.get("supplier_bill_no") or payload.get("bill_ref") or ""),
                unit=item.unit,
            )
            lot = InventoryLot.objects.create(
                company=membership.company, item=item, lot_number=lot_number,
                received_date=date.fromisoformat(payload["received_date"]),
                available_quantity=Decimal("0.000"), unit_cost=unit_cost,
                batch_specs=str(payload.get("batch_specs", "")),
                created_by=request.user,
                **single_extras,
            )
            total = (quantity * unit_cost).quantize(Decimal("0.01"))
            party = None
            tax_amount = Decimal("0.00")
            tax_lines = []
            if payload.get("party_id"):
                party = Party.objects.get(
                    company=membership.company, pk=payload["party_id"],
                    party_type=Party.PartyType.SUPPLIER, active=True,
                )
            if voucher_type == "PUR":
                if not party:
                    raise ValidationError("A purchase receipt must reference a supplier.")
                tax_amount = Decimal(str(payload.get("tax_amount", "0"))).quantize(Decimal("0.01"))
                if not tax_amount.is_finite() or tax_amount < 0:
                    raise ValidationError("Purchase tax amount is invalid.")
                tax_lines = payload.get("tax_lines", [])
                if not isinstance(tax_lines, list) or any(not isinstance(line, dict) for line in tax_lines):
                    raise ValidationError("Purchase tax lines must be a list.")
                allowed_tax_accounts = {"1300"} if membership.company.tax_regime == Company.TaxRegime.HST_VAT else {"1310", "1320", "1330"}
                tax_total = Decimal("0.00")
                for tax_line in tax_lines:
                    account_code = tax_line.get("account_code")
                    amount = Decimal(str(tax_line.get("amount", "0"))).quantize(Decimal("0.01"))
                    if account_code not in allowed_tax_accounts or not amount.is_finite() or amount < 0:
                        raise ValidationError("Purchase tax must use a supported input tax account and non-negative amount.")
                    tax_total += amount
                if tax_total != tax_amount:
                    raise ValidationError("Input tax lines must exactly equal the purchase tax amount.")
            gross = total + tax_amount
            voucher_lines = [{"account_code": "1200", "debit": str(total), "credit": "0"}]
            voucher_lines.extend({
                "account_code": row["account_code"], "debit": str(row["amount"]), "credit": "0",
            } for row in tax_lines if Decimal(str(row["amount"])) > 0)
            voucher_lines.append({"account_code": "2100", "debit": "0", "credit": str(gross)})
            idempotency_ref = payload.get("reference") or request.headers.get("Idempotency-Key") or None
            voucher = create_draft(
                company=membership.company, actor=request.user, voucher_type=voucher_type,
                voucher_date=date.fromisoformat(payload["received_date"]),
                cost_centre=_cost_centre_for(membership, payload.get("cost_centre", "FACTORY")),
                narration=f"{'Purchase' if voucher_type == 'PUR' else 'Stock receipt'} {lot_number}: {item.name}",
                lines=voucher_lines, party=party, reference=idempotency_ref,
                gross_amount=gross, base_amount=total, tax_amount=tax_amount,
                metadata={"item_id": item.id, "quantity": str(quantity), "stock_direction": "IN"},
                lot_allocations=[{"lot_id": lot.id, "quantity": str(quantity), "direction": "IN"}],
            )
            return JsonResponse({"lot_id": lot.id, "voucher_id": voucher.id, "number": voucher.number}, status=201)
        if not any(_has_module_access(membership, module) for module in ("stock", "stock_ledger", "selling", "returns", "buying", "production")):
            return _error(PermissionDenied("Your role does not have inventory access."))
        lots = InventoryLot.objects.filter(company=membership.company).select_related("item")
        reserved_rows = (
            ProductionMaterial.objects.filter(
                order__company=membership.company,
                order__status=ProductionOrder.Status.DRAFT,
            )
            .exclude(order__voucher__status="REJECTED")
            .values("lot_id")
            .annotate(total=Sum("quantity"))
        )
        reserved_map = {row["lot_id"]: row["total"] or Decimal("0.000") for row in reserved_rows}
        piece_stats = (
            LotPiece.objects.filter(company=membership.company)
            .values("lot_id")
            .annotate(
                total=Count("id"),
                in_stock=Count("id", filter=Q(status=LotPiece.Status.IN_STOCK)),
            )
        )
        piece_map = {row["lot_id"]: (row["total"], row["in_stock"]) for row in piece_stats}
        data = [
            _lot_to_dict(
                lot,
                reserved_map.get(lot.id, Decimal("0.000")),
                piece_map.get(lot.id, (0, 0))[0],
                piece_map.get(lot.id, (0, 0))[1],
            )
            for lot in lots.order_by("received_date", "lot_number")
        ]
        return JsonResponse(data, safe=False)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except (InventoryItem.DoesNotExist, Party.DoesNotExist, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def inventory_lot_detail(request, company_id, lot_id):
    """View or update optional warehouse/packing/QC/sticker metadata on a lot without changing accounting qty or cost."""
    try:
        membership = _membership(request.user, company_id)
        lot = InventoryLot.objects.select_related("item").get(company=membership.company, pk=lot_id)
        if request.method == "GET":
            if not any(_has_module_access(membership, module) for module in ("stock", "stock_ledger", "selling", "returns", "buying", "production")):
                return _error(PermissionDenied("Your role does not have inventory access."))
            return JsonResponse(_lot_to_dict(lot))
        if not any(_has_module_access(membership, module) for module in ("stock", "buying", "production")):
            return _error(PermissionDenied("Your role cannot update lot details."))
        payload = _json(request)
        merged = {
            "work_type": payload.get("work_type", lot.work_type),
            "lot_category": payload.get("lot_category", lot.lot_category),
            "qc_status": payload.get("qc_status", lot.qc_status),
            "pack_type": payload.get("pack_type", lot.pack_type),
            "qty_per_pack": payload.get("qty_per_pack", lot.qty_per_pack),
            "pack_count": payload.get("pack_count", lot.pack_count),
            "loose_qty": payload.get("loose_qty", lot.loose_qty),
            "packing_text": payload.get("packing_text", ""),
            "rack_location": payload.get("rack_location", lot.rack_location),
            "supplier_name": payload.get("supplier_name", lot.supplier_name),
            "bill_ref": payload.get("bill_ref", lot.bill_ref),
            "notes": payload.get("notes", lot.notes),
        }
        extras = _extract_lot_extras(merged, unit=lot.item.unit)
        for k, v in extras.items():
            setattr(lot, k, v)
        if "batch_specs" in payload:
            lot.batch_specs = str(payload.get("batch_specs") or "").strip()[:240]
        lot.save()
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="LOT_METADATA_UPDATED",
            entity_type="InventoryLot", entity_id=str(lot.id),
            details={"lot_number": lot.lot_number, "rack_location": lot.rack_location, "qc_status": lot.qc_status},
        )
        return JsonResponse(_lot_to_dict(lot))
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except InventoryLot.DoesNotExist:
        return _error(ValidationError("Inventory lot not found."))
    except (ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def inventory_lot_pieces(request, company_id, lot_id):
    """List or generate sub-lot pieces (/1, /2, /3…) for a lot."""
    try:
        membership = _membership(request.user, company_id)
        lot = InventoryLot.objects.select_related("item").get(company=membership.company, pk=lot_id)
        if request.method == "GET":
            if not any(_has_module_access(membership, module) for module in ("stock", "stock_ledger", "selling", "returns", "buying", "production")):
                return _error(PermissionDenied("Your role does not have inventory access."))
            pieces = LotPiece.objects.filter(lot=lot).select_related("dispatched_voucher").order_by("piece_no")
            return JsonResponse([
                {
                    "id": p.id,
                    "piece_no": p.piece_no,
                    "label": f"{lot.lot_number}/{p.piece_no}",
                    "quantity": str(p.quantity),
                    "status": p.status,
                    "dispatched_voucher": p.dispatched_voucher.number if p.dispatched_voucher else "",
                    "dispatched_date": p.dispatched_date.isoformat() if p.dispatched_date else "",
                    "notes": p.notes or "",
                }
                for p in pieces
            ], safe=False)

        if not any(_has_module_access(membership, module) for module in ("stock", "buying", "production")):
            return _error(PermissionDenied("Your role cannot manage sub-lot pieces."))
        payload = _json(request)
        mode = str(payload.get("mode") or "generate").strip().lower()
        with transaction.atomic():
            if mode == "custom" and isinstance(payload.get("pieces"), list):
                existing_nos = set(LotPiece.objects.filter(lot=lot).values_list("piece_no", flat=True))
                created = 0
                for row in payload["pieces"]:
                    pno = _opt_nonneg_int(row.get("piece_no"), "Piece number")
                    qty = _opt_nonneg_decimal(row.get("quantity"), "Piece quantity")
                    if not pno or pno <= 0 or not qty or qty <= 0:
                        raise ValidationError("Each piece needs positive piece_no and quantity.")
                    if pno in existing_nos:
                        continue
                    LotPiece.objects.create(
                        company=membership.company, lot=lot, piece_no=pno, quantity=qty,
                        notes=str(row.get("notes") or "")[:160],
                    )
                    existing_nos.add(pno)
                    created += 1
                return JsonResponse({"created": created, "total": LotPiece.objects.filter(lot=lot).count()}, status=201)

            pack_count = _opt_nonneg_int(payload.get("pack_count", lot.pack_count), "Full packs count") or 0
            qty_per_pack = _opt_nonneg_decimal(payload.get("qty_per_pack", lot.qty_per_pack), "Qty per pack") or Decimal("0.000")
            loose_qty = _opt_nonneg_decimal(payload.get("loose_qty", lot.loose_qty), "Loose qty") or Decimal("0.000")
            if pack_count <= 0 and loose_qty <= 0:
                raise ValidationError("Enter Full Packs + Qty per Pack (or Loose Qty) before generating pieces.")
            if pack_count > 0 and qty_per_pack <= 0:
                raise ValidationError("Qty per Pack must be greater than 0.")
            if pack_count > 500:
                raise ValidationError("Cannot generate more than 500 pieces in one batch.")
            existing_max = LotPiece.objects.filter(lot=lot).aggregate(m=Max("piece_no"))["m"] or 0
            start_no = existing_max + 1
            objs = []
            for i in range(pack_count):
                objs.append(LotPiece(company=membership.company, lot=lot, piece_no=start_no + i, quantity=qty_per_pack))
            if loose_qty > 0:
                objs.append(LotPiece(company=membership.company, lot=lot, piece_no=start_no + pack_count, quantity=loose_qty, notes="Loose/Cut"))
            LotPiece.objects.bulk_create(objs)
            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="LOT_PIECES_GENERATED",
                entity_type="InventoryLot", entity_id=str(lot.id),
                details={"lot_number": lot.lot_number, "created": len(objs)},
            )
            return JsonResponse({"created": len(objs), "total": LotPiece.objects.filter(lot=lot).count()}, status=201)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except InventoryLot.DoesNotExist:
        return _error(ValidationError("Inventory lot not found."))
    except (ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


BACKUP_MODELS = [
    CostCentre, Account, FinancialYear, Membership, Party, InventoryItem, InventoryLot, LotPiece,
    MonthlyStockCount, JobWorkMaterialEntry,
    CompanyPartner, BillOfMaterials, BOMLine, Voucher, ProformaInvoice, GoodsReceiptNote, CrmLead, CrmActivity,
    CompanyLoan, LoanRepayment, DocumentQueryFlag, PaymentAllocation,
    CapitalContribution, FixedAsset,
    VoucherLine, GLEntry, VoucherLotAllocation,
    StockMovement, ProductionOrder, ProductionMaterial, PayrollRun, PayrollLine,
    BankReconciliation, PendingSignup, AuditLog,
]


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def company_backup(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA}:
            return _error(PermissionDenied("Only Admin, Owner or CA can create a company backup."))
        user_model = get_user_model()
        objects = []
        for model in BACKUP_MODELS:
            queryset = model.objects.filter(company=membership.company) if any(
                field.name == "company" for field in model._meta.fields
            ) else model.objects.none()
            if model is VoucherLine:
                queryset = VoucherLine.objects.filter(voucher__company=membership.company)
            elif model is GLEntry:
                queryset = GLEntry.objects.filter(company=membership.company)
            elif model is VoucherLotAllocation:
                queryset = VoucherLotAllocation.objects.filter(voucher__company=membership.company)
            elif model is BOMLine:
                queryset = BOMLine.objects.filter(bom__company=membership.company)
            elif model is ProductionMaterial:
                queryset = ProductionMaterial.objects.filter(order__company=membership.company)
            elif model is PayrollLine:
                queryset = PayrollLine.objects.filter(run__company=membership.company)
            elif model is CapitalContribution:
                queryset = CapitalContribution.objects.filter(partner__company=membership.company)
            objects.extend(json.loads(serializers.serialize("json", queryset)))
        user_model = get_user_model()
        referenced_user_ids = set()
        for fixture in objects:
            model = apps.get_model(fixture["model"])
            for field in model._meta.fields:
                if field.is_relation and field.remote_field.model == user_model and field.name in fixture["fields"]:
                    referenced_user_ids.add(fixture["fields"][field.name])
        payload = {
            "format": "unitbiz-company-backup-v1",
            "company": {"id": membership.company_id, **model_to_dict(membership.company)},
            "users": {str(user.id): user.username for user in user_model.objects.filter(pk__in=referenced_user_ids)},
            "objects": objects,
        }
        name = f"{membership.company.code or membership.company_id}_UnitBiz_Backup_{date.today().isoformat()}.json"
        return HttpResponse(
            json.dumps(payload, ensure_ascii=True, separators=(",", ":")),
            content_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def company_restore(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA}:
            return _error(PermissionDenied("Only Admin, Owner or CA can restore company data."))
        backup_file = request.FILES.get("file")
        if not backup_file or backup_file.size > 50 * 1024 * 1024:
            raise ValidationError("Select a JSON backup no larger than 50 MB.")
        try:
            payload = json.loads(backup_file.read().decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValidationError("Backup file is not valid UTF-8 JSON.") from exc
        if payload.get("format") != "unitbiz-company-backup-v1":
            raise ValidationError("Unsupported UnitBiz backup format.")
        source_company = payload.get("company", {})
        company_matches = bool(source_company.get("code")) and (
            source_company.get("code") == membership.company.code
        )
        if not company_matches:
            raise ValidationError("Backup company code does not match the selected company.")
        if not isinstance(payload.get("objects"), list) or not isinstance(payload.get("users"), dict):
            raise ValidationError("Backup data is incomplete.")

        user_model = get_user_model()
        user_ids = {}
        for old_id, username in payload["users"].items():
            user = user_model.objects.filter(username=username).first()
            if not user:
                raise ValidationError(f"Backup requires existing user '{username}' before restore.")
            user_ids[str(old_id)] = user.pk
        fixtures = payload["objects"]
        allowed_models = {model._meta.label_lower: model for model in BACKUP_MODELS}
        fixture_pks_by_model = {}
        for fixture in fixtures:
            m_label = fixture.get("model")
            if m_label not in allowed_models or not isinstance(fixture.get("fields"), dict):
                raise ValidationError("Backup includes an unsupported model record.")
            fixture_pks_by_model.setdefault(m_label, set()).add(fixture.get("pk"))

        for fixture in fixtures:
            model = allowed_models[fixture["model"]]
            fields = fixture["fields"]
            if "company" in fields:
                fields["company"] = membership.company_id
            for field in model._meta.fields:
                if not field.is_relation or field.name not in fields or fields[field.name] is None:
                    continue
                if field.remote_field.model == user_model:
                    old_user_id = str(fields[field.name])
                    if old_user_id not in user_ids:
                        raise ValidationError(
                            f"Backup {fixture['model']} references user field {field.name} "
                            f"with ID {old_user_id}, which is missing from its manifest."
                        )
                    fields[field.name] = user_ids[old_user_id]
                elif field.remote_field.model != Company:
                    ref_model = field.remote_field.model
                    ref_label = ref_model._meta.label_lower
                    ref_pk = fields[field.name]
                    if ref_pk not in fixture_pks_by_model.get(ref_label, set()):
                        if hasattr(ref_model, "company_id"):
                            if not ref_model.objects.filter(pk=ref_pk, company_id=membership.company_id).exists():
                                raise ValidationError(
                                    f"Backup {fixture['model']} references {ref_label} ID {ref_pk} outside this company."
                                )
                        else:
                            raise ValidationError(
                                f"Backup {fixture['model']} references {ref_label} ID {ref_pk} missing from backup."
                            )

        try:
            with transaction.atomic():
                company = membership.company
                AuditLog.objects.filter(company=company).delete()
                PendingSignup.objects.filter(company=company).delete()
                DocumentQueryFlag.objects.filter(company=company).delete()
                PaymentAllocation.objects.filter(company=company).delete()
                LoanRepayment.objects.filter(company=company).delete()
                CompanyLoan.objects.filter(company=company).delete()
                BankReconciliation.objects.filter(company=company).delete()
                FixedAsset.objects.filter(company=company).delete()
                CapitalContribution.objects.filter(partner__company=company).delete()
                CompanyPartner.objects.filter(company=company).delete()
                PayrollLine.objects.filter(run__company=company).delete()
                PayrollRun.objects.filter(company=company).delete()
                ProductionMaterial.objects.filter(order__company=company).delete()
                ProductionOrder.objects.filter(company=company).delete()
                BOMLine.objects.filter(bom__company=company).delete()
                BillOfMaterials.objects.filter(company=company).delete()
                StockMovement.objects.filter(company=company).delete()
                VoucherLotAllocation.objects.filter(voucher__company=company).delete()
                GLEntry.objects.filter(company=company).delete()
                VoucherLine.objects.filter(voucher__company=company).delete()
                CrmActivity.objects.filter(company=company).delete()
                CrmLead.objects.filter(company=company).delete()
                ProformaInvoice.objects.filter(company=company).delete()
                GoodsReceiptNote.objects.filter(company=company).delete()
                Voucher.objects.filter(company=company).delete()
                LotPiece.objects.filter(company=company).delete()
                MonthlyStockCount.objects.filter(company=company).delete()
                JobWorkMaterialEntry.objects.filter(company=company).delete()
                InventoryLot.objects.filter(company=company).delete()
                InventoryItem.objects.filter(company=company).delete()
                Party.objects.filter(company=company).delete()
                FinancialYear.objects.filter(company=company).delete()
                Membership.objects.filter(company=company).delete()
                Account.objects.filter(company=company).delete()
                CostCentre.objects.filter(company=company).delete()
                company_data = source_company
                company.name = company_data["name"]
                company.country = company_data["country"]
                company.currency = company_data["currency"]
                company.numbering_format = company_data["numbering_format"]
                company.tax_regime = company_data["tax_regime"]
                company.fy_start_month = company_data["fy_start_month"]
                company.approval_limits = company_data.get("approval_limits", company.approval_limits)
                company.features = _normalize_company_features(company_data.get("features", company.features))
                for bank_field in (
                    "bank_name", "bank_branch", "bank_account_name", "bank_account_no", "bank_ifsc", "upi_id",
                    "address", "factory_address", "phone", "email", "gstin", "pan", "state", "msme_no", "cin_no", "logo_data_url",
                ):
                    if bank_field in company_data:
                        setattr(company, bank_field, company_data[bank_field] or "")
                company.save()
                for fixture in fixtures:
                    model = allowed_models[fixture["model"]]
                    if model.objects.filter(pk=fixture["pk"]).exists():
                        raise ValidationError(
                            f"Restore cannot safely reuse {model._meta.object_name} ID {fixture['pk']}; another company owns it."
                        )
                restored = serializers.deserialize("json", json.dumps(fixtures))
                for item in restored:
                    item.save()
                if not Membership.objects.filter(
                    company=company, user=request.user, role__in={Membership.Role.ADMIN, Membership.Role.OWNER}, active=True
                ).exists():
                    raise ValidationError("The backup must preserve the restoring administrator's company access.")
                gl_check = GLEntry.objects.filter(company=company).aggregate(d=Sum("debit"), c=Sum("credit"))
                if (gl_check["d"] or Decimal("0.00")) != (gl_check["c"] or Decimal("0.00")):
                    raise ValidationError("Restored ledger is unbalanced (Debit total does not equal Credit total).")
                AuditLog.objects.create(
                    company=company, actor=request.user, action="COMPANY_RESTORED",
                    entity_type="Company", entity_id=str(company.pk),
                    details={"restored_objects": len(fixtures), "source_code": source_company.get("code")},
                )
        except IntegrityError as exc:
            raise ValidationError("Backup references conflict with existing database records.") from exc
        return JsonResponse({"message": "Company data restored successfully from the verified backup."})
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except (KeyError, ValueError, ValidationError) as exc:
        return _error(exc if isinstance(exc, ValidationError) else ValidationError("Backup data could not be restored."))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def pending_signups(request, company_id):
    try:
        company = Company.objects.get(pk=company_id)
        if request.method == "GET":
            membership = _membership(request.user, company_id)
            if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
                return _error(PermissionDenied("Only company administrators can review signup requests."))
            return JsonResponse([{
                "id": item.id, "username": item.username, "email": item.email,
                "request_type": item.request_type,
                "requested_role": item.requested_role,
                "requested_cost_centre": item.requested_cost_centre.code if item.requested_cost_centre else "",
                "profile_data": item.profile_data,
                "created_at": item.created_at.isoformat(),
            } for item in PendingSignup.objects.filter(company=company, status=PendingSignup.Status.PENDING)], safe=False)

        payload = _json(request)
        username = str(payload.get("username", "")).strip()
        email = str(payload.get("email", "")).strip()
        password = str(payload.get("password", ""))
        user_model = get_user_model()
        candidate = user_model(username=username, email=email)
        validate_password(password, candidate)
        if user_model.objects.filter(username__iexact=username).exists():
            raise ValidationError("That user ID is already registered.")
        if PendingSignup.objects.filter(company=company, username__iexact=username, status="PENDING").exists():
            raise ValidationError("A signup request for that user ID is already pending.")
        centre = None
        if payload.get("cost_centre"):
            centre = CostCentre.objects.get(company=company, code=payload["cost_centre"])
        signup = PendingSignup.objects.create(
            company=company, username=username, email=email,
            password_hash=make_password(password), requested_role=Membership.Role.STAFF,
            requested_cost_centre=centre,
        )
        return JsonResponse({"id": signup.id, "message": "Signup request submitted for company Admin approval."}, status=201)
    except Company.DoesNotExist as exc:
        return JsonResponse({"error": "Company not found."}, status=404)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("Admin membership is required to review signups."))
    except (KeyError, ValueError, ValidationError, CostCentre.DoesNotExist) as exc:
        return _error(exc if isinstance(exc, ValidationError) else ValidationError("Signup request details are invalid."))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def review_signup(request, company_id, signup_id):
    try:
        reviewer = _membership(request.user, company_id)
        if reviewer.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
            return _error(PermissionDenied("Only company administrators can review signup requests."))
        signup = PendingSignup.objects.select_for_update().get(
            pk=signup_id, company_id=company_id, status=PendingSignup.Status.PENDING
        )
        action = _json(request).get("action")
        if action == "REJECT":
            signup.status = PendingSignup.Status.REJECTED
            signup.reviewed_by = request.user
            signup.save(update_fields=["status", "reviewed_by"])
            if signup.request_type == PendingSignup.RequestType.PROFILE_UPDATE:
                AuditLog.objects.create(
                    company_id=company_id, actor=request.user, action="PROFILE_UPDATE_REJECTED",
                    entity_type="Membership", entity_id=str(signup.pk),
                    details={"username": signup.username},
                )
            return JsonResponse({"status": signup.status})
        if signup.request_type == PendingSignup.RequestType.PROFILE_UPDATE:
            if action != "APPROVE":
                raise ValidationError("Review action must be APPROVE or REJECT.")
            pdata = signup.profile_data or {}
            with transaction.atomic():
                user_model = get_user_model()
                target_user = user_model.objects.filter(
                    pk=pdata.get("user_id")
                ).first() or user_model.objects.filter(username__iexact=signup.username).first()
                if not target_user:
                    raise ValidationError("Target user account no longer exists.")
                target_user.first_name = str(pdata.get("first_name", target_user.first_name)).strip()
                target_user.last_name = str(pdata.get("last_name", target_user.last_name)).strip()
                if pdata.get("email"):
                    target_user.email = str(pdata["email"]).strip()
                target_user.save(update_fields=["first_name", "last_name", "email"])
                Membership.objects.filter(user=target_user, company_id=company_id).update(
                    phone_number=_validate_phone(pdata.get("phone", "")),
                    address=str(pdata.get("address", "")).strip(),
                )
                signup.status = PendingSignup.Status.APPROVED
                signup.reviewed_by = request.user
                signup.save(update_fields=["status", "reviewed_by"])
                AuditLog.objects.create(
                    company_id=company_id, actor=request.user, action="PROFILE_UPDATE_APPROVED",
                    entity_type="Membership", entity_id=str(target_user.pk),
                    details={"username": target_user.username, "email": target_user.email},
                )
            return JsonResponse({"status": signup.status, "username": signup.username})
        if action != "APPROVE" or not signup.requested_cost_centre_id:
            raise ValidationError("Approve only after a cost centre is assigned, or reject the request.")
        with transaction.atomic():
            user_model = get_user_model()
            if user_model.objects.filter(username__iexact=signup.username).exists():
                raise ValidationError("This user ID has since been registered.")
            user = user_model(username=signup.username, email=signup.email, password=signup.password_hash, is_active=True)
            user.save()
            Membership.objects.create(
                user=user, company_id=company_id, role=Membership.Role.STAFF,
                default_cost_centre=signup.requested_cost_centre,
            )
            signup.status = PendingSignup.Status.APPROVED
            signup.reviewed_by = request.user
            signup.save(update_fields=["status", "reviewed_by"])
        return JsonResponse({"status": signup.status, "username": signup.username})
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("Only company Admin can review signup requests."))
    except PendingSignup.DoesNotExist as exc:
        return JsonResponse({"error": "Pending signup request not found."}, status=404)
    except (ValueError, ValidationError) as exc:
        return _error(exc if isinstance(exc, ValidationError) else ValidationError("Review action is invalid."))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def cross_company_access(request, company_id):
    try:
        source = _membership(request.user, company_id)
        eligible_roles = {
            Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA,
            Membership.Role.CEO, Membership.Role.GM,
        }
        if source.role not in eligible_roles:
            return _error(PermissionDenied("Cross-company access is restricted to ADMIN, CA, CEO, and GM roles."))
        if request.method == "GET":
            accessible = [{
                "id": member.company_id, "code": member.company.code, "name": member.company.name,
                "role": member.role,
            } for member in Membership.objects.filter(user=request.user, active=True).select_related("company")]
            available = [{
                "id": company.id, "code": company.code, "name": company.name,
            } for company in Company.objects.exclude(memberships__user=request.user).order_by("name")] if request.user.is_superuser else []
            return JsonResponse({"accessible": accessible, "available": available})
        target_id = _json(request).get("company_id")
        try:
            target = Company.objects.get(pk=target_id)
        except Company.DoesNotExist as exc:
            raise ValidationError("Target company does not exist.") from exc
        if not (
            request.user.is_superuser
            or Membership.objects.filter(
                user=request.user, company=target,
                role__in={Membership.Role.OWNER, Membership.Role.ADMIN}, active=True,
            ).exists()
        ):
            return _error(PermissionDenied(
                "Only the owner/creator of the target company can grant access to it. Self-granting access is blocked."
            ))
        membership, created = Membership.objects.get_or_create(
            user=request.user, company=target, defaults={"role": source.role}
        )
        if not created and not membership.active:
            membership.active = True
            membership.role = source.role
            membership.save(update_fields=["active", "role"])
        return JsonResponse({"company": target.name, "role": membership.role}, status=201 if created else 200)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("Executive membership is required."))
    except (ValueError, ValidationError) as exc:
        return _error(exc if isinstance(exc, ValidationError) else ValidationError("Cross-company request is invalid."))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def payroll(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "petty_cash"):
            return _error(PermissionDenied("Your role does not have salary and petty cash access."))
        if request.method == "GET":
            runs = PayrollRun.objects.filter(company=membership.company).select_related("cost_centre", "created_by")
            if membership.role == Membership.Role.STAFF:
                runs = runs.filter(created_by=request.user)
            serialized = []
            for run in runs.order_by("-period_end", "-id"):
                lines_qs = list(run.lines.select_related("worker", "paid_voucher", "paid_voucher__approved_by"))
                bank_sum = Decimal("0.00")
                cash_sum = Decimal("0.00")
                worker_rows = []
                sheet_title = ""
                for line in lines_qs:
                    meta = (line.paid_voucher.metadata or {}) if line.paid_voucher_id else {}
                    if not sheet_title and meta.get("sheet_title"):
                        sheet_title = str(meta.get("sheet_title"))
                    net_val = line.gross_amount - line.tax_amount - line.other_cuts
                    p_mode = str(meta.get("payout_mode") or ("CASH" if meta.get("pay_from_account") == "1010" else "BANK")).upper()
                    if p_mode == "CASH":
                        cash_sum += net_val
                    else:
                        bank_sum += net_val
                    worker_rows.append({
                        "id": line.id, "worker": line.worker.name, "worker_id": line.worker_id,
                        "gross": str(line.gross_amount), "tax": str(line.tax_amount),
                        "other_cuts": str(line.other_cuts),
                        "net": str(net_val),
                        "voucher": line.paid_voucher.number if line.paid_voucher_id else "",
                        "voucher_id": line.paid_voucher_id,
                        "voucher_status": line.paid_voucher.status if line.paid_voucher_id else "",
                        "approved_by": line.paid_voucher.approved_by.username if (line.paid_voucher_id and line.paid_voucher.approved_by_id) else "",
                        "paid_date": line.paid_voucher.posted_at.date().isoformat() if (line.paid_voucher_id and line.paid_voucher.posted_at) else "",
                        "payout_mode": p_mode,
                        "account_details": meta.get("account_details", ""),
                        "salary_type": meta.get("salary_type", "MONTHLY"),
                        "working_days": meta.get("working_days", "0"),
                        "daily_rate": meta.get("daily_rate", "0"),
                        "vacation_pay": meta.get("vacation_pay", "0"),
                        "ded1_label": meta.get("ded1_label", "PF"),
                        "pf": meta.get("pf", str(line.tax_amount)),
                        "ded2_label": meta.get("ded2_label", "PT"),
                        "pt": meta.get("pt", "0"),
                        "ded3_label": meta.get("ded3_label", "ESI"),
                        "esi": meta.get("esi", "0"),
                        "advance_deduction": meta.get("advance_deduction", "0"),
                        "other_deductions": meta.get("other_deductions", str(line.other_cuts)),
                    })
                serialized.append({
                    "id": run.id, "period_start": run.period_start.isoformat(),
                    "period_end": run.period_end.isoformat(), "cost_centre": run.cost_centre.code,
                    "cost_centre_name": run.cost_centre.name,
                    "title": sheet_title or f"Salary Sheet ({run.period_start.isoformat()} to {run.period_end.isoformat()})",
                    "created_by": run.created_by.username if run.created_by_id else "",
                    "status": run.status,
                    "bank_sum": str(bank_sum),
                    "cash_sum": str(cash_sum),
                    "workers": worker_rows,
                })
            return JsonResponse(serialized, safe=False)

        payload = _json(request)
        centre = _cost_centre_for(membership, payload.get("cost_centre", "HO"))
        period_start, period_end = date.fromisoformat(payload["period_start"]), date.fromisoformat(payload["period_end"])
        if period_end < period_start:
            raise ValidationError("Payroll period end must be on or after its start date.")
        workers = payload.get("workers", [])
        if not isinstance(workers, list) or not workers or any(not isinstance(item, dict) for item in workers):
            raise ValidationError("Add at least one worker to the salary sheet.")
        default_account_code = str(payload.get("pay_from_account", "1010"))
        default_cash_account = _account(membership.company, default_account_code)
        if not default_cash_account.is_cash_or_bank:
            raise ValidationError("Payroll must be paid from an active Cash or Bank account.")
        bank_account_fallback = Account.objects.filter(
            company=membership.company, is_cash_or_bank=True, active=True, is_restricted=False
        ).exclude(code="1010").first() or default_cash_account
        sheet_title = str(payload.get("title", "")).strip()
        with transaction.atomic():
            idem_key = payload.get("reference") or request.headers.get("Idempotency-Key") or None
            run = PayrollRun.objects.create(
                company=membership.company, period_start=period_start, period_end=period_end,
                cost_centre=centre, created_by=request.user,
            )
            for idx, entry in enumerate(workers):
                worker_query = Party.objects.filter(
                    company=membership.company, pk=entry["worker_id"],
                    party_type=Party.PartyType.WORKER, active=True,
                )
                worker = worker_query.first()
                if not worker:
                    raise ValidationError("Select an active worker you are allowed to access.")
                gross = Decimal(str(entry["gross_amount"]))
                tax = Decimal(str(entry.get("tax_amount", "0")))
                cuts = Decimal(str(entry.get("other_cuts", "0")))
                net = gross - tax - cuts
                if not all(value.is_finite() for value in (gross, tax, cuts)) or gross <= 0 or tax < 0 or cuts < 0 or net < 0:
                    raise ValidationError(f"Salary amounts for {worker.name} are invalid.")
                payout_mode = str(entry.get("payout_mode", "")).upper()
                if payout_mode == "CASH":
                    line_account = _account(membership.company, "1010")
                elif payout_mode in {"BANK", "UPI"}:
                    line_account = _account(membership.company, str(entry.get("pay_from_account") or bank_account_fallback.code))
                else:
                    line_account = default_cash_account
                    payout_mode = "CASH" if line_account.code == "1010" else "BANK"
                line = PayrollLine.objects.create(
                    run=run, worker=worker, gross_amount=gross,
                    tax_amount=tax, other_cuts=cuts,
                )
                voucher_lines = [
                    {"account_code": "5200", "debit": str(gross), "credit": "0", "description": f"Salary: {worker.name}"},
                ]
                if net > 0:
                    voucher_lines.append({
                        "account_code": line_account.code, "debit": "0", "credit": str(net),
                        "description": f"Net salary ({payout_mode}): {worker.name}",
                    })
                if tax > 0:
                    stat_acc, _ = Account.objects.get_or_create(
                        company=membership.company, code="2300",
                        defaults={
                            "name": "Payroll Statutory Payable (PF/PT/ESI/TDS)",
                            "account_type": Account.AccountType.LIABILITY,
                            "is_cash_or_bank": False,
                        },
                    )
                    voucher_lines.append({
                        "account_code": stat_acc.code, "debit": "0", "credit": str(tax),
                        "description": f"Salary statutory tax withheld: {worker.name}",
                    })
                if cuts > 0:
                    voucher_lines.append({
                        "account_code": "1400", "debit": "0", "credit": str(cuts),
                        "description": f"Staff advances / deductions recovered: {worker.name}",
                    })
                voucher_meta = {
                    "payroll_line_id": line.id,
                    "pay_from_account": line_account.code,
                    "payout_mode": payout_mode,
                    "unit_cash_check": line_account.code == "1010",
                    "sheet_title": sheet_title,
                    "account_details": str(entry.get("account_details", "")),
                    "salary_type": str(entry.get("salary_type", "MONTHLY")),
                    "working_days": str(entry.get("working_days", "0")),
                    "daily_rate": str(entry.get("daily_rate", "0")),
                    "vacation_pay": str(entry.get("vacation_pay", "0")),
                    "ded1_label": str(entry.get("ded1_label", "PF")),
                    "pf": str(entry.get("pf", str(tax))),
                    "ded2_label": str(entry.get("ded2_label", "PT")),
                    "pt": str(entry.get("pt", "0")),
                    "ded3_label": str(entry.get("ded3_label", "ESI")),
                    "esi": str(entry.get("esi", "0")),
                    "advance_deduction": str(entry.get("advance_deduction", "0")),
                    "other_deductions": str(entry.get("other_deductions", str(cuts))),
                }
                voucher = create_draft(
                    company=membership.company, actor=request.user, voucher_type="SAL",
                    voucher_date=period_end, cost_centre=centre,
                    narration=f"Salary {period_start.isoformat()} to {period_end.isoformat()} - {worker.name}",
                    reference=f"{idem_key}:{idx}" if idem_key else None,
                    party=worker, gross_amount=gross, base_amount=gross - tax - cuts,
                    tax_amount=tax, other_cuts=cuts, payment_status="UNPAID",
                    metadata=voucher_meta,
                    lines=voucher_lines,
                )
                line.paid_voucher = voucher
                line.save(update_fields=["paid_voucher"])
        return JsonResponse({"id": run.id, "workers": len(workers), "status": run.status}, status=201)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except (Party.DoesNotExist, Account.DoesNotExist, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def payroll_pay(request, company_id, run_id):
    try:
        membership = _membership(request.user, company_id)
        if not membership.can_approve or not _has_module_access(membership, "approvals"):
            return _error(PermissionDenied("Only Accountant, CA, or Admin can pay a salary sheet."))
        run = PayrollRun.objects.select_related("company").get(pk=run_id, company=membership.company)
        payload = _json(request)
        line_ids = payload.get("line_ids")
        if line_ids is not None and (
            not isinstance(line_ids, list) or any(not isinstance(line_id, int) for line_id in line_ids)
        ):
            raise ValidationError("Selected salary line IDs must be a list of integers.")
        lines = run.lines.select_related("paid_voucher").filter(paid_voucher__status=Voucher.Status.DRAFT)
        if line_ids is not None:
            lines = lines.filter(pk__in=line_ids)
        lines = list(lines)
        if not lines:
            raise ValidationError("No unpaid salary vouchers are selected.")
        for line in lines:
            posted = post_voucher(voucher_id=line.paid_voucher_id, actor=request.user)
            posted.payment_status = "PAID"
            posted.save(update_fields=["payment_status"])
        if not run.lines.filter(Q(paid_voucher__isnull=True) | Q(paid_voucher__status=Voucher.Status.DRAFT)).exists():
            run.status = PayrollRun.Status.PAID
            run.save(update_fields=["status"])
        return JsonResponse({"paid": len(lines), "numbers": [line.paid_voucher.number for line in lines]})
    except (Membership.DoesNotExist, PayrollRun.DoesNotExist) as exc:
        return _error(PermissionDenied("Payroll run is not available to this company."))
    except (KeyError, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Salary payment request is invalid."))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def bank_reconciliation(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "payments"):
            return _error(PermissionDenied("Your role does not have Payments access."))
        if request.method == "GET":
            rows = BankReconciliation.objects.filter(company=membership.company).select_related(
                "voucher", "voucher__party", "bank_account", "reconciled_by"
            ).order_by("-voucher__voucher_date")
            if not can_view_restricted_banks(membership):
                rows = rows.filter(bank_account__is_restricted=False)
            return JsonResponse([{
                "id": row.id, "voucher_id": row.voucher_id,
                "number": row.voucher.number, "date": row.voucher.voucher_date.isoformat(),
                "party": row.voucher.party.name if row.voucher.party_id else "",
                "amount": str(row.voucher.gross_amount or row.voucher.lines.aggregate(total=Sum("debit"))["total"] or 0),
                "bank_account": row.bank_account.name, "utr_or_cheque": row.utr_or_cheque,
                "cleared_date": row.cleared_date.isoformat() if row.cleared_date else "",
                "status": row.status,
            } for row in rows], safe=False)
        if not membership.can_approve:
            return _error(PermissionDenied("Only Accountant, CA, or Admin can reconcile bank transactions."))
        payload = _json(request)
        voucher = Voucher.objects.get(company=membership.company, pk=payload["voucher_id"], status=Voucher.Status.POSTED)
        bank = Account.objects.get(
            company=membership.company, code=payload["bank_account"], is_cash_or_bank=True, active=True
        )
        if bank.is_restricted and not can_view_restricted_banks(membership):
            return _error(PermissionDenied("This bank account is restricted to Admin and CA roles."))
        if not GLEntry.objects.filter(voucher=voucher, account=bank).exists():
            raise ValidationError("Selected cash / bank account is not part of this posted voucher.")
        utr = str(payload["utr_or_cheque"]).strip()
        if not utr:
            raise ValidationError("UTR or cheque number is required to reconcile a transaction.")
        cleared_date = date.fromisoformat(payload["cleared_date"]) if payload.get("cleared_date") else None
        reconciliation, _ = BankReconciliation.objects.update_or_create(
            company=membership.company, voucher=voucher,
            defaults={
                "bank_account": bank, "utr_or_cheque": utr, "cleared_date": cleared_date,
                "status": BankReconciliation.Status.CLEARED if cleared_date else BankReconciliation.Status.PENDING,
                "reconciled_by": request.user,
            },
        )
        voucher.utr_or_cheque = utr
        voucher.cleared_date = cleared_date
        voucher.save(update_fields=["utr_or_cheque", "cleared_date"])
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="BANK_RECONCILED",
            entity_type="Voucher", entity_id=str(voucher.pk),
            details={"utr_or_cheque": utr, "status": reconciliation.status},
        )
        return JsonResponse({"id": reconciliation.id, "status": reconciliation.status})
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))
    except (Voucher.DoesNotExist, Account.DoesNotExist) as exc:
        return _error(ValidationError("Select a posted voucher and matching company bank account."))
    except (KeyError, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Reconciliation details are invalid."))


def _serialize_item(item, available_stock=None, stock_value=None):
    avail = available_stock if available_stock is not None else getattr(item, "available_stock", None)
    val = stock_value if stock_value is not None else getattr(item, "stock_value", None)
    return {
        "id": item.id,
        "sku": item.sku,
        "name": item.name,
        "category": item.category,
        "unit": item.unit,
        "alt_unit": item.alt_unit,
        "alt_unit_factor": str(item.alt_unit_factor),
        "hsn_code": item.hsn_code,
        "gst_rate": str(item.gst_rate),
        "purchase_rate": str(item.purchase_rate),
        "selling_rate": str(item.selling_rate),
        "batch_specs": item.batch_specs,
        "available_stock": str(avail or Decimal("0.000")),
        "stock_value": str((val or Decimal("0.00")).quantize(Decimal("0.01"))),
    }


def _parse_item_fields(payload, existing=None):
    sku = str(payload.get("sku", payload.get("code", existing.sku if existing else ""))).strip()
    name = str(payload.get("name", existing.name if existing else "")).strip()
    if not sku or not name:
        raise ValidationError("Provide a unique SKU and item name.")
    unit = str(payload.get("unit", existing.unit if existing else "pcs")).strip() or "pcs"
    category = str(payload.get("category", existing.category if existing else InventoryItem.Category.RAW_MATERIAL)).strip().upper()
    if category not in InventoryItem.Category.values:
        raise ValidationError("Select a valid stock category.")
    hsn_code = str(payload.get("hsn_code", existing.hsn_code if existing else "")).strip()
    alt_unit = str(payload.get("alt_unit", existing.alt_unit if existing else "")).strip()
    batch_specs = str(payload.get("batch_specs", payload.get("specs", existing.batch_specs if existing else ""))).strip()
    try:
        gst_rate = Decimal(str(payload.get("gst_rate", existing.gst_rate if existing else "18.00"))).quantize(Decimal("0.01"))
        alt_unit_factor = Decimal(str(payload.get("alt_unit_factor", existing.alt_unit_factor if existing else "1.0000") or "1")).quantize(Decimal("0.0001"))
        purchase_rate = Decimal(str(payload.get("purchase_rate", existing.purchase_rate if existing else "0.00") or "0")).quantize(Decimal("0.01"))
        selling_rate = Decimal(str(payload.get("selling_rate", existing.selling_rate if existing else "0.00") or "0")).quantize(Decimal("0.01"))
    except (ValueError, TypeError, InvalidOperation) as exc:
        raise ValidationError("GST rate, conversion factor, and prices must be valid numbers.") from exc
    if not gst_rate.is_finite() or gst_rate < 0 or gst_rate > 100:
        raise ValidationError("GST rate must be between 0 and 100.")
    if not alt_unit_factor.is_finite() or alt_unit_factor <= 0:
        raise ValidationError("Alternate unit conversion factor must be greater than 0.")
    if not purchase_rate.is_finite() or purchase_rate < 0 or not selling_rate.is_finite() or selling_rate < 0:
        raise ValidationError("Purchase and selling rates cannot be negative.")
    return {
        "sku": sku, "name": name, "category": category, "unit": unit,
        "alt_unit": alt_unit, "alt_unit_factor": alt_unit_factor, "hsn_code": hsn_code,
        "gst_rate": gst_rate, "purchase_rate": purchase_rate, "selling_rate": selling_rate,
        "batch_specs": batch_specs,
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def inventory_items(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if request.method == "GET":
            if not any(_has_module_access(membership, module) for module in ("stock", "stock_ledger", "selling", "returns", "buying", "production")):
                return _error(PermissionDenied("Your role does not have inventory access."))
            lot_val_expr = ExpressionWrapper(
                F("lots__available_quantity") * F("lots__unit_cost"),
                output_field=DecimalField(max_digits=20, decimal_places=4),
            )
            items = InventoryItem.objects.filter(company=membership.company).annotate(
                available_stock=Sum("lots__available_quantity"),
                stock_value=Sum(lot_val_expr),
            )
            return JsonResponse([_serialize_item(item) for item in items.order_by("sku")], safe=False)
        if not _has_module_access(membership, "stock"):
            return _error(PermissionDenied("Your role does not have Stock access."))
        payload = _json(request)
        fields = _parse_item_fields(payload)
        if InventoryItem.objects.filter(company=membership.company, sku=fields["sku"]).exists():
            raise ValidationError("That SKU code already exists in this company.")
        item = InventoryItem.objects.create(
            company=membership.company, created_by=request.user, **fields,
        )
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="STOCK_ITEM_CREATED",
            entity_type="InventoryItem", entity_id=str(item.pk), details={"sku": item.sku, "name": item.name},
        )
        return JsonResponse(_serialize_item(item, Decimal("0.000"), Decimal("0.00")), status=201)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (IntegrityError, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Provide a unique SKU and valid item details."))


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def inventory_item_detail(request, company_id, item_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "stock"):
            return _error(PermissionDenied("Your role does not have Stock access."))
        item = InventoryItem.objects.get(company=membership.company, pk=item_id)
        payload = _json(request)
        fields = _parse_item_fields(payload, existing=item)
        if InventoryItem.objects.filter(company=membership.company, sku=fields["sku"]).exclude(pk=item.pk).exists():
            raise ValidationError("Another stock item already uses that SKU code.")
        for key, value in fields.items():
            setattr(item, key, value)
        item.save()
        agg = InventoryLot.objects.filter(company=membership.company, item=item).aggregate(
            avail=Sum("available_quantity"),
            val=Sum(ExpressionWrapper(F("available_quantity") * F("unit_cost"), output_field=DecimalField(max_digits=20, decimal_places=4))),
        )
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="STOCK_ITEM_UPDATED",
            entity_type="InventoryItem", entity_id=str(item.pk), details={"sku": item.sku, "name": item.name},
        )
        return JsonResponse(_serialize_item(item, agg["avail"] or Decimal("0.000"), agg["val"] or Decimal("0.00")))
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except InventoryItem.DoesNotExist:
        return _error(ValidationError("Stock item was not found in this company."))
    except (IntegrityError, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Invalid stock item details."))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def stock_transfers(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not (_has_module_access(membership, "stock") or _has_module_access(membership, "stock_ledger")):
            return _error(PermissionDenied("Your role does not have Stock transfer access."))
        company = membership.company
        if request.method == "GET":
            qs = Voucher.objects.filter(
                company=company, voucher_type="INV", metadata__entry_kind="stock_transfer"
            ).select_related("cost_centre").order_by("-voucher_date", "-id")
            return JsonResponse([{
                "id": v.id,
                "number": v.number,
                "date": v.voucher_date.isoformat(),
                "status": v.status,
                "from_cost_centre": (v.metadata or {}).get("from_cost_centre", ""),
                "to_cost_centre": (v.metadata or {}).get("to_cost_centre", v.cost_centre.code),
                "source_lot": (v.metadata or {}).get("source_lot", ""),
                "dest_lot": (v.metadata or {}).get("dest_lot", ""),
                "quantity": (v.metadata or {}).get("transfer_quantity", ""),
                "narration": v.narration,
            } for v in qs[:100]], safe=False)

        if not _has_module_access(membership, "stock"):
            return _error(PermissionDenied("Your role does not have Stock access."))
        payload = _json(request)
        from_code = str(payload.get("from_cost_centre", "")).strip()
        to_code = str(payload.get("to_cost_centre", "")).strip()
        from_cc = _cost_centre_for(membership, from_code)
        to_cc = CostCentre.objects.get(company=company, code=to_code)
        if from_cc.pk == to_cc.pk:
            raise ValidationError("From Unit and To Unit must be different.")
        lot = InventoryLot.objects.get(company=company, pk=payload["lot_id"])
        qty = Decimal(str(payload.get("quantity", "0"))).quantize(Decimal("0.001"))
        if not qty.is_finite() or qty <= 0:
            raise ValidationError("Transfer quantity must be greater than 0.")
        if lot.available_quantity < qty:
            raise ValidationError(f"Lot {lot.lot_number} only has {lot.available_quantity} available.")
        transfer_date = date.fromisoformat(str(payload.get("date") or date.today().isoformat()))
        val = max((qty * lot.unit_cost).quantize(Decimal("0.01")), Decimal("0.01"))
        narration = str(payload.get("narration", "")).strip() or f"Unit Stock Transfer {lot.lot_number}: {from_cc.code} → {to_cc.code}"
        idem_ref = payload.get("reference") or request.headers.get("Idempotency-Key") or None
        with transaction.atomic():
            base_dest = f"{lot.lot_number}-{to_cc.code}"[:34]
            dest_lot_num = base_dest
            suffix = 1
            while InventoryLot.objects.filter(company=company, lot_number=dest_lot_num).exists():
                suffix += 1
                dest_lot_num = f"{base_dest}-{suffix}"[:40]
            dest_lot = InventoryLot.objects.create(
                company=company, item=lot.item, lot_number=dest_lot_num,
                received_date=transfer_date, available_quantity=Decimal("0.000"),
                unit_cost=lot.unit_cost,
                batch_specs=f"Transferred from {from_cc.code} ({lot.lot_number})",
                created_by=request.user,
            )
            voucher = create_draft(
                company=company, actor=request.user, voucher_type="INV",
                voucher_date=transfer_date, cost_centre=to_cc, narration=narration,
                reference=idem_ref, gross_amount=val, base_amount=val,
                metadata={
                    "entry_kind": "stock_transfer",
                    "from_cost_centre": from_cc.code,
                    "to_cost_centre": to_cc.code,
                    "source_lot": lot.lot_number,
                    "dest_lot": dest_lot.lot_number,
                    "transfer_quantity": str(qty),
                },
                lines=[
                    {"account_code": "1200", "debit": str(val), "credit": "0", "description": f"Stock received in {to_cc.name}"},
                    {"account_code": "1200", "debit": "0", "credit": str(val), "description": f"Stock moved from {from_cc.name}"},
                ],
                lot_allocations=[
                    {"lot_id": lot.id, "quantity": str(qty), "direction": "OUT"},
                    {"lot_id": dest_lot.id, "quantity": str(qty), "direction": "IN"},
                ],
            )
            if membership.role in {Membership.Role.ADMIN, Membership.Role.OWNER}:
                voucher = post_voucher(voucher_id=voucher.id, actor=request.user)
        return JsonResponse({"id": voucher.id, "number": voucher.number, "status": voucher.status, "dest_lot": dest_lot.lot_number}, status=201)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (CostCentre.DoesNotExist, InventoryLot.DoesNotExist):
        return _error(ValidationError("Select valid company units and stock lot."))
    except (KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


def _serialize_party(party, outstanding=Decimal("0.00")):
    return {
        "id": party.id,
        "party_type": party.party_type,
        "entity_type": party.entity_type,
        "gst_category": party.gst_category,
        "name": party.name,
        "email": party.email,
        "phone": party.phone,
        "tax_id": party.tax_id,
        "city": party.city,
        "postal_code": party.postal_code,
        "address": party.address,
        "pan_no": party.pan_no,
        "state": party.state,
        "contact_person": party.contact_person,
        "print_prefs": _normalize_party_print_prefs(party.print_prefs),
        "outstanding_balance": str(outstanding.quantize(Decimal("0.01"))),
    }


def _parse_party_fields(payload, existing=None):
    name = str(payload.get("name", existing.name if existing else "")).strip()
    if not name:
        raise ValidationError("Party name is required.")
    email = str(payload.get("email", existing.email if existing else "")).strip()
    if email:
        try:
            validate_email(email)
        except ValidationError as exc:
            raise ValidationError("Enter a valid email address.") from exc
    phone = _validate_phone(payload.get("phone", existing.phone if existing else ""))
    entity_type = str(payload.get("entity_type", existing.entity_type if existing else Party.EntityType.INDIVIDUAL)).strip().upper()
    if entity_type not in Party.EntityType.values:
        raise ValidationError("Select B2B, Proprietorship, or Individual party type.")
    gst_category = str(payload.get("gst_category", existing.gst_category if existing else Party.GstCategory.UNREGISTERED)).strip().upper()
    if gst_category not in Party.GstCategory.values:
        raise ValidationError("Select a valid GST category.")
    return {
        "name": name,
        "email": email,
        "phone": phone,
        "tax_id": str(payload.get("tax_id", existing.tax_id if existing else "")).strip(),
        "entity_type": entity_type,
        "gst_category": gst_category,
        "city": str(payload.get("city", existing.city if existing else "")).strip(),
        "postal_code": str(payload.get("postal_code", existing.postal_code if existing else "")).strip(),
        "address": str(payload.get("address", existing.address if existing else "")).strip(),
        "pan_no": str(payload.get("pan_no", existing.pan_no if existing else "")).strip().upper()[:16],
        "state": str(payload.get("state", existing.state if existing else "")).strip()[:80],
        "contact_person": str(payload.get("contact_person", existing.contact_person if existing else "")).strip()[:120],
        "print_prefs": _normalize_party_print_prefs(
            payload.get("print_prefs", existing.print_prefs if existing else None)
        ),
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def parties(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        party_module = {
            Party.PartyType.CUSTOMER: "customers",
            Party.PartyType.SUPPLIER: "suppliers",
            Party.PartyType.WORKER: "petty_cash",
        }
        if request.method == "GET":
            rows = Party.objects.filter(company=membership.company, active=True)
            party_type = request.query_params.get("type")
            if party_type:
                if not _has_module_access(membership, party_module.get(party_type, "")):
                    return _error(PermissionDenied("Your role does not have access to this party directory."))
                rows = rows.filter(party_type=party_type)
            else:
                allowed_types = [kind for kind, module in party_module.items() if _has_module_access(membership, module)]
                rows = rows.filter(party_type__in=allowed_types)
            party_list = list(rows)
            bal_map = {}
            if party_list:
                gl_rows = GLEntry.objects.filter(
                    company=membership.company,
                    voucher__party_id__in=[p.id for p in party_list],
                    account__code__regex=r"^(1100|2100|1400)",
                ).values("voucher__party_id", "voucher__party__party_type", "account__code").annotate(
                    debit=Sum("debit"), credit=Sum("credit")
                )
                for row in gl_rows:
                    pid = row["voucher__party_id"]
                    p_kind = row["voucher__party__party_type"]
                    d = row["debit"] or Decimal("0.00")
                    c = row["credit"] or Decimal("0.00")
                    acc_code = row["account__code"]
                    if p_kind == Party.PartyType.CUSTOMER and acc_code.startswith("1100"):
                        bal_map[pid] = bal_map.get(pid, Decimal("0.00")) + (d - c)
                    elif p_kind == Party.PartyType.SUPPLIER and acc_code.startswith("2100"):
                        bal_map[pid] = bal_map.get(pid, Decimal("0.00")) + (c - d)
                    elif p_kind == Party.PartyType.WORKER and acc_code.startswith("1400"):
                        bal_map[pid] = bal_map.get(pid, Decimal("0.00")) + (d - c)
            return JsonResponse([
                _serialize_party(party, bal_map.get(party.id, Decimal("0.00")))
                for party in party_list
            ], safe=False)
        payload = _json(request)
        party_type = payload.get("party_type")
        if party_type not in Party.PartyType.values:
            raise ValidationError("Select Customer, Supplier, or Staff / Worker.")
        if not _has_module_access(membership, party_module[party_type]):
            return _error(PermissionDenied("Your role does not have access to this party directory."))
        fields = _parse_party_fields(payload)
        if Party.objects.filter(company=membership.company, party_type=party_type, name__iexact=fields["name"]).exists():
            raise ValidationError(f"{fields['name']} already exists in this directory.")
        party = Party.objects.create(
            company=membership.company, party_type=party_type, created_by=request.user, **fields,
        )
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="PARTY_CREATED",
            entity_type="Party", entity_id=str(party.pk), details={"type": party.party_type, "name": party.name},
        )
        return JsonResponse(_serialize_party(party), status=201)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (IntegrityError, KeyError, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Party details are incomplete."))


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def party_detail(request, company_id, party_id):
    try:
        membership = _membership(request.user, company_id)
        party_module = {
            Party.PartyType.CUSTOMER: "customers",
            Party.PartyType.SUPPLIER: "suppliers",
            Party.PartyType.WORKER: "petty_cash",
        }
        party = Party.objects.get(company=membership.company, pk=party_id, active=True)
        if not _has_module_access(membership, party_module.get(party.party_type, "")):
            return _error(PermissionDenied("Your role does not have access to update this party."))
        payload = _json(request)
        fields = _parse_party_fields(payload, existing=party)
        if Party.objects.filter(
            company=membership.company, party_type=party.party_type, name__iexact=fields["name"]
        ).exclude(pk=party.pk).exists():
            raise ValidationError(f"Another record named {fields['name']} already exists.")
        for key, value in fields.items():
            setattr(party, key, value)
        party.save()
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="PARTY_UPDATED",
            entity_type="Party", entity_id=str(party.pk), details={"type": party.party_type, "name": party.name},
        )
        return JsonResponse(_serialize_party(party))
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except Party.DoesNotExist:
        return _error(ValidationError("Party was not found in this company."))
    except (IntegrityError, KeyError, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError("Party details are invalid."))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def stock_movements(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not (_has_module_access(membership, "stock_ledger") or _has_module_access(membership, "stock")):
            return _error(PermissionDenied("Your role does not have Stock Movement Ledger access."))
        movements = StockMovement.objects.filter(company=membership.company).select_related("lot", "lot__item", "voucher", "voucher__cost_centre")
        lot_id = request.query_params.get("lot")
        if lot_id:
            movements = movements.filter(lot_id=lot_id)
        item_id = request.query_params.get("item")
        if item_id:
            movements = movements.filter(lot__item_id=item_id)
        rows, lot_balances = [], {}
        for movement in movements.order_by("lot_id", "voucher__voucher_date", "created_at", "id"):
            balance = lot_balances.get(movement.lot_id, Decimal("0.000"))
            balance += movement.quantity_in - movement.quantity_out
            lot_balances[movement.lot_id] = balance
            rows.append({
                "id": movement.id,
                "lot_id": movement.lot_id,
                "lot": movement.lot.lot_number,
                "received_date": movement.lot.received_date.isoformat(),
                "item_id": movement.lot.item_id,
                "sku": movement.lot.item.sku,
                "unit": movement.lot.item.unit,
                "item": movement.lot.item.name, "date": movement.voucher.voucher_date.isoformat(),
                "voucher": movement.voucher.number, "cost_centre": movement.voucher.cost_centre.code,
                "quantity_in": str(movement.quantity_in), "quantity_out": str(movement.quantity_out),
                "balance": str(balance),
            })
        return JsonResponse(rows, safe=False)
    except Membership.DoesNotExist as exc:
        return _error(PermissionDenied("You do not have access to this company."))


def _serialize_bom(bom):
    lines = list(bom.lines.select_related("item").order_by("id"))
    raw_batch_cost = Decimal("0.00")
    serialized_lines = []
    for line in lines:
        eff_qty = (line.quantity * (Decimal("1") + (line.wastage_percent / Decimal("100")))).quantize(Decimal("0.001"))
        rate = Decimal("0.00") if line.item.category == InventoryItem.Category.UTILITY else (line.item.purchase_rate or Decimal("0.00"))
        raw_batch_cost += eff_qty * rate
        serialized_lines.append({
            "item_id": line.item_id,
            "item": line.item.name,
            "sku": line.item.sku,
            "unit": line.item.unit,
            "category": line.item.category,
            "purchase_rate": str(line.item.purchase_rate),
            "quantity": str(line.quantity),
            "wastage_percent": str(line.wastage_percent),
            "effective_quantity": str(eff_qty),
        })
    raw_batch_cost = raw_batch_cost.quantize(Decimal("0.01"))
    out_qty = bom.output_quantity if bom.output_quantity > 0 else Decimal("1.000")
    std_unit_cost = ((raw_batch_cost / out_qty) + (bom.labor_cost or Decimal("0.00")) + (bom.overhead_cost or Decimal("0.00"))).quantize(Decimal("0.01"))
    return {
        "id": bom.id,
        "code": bom.code,
        "name": bom.name,
        "output_item_id": bom.output_item_id,
        "output_item": bom.output_item.name,
        "output_sku": bom.output_item.sku,
        "output_unit": bom.output_item.unit,
        "output_alt_unit": bom.output_item.alt_unit,
        "alt_unit_factor": str(bom.output_item.alt_unit_factor),
        "output_quantity": str(bom.output_quantity),
        "alt_output_quantity": str(bom.alt_output_quantity),
        "labor_cost": str(bom.labor_cost),
        "overhead_cost": str(bom.overhead_cost),
        "notes": bom.notes,
        "created_by_name": (bom.created_by.get_full_name() or bom.created_by.username) if bom.created_by_id else "",
        "raw_material_cost": str(raw_batch_cost),
        "unit_cost": str(std_unit_cost),
        "cost_centre": bom.cost_centre.code,
        "lines": serialized_lines,
    }


def _parse_bom_payload(company, payload, *, default_code=""):
    code = str(payload.get("code", "")).strip() or default_code
    name = str(payload.get("name", "")).strip()
    if not code or not name:
        raise ValidationError("BOM code and recipe name are required.")
    output = InventoryItem.objects.get(company=company, pk=payload["output_item_id"])
    output_qty = Decimal(str(payload.get("output_quantity", "1") or "1")).quantize(Decimal("0.001"))
    alt_raw = payload.get("alt_output_quantity", "0")
    alt_output_qty = Decimal(str(alt_raw if alt_raw not in (None, "") else "0")).quantize(Decimal("0.001"))
    labor_cost = Decimal(str(payload.get("labor_cost", "0") or "0")).quantize(Decimal("0.01"))
    overhead_cost = Decimal(str(payload.get("overhead_cost", "0") or "0")).quantize(Decimal("0.01"))
    notes = str(payload.get("notes", "")).strip()
    if not output_qty.is_finite() or output_qty <= 0:
        raise ValidationError("Output quantity must be greater than 0.")
    if not alt_output_qty.is_finite() or alt_output_qty < 0:
        raise ValidationError("Alternate output quantity cannot be negative.")
    if not labor_cost.is_finite() or labor_cost < 0 or not overhead_cost.is_finite() or overhead_cost < 0:
        raise ValidationError("Labour and overhead costs cannot be negative.")
    raw_lines = payload.get("lines", [])
    if not raw_lines:
        raise ValidationError("A BOM requires at least one component item.")
    parsed_lines = []
    for entry in raw_lines:
        item = InventoryItem.objects.get(company=company, pk=entry["item_id"])
        if item.pk == output.pk:
            raise ValidationError("Finished item and raw material component cannot be the same item.")
        qty = Decimal(str(entry["quantity"])).quantize(Decimal("0.001"))
        waste = Decimal(str(entry.get("wastage_percent", "0") or "0")).quantize(Decimal("0.01"))
        if not qty.is_finite() or qty <= 0:
            raise ValidationError("BOM component quantities must be positive.")
        if not waste.is_finite() or waste < 0 or waste >= 100:
            raise ValidationError("Wastage percentage must be between 0 and 99.99.")
        parsed_lines.append((item, qty, waste))
    return {
        "code": code,
        "name": name,
        "output_item": output,
        "output_quantity": output_qty,
        "alt_output_quantity": alt_output_qty,
        "labor_cost": labor_cost,
        "overhead_cost": overhead_cost,
        "notes": notes,
        "lines": parsed_lines,
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def boms(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "production"):
            return _error(PermissionDenied("Your role does not have Factory Production access."))
        if request.method == "GET":
            rows = BillOfMaterials.objects.filter(company=membership.company).select_related("output_item", "cost_centre").order_by("-id")
            return JsonResponse([_serialize_bom(bom) for bom in rows], safe=False)
        payload = _json(request)
        centre = _cost_centre_for(membership, payload.get("cost_centre", "FACTORY"))
        if centre.code != "FACTORY":
            raise ValidationError("Factory BOMs must be tagged to the Factory cost centre.")
        with transaction.atomic():
            Company.objects.select_for_update().get(pk=membership.company_id)
            max_bom = 0
            for c in BillOfMaterials.objects.filter(company=membership.company).values_list("code", flat=True):
                m = re.search(r"-(\d+)$", str(c or "").strip())
                if m:
                    max_bom = max(max_bom, int(m.group(1)))
            data = _parse_bom_payload(membership.company, payload, default_code=f"BOM-{max_bom + 1:03d}")
            if BillOfMaterials.objects.filter(company=membership.company, code=data["code"]).exists():
                raise ValidationError(f"BOM code {data['code']} already exists in this company.")
            bom = BillOfMaterials.objects.create(
                company=membership.company,
                code=data["code"],
                name=data["name"],
                output_item=data["output_item"],
                output_quantity=data["output_quantity"],
                alt_output_quantity=data["alt_output_quantity"],
                labor_cost=data["labor_cost"],
                overhead_cost=data["overhead_cost"],
                notes=data["notes"],
                cost_centre=centre,
                created_by=request.user,
            )
            for item, qty, waste in data["lines"]:
                BOMLine.objects.create(bom=bom, item=item, quantity=qty, wastage_percent=waste)
            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="BOM_CREATED",
                entity_type="BillOfMaterials", entity_id=str(bom.pk), details={"code": bom.code, "name": bom.name},
            )
        return JsonResponse(_serialize_bom(bom), status=201)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (InventoryItem.DoesNotExist, IntegrityError, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["PUT", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def bom_detail(request, company_id, bom_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "production"):
            return _error(PermissionDenied("Your role does not have Factory Production access."))
        bom = BillOfMaterials.objects.get(company=membership.company, pk=bom_id)
        if request.method == "DELETE":
            if ProductionOrder.objects.filter(company=membership.company, bom=bom).exists():
                raise ValidationError("This BOM is used by existing production orders and cannot be deleted.")
            code = bom.code
            with transaction.atomic():
                AuditLog.objects.create(
                    company=membership.company, actor=request.user, action="BOM_DELETED",
                    entity_type="BillOfMaterials", entity_id=str(bom.pk), details={"code": code},
                )
                bom.delete()
            return JsonResponse({"deleted": True, "code": code})
        payload = _json(request)
        data = _parse_bom_payload(membership.company, payload, default_code=bom.code)
        if BillOfMaterials.objects.filter(company=membership.company, code=data["code"]).exclude(pk=bom.pk).exists():
            raise ValidationError(f"Another BOM already uses code {data['code']}.")
        with transaction.atomic():
            bom.code = data["code"]
            bom.name = data["name"]
            bom.output_item = data["output_item"]
            bom.output_quantity = data["output_quantity"]
            bom.alt_output_quantity = data["alt_output_quantity"]
            bom.labor_cost = data["labor_cost"]
            bom.overhead_cost = data["overhead_cost"]
            bom.notes = data["notes"]
            bom.save(update_fields=[
                "code", "name", "output_item", "output_quantity",
                "alt_output_quantity", "labor_cost", "overhead_cost", "notes",
            ])
            bom.lines.all().delete()
            for item, qty, waste in data["lines"]:
                BOMLine.objects.create(bom=bom, item=item, quantity=qty, wastage_percent=waste)
            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="BOM_UPDATED",
                entity_type="BillOfMaterials", entity_id=str(bom.pk), details={"code": bom.code, "name": bom.name},
            )
        return JsonResponse(_serialize_bom(bom))
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except BillOfMaterials.DoesNotExist:
        return _error(ValidationError("BOM recipe was not found in this company."))
    except (InventoryItem.DoesNotExist, IntegrityError, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


def _next_unique_production_refs(company, bom_code):
    Company.objects.select_for_update().get(pk=company.pk)
    max_ord = 0
    for n in ProductionOrder.objects.filter(company=company).values_list("order_number", flat=True):
        m = re.search(r"-(\d+)$", str(n or "").strip())
        if m:
            max_ord = max(max_ord, int(m.group(1)))
    existing_count = max_ord + 1
    order_no = f"MFG-{existing_count:04d}"
    while ProductionOrder.objects.filter(company=company, order_number=order_no).exists():
        existing_count += 1
        order_no = f"MFG-{existing_count:04d}"
    clean_bom = re.sub(r"[^A-Z0-9]", "", bom_code.upper())[:8] or "BOM"
    lot_prefix = f"LOT-{clean_bom}-"
    max_lot = 0
    for ln in InventoryLot.objects.filter(company=company, lot_number__startswith=lot_prefix).values_list("lot_number", flat=True):
        m = re.search(r"-(\d+)$", str(ln or "").strip())
        if m:
            max_lot = max(max_lot, int(m.group(1)))
    lot_seq = max_lot + 1
    lot_no = f"{lot_prefix}{lot_seq:04d}"[:40]
    while InventoryLot.objects.filter(company=company, lot_number=lot_no).exists():
        lot_seq += 1
        lot_no = f"{lot_prefix}{lot_seq:04d}"[:40]
    return order_no, lot_no


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def mrp_check(request, company_id):
    """Calculate raw material requirements, live stock, draft reservations, shortages & max producible qty for a BOM."""
    try:
        membership = _membership(request.user, company_id)
        if not (_has_module_access(membership, "production") or _has_module_access(membership, "stock")):
            return _error(PermissionDenied("Your role does not have access to MRP check."))
        bom_id = request.query_params.get("bom_id")
        if not bom_id:
            raise ValidationError("Select a BOM to run MRP check.")
        bom = BillOfMaterials.objects.select_related("output_item").get(company=membership.company, pk=bom_id)
        raw_qty = request.query_params.get("quantity")
        bom_base = bom.output_quantity if bom.output_quantity > 0 else Decimal("1.000")
        target_qty = Decimal(str(raw_qty or bom_base)).quantize(Decimal("0.001"))
        if not target_qty.is_finite() or target_qty <= 0:
            raise ValidationError("Planned quantity must be greater than 0.")
        components = []
        total_est_raw = Decimal("0.00")
        max_batches = None
        shortages = 0
        for line in bom.lines.select_related("item"):
            is_util = line.item.category == InventoryItem.Category.UTILITY
            waste_mult = Decimal("1") + ((line.wastage_percent or Decimal("0.00")) / Decimal("100"))
            per_batch = (line.quantity * waste_mult).quantize(Decimal("0.001"))
            req_qty = ((per_batch * target_qty) / bom_base).quantize(Decimal("0.001"))
            avail = InventoryLot.objects.filter(
                company=membership.company, item=line.item, available_quantity__gt=0
            ).aggregate(total=Sum("available_quantity"))["total"] or Decimal("0.000")
            reserved = (
                ProductionMaterial.objects.filter(
                    lot__company=membership.company,
                    lot__item=line.item,
                    order__company=membership.company,
                    order__status=ProductionOrder.Status.DRAFT,
                )
                .exclude(order__voucher__status="REJECTED")
                .aggregate(total=Sum("quantity"))["total"]
                or Decimal("0.000")
            )
            eff_avail = max(Decimal("0.000"), (avail - reserved).quantize(Decimal("0.001")))
            shortage = Decimal("0.000") if is_util else max(Decimal("0.000"), (req_qty - eff_avail).quantize(Decimal("0.001")))
            if shortage > 0:
                shortages += 1
            if not is_util and per_batch > 0:
                b_cnt = int(eff_avail // per_batch)
                max_batches = b_cnt if max_batches is None else min(max_batches, b_cnt)
            latest_lot = InventoryLot.objects.filter(company=membership.company, item=line.item, unit_cost__gt=0).order_by("-received_date", "-id").first()
            est_rate = latest_lot.unit_cost if latest_lot else (line.item.selling_rate or Decimal("0.00"))
            est_cost = (Decimal("0.00") if is_util else (req_qty * est_rate)).quantize(Decimal("0.01"))
            total_est_raw += est_cost
            components.append({
                "item_id": line.item_id,
                "sku": line.item.sku,
                "name": line.item.name,
                "unit": line.item.unit,
                "is_utility": is_util,
                "wastage_percent": str(line.wastage_percent or Decimal("0.00")),
                "per_batch_qty": str(per_batch),
                "required_qty": str(req_qty),
                "available_qty": str(avail),
                "reserved_qty": str(reserved),
                "effective_available": str(eff_avail),
                "shortage_qty": str(shortage),
                "status": "UTILITY" if is_util else ("SHORTAGE" if shortage > 0 else "OK"),
                "est_rate": str(est_rate.quantize(Decimal("0.01"))),
                "est_cost": str(est_cost),
            })
        max_producible = (Decimal(max_batches or 0) * bom_base).quantize(Decimal("0.001")) if max_batches is not None else target_qty
        est_labor = ((bom.labor_cost or Decimal("0.00")) * (target_qty / bom_base)).quantize(Decimal("0.01"))
        est_overhead = ((bom.overhead_cost or Decimal("0.00")) * (target_qty / bom_base)).quantize(Decimal("0.01"))
        est_total = (total_est_raw + est_labor + est_overhead).quantize(Decimal("0.01"))
        est_unit = (est_total / target_qty).quantize(Decimal("0.01"))
        return JsonResponse({
            "bom_id": bom.id,
            "bom_code": bom.code,
            "output_item_name": bom.output_item.name,
            "output_unit": bom.output_item.unit,
            "target_qty": str(target_qty),
            "max_producible_qty": str(max_producible),
            "shortage_count": shortages,
            "ready_to_produce": shortages == 0,
            "est_raw_cost": str(total_est_raw),
            "est_labor_cost": str(est_labor),
            "est_overhead_cost": str(est_overhead),
            "est_total_cost": str(est_total),
            "est_unit_cost": str(est_unit),
            "components": components,
        })
    except (Membership.DoesNotExist, BillOfMaterials.DoesNotExist, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        if isinstance(exc, BillOfMaterials.DoesNotExist):
            return JsonResponse({"error": "BOM not found."}, status=404)
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def production_orders(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not _has_module_access(membership, "production"):
            return _error(PermissionDenied("Your role does not have Factory Production access."))
        if request.method == "GET":
            orders = ProductionOrder.objects.filter(company=membership.company).select_related(
                "bom", "bom__output_item", "cost_centre", "voucher"
            ).order_by("-posting_date", "-id")
            order_ids = [o.id for o in orders]
            mat_rows = ProductionMaterial.objects.filter(order_id__in=order_ids).select_related("lot", "lot__item")
            mats_by_order = {}
            for mat in mat_rows:
                mats_by_order.setdefault(mat.order_id, []).append({
                    "lot_id": mat.lot_id,
                    "lot_number": mat.lot.lot_number,
                    "item_id": mat.lot.item_id,
                    "item_name": mat.lot.item.name,
                    "sku": mat.lot.item.sku,
                    "unit": mat.lot.item.unit,
                    "quantity": str(mat.quantity),
                    "rate": str(mat.lot.unit_cost),
                    "amount": str((mat.quantity * mat.lot.unit_cost).quantize(Decimal("0.01"))),
                })
            # Map legacy orders without voucher FK via metadata fallback
            legacy_voucher_map = {}
            if any(o.voucher_id is None for o in orders):
                for v in Voucher.objects.filter(company=membership.company, voucher_type="INV"):
                    pid = (v.metadata or {}).get("production_order_id")
                    if pid:
                        legacy_voucher_map[int(pid)] = v
            result = []
            for order in orders:
                v = order.voucher or legacy_voucher_map.get(order.id)
                net_cost = (order.total_raw_cost + order.labor_cost + order.overhead_cost).quantize(Decimal("0.01"))
                u_cost = order.unit_cost if order.unit_cost > 0 else (
                    (net_cost / order.output_quantity).quantize(Decimal("0.01")) if order.output_quantity > 0 else Decimal("0.00")
                )
                result.append({
                    "id": order.id,
                    "order_number": order.order_number,
                    "bom_id": order.bom_id,
                    "bom": order.bom.code,
                    "bom_name": order.bom.name,
                    "output_item_id": order.bom.output_item_id,
                    "output_item": order.bom.output_item.name,
                    "output_sku": order.bom.output_item.sku,
                    "output_unit": order.bom.output_item.unit,
                    "output_alt_unit": order.bom.output_item.alt_unit,
                    "alt_unit_factor": str(order.bom.output_item.alt_unit_factor),
                    "bom_output_quantity": str(order.bom.output_quantity),
                    "bom_alt_output_quantity": str(order.bom.alt_output_quantity),
                    "output_lot": order.output_lot,
                    "output_quantity": str(order.output_quantity),
                    "order_type": order.order_type,
                    "party_name": order.party_name,
                    "party_challan_no": order.party_challan_no,
                    "posting_date": (order.posting_date or order.created_at.date()).isoformat(),
                    "labor_cost": str(order.labor_cost),
                    "overhead_cost": str(order.overhead_cost),
                    "total_raw_cost": str(order.total_raw_cost),
                    "created_by_name": (order.created_by.get_full_name() or order.created_by.username) if order.created_by_id else "",
                    "completed_by_name": (order.completed_by.get_full_name() or order.completed_by.username) if order.completed_by_id else "",
                    "net_production_cost": str(net_cost),
                    "unit_cost": str(Decimal(u_cost).quantize(Decimal("0.01"))),
                    "remarks": order.remarks,
                    "status": order.status,
                    "cost_centre": order.cost_centre.code,
                    "voucher_id": v.id if v else None,
                    "voucher_number": v.number if v else "",
                    "voucher_status": v.status if v else order.status,
                    "consumptions": mats_by_order.get(order.id, []),
                })
            return JsonResponse(result, safe=False)

        payload = _json(request)
        bom = BillOfMaterials.objects.get(company=membership.company, pk=payload["bom_id"])
        centre = _cost_centre_for(membership, payload.get("cost_centre", "FACTORY"))
        if centre.code != "FACTORY" or bom.cost_centre_id != centre.id:
            raise ValidationError("Production order and BOM must use the Factory cost centre.")
        output_qty = Decimal(str(payload["output_quantity"])).quantize(Decimal("0.001"))
        if not output_qty.is_finite() or output_qty <= 0:
            raise ValidationError("Production output quantity must be positive.")
        order_type = str(payload.get("order_type", ProductionOrder.OrderType.OWN)).strip().upper()
        if order_type not in ProductionOrder.OrderType.values:
            raise ValidationError("Invalid production order type.")
        party_name = str(payload.get("party_name", "")).strip()[:160]
        party_challan_no = str(payload.get("party_challan_no", "")).strip()[:80]
        if order_type == ProductionOrder.OrderType.JOB_WORK and not party_name:
            raise ValidationError("Party / Customer name is required for Job Work orders.")
        post_date = date.fromisoformat(str(payload.get("posting_date") or date.today().isoformat()))
        labor_total = Decimal(str(payload.get("labor_cost", "0") or "0")).quantize(Decimal("0.01"))
        overhead_total = Decimal(str(payload.get("overhead_cost", "0") or "0")).quantize(Decimal("0.01"))
        if not labor_total.is_finite() or labor_total < 0 or not overhead_total.is_finite() or overhead_total < 0:
            raise ValidationError("Labour and overhead costs cannot be negative.")
        remarks = str(payload.get("remarks", "")).strip()

        materials = payload.get("materials", [])
        bom_base_out = bom.output_quantity if bom.output_quantity > 0 else Decimal("1.000")
        required = {}
        for line in bom.lines.select_related("item"):
            if line.item.category == InventoryItem.Category.UTILITY:
                continue
            mult_waste = Decimal("1") + ((line.wastage_percent or Decimal("0.00")) / Decimal("100"))
            req_qty = ((line.quantity * mult_waste * output_qty) / bom_base_out).quantize(Decimal("0.001"))
            if req_qty > 0:
                required[line.item_id] = required.get(line.item_id, Decimal("0.000")) + req_qty

        selected = {}
        selected_lots = []
        total_raw_cost = Decimal("0.00")
        if order_type != ProductionOrder.OrderType.JOB_WORK:
            if not materials and required:
                raise ValidationError("Select exact component quantities from distinct FIFO lots.")
            for material in materials:
                lot = InventoryLot.objects.get(company=membership.company, pk=material["lot_id"])
                quantity = Decimal(str(material["quantity"])).quantize(Decimal("0.001"))
                if not quantity.is_finite() or quantity <= 0 or lot.item_id not in required:
                    raise ValidationError("Selected lot does not match a BOM component.")
                # Exclude stock already reserved in pending DRAFT production orders (ignore REJECTED vouchers)
                reserved_qty = (
                    ProductionMaterial.objects.filter(
                        lot=lot,
                        order__company=membership.company,
                        order__status=ProductionOrder.Status.DRAFT,
                    )
                    .exclude(order__voucher__status="REJECTED")
                    .aggregate(total=Sum("quantity"))["total"]
                    or Decimal("0.000")
                )
                effective_available = (lot.available_quantity - reserved_qty).quantize(Decimal("0.001"))
                if effective_available < quantity:
                    raise ValidationError(
                        f"Lot {lot.lot_number} has only {effective_available} available "
                        f"(Total: {lot.available_quantity}, Reserved in Drafts: {reserved_qty})."
                    )
                selected[lot.item_id] = selected.get(lot.item_id, Decimal("0.000")) + quantity
                selected_lots.append((lot, quantity))
                total_raw_cost += (lot.unit_cost * quantity)
            if any(selected.get(item_id, Decimal("0.000")) != quantity for item_id, quantity in required.items()):
                raise ValidationError("Manually selected quantities must exactly match the BOM requirement.")
            total_raw_cost = total_raw_cost.quantize(Decimal("0.01"))
            if total_raw_cost <= 0 and (labor_total + overhead_total) <= 0:
                raise ValidationError("Component lots must have a positive unit cost before production can be posted.")
        else:
            total_raw_cost = Decimal("0.00")

        net_total = (total_raw_cost + labor_total + overhead_total).quantize(Decimal("0.01"))
        if net_total <= 0:
            raise ValidationError("Total production cost (raw material, labour, or overhead) must be greater than 0.00.")

        # Optional Scrap / Waste Item Inventory Recovery (reduces net FG cost & stays 100% GL balanced!)
        scrap_item_id = payload.get("scrap_item_id") or None
        scrap_qty = Decimal(str(payload.get("scrap_qty", "0") or "0")).quantize(Decimal("0.001"))
        scrap_value = Decimal(str(payload.get("scrap_value", "0") or "0")).quantize(Decimal("0.01"))
        if not scrap_qty.is_finite() or scrap_qty < 0 or not scrap_value.is_finite() or scrap_value < 0:
            raise ValidationError("Scrap quantity and scrap recovery value cannot be negative.")
        scrap_item = None
        if scrap_item_id and scrap_qty > 0:
            scrap_item = InventoryItem.objects.get(company=membership.company, pk=int(scrap_item_id))
            if scrap_value >= net_total:
                raise ValidationError("Scrap recovery value must be less than total production cost.")
        else:
            scrap_qty = Decimal("0.000")
            scrap_value = Decimal("0.00")

        fg_net_cost = (net_total - scrap_value).quantize(Decimal("0.01"))
        unit_cost_val = (fg_net_cost / output_qty).quantize(Decimal("0.0001"))

        auto_order_no, auto_lot_no = _next_unique_production_refs(membership.company, bom.code)
        order_number = str(payload.get("order_number", "")).strip() or auto_order_no
        output_lot_number = str(payload.get("output_lot", "")).strip() or auto_lot_no

        with transaction.atomic():
            order = ProductionOrder.objects.create(
                company=membership.company,
                order_number=order_number,
                bom=bom,
                order_type=order_type,
                party_name=party_name,
                party_challan_no=party_challan_no,
                posting_date=post_date,
                output_lot=output_lot_number,
                output_quantity=output_qty,
                labor_cost=labor_total,
                overhead_cost=overhead_total,
                total_raw_cost=total_raw_cost,
                unit_cost=unit_cost_val,
                remarks=remarks,
                cost_centre=centre,
                created_by=request.user,
            )
            for lot, quantity in selected_lots:
                ProductionMaterial.objects.create(order=order, lot=lot, quantity=quantity)
            prod_wt_map = {
                ProductionOrder.OrderType.OWN: InventoryLot.WorkType.MFG,
                ProductionOrder.OrderType.JOB_WORK: InventoryLot.WorkType.JOB,
                ProductionOrder.OrderType.FABRICATION: InventoryLot.WorkType.FAB,
                ProductionOrder.OrderType.ASSEMBLY: InventoryLot.WorkType.ASM,
            }
            output_lot, created = InventoryLot.objects.get_or_create(
                company=membership.company, lot_number=order.output_lot,
                defaults={
                    "item": bom.output_item, "created_by": request.user,
                    "received_date": post_date, "available_quantity": Decimal("0.000"),
                    "unit_cost": unit_cost_val,
                    "work_type": prod_wt_map.get(order_type, InventoryLot.WorkType.MFG),
                    "lot_category": InventoryLot.LotCategory.FG,
                    "supplier_name": party_name if order_type == ProductionOrder.OrderType.JOB_WORK else "",
                    "bill_ref": party_challan_no if party_challan_no else order.order_number,
                    "batch_specs": (
                        f"Job Work {order.order_number} · {party_name}" if order_type == ProductionOrder.OrderType.JOB_WORK
                        else f"Production {order.order_number} ({bom.code})"
                    )[:120],
                },
            )
            if not created:
                raise ValidationError("Production output lot already exists; output lots are never pooled.")
            gl_lines = [{"account_code": "1200", "debit": str(fg_net_cost), "credit": "0", "description": f"FG output ({order.output_lot})"}]
            lot_allocations = [
                *[{"lot_id": lot.id, "quantity": str(quantity), "direction": "OUT"} for lot, quantity in selected_lots],
                {"lot_id": output_lot.id, "quantity": str(output_qty), "direction": "IN"},
            ]
            if scrap_item and scrap_qty > 0:
                scrap_unit_cost = (scrap_value / scrap_qty).quantize(Decimal("0.0001")) if scrap_value > 0 else Decimal("0.0000")
                scrap_lot_no = f"SCRAP-{order.order_number}"
                scrap_lot, sc_created = InventoryLot.objects.get_or_create(
                    company=membership.company, lot_number=scrap_lot_no,
                    defaults={
                        "item": scrap_item, "created_by": request.user,
                        "received_date": post_date, "available_quantity": Decimal("0.000"),
                        "unit_cost": scrap_unit_cost,
                        "work_type": InventoryLot.WorkType.MFG,
                        "lot_category": InventoryLot.LotCategory.RM,
                        "bill_ref": order.order_number,
                        "batch_specs": f"Scrap recovered from {order.order_number}"[:120],
                    },
                )
                if not sc_created:
                    scrap_lot_no = f"SCRAP-{order.order_number}-{order.id}"
                    scrap_lot = InventoryLot.objects.create(
                        company=membership.company, lot_number=scrap_lot_no,
                        item=scrap_item, created_by=request.user,
                        received_date=post_date, available_quantity=Decimal("0.000"),
                        unit_cost=scrap_unit_cost,
                        work_type=InventoryLot.WorkType.MFG,
                        lot_category=InventoryLot.LotCategory.RM,
                        bill_ref=order.order_number,
                        batch_specs=f"Scrap recovered from {order.order_number}"[:120],
                    )
                lot_allocations.append({"lot_id": scrap_lot.id, "quantity": str(scrap_qty), "direction": "IN"})
                if scrap_value > 0:
                    gl_lines.append({"account_code": "1200", "debit": str(scrap_value), "credit": "0", "description": f"Scrap recovery ({scrap_lot.lot_number})"})
            if total_raw_cost > 0:
                gl_lines.append({"account_code": "1200", "debit": "0", "credit": str(total_raw_cost)})
            if labor_total > 0:
                gl_lines.append({"account_code": "5200", "debit": "0", "credit": str(labor_total)})
            if overhead_total > 0:
                gl_lines.append({"account_code": "5100", "debit": "0", "credit": str(overhead_total)})
            idempotency_ref = payload.get("reference") or request.headers.get("Idempotency-Key") or None
            voucher = create_draft(
                company=membership.company, actor=request.user, voucher_type="INV",
                voucher_date=post_date, cost_centre=centre,
                narration=f"Factory production {order.order_number} ({bom.code} · {output_lot.lot_number})",
                reference=idempotency_ref,
                gross_amount=net_total, base_amount=net_total,
                metadata={"production_order_id": order.id, "bom_code": bom.code, "output_lot": output_lot.lot_number},
                lines=gl_lines,
                lot_allocations=lot_allocations,
            )
            order.voucher = voucher
            order.save(update_fields=["voucher"])
        return JsonResponse({
            "id": order.id, "voucher_id": voucher.id, "number": voucher.number,
            "order_number": order.order_number, "output_lot": output_lot.lot_number,
        }, status=201)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (BillOfMaterials.DoesNotExist, InventoryLot.DoesNotExist, IntegrityError, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def treasury(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if not (_has_module_access(membership, "petty_cash") or _has_module_access(membership, "approvals")):
            return _error(PermissionDenied("Your role does not have Treasury & Petty Cash access."))
        company = membership.company
        if request.method == "GET":
            centres = CostCentre.objects.filter(company=company).order_by("code")
            if membership.role == Membership.Role.STAFF and membership.default_cost_centre_id:
                centres = centres.filter(pk=membership.default_cost_centre_id)
            cash_rows = GLEntry.objects.filter(
                company=company, account__code="1010"
            ).values("cost_centre_id").annotate(debit=Sum("debit"), credit=Sum("credit"))
            cash_map = {
                r["cost_centre_id"]: (r["debit"] or Decimal("0.00"), r["credit"] or Decimal("0.00"))
                for r in cash_rows
            }
            unit_balances = []
            for cc in centres:
                c_in, c_out = cash_map.get(cc.id, (Decimal("0.00"), Decimal("0.00")))
                unit_balances.append({
                    "cost_centre_id": cc.id,
                    "code": cc.code,
                    "name": cc.name,
                    "cash_in": str(c_in),
                    "cash_spent": str(c_out),
                    "available_cash": str(c_in - c_out),
                })
            bank_accounts = []
            operating_banks_qs = Account.objects.filter(
                company=company, is_cash_or_bank=True, active=True, is_restricted=False
            ).exclude(code="1010").order_by("code")
            operating_bank_choices = [{"code": acc.code, "name": acc.name} for acc in operating_banks_qs]
            if membership.role != Membership.Role.STAFF:
                bank_qs = Account.objects.filter(company=company, is_cash_or_bank=True, active=True).exclude(code="1010").order_by("code")
                if not can_view_restricted_banks(membership):
                    bank_qs = bank_qs.filter(is_restricted=False)
                for acc in bank_qs:
                    totals = GLEntry.objects.filter(company=company, account=acc).aggregate(
                        debit=Sum("debit"), credit=Sum("credit")
                    )
                    bal = (totals["debit"] or Decimal("0.00")) - (totals["credit"] or Decimal("0.00"))
                    bank_accounts.append({
                        "code": acc.code,
                        "name": acc.name,
                        "is_restricted": acc.is_restricted,
                        "balance": str(bal),
                    })
            adv_rows = GLEntry.objects.filter(
                company=company, account__code="1400", voucher__party__isnull=False
            ).values("voucher__party_id").annotate(debit=Sum("debit"), credit=Sum("credit"))
            worker_advances = {
                str(r["voucher__party_id"]): str(max(Decimal("0.00"), (r["debit"] or Decimal("0.00")) - (r["credit"] or Decimal("0.00"))))
                for r in adv_rows
            }
            tx_qs = Voucher.objects.filter(company=company).filter(
                Q(voucher_type="EXP")
                | Q(number__startswith="TMP-PCR-") | Q(number__startswith="#PCR-")
                | Q(number__startswith="TMP-CWD-") | Q(number__startswith="#CWD-")
                | Q(number__startswith="TMP-LMP-") | Q(number__startswith="#LMP-")
                | Q(number__startswith="TMP-EXP-") | Q(number__startswith="#EXP-")
            ).select_related("cost_centre", "party", "created_by", "approved_by").order_by("-voucher_date", "-id")
            if membership.role == Membership.Role.STAFF and membership.default_cost_centre_id:
                tx_qs = tx_qs.filter(cost_centre=membership.default_cost_centre)
            transactions = []
            for v in tx_qs[:300]:
                meta = v.metadata or {}
                t_kind = meta.get("treasury_kind") or (
                    "BANK_WITHDRAWAL" if meta.get("is_contra") else "WORKER_ADVANCE" if v.party_id else "PETTY_EXPENSE"
                )
                is_plus = t_kind in {"BANK_WITHDRAWAL", "SCRAP_INCOME", "LUMPSUM_REQUEST", "BANK_TO_BANK"}
                transactions.append({
                    "id": v.id,
                    "number": v.number,
                    "date": v.voucher_date.isoformat(),
                    "status": v.status,
                    "cost_centre": v.cost_centre.code,
                    "cost_centre_name": v.cost_centre.name,
                    "treasury_kind": t_kind,
                    "expense_head": meta.get("expense_head") or v.narration or v.voucher_type,
                    "payee": (v.party.name if v.party_id else "") or meta.get("payee", ""),
                    "payment_mode": meta.get("payment_mode", "CASH"),
                    "direction": "PLUS" if is_plus else "MINUS",
                    "amount": str(v.gross_amount),
                    "narration": v.narration,
                    "created_by": v.created_by.username if v.created_by_id else "",
                    "approved_by": v.approved_by.username if v.approved_by_id else "",
                })
            return JsonResponse({
                "unit_balances": unit_balances,
                "bank_accounts": bank_accounts,
                "operating_bank_choices": operating_bank_choices,
                "worker_advances": worker_advances,
                "transactions": transactions,
            })

        if not _has_module_access(membership, "petty_cash"):
            return _error(PermissionDenied("Your role does not have Treasury & Petty Cash creation access."))
        payload = _json(request)
        action = str(payload.get("action", "")).upper()
        centre = _cost_centre_for(membership, payload.get("cost_centre", "HO"))
        v_date = date.fromisoformat(str(payload.get("date") or date.today().isoformat()))
        amount = Decimal(str(payload.get("amount", "0"))).quantize(Decimal("0.01"))
        if not amount.is_finite() or amount <= 0:
            raise ValidationError("Enter an amount greater than 0.00.")
        bank_code = str(payload.get("bank_account", "1000"))
        bank_acc = _account(company, bank_code)
        if not bank_acc.is_cash_or_bank:
            raise ValidationError("Select an active Bank / Cash account.")
        expense_head = str(payload.get("expense_head", "")).strip()
        payee_name = str(payload.get("payee", "")).strip()
        narration = str(payload.get("narration", "")).strip()
        payment_mode = str(payload.get("payment_mode", "CASH")).upper()
        party = None
        if payload.get("party_id"):
            party = Party.objects.get(company=company, pk=payload["party_id"], active=True)
        idem_ref = payload.get("reference") or request.headers.get("Idempotency-Key") or None

        if action in {"COUNTER_EXPENSE", "WORKER_ADVANCE"}:
            is_adv = action == "WORKER_ADVANCE"
            if is_adv and not party:
                raise ValidationError("Select the Staff / Worker receiving this advance.")
            pay_code = "1010" if payment_mode == "CASH" else bank_acc.code
            voucher_type = "EXP"
            doc_prefix = "PCR"
            debit_code = "1400" if is_adv else "5100"
            lines = [
                {"account_code": debit_code, "debit": str(amount), "credit": "0", "description": expense_head or ("Staff advance" if is_adv else "Petty cash expense")},
                {"account_code": pay_code, "debit": "0", "credit": str(amount), "description": f"Paid via {payment_mode}"},
            ]
            meta = {
                "doc_prefix": doc_prefix,
                "treasury_kind": "WORKER_ADVANCE" if is_adv else "PETTY_EXPENSE",
                "expense_head": expense_head or ("Worker / Staff Salary Advance" if is_adv else "Petty Cash Expense"),
                "payee": party.name if party else payee_name,
                "payment_mode": payment_mode,
                "unit_cash_check": pay_code == "1010",
            }
            payee_label = meta["payee"]
            desc = narration or (f"{meta['expense_head']} - {payee_label}" if payee_label else meta["expense_head"])
        elif action == "LUMPSUM_REQUEST":
            voucher_type = "EXP"
            lines = [
                {"account_code": "1010", "debit": str(amount), "credit": "0", "description": f"Lumpsum cash funding to {centre.name}"},
                {"account_code": bank_acc.code, "debit": "0", "credit": str(amount), "description": f"Treasury transfer from {bank_acc.name}"},
            ]
            meta = {
                "doc_prefix": "LMP",
                "treasury_kind": "LUMPSUM_REQUEST",
                "expense_head": "Monthly Lumpsum Fund Request",
                "payee": centre.name,
                "payment_mode": "BANK",
                "is_contra": True,
            }
            desc = narration or f"Lumpsum Petty Cash Fund Request — {centre.name}"
        elif action == "BANK_WITHDRAWAL":
            voucher_type = "PAY"
            lines = [
                {"account_code": "1010", "debit": str(amount), "credit": "0", "description": f"Cash withdrawn to {centre.name} counter"},
                {"account_code": bank_acc.code, "debit": "0", "credit": str(amount), "description": f"Bank cash withdrawal from {bank_acc.name}"},
            ]
            meta = {
                "doc_prefix": "CWD",
                "is_contra": True,
                "treasury_kind": "BANK_WITHDRAWAL",
                "expense_head": "Bank Cash Withdrawal (+)",
                "payee": payee_name or f"{centre.name} Cash Counter",
                "payment_mode": "BANK",
            }
            desc = narration or f"Bank Cash Withdrawal (+): {centre.name}"
        elif action == "CASH_DEPOSIT":
            voucher_type = "PAY"
            lines = [
                {"account_code": bank_acc.code, "debit": str(amount), "credit": "0", "description": f"Counter cash deposited to {bank_acc.name}"},
                {"account_code": "1010", "debit": "0", "credit": str(amount), "description": f"Cash deposited from {centre.name} counter"},
            ]
            meta = {
                "doc_prefix": "CWD",
                "is_contra": True,
                "treasury_kind": "CASH_DEPOSIT",
                "expense_head": "Deposit Counter Cash to Bank (-)",
                "payee": bank_acc.name,
                "payment_mode": "CASH",
                "unit_cash_check": True,
            }
            desc = narration or f"Cash Deposit to Bank: {centre.name}"
        elif action in {"BANK_TO_BANK", "CONTRA"}:
            to_code = str(payload.get("to_bank_account", "")).strip()
            if not to_code:
                raise ValidationError("Select a To Deposit Bank Account.")
            to_bank_acc = _account(company, to_code)
            if not bank_acc.is_cash_or_bank or not to_bank_acc.is_cash_or_bank or bank_acc.code == "1010" or to_bank_acc.code == "1010":
                raise ValidationError("Select two active Company Bank accounts for Bank to Bank Transfer.")
            if bank_acc.code == to_bank_acc.code:
                raise ValidationError("From Bank Account and To Deposit Bank Account must be different.")
            voucher_type = "PAY"
            lines = [
                {"account_code": to_bank_acc.code, "debit": str(amount), "credit": "0", "description": f"Bank transfer received from {bank_acc.name}"},
                {"account_code": bank_acc.code, "debit": "0", "credit": str(amount), "description": f"Bank transfer sent to {to_bank_acc.name}"},
            ]
            meta = {
                "doc_prefix": "CWD",
                "is_contra": True,
                "contra_type": "CONTRA",
                "treasury_kind": "BANK_TO_BANK",
                "expense_head": f"Bank to Bank Transfer ({bank_acc.code} → {to_bank_acc.code})",
                "payee": f"{bank_acc.name} → {to_bank_acc.name}",
                "payment_mode": "BANK",
                "from_bank_account": bank_acc.code,
                "to_bank_account": to_bank_acc.code,
            }
            desc = narration or f"Bank to Bank Transfer ({bank_acc.name} → {to_bank_acc.name})"
        elif action == "SCRAP_INCOME":
            voucher_type = "REC"
            lines = [
                {"account_code": "1010", "debit": str(amount), "credit": "0", "description": f"Scrap / Misc cash received at {centre.name}"},
                {"account_code": "4000", "debit": "0", "credit": str(amount), "description": "Scrap / Waste cash income"},
            ]
            meta = {
                "doc_prefix": "PCR",
                "treasury_kind": "SCRAP_INCOME",
                "expense_head": "Scrap / Waste Cash Received (+)",
                "payee": payee_name or "Scrap Buyer",
                "payment_mode": "CASH",
            }
            desc = narration or f"Scrap / Waste Cash Receipt ({payee_name or 'Cash'})"
        else:
            raise ValidationError("Unsupported treasury action.")

        voucher = create_draft(
            company=company, actor=request.user, voucher_type=voucher_type,
            voucher_date=v_date, cost_centre=centre, narration=desc,
            lines=lines, party=party, reference=idem_ref,
            gross_amount=amount, base_amount=amount,
            payment_status="UNPAID", metadata=meta,
        )
        return JsonResponse({"id": voucher.id, "number": voucher.number, "status": voucher.status}, status=201)
    except (Membership.DoesNotExist, CostCentre.DoesNotExist, Party.DoesNotExist, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["GET", "POST", "PATCH"])
@permission_classes([IsAuthenticated])
def bank_accounts(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        company = membership.company
        if request.method == "GET":
            if membership.role == Membership.Role.STAFF:
                return JsonResponse([], safe=False)
            qs = Account.objects.filter(
                company=company, account_type=Account.AccountType.ASSET, is_cash_or_bank=True
            ).exclude(code="1010").order_by("code")
            if not can_view_restricted_banks(membership):
                qs = qs.filter(is_restricted=False, active=True)
            rows = []
            for acc in qs:
                totals = GLEntry.objects.filter(company=company, account=acc).aggregate(
                    debit=Sum("debit"), credit=Sum("credit")
                )
                inflow = totals["debit"] or Decimal("0.00")
                outflow = totals["credit"] or Decimal("0.00")
                bal = inflow - outflow
                rows.append({
                    "id": acc.id,
                    "code": acc.code,
                    "name": acc.name,
                    "is_restricted": acc.is_restricted,
                    "is_invoice_default": acc.is_invoice_default,
                    "bank_branch": acc.bank_branch,
                    "bank_account_name": acc.bank_account_name,
                    "bank_account_no": acc.bank_account_no,
                    "bank_ifsc": acc.bank_ifsc,
                    "upi_id": acc.upi_id,
                    "active": acc.active,
                    "balance": str(bal),
                    "total_inflow": str(inflow),
                    "total_outflow": str(outflow),
                })
            return JsonResponse(rows, safe=False)

        if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER}:
            return _error(PermissionDenied("Only Admin or Owner can add or configure company bank accounts."))
        payload = _json(request)
        if request.method == "POST":
            code = str(payload.get("code", "")).strip().upper()
            name = str(payload.get("name", "")).strip()
            is_restricted = bool(payload.get("is_restricted", False))
            if not code or not re.fullmatch(r"[A-Z0-9_-]{3,24}", code) or code == "1010":
                raise ValidationError("Provide a unique 3-24 character bank account code (cannot be 1010).")
            if not name:
                raise ValidationError("Bank account name is required.")
            if Account.objects.filter(company=company, code=code).exists():
                raise ValidationError(f"Account code {code} already exists in this company.")
            acc = Account.objects.create(
                company=company, code=code, name=name,
                account_type=Account.AccountType.ASSET, is_cash_or_bank=True, is_restricted=is_restricted,
            )
            AuditLog.objects.create(
                company=company, actor=request.user, action="BANK_ACCOUNT_CREATED",
                entity_type="Account", entity_id=str(acc.id),
                details={"code": acc.code, "name": acc.name, "is_restricted": acc.is_restricted},
            )
            return JsonResponse({
                "id": acc.id, "code": acc.code, "name": acc.name,
                "is_restricted": acc.is_restricted, "active": acc.active, "balance": "0.00",
            }, status=201)

        acc_id = payload.get("id")
        code = str(payload.get("code", "")).strip().upper()
        if acc_id:
            acc = Account.objects.get(company=company, pk=acc_id, is_cash_or_bank=True)
        elif code:
            acc = Account.objects.get(company=company, code=code, is_cash_or_bank=True)
        else:
            raise ValidationError("Specify bank account id or code to update.")
        if acc.code == "1010":
            raise ValidationError("Cash-in-Hand (1010) cannot be modified here.")
        update_fields = []
        if "name" in payload:
            next_name = str(payload["name"]).strip()
            if not next_name:
                raise ValidationError("Bank account name is required.")
            acc.name = next_name
            update_fields.append("name")
        if "is_restricted" in payload:
            acc.is_restricted = bool(payload["is_restricted"])
            update_fields.append("is_restricted")
        if "active" in payload:
            acc.active = bool(payload["active"])
            update_fields.append("active")
        for bf, maxlen, upper in (
            ("bank_branch", 120, False),
            ("bank_account_name", 180, False),
            ("bank_account_no", 60, False),
            ("bank_ifsc", 24, True),
            ("upi_id", 120, False),
        ):
            if bf in payload:
                val = str(payload.get(bf) or "").strip()[:maxlen]
                if upper:
                    val = val.upper()
                setattr(acc, bf, val)
                update_fields.append(bf)
        if "is_invoice_default" in payload:
            is_def = bool(payload["is_invoice_default"])
            if is_def:
                Account.objects.filter(company=company, is_cash_or_bank=True).exclude(pk=acc.pk).update(is_invoice_default=False)
            acc.is_invoice_default = is_def
            update_fields.append("is_invoice_default")
        if update_fields:
            acc.save(update_fields=update_fields)
            AuditLog.objects.create(
                company=company, actor=request.user, action="BANK_ACCOUNT_UPDATED",
                entity_type="Account", entity_id=str(acc.id),
                details={"code": acc.code, "name": acc.name, "is_restricted": acc.is_restricted, "is_invoice_default": acc.is_invoice_default, "active": acc.active},
            )
        return JsonResponse({
            "id": acc.id, "code": acc.code, "name": acc.name,
            "is_restricted": acc.is_restricted, "is_invoice_default": acc.is_invoice_default,
            "bank_branch": acc.bank_branch, "bank_account_name": acc.bank_account_name,
            "bank_account_no": acc.bank_account_no, "bank_ifsc": acc.bank_ifsc, "upi_id": acc.upi_id,
            "active": acc.active,
        })
    except (Membership.DoesNotExist, Account.DoesNotExist) as exc:
        return _error(ValidationError("Bank account is not available for this company.") if isinstance(exc, Account.DoesNotExist) else PermissionDenied("You do not have access to this company."))
    except (KeyError, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


def _serialize_grn(grn):
    return {
        "id": grn.id,
        "number": grn.number,
        "date": grn.date.isoformat(),
        "supplier_id": grn.supplier_id,
        "supplier_name": grn.supplier_name or (grn.supplier.name if grn.supplier_id else ""),
        "challan_no": grn.challan_no,
        "challan_date": grn.challan_date.isoformat() if grn.challan_date else "",
        "vehicle_lr_no": grn.vehicle_lr_no,
        "cost_centre": grn.cost_centre.code if grn.cost_centre_id else "FACTORY",
        "qc_status": grn.qc_status,
        "line_items": grn.line_items or [],
        "remarks": grn.remarks,
        "status": grn.status,
        "is_approved": bool(grn.approved_by_id),
        "approved_by_id": grn.approved_by_id,
        "approved_by": (grn.approved_by.get_full_name() or grn.approved_by.username) if grn.approved_by_id else "",
        "approved_at": grn.approved_at.isoformat() if grn.approved_at else "",
        "converted_voucher_id": grn.converted_voucher_id,
        "converted_voucher_number": grn.converted_voucher.number if grn.converted_voucher_id else "",
        "converted_voucher_status": grn.converted_voucher.status if grn.converted_voucher_id else "",
        "created_by": (grn.created_by.get_full_name() or grn.created_by.username) if grn.created_by_id else "",
        "created_at": grn.created_at.isoformat() if grn.created_at else "",
    }


def _default_lot_category_for_item(item):
    cat = str(item.category or "").upper()
    if cat == InventoryItem.Category.FINISHED_GOODS:
        return InventoryLot.LotCategory.FG
    if cat in {InventoryItem.Category.RAW_MATERIAL, InventoryItem.Category.PACKAGING, InventoryItem.Category.CONSUMABLES}:
        return InventoryLot.LotCategory.RM
    return InventoryLot.LotCategory.TDR


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def goods_receipt_notes(request, company_id):
    """Factory Challan-wise Inward (GRN) with zero rates/GST & zero GL impact until converted to Purchase Bill."""
    try:
        membership = _membership(request.user, company_id)
        if not any(_has_module_access(membership, m) for m in ("stock", "production", "buying", "approvals")):
            return _error(PermissionDenied("Your role does not have access to Inward GRNs."))
        if request.method == "GET":
            qs = GoodsReceiptNote.objects.filter(company=membership.company).select_related(
                "supplier", "cost_centre", "converted_voucher", "created_by", "approved_by"
            ).order_by("-date", "-id")
            status_f = str(request.query_params.get("status") or "").strip().upper()
            if status_f and status_f != "ALL":
                qs = qs.filter(status=status_f)
            return JsonResponse([_serialize_grn(g) for g in qs], safe=False)

        payload = _json(request)
        centre = _cost_centre_for(membership, payload.get("cost_centre") or "FACTORY")
        grn_date = date.fromisoformat(str(payload.get("date") or date.today().isoformat()))
        supplier_id = payload.get("supplier_id") or None
        supplier = None
        if supplier_id:
            supplier = Party.objects.get(company=membership.company, pk=int(supplier_id), active=True)
        supplier_name = str(payload.get("supplier_name") or (supplier.name if supplier else "")).strip()[:180]
        if not supplier_name:
            raise ValidationError("Select a Supplier or enter Supplier name.")
        challan_no = str(payload.get("challan_no") or "").strip()[:80]
        challan_date_raw = str(payload.get("challan_date") or "").strip()
        challan_date = date.fromisoformat(challan_date_raw[:10]) if challan_date_raw else (grn_date if challan_no else None)
        challan_date_label = challan_date.strftime("%d-%m-%y") if challan_date else ""
        vehicle_lr_no = str(payload.get("vehicle_lr_no") or "").strip()[:120]
        remarks = str(payload.get("remarks") or "").strip()[:500]
        qc_default = str(payload.get("qc_status") or "OK").strip().upper()[:16]
        raw_lines = payload.get("line_items") or []
        if not isinstance(raw_lines, list) or len(raw_lines) == 0:
            raise ValidationError("Add at least one received item row.")

        with transaction.atomic():
            Company.objects.select_for_update().get(pk=membership.company_id)
            existing_nums = GoodsReceiptNote.objects.filter(company=membership.company).values_list("number", flat=True)
            max_num = 0
            for n in existing_nums:
                m = re.match(r"^GRN-(\d+)$", str(n or "").strip(), re.IGNORECASE)
                if m:
                    max_num = max(max_num, int(m.group(1)))
            grn_no = f"GRN-{max_num + 1:04d}"
            while GoodsReceiptNote.objects.filter(company=membership.company, number=grn_no).exists():
                max_num += 1
                grn_no = f"GRN-{max_num + 1:04d}"

            stored_lines = []
            for idx, ln in enumerate(raw_lines, start=1):
                item = InventoryItem.objects.get(company=membership.company, pk=int(ln["item_id"]))
                qty_per_pack = _opt_nonneg_decimal(ln.get("qty_per_pack"), "Qty per pack") or Decimal("0.000")
                pack_count = _opt_nonneg_int(ln.get("pack_count"), "Full packs") or 0
                loose_qty = _opt_nonneg_decimal(ln.get("loose_qty"), "Loose qty") or Decimal("0.000")
                qty_raw = _opt_nonneg_decimal(ln.get("quantity"), "Quantity") or Decimal("0.000")
                total_qty = qty_raw if qty_raw > 0 else (qty_per_pack * pack_count + loose_qty).quantize(Decimal("0.001"))
                if total_qty <= 0:
                    raise ValidationError(f"Line {idx} ({item.name}): enter a valid positive quantity.")
                pack_type = str(ln.get("pack_type") or "").strip()[:32]
                rack = str(ln.get("rack_location") or "").strip()[:60]
                wt_kg = _opt_nonneg_decimal(ln.get("weight_kg"), "Weight Kg") or Decimal("0.000")
                line_qc = str(ln.get("qc_status") or qc_default or "OK").strip().upper()[:16]
                req_cat = str(ln.get("lot_category") or "").strip().upper()
                line_lot_cat = req_cat if req_cat in InventoryLot.LotCategory.values else _default_lot_category_for_item(item)
                gen_pcs = bool(ln.get("generate_pieces", True))
                lot_no = str(ln.get("lot_number") or f"{grn_no}-{idx}").strip()[:40]
                if InventoryLot.objects.filter(company=membership.company, lot_number=lot_no).exists():
                    lot_no = f"{grn_no}-{idx}-{int(timezone.now().timestamp()) % 1000}"[:40]
                challan_spec = f"Challan {challan_no}" + (f" ({challan_date_label})" if challan_date_label else "") if challan_no else ""
                specs_text = " · ".join([p for p in [f"GRN {grn_no}", challan_spec] if p])[:240]

                # Create 0-balance, 0-cost placeholder FIFO lot with permanent Challan/Category/Packing metadata
                lot = InventoryLot.objects.create(
                    company=membership.company,
                    item=item,
                    lot_number=lot_no,
                    received_date=grn_date,
                    available_quantity=Decimal("0.000"),
                    unit_cost=Decimal("0.0000"),
                    supplier_name=supplier_name[:160],
                    bill_ref=(challan_no or grn_no)[:80],
                    rack_location=rack,
                    pack_type=pack_type[:24],
                    qty_per_pack=qty_per_pack if qty_per_pack > 0 else None,
                    pack_count=pack_count if pack_count > 0 else None,
                    loose_qty=loose_qty if loose_qty > 0 else None,
                    packing_text=_build_packing_text(pack_type, qty_per_pack or None, pack_count or None, loose_qty or None, item.unit),
                    qc_status=line_qc if line_qc in InventoryLot.QCStatus.values else InventoryLot.QCStatus.PENDING,
                    lot_category=line_lot_cat,
                    work_type=InventoryLot.WorkType.TD,
                    batch_specs=specs_text,
                    notes=remarks[:240],
                    created_by=request.user,
                )
                pieces_created = 0
                if gen_pcs and (pack_count > 0 or loose_qty > 0) and pack_count <= 500:
                    objs = []
                    for i in range(pack_count):
                        if qty_per_pack > 0:
                            objs.append(LotPiece(company=membership.company, lot=lot, piece_no=i + 1, quantity=qty_per_pack))
                    if loose_qty > 0:
                        objs.append(LotPiece(company=membership.company, lot=lot, piece_no=pack_count + 1, quantity=loose_qty, notes="Loose/Cut"))
                    if objs:
                        LotPiece.objects.bulk_create(objs)
                        pieces_created = len(objs)

                stored_lines.append({
                    "item_id": item.id,
                    "item_name": item.name,
                    "sku": item.sku,
                    "unit": item.unit,
                    "hsn_code": item.hsn_code or "",
                    "pack_type": pack_type,
                    "qty_per_pack": str(qty_per_pack),
                    "pack_count": pack_count,
                    "loose_qty": str(loose_qty),
                    "quantity": str(total_qty),
                    "weight_kg": str(wt_kg),
                    "rack_location": rack,
                    "qc_status": line_qc,
                    "lot_category": line_lot_cat,
                    "lot_id": lot.id,
                    "lot_number": lot.lot_number,
                    "pieces_created": pieces_created,
                })

            grn = GoodsReceiptNote.objects.create(
                company=membership.company,
                number=grn_no,
                date=grn_date,
                supplier=supplier,
                supplier_name=supplier_name,
                challan_no=challan_no,
                challan_date=challan_date,
                vehicle_lr_no=vehicle_lr_no,
                cost_centre=centre,
                qc_status=qc_default,
                line_items=stored_lines,
                remarks=remarks,
                status=GoodsReceiptNote.Status.PENDING_BILL,
                created_by=request.user,
            )
            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="GRN_INWARD_CREATED",
                entity_type="GoodsReceiptNote", entity_id=str(grn.id),
                details={"number": grn.number, "supplier": supplier_name, "challan_no": challan_no, "lines": len(stored_lines)},
            )
        return JsonResponse(_serialize_grn(grn), status=201)
    except (Membership.DoesNotExist, Party.DoesNotExist, InventoryItem.DoesNotExist, CostCentre.DoesNotExist, KeyError, ValueError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def goods_receipt_note_detail(request, company_id, grn_id):
    try:
        membership = _membership(request.user, company_id)
        if not any(_has_module_access(membership, m) for m in ("stock", "production", "buying", "approvals")):
            return _error(PermissionDenied("Your role does not have access to Inward GRNs."))
        grn = GoodsReceiptNote.objects.select_related("supplier", "cost_centre", "converted_voucher", "created_by", "approved_by").get(
            company=membership.company, pk=grn_id
        )
        if request.method == "GET":
            return JsonResponse(_serialize_grn(grn))
        if request.method == "DELETE":
            if grn.status == GoodsReceiptNote.Status.BILLED:
                raise ValidationError("Cannot delete a GRN that has already been billed.")
            with transaction.atomic():
                for ln in (grn.line_items or []):
                    lid = ln.get("lot_id")
                    if lid:
                        lt = InventoryLot.objects.filter(company=membership.company, pk=lid, available_quantity=Decimal("0.000")).first()
                        if lt and not StockMovement.objects.filter(lot=lt).exists() and not VoucherLotAllocation.objects.filter(lot=lt).exists():
                            lt.delete()
                grn.delete()
            return JsonResponse({"deleted": True})
        payload = _json(request)
        if str(payload.get("action") or "").upper() == "APPROVE":
            if not membership.can_approve:
                return _error(PermissionDenied("Only Owner, Admin, Accountant, CA, Manager, GM or CEO can verify & approve a Factory GRN."))
            with transaction.atomic():
                now_ts = timezone.now()
                approver_label = (request.user.get_full_name() or request.user.username).strip()
                stamp = f"GRN Approved by {approver_label} ({now_ts.strftime('%d-%m-%y %H:%M')})"
                grn.approved_by = request.user
                grn.approved_at = now_ts
                grn.save(update_fields=["approved_by", "approved_at", "updated_at"])
                lot_nums = []
                for ln in (grn.line_items or []):
                    lid = ln.get("lot_id")
                    if lid:
                        lt = InventoryLot.objects.filter(company=membership.company, pk=lid).first()
                        if lt:
                            existing_notes = (lt.notes or "").strip()
                            if "GRN Approved by " not in existing_notes:
                                lt.notes = f"{existing_notes} | {stamp}".strip(" |") if existing_notes else stamp
                                lt.save(update_fields=["notes"])
                            lot_nums.append(lt.lot_number)
                AuditLog.objects.create(
                    company=membership.company, actor=request.user, action="GRN_VERIFIED_APPROVED",
                    entity_type="GoodsReceiptNote", entity_id=str(grn.id),
                    details={
                        "number": grn.number, "challan_no": grn.challan_no,
                        "approved_by": approver_label, "lots": lot_nums,
                    },
                )
            return JsonResponse(_serialize_grn(grn))
        if "status" in payload:
            st = str(payload["status"]).upper()
            if st not in GoodsReceiptNote.Status.values:
                raise ValidationError("Invalid GRN status.")
            grn.status = st
        if "converted_voucher_id" in payload:
            cv_id = payload.get("converted_voucher_id")
            if cv_id:
                grn.converted_voucher = Voucher.objects.get(company=membership.company, pk=int(cv_id))
            else:
                grn.converted_voucher = None
        if "challan_no" in payload:
            grn.challan_no = str(payload["challan_no"] or "").strip()[:80]
        if "challan_date" in payload:
            cd_raw = str(payload["challan_date"] or "").strip()
            grn.challan_date = date.fromisoformat(cd_raw[:10]) if cd_raw else None
        if "vehicle_lr_no" in payload:
            grn.vehicle_lr_no = str(payload["vehicle_lr_no"] or "").strip()[:120]
        if "remarks" in payload:
            grn.remarks = str(payload["remarks"] or "").strip()[:500]
        grn.save()
        return JsonResponse(_serialize_grn(grn))
    except GoodsReceiptNote.DoesNotExist:
        return JsonResponse({"error": "GRN not found."}, status=404)
    except (Membership.DoesNotExist, Voucher.DoesNotExist, ValueError, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


def _serialize_proforma(p):
    return {
        "id": p.id,
        "company_id": p.company_id,
        "number": p.number,
        "date": str(p.date),
        "due_date": str(p.due_date) if p.due_date else "",
        "party_id": p.party_id,
        "party": p.party.name if p.party_id else "",
        "party_name": p.party.name if p.party_id else "",
        "cost_centre_id": p.cost_centre_id,
        "payment_mode": p.payment_mode,
        "tax_rate": str(p.tax_rate),
        "tax_type": p.tax_type,
        "narration": p.narration,
        "line_items": p.line_items or [],
        "base_amount": str(p.base_amount),
        "tax_amount": str(p.tax_amount),
        "gross_amount": str(p.gross_amount),
        "status": p.status,
        "converted_voucher_id": p.converted_voucher_id,
        "converted_voucher_number": p.converted_voucher.number if p.converted_voucher_id else "",
        "converted_voucher_status": p.converted_voucher.status if p.converted_voucher_id else "",
        "converted_dispatch_status": (p.converted_voucher.metadata or {}).get("dispatch_status", "") if p.converted_voucher_id else "",
        "created_at": p.created_at.isoformat() if p.created_at else "",
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def proformas(request, company_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not (_has_module_access(membership, "selling") or _has_module_access(membership, "production") or _has_module_access(membership, "approvals")):
        return _error(PermissionDenied("Your role does not have access to proforma invoices."))

    if request.method == "GET":
        qs = ProformaInvoice.objects.filter(company=membership.company).select_related("party", "converted_voucher").order_by("-date", "-id")
        if membership.role == Membership.Role.STAFF and membership.default_cost_centre_id:
            qs = qs.filter(cost_centre_id=membership.default_cost_centre_id)
        return Response([_serialize_proforma(p) for p in qs])

    data = request.data or {}
    from datetime import date as _dt_date
    from decimal import Decimal as _Dec, InvalidOperation as _InvOp

    try:
        party = Party.objects.get(pk=data.get("party_id"), company=membership.company, active=True)
    except (Party.DoesNotExist, ValueError, TypeError):
        return _error(ValidationError("Select a valid customer from this company."))

    cc_id = data.get("cost_centre_id")
    if membership.role == Membership.Role.STAFF:
        if not membership.default_cost_centre_id:
            return _error(ValidationError("Staff membership has no assigned cost centre."))
        cost_centre = membership.default_cost_centre
    elif cc_id:
        try:
            cost_centre = CostCentre.objects.get(pk=cc_id, company=membership.company)
        except (CostCentre.DoesNotExist, ValueError, TypeError):
            return _error(ValidationError("Select a valid cost centre from this company."))
    else:
        cost_centre = CostCentre.objects.filter(company=membership.company).first()
        if not cost_centre:
            return _error(ValidationError("No cost centre configured for this company."))

    pi_date_raw = str(data.get("date") or _dt_date.today()).strip()
    try:
        pi_date = _dt_date.fromisoformat(pi_date_raw)
    except ValueError:
        return _error(ValidationError("Proforma date must be a valid YYYY-MM-DD date."))
    due_date_raw = str(data.get("due_date") or "").strip()
    if due_date_raw:
        try:
            due_date = _dt_date.fromisoformat(due_date_raw)
        except ValueError:
            return _error(ValidationError("Due date must be a valid YYYY-MM-DD date."))
    else:
        due_date = None

    try:
        tax_rate = _Dec(str(data.get("tax_rate") or "18"))
        base_amount = _Dec(str(data.get("base_amount") or "0.00"))
        tax_amount = _Dec(str(data.get("tax_amount") or "0.00"))
        gross_amount = _Dec(str(data.get("gross_amount") or "0.00"))
    except (_InvOp, ValueError, TypeError):
        return _error(ValidationError("Proforma amounts and tax rate must be valid numbers."))
    if not all(v.is_finite() for v in (tax_rate, base_amount, tax_amount, gross_amount)):
        return _error(ValidationError("Proforma amounts and tax rate must be finite numbers."))
    if tax_rate < 0 or tax_rate > 100 or base_amount < 0 or tax_amount < 0 or gross_amount < 0:
        return _error(ValidationError("Proforma amounts cannot be negative and tax rate must be between 0 and 100."))

    with transaction.atomic():
        Company.objects.select_for_update().get(pk=membership.company_id)
        existing_nums = ProformaInvoice.objects.filter(company=membership.company).values_list("number", flat=True)
        max_num = 0
        for n_str in existing_nums:
            m = re.match(r"^PI-(\d+)$", str(n_str or "").strip(), re.IGNORECASE)
            if m:
                max_num = max(max_num, int(m.group(1)))
        next_num = max_num + 1
        number = str(data.get("number") or f"PI-{next_num:04d}").strip()
        while ProformaInvoice.objects.filter(company=membership.company, number=number).exists():
            next_num += 1
            number = f"PI-{next_num:04d}"

        pi = ProformaInvoice.objects.create(
            company=membership.company,
            number=number,
            date=pi_date,
            due_date=due_date,
            party=party,
            cost_centre=cost_centre,
            payment_mode=data.get("payment_mode") or "CREDIT",
            tax_rate=tax_rate,
            tax_type=data.get("tax_type") or "CGST_SGST",
            narration=data.get("narration") or "",
            line_items=data.get("line_items") or [],
            base_amount=base_amount,
            tax_amount=tax_amount,
            gross_amount=gross_amount,
            status=ProformaInvoice.Status.OPEN,
            created_by=request.user,
        )
    return Response(_serialize_proforma(pi), status=201)


@api_view(["PATCH", "PUT", "DELETE"])
@permission_classes([IsAuthenticated])
def proforma_detail(request, company_id, proforma_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not (_has_module_access(membership, "selling") or _has_module_access(membership, "production") or _has_module_access(membership, "approvals")):
        return _error(PermissionDenied("Your role does not have access to proforma invoices."))

    try:
        pi = ProformaInvoice.objects.select_related("party").get(id=proforma_id, company=membership.company)
    except ProformaInvoice.DoesNotExist:
        return Response({"detail": "Proforma invoice not found."}, status=404)

    if membership.role == Membership.Role.STAFF and membership.default_cost_centre_id and pi.cost_centre_id != membership.default_cost_centre_id:
        return _error(PermissionDenied("Your assigned cost centre is locked."))

    if request.method == "DELETE":
        pi.delete()
        return Response(status=204)

    prev_status = pi.status
    data = request.data or {}
    from decimal import Decimal as _Dec, InvalidOperation as _InvOp
    if "status" in data and str(data["status"]).upper() == ProformaInvoice.Status.APPROVED:
        if not (_has_module_access(membership, "approvals") or membership.role in {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.MANAGER, Membership.Role.GM, Membership.Role.CEO, Membership.Role.CA, Membership.Role.ACCOUNTANT}):
            return _error(PermissionDenied("Only Admin, Manager, Accountant or CA can approve a Proforma Invoice."))
    if "status" in data and data["status"] not in ProformaInvoice.Status.values:
        return _error(ValidationError(f"Invalid Proforma status '{data['status']}'."))
    for field in ("payment_mode", "tax_type", "narration", "status"):
        if field in data:
            setattr(pi, field, data[field])
    if "date" in data and data["date"]:
        try:
            pi.date = date.fromisoformat(str(data["date"]).strip())
        except ValueError:
            return _error(ValidationError("Proforma date must be a valid YYYY-MM-DD date."))
    if "due_date" in data:
        dd_raw = str(data["due_date"] or "").strip()
        if dd_raw:
            try:
                pi.due_date = date.fromisoformat(dd_raw)
            except ValueError:
                return _error(ValidationError("Due date must be a valid YYYY-MM-DD date."))
        else:
            pi.due_date = None
    if "party_id" in data and data["party_id"]:
        try:
            pi.party = Party.objects.get(pk=data["party_id"], company=membership.company, active=True)
        except (Party.DoesNotExist, ValueError, TypeError):
            return _error(ValidationError("Select a valid customer from this company."))
    if "cost_centre_id" in data and data["cost_centre_id"]:
        try:
            next_cc_id = int(data["cost_centre_id"])
        except (ValueError, TypeError):
            return _error(ValidationError("Select a valid cost centre from this company."))
        if membership.role == Membership.Role.STAFF and membership.default_cost_centre_id and next_cc_id != membership.default_cost_centre_id:
            return _error(PermissionDenied("Your assigned cost centre is locked."))
        try:
            pi.cost_centre = CostCentre.objects.get(pk=next_cc_id, company=membership.company)
        except (CostCentre.DoesNotExist, ValueError, TypeError):
            return _error(ValidationError("Select a valid cost centre from this company."))
    if "line_items" in data:
        pi.line_items = data["line_items"]
    for dec_field in ("tax_rate", "base_amount", "tax_amount", "gross_amount"):
        if dec_field in data:
            try:
                val = _Dec(str(data[dec_field] or "0"))
            except (_InvOp, ValueError, TypeError):
                return _error(ValidationError("Proforma amounts and tax rate must be valid numbers."))
            if not val.is_finite() or val < 0 or (dec_field == "tax_rate" and val > 100):
                return _error(ValidationError("Proforma amounts must be finite non-negative numbers (tax rate 0–100)."))
            setattr(pi, dec_field, val)
    if "converted_voucher_id" in data:
        cv_id = data["converted_voucher_id"]
        if cv_id:
            try:
                cv = Voucher.objects.get(pk=cv_id, company=membership.company)
            except (Voucher.DoesNotExist, ValueError, TypeError):
                return _error(ValidationError("Converted voucher must belong to this company."))
            pi.converted_voucher = cv
        else:
            pi.converted_voucher = None
    pi.save()
    if prev_status != ProformaInvoice.Status.APPROVED and pi.status == ProformaInvoice.Status.APPROVED:
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="PROFORMA_APPROVED",
            entity_type="ProformaInvoice", entity_id=str(pi.pk),
            details={"number": pi.number, "party": pi.party.name, "gross_amount": str(pi.gross_amount)},
        )
    return Response(_serialize_proforma(pi))


def _has_crm_access(membership):
    if membership.role in {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.CA, Membership.Role.ACCOUNTANT, Membership.Role.CEO, Membership.Role.GM, Membership.Role.MANAGER}:
        return True
    if _has_module_access(membership, "crm"):
        return True
    if membership.role == Membership.Role.STAFF and membership.default_cost_centre and membership.default_cost_centre.code in {"TRADING", "HO"}:
        return True
    return False


def _serialize_crm_lead(lead, include_activities=False):
    out = {
        "id": lead.id,
        "lead_no": lead.lead_no,
        "name": lead.name,
        "contact_person": lead.contact_person,
        "phone": lead.phone,
        "email": lead.email,
        "city": lead.city,
        "state": lead.state,
        "address": lead.address,
        "gstin": lead.gstin,
        "source": lead.source,
        "source_ref": lead.source_ref,
        "product_interest": lead.product_interest,
        "estimated_value": str(lead.estimated_value),
        "status": lead.status,
        "priority": lead.priority,
        "next_followup_date": lead.next_followup_date.isoformat() if lead.next_followup_date else "",
        "assigned_to": lead.assigned_to.username if lead.assigned_to_id else "",
        "notes": lead.notes,
        "converted_party_id": lead.converted_party_id,
        "converted_party_name": lead.converted_party.name if lead.converted_party_id else "",
        "converted_proforma_id": lead.converted_proforma_id,
        "converted_proforma_number": lead.converted_proforma.number if lead.converted_proforma_id else "",
        "created_by": lead.created_by.username if lead.created_by_id else "",
        "created_at": lead.created_at.isoformat() if lead.created_at else "",
        "updated_at": lead.updated_at.isoformat() if lead.updated_at else "",
    }
    if include_activities:
        out["activities"] = [
            {
                "id": act.id,
                "activity_type": act.activity_type,
                "summary": act.summary,
                "created_by": act.created_by.username if act.created_by_id else "",
                "created_at": act.created_at.isoformat() if act.created_at else "",
            }
            for act in lead.activities.select_related("created_by").all()[:50]
        ]
    return out


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def crm_leads(request, company_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not _has_crm_access(membership):
        return _error(PermissionDenied("Your role does not have access to CRM."))

    if request.method == "GET":
        qs = CrmLead.objects.filter(company=membership.company).select_related(
            "assigned_to", "created_by", "converted_party", "converted_proforma"
        )
        status_f = str(request.GET.get("status") or "").strip().upper()
        if status_f and status_f != "ALL":
            qs = qs.filter(status=status_f)
        source_f = str(request.GET.get("source") or "").strip()
        if source_f and source_f.upper() != "ALL":
            qs = qs.filter(source__iexact=source_f)
        q = str(request.GET.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(lead_no__icontains=q) | Q(name__icontains=q) | Q(contact_person__icontains=q)
                | Q(phone__icontains=q) | Q(email__icontains=q) | Q(source__icontains=q)
                | Q(source_ref__icontains=q) | Q(product_interest__icontains=q) | Q(city__icontains=q)
            )
        followup_f = str(request.GET.get("followup") or "").strip().lower()
        today_dt = date.today()
        if followup_f == "today":
            qs = qs.filter(next_followup_date=today_dt).exclude(status__in=["WON", "LOST"])
        elif followup_f == "overdue":
            qs = qs.filter(next_followup_date__lt=today_dt).exclude(status__in=["WON", "LOST"])
        return Response([_serialize_crm_lead(lead) for lead in qs])

    data = _json(request)
    name = str(data.get("name") or "").strip()[:180]
    if not name:
        return _error(ValidationError("Lead / Company name is required."))
    raw_val = data.get("estimated_value", "0")
    try:
        est_val = Decimal(str(raw_val or "0")).quantize(Decimal("0.01"))
    except (ValueError, TypeError, InvalidOperation):
        return _error(ValidationError("Estimated value must be a valid number."))
    if not est_val.is_finite() or est_val < 0:
        return _error(ValidationError("Estimated value must be finite and non-negative."))
    fu_raw = str(data.get("next_followup_date") or "").strip()
    fu_date = None
    if fu_raw:
        try:
            fu_date = date.fromisoformat(fu_raw)
        except ValueError:
            return _error(ValidationError("Follow-up date must be YYYY-MM-DD."))
    source = str(data.get("source") or "IndiaMART").strip()[:60] or "Other"
    status_val = str(data.get("status") or CrmLead.Status.NEW).strip().upper()
    if status_val not in set(CrmLead.Status.values):
        status_val = CrmLead.Status.NEW
    prio_val = str(data.get("priority") or CrmLead.Priority.MEDIUM).strip().upper()
    if prio_val not in set(CrmLead.Priority.values):
        prio_val = CrmLead.Priority.MEDIUM

    with transaction.atomic():
        Company.objects.select_for_update().get(pk=membership.company_id)
        max_n = 0
        for ln in CrmLead.objects.filter(company=membership.company).values_list("lead_no", flat=True):
            if ln and ln.startswith("LEAD-"):
                try:
                    max_n = max(max_n, int(ln.split("-", 1)[1]))
                except (ValueError, IndexError):
                    pass
        lead_no = f"LEAD-{max_n + 1:04d}"
        lead = CrmLead.objects.create(
            company=membership.company,
            lead_no=lead_no,
            name=name,
            contact_person=str(data.get("contact_person") or "").strip()[:120],
            phone=str(data.get("phone") or "").strip()[:40],
            email=str(data.get("email") or "").strip()[:254],
            city=str(data.get("city") or "").strip()[:80],
            state=str(data.get("state") or "").strip()[:80],
            address=str(data.get("address") or "").strip()[:320],
            gstin=str(data.get("gstin") or "").strip().upper()[:32],
            source=source,
            source_ref=str(data.get("source_ref") or "").strip()[:120],
            product_interest=str(data.get("product_interest") or "").strip()[:240],
            estimated_value=est_val,
            status=status_val,
            priority=prio_val,
            next_followup_date=fu_date,
            assigned_to=request.user,
            notes=str(data.get("notes") or "").strip(),
            created_by=request.user,
        )
        feats = _normalize_company_features(membership.company.features)
        sources = list(feats.get("crm_sources") or [])
        if source.lower() not in {s.lower() for s in sources} and len(sources) < 40:
            sources.append(source)
            feats["crm_sources"] = sources
            membership.company.features = feats
            membership.company.save(update_fields=["features"])
        CrmActivity.objects.create(
            company=membership.company,
            lead=lead,
            activity_type=CrmActivity.ActivityType.NOTE,
            summary=f"Lead created from {source}" + (f" (Ref: {lead.source_ref})" if lead.source_ref else ""),
            created_by=request.user,
        )
    return Response(_serialize_crm_lead(lead, include_activities=True), status=201)


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def crm_lead_detail(request, company_id, lead_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not _has_crm_access(membership):
        return _error(PermissionDenied("Your role does not have access to CRM."))
    try:
        lead = CrmLead.objects.select_related(
            "assigned_to", "created_by", "converted_party", "converted_proforma"
        ).get(company=membership.company, pk=lead_id)
    except CrmLead.DoesNotExist:
        return Response({"detail": "Lead not found."}, status=404)

    if request.method == "GET":
        return Response(_serialize_crm_lead(lead, include_activities=True))

    if request.method == "DELETE":
        if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.MANAGER, Membership.Role.GM, Membership.Role.CEO}:
            return _error(PermissionDenied("Only managers or admins can delete CRM leads."))
        lead.delete()
        return Response({"deleted": True})

    data = _json(request)
    old_status = lead.status
    for field, max_len in (
        ("name", 180), ("contact_person", 120), ("phone", 40), ("email", 254),
        ("city", 80), ("state", 80), ("address", 320), ("gstin", 32),
        ("source", 60), ("source_ref", 120), ("product_interest", 240),
    ):
        if field in data:
            val = str(data.get(field) or "").strip()[:max_len]
            if field == "gstin":
                val = val.upper()
            if field == "name" and not val:
                return _error(ValidationError("Lead name cannot be empty."))
            setattr(lead, field, val)
    if "notes" in data:
        lead.notes = str(data.get("notes") or "").strip()
    if "estimated_value" in data:
        try:
            est_val = Decimal(str(data.get("estimated_value") or "0")).quantize(Decimal("0.01"))
        except (ValueError, TypeError, InvalidOperation):
            return _error(ValidationError("Estimated value must be a valid number."))
        if not est_val.is_finite() or est_val < 0:
            return _error(ValidationError("Estimated value must be finite and non-negative."))
        lead.estimated_value = est_val
    if "status" in data:
        st = str(data.get("status") or "").strip().upper()
        if st in set(CrmLead.Status.values):
            lead.status = st
    if "priority" in data:
        pr = str(data.get("priority") or "").strip().upper()
        if pr in set(CrmLead.Priority.values):
            lead.priority = pr
    if "next_followup_date" in data:
        fu_raw = str(data.get("next_followup_date") or "").strip()
        if not fu_raw:
            lead.next_followup_date = None
        else:
            try:
                lead.next_followup_date = date.fromisoformat(fu_raw)
            except ValueError:
                return _error(ValidationError("Follow-up date must be YYYY-MM-DD."))
    lead.save()
    if lead.status != old_status:
        CrmActivity.objects.create(
            company=membership.company,
            lead=lead,
            activity_type=CrmActivity.ActivityType.STAGE_CHANGE,
            summary=f"Stage changed: {old_status} → {lead.status}",
            created_by=request.user,
        )
    return Response(_serialize_crm_lead(lead, include_activities=True))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def crm_lead_activities(request, company_id, lead_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not _has_crm_access(membership):
        return _error(PermissionDenied("Your role does not have access to CRM."))
    try:
        lead = CrmLead.objects.get(company=membership.company, pk=lead_id)
    except CrmLead.DoesNotExist:
        return Response({"detail": "Lead not found."}, status=404)
    data = _json(request)
    act_type = str(data.get("activity_type") or CrmActivity.ActivityType.NOTE).strip().upper()
    if act_type not in set(CrmActivity.ActivityType.values):
        act_type = CrmActivity.ActivityType.NOTE
    summary = str(data.get("summary") or "").strip()[:500]
    if not summary:
        return _error(ValidationError("Activity summary is required."))
    CrmActivity.objects.create(
        company=membership.company,
        lead=lead,
        activity_type=act_type,
        summary=summary,
        created_by=request.user,
    )
    update_fields = ["updated_at"]
    if "next_followup_date" in data:
        fu_raw = str(data.get("next_followup_date") or "").strip()
        if not fu_raw:
            lead.next_followup_date = None
        else:
            try:
                lead.next_followup_date = date.fromisoformat(fu_raw)
            except ValueError:
                return _error(ValidationError("Follow-up date must be YYYY-MM-DD."))
        update_fields.append("next_followup_date")
    if data.get("status"):
        st = str(data.get("status")).strip().upper()
        if st in set(CrmLead.Status.values) and st != lead.status:
            old_st = lead.status
            lead.status = st
            update_fields.append("status")
            CrmActivity.objects.create(
                company=membership.company,
                lead=lead,
                activity_type=CrmActivity.ActivityType.STAGE_CHANGE,
                summary=f"Stage changed: {old_st} → {st}",
                created_by=request.user,
            )
    if act_type in {"CALL", "WHATSAPP", "EMAIL", "VISIT"} and lead.status == CrmLead.Status.NEW:
        lead.status = CrmLead.Status.CONTACTED
        if "status" not in update_fields:
            update_fields.append("status")
    lead.save(update_fields=update_fields)
    lead.refresh_from_db()
    return Response(_serialize_crm_lead(lead, include_activities=True), status=201)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def crm_lead_convert(request, company_id, lead_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not _has_crm_access(membership):
        return _error(PermissionDenied("Your role does not have access to CRM."))
    try:
        with transaction.atomic():
            lead = CrmLead.objects.select_for_update().get(company=membership.company, pk=lead_id)
            if lead.converted_party_id:
                party = lead.converted_party
                created_new = False
            else:
                party = None
                if lead.gstin:
                    party = Party.objects.filter(company=membership.company, party_type=Party.PartyType.CUSTOMER, tax_id__iexact=lead.gstin).first()
                if not party:
                    party = Party.objects.filter(company=membership.company, party_type=Party.PartyType.CUSTOMER, name__iexact=lead.name).first()
                if party:
                    created_new = False
                else:
                    party = Party.objects.create(
                        company=membership.company,
                        party_type=Party.PartyType.CUSTOMER,
                        name=lead.name,
                        contact_person=lead.contact_person or "",
                        phone=lead.phone or "",
                        email=lead.email or "",
                        city=lead.city or "",
                        state=lead.state or "",
                        address=lead.address or "",
                        tax_id=lead.gstin or "",
                        entity_type="B2B" if lead.gstin else "INDIVIDUAL",
                        gst_category="REGISTERED_REGULAR" if lead.gstin else "UNREGISTERED",
                    )
                    created_new = True
                old_status = lead.status
                lead.converted_party = party
                lead.status = CrmLead.Status.WON
                lead.save(update_fields=["converted_party", "status", "updated_at"])
                CrmActivity.objects.create(
                    company=membership.company,
                    lead=lead,
                    activity_type=CrmActivity.ActivityType.STAGE_CHANGE,
                    summary=f"Converted to Customer '{party.name}' ({'New' if created_new else 'Linked existing'}) · {old_status} → WON",
                    created_by=request.user,
                )
        return Response({
            "party_id": party.id,
            "party_name": party.name,
            "created_new": created_new,
            "lead": _serialize_crm_lead(lead, include_activities=True),
        })
    except CrmLead.DoesNotExist:
        return Response({"detail": "Lead not found."}, status=404)


def _compute_monthly_book_map(company, month_str):
    """Compute Opening, Inward, Outward, Closing from StockMovement for YYYY-MM."""
    import calendar
    y_s, m_s = month_str.split("-", 1)
    y, m = int(y_s), int(m_s)
    start_dt = date(y, m, 1)
    end_dt = date(y, m, calendar.monthrange(y, m)[1])
    book = {}
    mvs = StockMovement.objects.filter(company=company).select_related("lot", "voucher")
    for mv in mvs:
        iid = mv.lot.item_id
        rec = book.setdefault(iid, {
            "opening": Decimal("0.000"),
            "inward": Decimal("0.000"),
            "outward": Decimal("0.000"),
            "closing": Decimal("0.000"),
        })
        mv_date = mv.voucher.voucher_date if mv.voucher_id else mv.lot.received_date
        qin = mv.quantity_in or Decimal("0.000")
        qout = mv.quantity_out or Decimal("0.000")
        if mv_date < start_dt:
            rec["opening"] += (qin - qout)
        elif mv_date <= end_dt:
            rec["inward"] += qin
            rec["outward"] += qout
    for rec in book.values():
        rec["closing"] = rec["opening"] + rec["inward"] - rec["outward"]
    return book


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def monthly_stock_counts(request, company_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not any(_has_module_access(membership, m) for m in ("stock", "stock_ledger", "production", "reports")):
        return _error(PermissionDenied("Your role does not have stock audit access."))

    if request.method == "GET":
        month_str = str(request.GET.get("month") or date.today().strftime("%Y-%m")).strip()
        try:
            parts = month_str.split("-")
            if len(parts) != 2 or not (1 <= int(parts[1]) <= 12):
                raise ValueError()
        except ValueError:
            return _error(ValidationError("Month must be in YYYY-MM format."))
        book_map = _compute_monthly_book_map(membership.company, month_str)
        saved_map = {
            c.item_id: c
            for c in MonthlyStockCount.objects.filter(company=membership.company, month=month_str).select_related("counted_by")
        }
        items_qs = InventoryItem.objects.filter(company=membership.company).order_by("sku")
        rows = []
        for it in items_qs:
            b = book_map.get(it.id, {
                "opening": Decimal("0.000"), "inward": Decimal("0.000"),
                "outward": Decimal("0.000"), "closing": Decimal("0.000"),
            })
            sc = saved_map.get(it.id)
            phys = str(sc.physical_count) if (sc and sc.physical_count is not None) else ""
            var = str((sc.physical_count - b["closing"]).quantize(Decimal("0.001"))) if (sc and sc.physical_count is not None) else ""
            rows.append({
                "item_id": it.id,
                "sku": it.sku,
                "name": it.name,
                "category": it.category,
                "unit": it.unit,
                "opening": str(b["opening"].quantize(Decimal("0.001"))),
                "inward": str(b["inward"].quantize(Decimal("0.001"))),
                "outward": str(b["outward"].quantize(Decimal("0.001"))),
                "closing": str(b["closing"].quantize(Decimal("0.001"))),
                "physical_count": phys,
                "variance": var,
                "notes": sc.notes if sc else "",
                "counted_by": sc.counted_by.username if (sc and sc.counted_by_id) else "",
                "updated_at": sc.updated_at.isoformat() if (sc and sc.updated_at) else "",
            })
        return Response({"month": month_str, "rows": rows})

    data = _json(request)
    month_str = str(data.get("month") or "").strip()
    try:
        parts = month_str.split("-")
        if len(parts) != 2 or not (1 <= int(parts[1]) <= 12):
            raise ValueError()
    except ValueError:
        return _error(ValidationError("Month must be in YYYY-MM format."))
    counts = data.get("counts")
    if not isinstance(counts, list):
        return _error(ValidationError("Counts list is required."))
    book_map = _compute_monthly_book_map(membership.company, month_str)
    valid_items = {it.id: it for it in InventoryItem.objects.filter(company=membership.company)}
    saved = 0
    with transaction.atomic():
        for row in counts:
            if not isinstance(row, dict):
                continue
            iid = int(row.get("item_id") or 0)
            if iid not in valid_items:
                continue
            raw_phys = str(row.get("physical_count") if row.get("physical_count") is not None else "").strip()
            b = book_map.get(iid, {
                "opening": Decimal("0.000"), "inward": Decimal("0.000"),
                "outward": Decimal("0.000"), "closing": Decimal("0.000"),
            })
            if raw_phys == "":
                MonthlyStockCount.objects.filter(company=membership.company, month=month_str, item_id=iid).delete()
                continue
            try:
                phys = Decimal(raw_phys).quantize(Decimal("0.001"))
            except (ValueError, TypeError, InvalidOperation):
                return _error(ValidationError(f"Invalid physical count for {valid_items[iid].sku}."))
            if not phys.is_finite() or phys < 0:
                return _error(ValidationError(f"Physical count must be non-negative for {valid_items[iid].sku}."))
            var = (phys - b["closing"]).quantize(Decimal("0.001"))
            MonthlyStockCount.objects.update_or_create(
                company=membership.company, month=month_str, item_id=iid,
                defaults={
                    "book_opening": b["opening"].quantize(Decimal("0.001")),
                    "book_inward": b["inward"].quantize(Decimal("0.001")),
                    "book_outward": b["outward"].quantize(Decimal("0.001")),
                    "book_closing": b["closing"].quantize(Decimal("0.001")),
                    "physical_count": phys,
                    "variance": var,
                    "notes": str(row.get("notes") or "").strip()[:320],
                    "counted_by": request.user,
                },
            )
            saved += 1
    AuditLog.objects.create(
        company=membership.company, actor=request.user, action="MONTHLY_STOCK_COUNT_SAVED",
        entity_type="MonthlyStockCount", entity_id=month_str,
        details={"month": month_str, "items_saved": saved},
    )
    return Response({"month": month_str, "saved": saved})


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def jobwork_materials(request, company_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not any(_has_module_access(membership, m) for m in ("production", "stock", "stock_ledger")):
        return _error(PermissionDenied("Your role does not have Job Work material access."))

    def _build_payload():
        entries = list(
            JobWorkMaterialEntry.objects.filter(company=membership.company)
            .select_related("party", "created_by")
            .order_by("-date", "-id")
        )
        bal_map = {}
        for e in entries:
            key = (e.party_name.strip().lower(), e.item_name.strip().lower(), e.unit.strip().lower())
            rec = bal_map.setdefault(key, {
                "party_name": e.party_name,
                "item_name": e.item_name,
                "unit": e.unit,
                "inward": Decimal("0.000"),
                "dispatch": Decimal("0.000"),
                "wastage": Decimal("0.000"),
                "returned": Decimal("0.000"),
            })
            if e.entry_type == JobWorkMaterialEntry.EntryType.INWARD:
                rec["inward"] += e.quantity
            elif e.entry_type == JobWorkMaterialEntry.EntryType.DISPATCH:
                rec["dispatch"] += e.quantity
            elif e.entry_type == JobWorkMaterialEntry.EntryType.WASTAGE:
                rec["wastage"] += e.quantity
            elif e.entry_type == JobWorkMaterialEntry.EntryType.RETURN:
                rec["returned"] += e.quantity
        balances = [
            {
                "party_name": r["party_name"],
                "item_name": r["item_name"],
                "unit": r["unit"],
                "inward": str(r["inward"].quantize(Decimal("0.001"))),
                "dispatch": str(r["dispatch"].quantize(Decimal("0.001"))),
                "wastage": str(r["wastage"].quantize(Decimal("0.001"))),
                "returned": str(r["returned"].quantize(Decimal("0.001"))),
                "balance": str((r["inward"] - r["dispatch"] - r["wastage"] - r["returned"]).quantize(Decimal("0.001"))),
            }
            for r in sorted(bal_map.values(), key=lambda x: (x["party_name"].lower(), x["item_name"].lower()))
        ]
        return {
            "entries": [
                {
                    "id": e.id,
                    "entry_no": e.entry_no,
                    "date": e.date.isoformat(),
                    "entry_type": e.entry_type,
                    "party_id": e.party_id,
                    "party_name": e.party_name,
                    "challan_no": e.challan_no,
                    "item_name": e.item_name,
                    "unit": e.unit,
                    "quantity": str(e.quantity),
                    "lot_ref": e.lot_ref,
                    "notes": e.notes,
                    "created_by": e.created_by.username if e.created_by_id else "",
                }
                for e in entries
            ],
            "balances": balances,
        }

    if request.method == "GET":
        return Response(_build_payload())

    data = _json(request)
    party_name = str(data.get("party_name") or "").strip()[:180]
    item_name = str(data.get("item_name") or "").strip()[:180]
    unit = str(data.get("unit") or "Kg").strip()[:24] or "Kg"
    entry_type = str(data.get("entry_type") or JobWorkMaterialEntry.EntryType.INWARD).strip().upper()
    if entry_type not in set(JobWorkMaterialEntry.EntryType.values):
        return _error(ValidationError("Invalid entry type."))
    if not party_name or not item_name:
        return _error(ValidationError("Party name and Item name are required."))
    try:
        entry_date = date.fromisoformat(str(data.get("date") or date.today().isoformat()).strip())
    except ValueError:
        return _error(ValidationError("Date must be YYYY-MM-DD."))
    try:
        qty = Decimal(str(data.get("quantity") or "0")).quantize(Decimal("0.001"))
    except (ValueError, TypeError, InvalidOperation):
        return _error(ValidationError("Quantity must be a valid decimal."))
    if not qty.is_finite() or qty <= 0:
        return _error(ValidationError("Quantity must be greater than zero."))

    party_obj = None
    if data.get("party_id"):
        party_obj = Party.objects.filter(company=membership.company, pk=data["party_id"]).first()
        if party_obj and not party_name:
            party_name = party_obj.name

    with transaction.atomic():
        Company.objects.select_for_update().get(pk=membership.company_id)
        if entry_type != JobWorkMaterialEntry.EntryType.INWARD:
            prior = JobWorkMaterialEntry.objects.filter(
                company=membership.company,
                party_name__iexact=party_name,
                item_name__iexact=item_name,
                unit__iexact=unit,
            )
            cur_in = sum((e.quantity for e in prior if e.entry_type == JobWorkMaterialEntry.EntryType.INWARD), Decimal("0.000"))
            cur_out = sum((e.quantity for e in prior if e.entry_type != JobWorkMaterialEntry.EntryType.INWARD), Decimal("0.000"))
            bal = cur_in - cur_out
            if qty > bal:
                return _error(ValidationError(
                    f"Cannot record {qty} {unit} {entry_type}: only {bal} {unit} of '{item_name}' held for '{party_name}'."
                ))
        max_n = 0
        for en in JobWorkMaterialEntry.objects.filter(company=membership.company).values_list("entry_no", flat=True):
            if en and en.startswith("JWM-"):
                try:
                    max_n = max(max_n, int(en.split("-", 1)[1]))
                except (ValueError, IndexError):
                    pass
        entry_no = f"JWM-{max_n + 1:04d}"
        JobWorkMaterialEntry.objects.create(
            company=membership.company,
            entry_no=entry_no,
            date=entry_date,
            entry_type=entry_type,
            party=party_obj,
            party_name=party_name,
            challan_no=str(data.get("challan_no") or "").strip()[:80],
            item_name=item_name,
            unit=unit,
            quantity=qty,
            lot_ref=str(data.get("lot_ref") or "").strip()[:80],
            notes=str(data.get("notes") or "").strip()[:320],
            created_by=request.user,
        )
    return Response(_build_payload(), status=201)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def jobwork_material_detail(request, company_id, entry_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if membership.role not in {Membership.Role.ADMIN, Membership.Role.OWNER, Membership.Role.MANAGER, Membership.Role.GM, Membership.Role.CEO}:
        return _error(PermissionDenied("Only managers or admins can delete Job Work material entries."))
    entry = JobWorkMaterialEntry.objects.filter(company=membership.company, pk=entry_id).first()
    if not entry:
        return Response({"detail": "Entry not found."}, status=404)
    entry.delete()
    return Response({"deleted": True})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def aging_report(request, company_id):
    try:
        membership = _membership(request.user, company_id)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    if not any(_has_module_access(membership, m) for m in ("reports", "selling", "buying", "payments", "customers", "suppliers")):
        return _error(PermissionDenied("Your role does not have access to aging reports."))

    kind = str(request.GET.get("type") or "RECEIVABLE").strip().upper()
    v_type = "SAL" if kind == "RECEIVABLE" else "PUR"
    today_dt = date.today()
    qs = Voucher.objects.filter(
        company=membership.company,
        voucher_type=v_type,
        status=Voucher.Status.POSTED,
    ).exclude(payment_status="PAID").select_related("party").order_by("voucher_date", "id")
    if _is_factory_staff_only(membership):
        return _error(PermissionDenied("Aging reports are hidden for Factory Staff."))

    party_map = {}
    summary = {"b0_30": Decimal("0.00"), "b31_60": Decimal("0.00"), "b61_90": Decimal("0.00"), "b90_plus": Decimal("0.00"), "total": Decimal("0.00")}
    for v in qs.prefetch_related("incoming_allocations"):
        if v.number.startswith("TMP-") or "-SAL-" in v.number:
            continue
        gross = v.gross_amount or Decimal("0.00")
        alloc_sum = sum((a.allocated_amount for a in v.incoming_allocations.all()), Decimal("0.00"))
        amt = (gross - alloc_sum).quantize(Decimal("0.01"))
        if amt <= 0:
            continue
        due_raw = (v.metadata or {}).get("due_date") if isinstance(v.metadata, dict) else ""
        ref_dt = v.voucher_date
        if due_raw:
            try:
                ref_dt = date.fromisoformat(str(due_raw)[:10])
            except ValueError:
                ref_dt = v.voucher_date
        days_overdue = (today_dt - ref_dt).days
        if days_overdue <= 30:
            bucket = "b0_30"
        elif days_overdue <= 60:
            bucket = "b31_60"
        elif days_overdue <= 90:
            bucket = "b61_90"
        else:
            bucket = "b90_plus"
        summary[bucket] += amt
        summary["total"] += amt
        pk = v.party_id or 0
        rec = party_map.setdefault(pk, {
            "party_id": v.party_id,
            "party_name": v.party.name if v.party_id else "Unassigned",
            "phone": v.party.phone if v.party_id else "",
            "email": v.party.email if v.party_id else "",
            "b0_30": Decimal("0.00"),
            "b31_60": Decimal("0.00"),
            "b61_90": Decimal("0.00"),
            "b90_plus": Decimal("0.00"),
            "total": Decimal("0.00"),
            "invoices": [],
        })
        rec[bucket] += amt
        rec["total"] += amt
        rec["invoices"].append({
            "id": v.id,
            "number": v.number,
            "date": v.voucher_date.isoformat(),
            "due_date": ref_dt.isoformat(),
            "days_overdue": max(0, days_overdue),
            "amount": str(amt.quantize(Decimal("0.01"))),
            "bucket": bucket,
        })

    return Response({
        "type": kind,
        "as_of": today_dt.isoformat(),
        "summary": {k: str(v.quantize(Decimal("0.01"))) for k, v in summary.items()},
        "parties": [
            {
                "party_id": r["party_id"],
                "party_name": r["party_name"],
                "phone": r["phone"],
                "email": r["email"],
                "b0_30": str(r["b0_30"].quantize(Decimal("0.01"))),
                "b31_60": str(r["b31_60"].quantize(Decimal("0.01"))),
                "b61_90": str(r["b61_90"].quantize(Decimal("0.01"))),
                "b90_plus": str(r["b90_plus"].quantize(Decimal("0.01"))),
                "total": str(r["total"].quantize(Decimal("0.01"))),
                "invoices": r["invoices"],
            }
            for r in sorted(party_map.values(), key=lambda x: -x["total"])
        ],
    })


# ---------------------------------------------------------------------------
# Phase 1 (Universal Core): Loans & Borrowed Funds Tracker + Document Queries
# ---------------------------------------------------------------------------

def _serialize_loan(loan):
    repayments = list(loan.repayments.select_related("voucher").order_by("-payment_date", "-id"))
    principal_repaid = sum((r.principal_paid for r in repayments), Decimal("0.00"))
    interest_paid = sum((r.interest_paid for r in repayments), Decimal("0.00"))
    outstanding = max(Decimal("0.00"), (loan.principal_amount - principal_repaid).quantize(Decimal("0.01")))
    return {
        "id": loan.id,
        "loan_code": loan.loan_code,
        "lender_name": loan.lender_name,
        "loan_type": loan.loan_type,
        "loan_type_label": loan.get_loan_type_display(),
        "principal_amount": str(loan.principal_amount.quantize(Decimal("0.01"))),
        "principal_repaid": str(principal_repaid.quantize(Decimal("0.01"))),
        "interest_paid": str(interest_paid.quantize(Decimal("0.01"))),
        "outstanding": str(outstanding),
        "interest_rate": str(loan.interest_rate.quantize(Decimal("0.01"))),
        "start_date": loan.start_date.isoformat(),
        "due_date": loan.due_date.isoformat() if loan.due_date else "",
        "status": loan.status,
        "notes": loan.notes,
        "received_voucher_no": loan.received_voucher.number if loan.received_voucher else "",
        "repayments": [
            {
                "id": r.id,
                "payment_date": r.payment_date.isoformat(),
                "principal_paid": str(r.principal_paid.quantize(Decimal("0.01"))),
                "interest_paid": str(r.interest_paid.quantize(Decimal("0.01"))),
                "total_paid": str((r.principal_paid + r.interest_paid).quantize(Decimal("0.01"))),
                "bank_account_code": r.bank_account_code,
                "payment_ref": r.payment_ref,
                "notes": r.notes,
                "voucher_no": r.voucher.number if r.voucher else "",
            }
            for r in repayments
        ],
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def company_loans(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if _is_factory_staff_only(membership):
            return _error(PermissionDenied("Factory staff cannot access Loans & Borrowed Funds."))
        if not (
            _has_module_access(membership, "capital")
            or _has_module_access(membership, "reports")
            or _has_module_access(membership, "payments")
        ):
            return _error(PermissionDenied("You do not have access to Loans & Borrowed Funds."))

        if request.method == "GET":
            loans = list(
                CompanyLoan.objects.filter(company=membership.company)
                .select_related("received_voucher")
                .prefetch_related("repayments__voucher")
            )
            serialized = [_serialize_loan(ln) for ln in loans]
            total_borrowed = sum((Decimal(x["principal_amount"]) for x in serialized), Decimal("0.00"))
            total_repaid = sum((Decimal(x["principal_repaid"]) for x in serialized), Decimal("0.00"))
            total_interest = sum((Decimal(x["interest_paid"]) for x in serialized), Decimal("0.00"))
            total_outstanding = sum((Decimal(x["outstanding"]) for x in serialized), Decimal("0.00"))
            return Response({
                "loans": serialized,
                "summary": {
                    "total_borrowed": str(total_borrowed.quantize(Decimal("0.01"))),
                    "total_repaid": str(total_repaid.quantize(Decimal("0.01"))),
                    "total_interest": str(total_interest.quantize(Decimal("0.01"))),
                    "total_outstanding": str(total_outstanding.quantize(Decimal("0.01"))),
                    "active_count": sum(1 for x in serialized if x["status"] == CompanyLoan.Status.ACTIVE),
                },
            })

        if not _has_module_access(membership, "capital"):
            return _error(PermissionDenied("Your role does not have Capital / Loans write permission."))
        if membership.role == Membership.Role.STAFF:
            return _error(PermissionDenied("Staff cannot post loan entries to the General Ledger."))
        payload = _json(request)
        lender_name = str(payload.get("lender_name", "")).strip()
        if not lender_name:
            raise ValidationError("Lender name is required.")
        loan_type = str(payload.get("loan_type", CompanyLoan.LoanType.BANK_LOAN)).strip().upper()
        if loan_type not in dict(CompanyLoan.LoanType.choices):
            loan_type = CompanyLoan.LoanType.OTHER
        principal = Decimal(str(payload.get("principal_amount", "0"))).quantize(Decimal("0.01"))
        if not principal.is_finite() or principal <= 0:
            raise ValidationError("Principal amount must be greater than zero.")
        interest_rate = Decimal(str(payload.get("interest_rate") or "0")).quantize(Decimal("0.01"))
        if not interest_rate.is_finite() or interest_rate < 0 or interest_rate > 100:
            raise ValidationError("Interest rate must be between 0 and 100.")
        start_dt = date.fromisoformat(str(payload.get("start_date") or date.today().isoformat())[:10])
        due_raw = str(payload.get("due_date") or "").strip()
        due_dt = date.fromisoformat(due_raw[:10]) if due_raw else None
        bank_code = str(payload.get("bank_account_code") or "1000").strip()
        notes = str(payload.get("notes") or "").strip()[:400]
        post_to_gl = bool(payload.get("post_to_gl", True))

        with transaction.atomic():
            _check_fiscal_year(membership.company, start_dt)
            existing_codes = CompanyLoan.objects.filter(company=membership.company).values_list("loan_code", flat=True)
            max_num = 0
            for c in existing_codes:
                if c.startswith("LN-"):
                    tail = c[3:]
                    if tail.isdigit():
                        max_num = max(max_num, int(tail))
            loan_code = f"LN-{max_num + 1:04d}"

            rec_voucher = None
            if post_to_gl:
                bank_acc = Account.objects.filter(company=membership.company, code=bank_code, is_cash_or_bank=True, active=True).first()
                if not bank_acc:
                    raise ValidationError(f"Cash / Bank account '{bank_code}' not found in this company.")
                if bank_acc.is_restricted and not can_view_restricted_banks(membership):
                    raise PermissionDenied("Your role cannot post to a restricted bank account.")
                loan_acc, _ = Account.objects.get_or_create(
                    company=membership.company,
                    code="2000",
                    defaults={"name": "Loans Payable", "account_type": Account.AccountType.LIABILITY, "is_cash_or_bank": False, "active": True},
                )
                cc = _cost_centre_for(membership, payload.get("cost_centre") or "HO")
                draft = create_draft(
                    company=membership.company,
                    actor=request.user,
                    voucher_type=Voucher.VoucherType.RECEIPT,
                    voucher_date=start_dt,
                    cost_centre=cc,
                    narration=f"Loan received [{loan_code}] from {lender_name} ({loan_type}){' — ' + notes if notes else ''}",
                    gross_amount=principal,
                    base_amount=principal,
                    payment_status="PAID",
                    metadata={"loan_code": loan_code, "lender_name": lender_name, "loan_type": loan_type},
                    lines=[
                        {"account_code": bank_acc.code, "debit": str(principal), "credit": "0.00", "description": f"Loan received from {lender_name}"},
                        {"account_code": loan_acc.code, "debit": "0.00", "credit": str(principal), "description": f"Loan payable — {loan_code} ({lender_name})"},
                    ],
                )
                rec_voucher = post_voucher(voucher_id=draft.id, actor=request.user)

            loan = CompanyLoan.objects.create(
                company=membership.company,
                loan_code=loan_code,
                lender_name=lender_name,
                loan_type=loan_type,
                principal_amount=principal,
                interest_rate=interest_rate,
                start_date=start_dt,
                due_date=due_dt,
                status=CompanyLoan.Status.ACTIVE,
                notes=notes,
                received_voucher=rec_voucher,
                created_by=request.user,
            )
            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="LOAN_CREATED",
                entity_type="CompanyLoan", entity_id=str(loan.pk),
                details={"loan_code": loan_code, "lender_name": lender_name, "principal": str(principal), "posted": bool(rec_voucher)},
            )
        return Response(_serialize_loan(loan), status=201)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (CostCentre.DoesNotExist, ValueError, TypeError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def company_loan_repay(request, company_id, loan_id):
    try:
        membership = _membership(request.user, company_id)
        if _is_factory_staff_only(membership):
            return _error(PermissionDenied("Factory staff cannot post loan repayments."))
        if not _has_module_access(membership, "capital") or membership.role == Membership.Role.STAFF:
            return _error(PermissionDenied("Your role does not have permission to repay loans."))

        payload = _json(request)
        principal_paid = Decimal(str(payload.get("principal_paid") or "0")).quantize(Decimal("0.01"))
        interest_paid = Decimal(str(payload.get("interest_paid") or "0")).quantize(Decimal("0.01"))
        if not principal_paid.is_finite() or not interest_paid.is_finite():
            raise ValidationError("Repayment amounts must be valid numbers.")
        if principal_paid < 0 or interest_paid < 0 or (principal_paid + interest_paid) <= 0:
            raise ValidationError("Enter a positive principal and/or interest repayment amount.")
        pay_dt = date.fromisoformat(str(payload.get("payment_date") or date.today().isoformat())[:10])
        bank_code = str(payload.get("bank_account_code") or "1000").strip()
        payment_ref = str(payload.get("payment_ref") or "").strip()[:120]
        notes = str(payload.get("notes") or "").strip()[:320]
        total_out = (principal_paid + interest_paid).quantize(Decimal("0.01"))

        with transaction.atomic():
            _check_fiscal_year(membership.company, pay_dt)
            loan = CompanyLoan.objects.select_for_update().get(company=membership.company, pk=loan_id)
            already_repaid = sum((r.principal_paid for r in loan.repayments.all()), Decimal("0.00"))
            outstanding = (loan.principal_amount - already_repaid).quantize(Decimal("0.01"))
            if principal_paid > outstanding:
                raise ValidationError(
                    f"Principal payment ({principal_paid}) exceeds outstanding balance ({outstanding}) on {loan.loan_code}."
                )
            bank_acc = Account.objects.filter(company=membership.company, code=bank_code, is_cash_or_bank=True, active=True).first()
            if not bank_acc:
                raise ValidationError(f"Cash / Bank account '{bank_code}' not found in this company.")
            if bank_acc.is_restricted and not can_view_restricted_banks(membership):
                raise PermissionDenied("Your role cannot post from a restricted bank account.")

            lines = []
            if principal_paid > 0:
                loan_acc, _ = Account.objects.get_or_create(
                    company=membership.company,
                    code="2000",
                    defaults={"name": "Loans Payable", "account_type": Account.AccountType.LIABILITY, "is_cash_or_bank": False, "active": True},
                )
                lines.append({"account_code": loan_acc.code, "debit": str(principal_paid), "credit": "0.00", "description": f"Principal repayment — {loan.loan_code}"})
            if interest_paid > 0:
                int_acc, _ = Account.objects.get_or_create(
                    company=membership.company,
                    code="5400",
                    defaults={"name": "Interest & Finance Charges", "account_type": Account.AccountType.EXPENSE, "is_cash_or_bank": False, "active": True},
                )
                lines.append({"account_code": int_acc.code, "debit": str(interest_paid), "credit": "0.00", "description": f"Interest & finance charge — {loan.loan_code}"})
            lines.append({"account_code": bank_acc.code, "debit": "0.00", "credit": str(total_out), "description": f"Loan repayment to {loan.lender_name}"})

            cc = _cost_centre_for(membership, payload.get("cost_centre") or "HO")
            draft = create_draft(
                company=membership.company,
                actor=request.user,
                voucher_type=Voucher.VoucherType.PAYMENT,
                voucher_date=pay_dt,
                cost_centre=cc,
                narration=f"Loan repayment [{loan.loan_code}] to {loan.lender_name} (Principal {principal_paid}, Interest {interest_paid}){' — ' + notes if notes else ''}",
                gross_amount=total_out,
                base_amount=total_out,
                payment_status="PAID",
                utr_or_cheque=payment_ref,
                metadata={"loan_code": loan.loan_code, "lender_name": loan.lender_name, "principal_paid": str(principal_paid), "interest_paid": str(interest_paid)},
                lines=lines,
            )
            posted = post_voucher(voucher_id=draft.id, actor=request.user)
            LoanRepayment.objects.create(
                company=membership.company,
                loan=loan,
                payment_date=pay_dt,
                principal_paid=principal_paid,
                interest_paid=interest_paid,
                bank_account_code=bank_acc.code,
                payment_ref=payment_ref,
                notes=notes,
                voucher=posted,
                created_by=request.user,
            )
            new_outstanding = (outstanding - principal_paid).quantize(Decimal("0.01"))
            if new_outstanding <= Decimal("0.00"):
                loan.status = CompanyLoan.Status.CLOSED
                loan.save(update_fields=["status"])
            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="LOAN_REPAID",
                entity_type="CompanyLoan", entity_id=str(loan.pk),
                details={"loan_code": loan.loan_code, "principal_paid": str(principal_paid), "interest_paid": str(interest_paid), "voucher": posted.number},
            )
        return Response(_serialize_loan(loan), status=200)
    except CompanyLoan.DoesNotExist:
        return JsonResponse({"error": "Loan not found."}, status=404)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (CostCentre.DoesNotExist, ValueError, TypeError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


def _serialize_doc_query(q):
    return {
        "id": q.id,
        "voucher_id": q.voucher_id,
        "voucher_number": q.voucher.number,
        "voucher_type": q.voucher.voucher_type,
        "question": q.question,
        "status": q.status,
        "resolution_note": q.resolution_note,
        "raised_by": q.raised_by.username if q.raised_by_id else "",
        "resolved_by": q.resolved_by.username if q.resolved_by_id else "",
        "resolved_at": q.resolved_at.isoformat() if q.resolved_at else "",
        "created_at": q.created_at.isoformat(),
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def voucher_queries(request, voucher_id):
    try:
        voucher = Voucher.objects.get(pk=voucher_id)
        membership = _membership(request.user, voucher.company_id)
        if _is_factory_staff_only(membership):
            return _error(PermissionDenied("Factory staff cannot access voucher queries."))
        if request.method == "GET":
            qs = DocumentQueryFlag.objects.filter(company=membership.company, voucher=voucher).select_related("voucher", "raised_by", "resolved_by")
            return Response([_serialize_doc_query(q) for q in qs])
        payload = _json(request)
        question = str(payload.get("question") or "").strip()[:500]
        if not question:
            raise ValidationError("Enter a query or review question.")
        flag = DocumentQueryFlag.objects.create(
            company=membership.company, voucher=voucher, question=question, raised_by=request.user,
        )
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="DOC_QUERY_RAISED",
            entity_type="Voucher", entity_id=str(voucher.pk),
            details={"voucher_number": voucher.number, "question": question[:160]},
        )
        return Response(_serialize_doc_query(flag), status=201)
    except Voucher.DoesNotExist:
        return JsonResponse({"error": "Voucher not found."}, status=404)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except ValidationError as exc:
        return _error(exc)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def voucher_query_detail(request, voucher_id, query_id):
    try:
        flag = DocumentQueryFlag.objects.select_related("voucher", "raised_by", "resolved_by").get(pk=query_id, voucher_id=voucher_id)
        membership = _membership(request.user, flag.company_id)
        if _is_factory_staff_only(membership):
            return _error(PermissionDenied("Factory staff cannot update voucher queries."))
        if request.method == "DELETE":
            if flag.raised_by_id != request.user.id and not _has_module_access(membership, "approvals"):
                return _error(PermissionDenied("Only the author or an approver can delete this query."))
            flag.delete()
            return Response({"deleted": True})
        payload = _json(request)
        new_status = str(payload.get("status") or DocumentQueryFlag.Status.RESOLVED).upper()
        if new_status not in dict(DocumentQueryFlag.Status.choices):
            raise ValidationError("Status must be OPEN or RESOLVED.")
        flag.status = new_status
        if "resolution_note" in payload:
            flag.resolution_note = str(payload.get("resolution_note") or "").strip()[:500]
        if new_status == DocumentQueryFlag.Status.RESOLVED:
            flag.resolved_by = request.user
            flag.resolved_at = timezone.now()
        else:
            flag.resolved_by = None
            flag.resolved_at = None
        flag.save(update_fields=["status", "resolution_note", "resolved_by", "resolved_at"])
        AuditLog.objects.create(
            company=membership.company, actor=request.user, action="DOC_QUERY_UPDATED",
            entity_type="Voucher", entity_id=str(flag.voucher_id),
            details={"voucher_number": flag.voucher.number, "status": flag.status, "note": flag.resolution_note[:160]},
        )
        return Response(_serialize_doc_query(flag))
    except DocumentQueryFlag.DoesNotExist:
        return JsonResponse({"error": "Query flag not found."}, status=404)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except ValidationError as exc:
        return _error(exc)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def company_document_queries(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if _is_factory_staff_only(membership):
            return _error(PermissionDenied("Factory staff cannot access voucher queries."))
        status_filter = str(request.query_params.get("status") or "").strip().upper()
        qs = DocumentQueryFlag.objects.filter(company=membership.company).select_related("voucher", "raised_by", "resolved_by")
        if status_filter in dict(DocumentQueryFlag.Status.choices):
            qs = qs.filter(status=status_filter)
        return Response([_serialize_doc_query(q) for q in qs[:200]])
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))


# ---------------------------------------------------------------------------
# Phase 2 (Universal Core): Bill-by-Bill Payment Allocation
# ---------------------------------------------------------------------------

def _recompute_invoice_payment_status(invoice):
    total_alloc = sum(
        (a.allocated_amount for a in PaymentAllocation.objects.filter(invoice_voucher=invoice)),
        Decimal("0.00"),
    ).quantize(Decimal("0.01"))
    gross = (invoice.gross_amount or Decimal("0.00")).quantize(Decimal("0.01"))
    if gross > 0 and total_alloc >= gross:
        new_status = "PAID"
    elif total_alloc > 0:
        new_status = "PARTIAL"
    else:
        new_status = "UNPAID"
    if invoice.payment_status != new_status:
        invoice.payment_status = new_status
        invoice.save(update_fields=["payment_status"])
    return total_alloc, new_status


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def payment_allocations(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if _is_factory_staff_only(membership):
            return _error(PermissionDenied("Factory staff cannot access payment allocations."))
        if not (
            _has_module_access(membership, "payments")
            or _has_module_access(membership, "reports")
            or _has_module_access(membership, "selling")
            or _has_module_access(membership, "buying")
        ):
            return _error(PermissionDenied("You do not have permission to access payment allocations."))

        if request.method == "GET":
            kind = str(request.GET.get("type") or "RECEIVABLE").strip().upper()
            party_filter = request.GET.get("party_id")
            inv_type = "SAL" if kind == "RECEIVABLE" else "PUR"
            pay_type = "REC" if kind == "RECEIVABLE" else "PAY"

            inv_qs = (
                Voucher.objects.filter(company=membership.company, voucher_type=inv_type, status=Voucher.Status.POSTED)
                .select_related("party")
                .prefetch_related("incoming_allocations")
                .order_by("voucher_date", "id")
            )
            pay_qs = (
                Voucher.objects.filter(company=membership.company, voucher_type=pay_type, status=Voucher.Status.POSTED)
                .select_related("party")
                .prefetch_related("outgoing_allocations__invoice_voucher")
                .order_by("-voucher_date", "-id")
            )
            if party_filter and str(party_filter).isdigit():
                pid = int(party_filter)
                inv_qs = inv_qs.filter(party_id=pid)
                pay_qs = pay_qs.filter(party_id=pid)

            invoices_out = []
            open_total = Decimal("0.00")
            for inv in inv_qs:
                if inv.number.startswith("TMP-") or "-SAL-" in inv.number:
                    continue
                gross = (inv.gross_amount or Decimal("0.00")).quantize(Decimal("0.01"))
                alloc = sum((a.allocated_amount for a in inv.incoming_allocations.all()), Decimal("0.00")).quantize(Decimal("0.01"))
                due = max(Decimal("0.00"), (gross - alloc).quantize(Decimal("0.01")))
                # Respect manually marked PAID invoices with zero allocation
                if inv.payment_status == "PAID" and alloc == Decimal("0.00"):
                    due = Decimal("0.00")
                open_total += due
                due_raw = (inv.metadata or {}).get("due_date") if isinstance(inv.metadata, dict) else ""
                invoices_out.append({
                    "id": inv.id,
                    "number": inv.number,
                    "date": inv.voucher_date.isoformat(),
                    "due_date": str(due_raw)[:10] if due_raw else inv.voucher_date.isoformat(),
                    "party_id": inv.party_id,
                    "party_name": inv.party.name if inv.party_id else "Unassigned",
                    "gross_amount": str(gross),
                    "allocated_total": str(alloc),
                    "balance_due": str(due),
                    "payment_status": inv.payment_status,
                })

            payments_out = []
            unalloc_total = Decimal("0.00")
            for pv in pay_qs:
                if not pv.party_id:
                    continue
                gross = (pv.gross_amount or Decimal("0.00")).quantize(Decimal("0.01"))
                allocs = list(pv.outgoing_allocations.all())
                alloc_sum = sum((a.allocated_amount for a in allocs), Decimal("0.00")).quantize(Decimal("0.01"))
                unalloc = max(Decimal("0.00"), (gross - alloc_sum).quantize(Decimal("0.01")))
                unalloc_total += unalloc
                payments_out.append({
                    "id": pv.id,
                    "number": pv.number,
                    "date": pv.voucher_date.isoformat(),
                    "party_id": pv.party_id,
                    "party_name": pv.party.name if pv.party_id else "Unassigned",
                    "gross_amount": str(gross),
                    "allocated_total": str(alloc_sum),
                    "unallocated_amount": str(unalloc),
                    "utr_or_cheque": pv.utr_or_cheque or "",
                    "allocations": [
                        {
                            "id": a.id,
                            "invoice_voucher_id": a.invoice_voucher_id,
                            "invoice_number": a.invoice_voucher.number,
                            "allocated_amount": str(a.allocated_amount.quantize(Decimal("0.01"))),
                            "notes": a.notes,
                            "created_at": a.created_at.isoformat(),
                        }
                        for a in allocs
                    ],
                })

            return Response({
                "type": kind,
                "open_invoices": [i for i in invoices_out if Decimal(i["balance_due"]) > 0],
                "all_invoices": invoices_out,
                "payments": payments_out,
                "summary": {
                    "total_open_due": str(open_total.quantize(Decimal("0.01"))),
                    "total_unallocated": str(unalloc_total.quantize(Decimal("0.01"))),
                },
            })

        if not _has_module_access(membership, "payments") or membership.role == Membership.Role.STAFF:
            return _error(PermissionDenied("Only authorized accounts/manager roles can allocate payments."))

        payload = _json(request)
        pv_id = int(payload.get("payment_voucher_id") or 0)
        rows = payload.get("allocations")
        if not pv_id or not isinstance(rows, list) or not rows:
            raise ValidationError("Select a payment voucher and at least one invoice allocation.")

        with transaction.atomic():
            pv = Voucher.objects.select_for_update().get(
                pk=pv_id, company=membership.company, status=Voucher.Status.POSTED
            )
            if pv.voucher_type not in {Voucher.VoucherType.RECEIPT, Voucher.VoucherType.PAYMENT}:
                raise ValidationError("Only posted Receipt (REC) or Payment (PAY) vouchers can be allocated.")
            if not pv.party_id:
                raise ValidationError("Only party-linked receipts/payments can be allocated bill-by-bill.")
            expected_inv_type = Voucher.VoucherType.SALES if pv.voucher_type == Voucher.VoucherType.RECEIPT else Voucher.VoucherType.PURCHASE

            existing_out = sum(
                (a.allocated_amount for a in PaymentAllocation.objects.filter(payment_voucher=pv)),
                Decimal("0.00"),
            ).quantize(Decimal("0.01"))
            available_pay = (pv.gross_amount - existing_out).quantize(Decimal("0.01"))

            total_new = Decimal("0.00")
            parsed_rows = []
            for row in rows:
                if not isinstance(row, dict):
                    continue
                inv_id = int(row.get("invoice_voucher_id") or 0)
                amt = Decimal(str(row.get("amount") or "0")).quantize(Decimal("0.01"))
                note = str(row.get("notes") or "").strip()[:240]
                if inv_id <= 0 or not amt.is_finite() or amt <= 0:
                    continue
                parsed_rows.append((inv_id, amt, note))
            if not parsed_rows:
                raise ValidationError("Enter at least one positive allocation amount.")

            # Aggregate duplicate invoice rows in the same request
            agg_map = {}
            for inv_id, amt, note in parsed_rows:
                prev_amt, prev_note = agg_map.get(inv_id, (Decimal("0.00"), ""))
                agg_map[inv_id] = (prev_amt + amt, note or prev_note)
            total_new = sum((v[0] for v in agg_map.values()), Decimal("0.00")).quantize(Decimal("0.01"))
            if total_new > available_pay:
                raise ValidationError(
                    f"Allocation total ({total_new}) exceeds unallocated balance ({available_pay}) on {pv.number}."
                )

            results = []
            for inv_id, (amt, note) in agg_map.items():
                inv = Voucher.objects.select_for_update().get(
                    pk=inv_id, company=membership.company, status=Voucher.Status.POSTED
                )
                if inv.voucher_type != expected_inv_type:
                    raise ValidationError(f"{inv.number} is not a matching {expected_inv_type} invoice for {pv.number}.")
                if inv.party_id != pv.party_id:
                    raise ValidationError(f"{inv.number} belongs to a different party than {pv.number}.")
                already_inv = sum(
                    (a.allocated_amount for a in PaymentAllocation.objects.filter(invoice_voucher=inv)),
                    Decimal("0.00"),
                ).quantize(Decimal("0.01"))
                inv_due = (inv.gross_amount - already_inv).quantize(Decimal("0.01"))
                if amt > inv_due:
                    raise ValidationError(
                        f"Allocation ({amt}) exceeds remaining due ({inv_due}) on {inv.number}."
                    )
                existing_pair = PaymentAllocation.objects.filter(payment_voucher=pv, invoice_voucher=inv).first()
                if existing_pair:
                    existing_pair.allocated_amount = (existing_pair.allocated_amount + amt).quantize(Decimal("0.01"))
                    if note:
                        existing_pair.notes = note
                    existing_pair.save(update_fields=["allocated_amount", "notes"])
                    alloc_obj = existing_pair
                else:
                    alloc_obj = PaymentAllocation.objects.create(
                        company=membership.company,
                        payment_voucher=pv,
                        invoice_voucher=inv,
                        allocated_amount=amt,
                        notes=note,
                        created_by=request.user,
                    )
                _, new_st = _recompute_invoice_payment_status(inv)
                results.append({"id": alloc_obj.id, "invoice_number": inv.number, "allocated": str(alloc_obj.allocated_amount), "invoice_status": new_st})

            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="PAYMENT_ALLOCATED",
                entity_type="Voucher", entity_id=str(pv.pk),
                details={"payment_number": pv.number, "total_allocated": str(total_new), "count": len(results)},
            )
        return Response({"allocated": results, "total_new": str(total_new)}, status=201)
    except Voucher.DoesNotExist:
        return JsonResponse({"error": "Voucher not found."}, status=404)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (ValueError, TypeError, InvalidOperation, ValidationError, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, (ValidationError, PermissionDenied)) else ValidationError(str(exc)))


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def payment_allocation_detail(request, company_id, alloc_id):
    try:
        membership = _membership(request.user, company_id)
        if _is_factory_staff_only(membership) or not _has_module_access(membership, "payments") or membership.role == Membership.Role.STAFF:
            return _error(PermissionDenied("You do not have permission to unlink payment allocations."))
        with transaction.atomic():
            alloc = PaymentAllocation.objects.select_for_update().select_related("payment_voucher", "invoice_voucher").get(
                pk=alloc_id, company=membership.company
            )
            inv = alloc.invoice_voucher
            p_no = alloc.payment_voucher.number
            i_no = inv.number
            amt = alloc.allocated_amount
            alloc.delete()
            _, new_st = _recompute_invoice_payment_status(inv)
            AuditLog.objects.create(
                company=membership.company, actor=request.user, action="PAYMENT_ALLOCATION_REMOVED",
                entity_type="Voucher", entity_id=str(inv.pk),
                details={"payment_number": p_no, "invoice_number": i_no, "amount": str(amt), "invoice_status": new_st},
            )
        return Response({"deleted": True, "invoice_status": new_st})
    except PaymentAllocation.DoesNotExist:
        return JsonResponse({"error": "Allocation not found."}, status=404)
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))


# ---------------------------------------------------------------------------
# Phase 3 (Universal Core): GSTR-1 / Table-12 / GSTR-2B / GSTR-3B & VAT/HST
# ---------------------------------------------------------------------------

def _split_voucher_tax(v):
    """Split a voucher's tax into CGST / SGST / IGST / Other (HST/VAT) accurately."""
    meta = v.metadata if isinstance(v.metadata, dict) else {}
    tax_amt = (v.tax_amount or Decimal("0.00")).quantize(Decimal("0.01"))
    t_type = str(meta.get("tax_type") or "").upper()
    cgst = sgst = igst = other = Decimal("0.00")
    if tax_amt <= 0:
        return cgst, sgst, igst, other
    if "IGST" in t_type:
        igst = tax_amt
    elif "CGST" in t_type or "SGST" in t_type or "INTRA" in t_type:
        cgst = (tax_amt / Decimal("2")).quantize(Decimal("0.01"))
        sgst = (tax_amt - cgst).quantize(Decimal("0.01"))
    elif v.company.tax_regime == "GST":
        cgst = (tax_amt / Decimal("2")).quantize(Decimal("0.01"))
        sgst = (tax_amt - cgst).quantize(Decimal("0.01"))
    else:
        other = tax_amt
    return cgst, sgst, igst, other


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def tax_returns(request, company_id):
    try:
        membership = _membership(request.user, company_id)
        if _is_factory_staff_only(membership):
            return _error(PermissionDenied("Factory staff cannot access tax returns."))
        if not any(_has_module_access(membership, m) for m in ("tax", "reports", "selling", "buying")):
            return _error(PermissionDenied("Your role does not have access to tax returns."))

        from_raw = str(request.GET.get("from") or "").strip()
        to_raw = str(request.GET.get("to") or "").strip()
        cc_code = str(request.GET.get("cost_centre") or "").strip().upper()

        qs = Voucher.objects.filter(
            company=membership.company,
            voucher_type__in=[Voucher.VoucherType.SALES, Voucher.VoucherType.PURCHASE, Voucher.VoucherType.RETURN],
            status=Voucher.Status.POSTED,
        ).select_related("party", "cost_centre").order_by("voucher_date", "id")

        if from_raw:
            qs = qs.filter(voucher_date__gte=date.fromisoformat(from_raw[:10]))
        if to_raw:
            qs = qs.filter(voucher_date__lte=date.fromisoformat(to_raw[:10]))
        if cc_code and cc_code != "ALL":
            qs = qs.filter(cost_centre__code=cc_code)

        item_hsn_map = {
            it.id: (it.hsn_code or "").strip()
            for it in InventoryItem.objects.filter(company=membership.company)
        }

        b2b_sales, b2c_sales, itc_purchases = [], [], []
        hsn_map = {}
        totals = {
            "out_taxable": Decimal("0.00"), "out_cgst": Decimal("0.00"), "out_sgst": Decimal("0.00"),
            "out_igst": Decimal("0.00"), "out_other": Decimal("0.00"), "out_total_tax": Decimal("0.00"),
            "out_gross": Decimal("0.00"),
            "in_taxable": Decimal("0.00"), "in_cgst": Decimal("0.00"), "in_sgst": Decimal("0.00"),
            "in_igst": Decimal("0.00"), "in_other": Decimal("0.00"), "in_total_tax": Decimal("0.00"),
            "in_gross": Decimal("0.00"),
            "b2b_gross": Decimal("0.00"), "b2c_gross": Decimal("0.00"),
        }

        for v in qs:
            if v.number.startswith("TMP-") or "-SAL-" in v.number:
                continue
            meta = v.metadata if isinstance(v.metadata, dict) else {}
            base = (v.base_amount or Decimal("0.00")).quantize(Decimal("0.01"))
            tax = (v.tax_amount or Decimal("0.00")).quantize(Decimal("0.01"))
            gross = (v.gross_amount or (base + tax)).quantize(Decimal("0.01"))
            cgst, sgst, igst, other = _split_voucher_tax(v)
            tax_id = (v.party.tax_id if v.party_id else "") or ""
            tax_rate = str(meta.get("tax_rate") or "0")
            is_ret = v.voucher_type == Voucher.VoucherType.RETURN
            ret_kind_str = str(meta.get("return_kind") or "").upper()
            party_type_str = str(v.party.party_type or "").upper() if v.party_id else ""
            narr_lower = str(v.narration or "").lower()
            is_credit_note = is_ret and (
                ret_kind_str in {"CUSTOMER", "CREDIT_NOTE", "SALES_RETURN", "SALES"}
                or str(meta.get("stock_direction") or "").upper() == "IN"
                or party_type_str == "CUSTOMER"
                or "credit note" in narr_lower
            )
            is_debit_note = is_ret and not is_credit_note
            sign = Decimal("-1") if is_ret else Decimal("1")
            doc_kind = "CREDIT_NOTE" if is_credit_note else ("DEBIT_NOTE" if is_debit_note else ("SALES" if v.voucher_type == Voucher.VoucherType.SALES else "PURCHASE"))
            row = {
                "id": v.id,
                "number": v.number,
                "date": v.voucher_date.isoformat(),
                "doc_kind": doc_kind,
                "party_name": v.party.name if v.party_id else "Walk-in / Cash",
                "party_tax_id": tax_id.strip(),
                "place_of_supply": (v.party.state if v.party_id and getattr(v.party, "state", "") else "") or (membership.company.state or ""),
                "tax_rate": tax_rate,
                "taxable_value": str(base * sign),
                "cgst": str(cgst * sign),
                "sgst": str(sgst * sign),
                "igst": str(igst * sign),
                "other_tax": str(other * sign),
                "total_tax": str(tax * sign),
                "gross_amount": str(gross * sign),
                "cost_centre": v.cost_centre.code,
            }
            if v.voucher_type == Voucher.VoucherType.SALES or is_credit_note:
                totals["out_taxable"] += base * sign
                totals["out_cgst"] += cgst * sign
                totals["out_sgst"] += sgst * sign
                totals["out_igst"] += igst * sign
                totals["out_other"] += other * sign
                totals["out_total_tax"] += tax * sign
                totals["out_gross"] += gross * sign
                if tax_id.strip():
                    totals["b2b_gross"] += gross * sign
                    b2b_sales.append(row)
                else:
                    totals["b2c_gross"] += gross * sign
                    b2c_sales.append(row)
                # HSN / SAC Table-12 aggregation from sales & credit-note line_items
                rate_dec = Decimal(str(meta.get("tax_rate") or "0")) if str(meta.get("tax_rate") or "").replace(".", "", 1).isdigit() else Decimal("0")
                lines = meta.get("line_items") if isinstance(meta.get("line_items"), list) else []
                for ln in lines:
                    if not isinstance(ln, dict):
                        continue
                    iid = int(ln.get("item_id") or 0)
                    hsn = (item_hsn_map.get(iid) or str(ln.get("hsn_code") or "")).strip() or "UNSPECIFIED"
                    unit = str(ln.get("unit") or "Nos").strip()
                    qty = Decimal(str(ln.get("quantity") or "0")) * sign
                    lt_val = Decimal(str(ln.get("line_total") or "0")).quantize(Decimal("0.01")) * sign
                    # Derive exact tax from voucher ratio when return tax_rate isn't stored in metadata
                    if is_credit_note and rate_dec == 0 and base > 0 and tax > 0:
                        l_tax = ((Decimal(str(ln.get("line_total") or "0")) * tax) / base).quantize(Decimal("0.01")) * sign
                    else:
                        l_tax = (lt_val * rate_dec / Decimal("100")).quantize(Decimal("0.01"))
                    eff_rate = rate_dec if rate_dec > 0 else (
                        ((tax * Decimal("100")) / base).quantize(Decimal("0.01")) if (base > 0 and tax > 0) else Decimal("0")
                    )
                    key = (hsn, unit, str(eff_rate))
                    rec = hsn_map.setdefault(key, {
                        "hsn_code": hsn, "unit": unit, "tax_rate": str(eff_rate),
                        "description": str(ln.get("item_name") or ""),
                        "quantity": Decimal("0.000"), "taxable_value": Decimal("0.00"),
                        "cgst": Decimal("0.00"), "sgst": Decimal("0.00"),
                        "igst": Decimal("0.00"), "other_tax": Decimal("0.00"),
                        "tax_amount": Decimal("0.00"), "total_value": Decimal("0.00"),
                    })
                    if igst > 0:
                        l_igst, l_cgst, l_sgst, l_oth = l_tax, Decimal("0.00"), Decimal("0.00"), Decimal("0.00")
                    elif v.company.tax_regime == "GST":
                        l_cgst = (l_tax / Decimal("2")).quantize(Decimal("0.01"))
                        l_sgst = (l_tax - l_cgst).quantize(Decimal("0.01"))
                        l_igst, l_oth = Decimal("0.00"), Decimal("0.00")
                    else:
                        l_igst, l_cgst, l_sgst, l_oth = Decimal("0.00"), Decimal("0.00"), Decimal("0.00"), l_tax
                    rec["quantity"] += qty
                    rec["taxable_value"] += lt_val
                    rec["cgst"] += l_cgst
                    rec["sgst"] += l_sgst
                    rec["igst"] += l_igst
                    rec["other_tax"] += l_oth
                    rec["tax_amount"] += l_tax
                    rec["total_value"] += (lt_val + l_tax)
            else:
                totals["in_taxable"] += base * sign
                totals["in_cgst"] += cgst * sign
                totals["in_sgst"] += sgst * sign
                totals["in_igst"] += igst * sign
                totals["in_other"] += other * sign
                totals["in_total_tax"] += tax * sign
                totals["in_gross"] += gross * sign
                row["supplier_bill_no"] = str(meta.get("supplier_bill_no") or "")
                itc_purchases.append(row)

        net_payable = max(Decimal("0.00"), (totals["out_total_tax"] - totals["in_total_tax"]).quantize(Decimal("0.01")))
        itc_cf = max(Decimal("0.00"), (totals["in_total_tax"] - totals["out_total_tax"]).quantize(Decimal("0.01")))

        return Response({
            "tax_regime": membership.company.tax_regime,
            "currency": membership.company.currency,
            "period": {"from": from_raw or "ALL", "to": to_raw or "ALL", "cost_centre": cc_code or "ALL"},
            "summary": {
                **{k: str(v.quantize(Decimal("0.01"))) for k, v in totals.items()},
                "net_payable": str(net_payable),
                "itc_carry_forward": str(itc_cf),
                "b2b_count": len(b2b_sales),
                "b2c_count": len(b2c_sales),
                "itc_count": len(itc_purchases),
            },
            "b2b_sales": b2b_sales,
            "b2c_sales": b2c_sales,
            "hsn_summary": [
                {
                    "hsn_code": r["hsn_code"],
                    "description": r["description"],
                    "unit": r["unit"],
                    "tax_rate": r["tax_rate"],
                    "quantity": str(r["quantity"].quantize(Decimal("0.001"))),
                    "taxable_value": str(r["taxable_value"].quantize(Decimal("0.01"))),
                    "cgst": str(r["cgst"].quantize(Decimal("0.01"))),
                    "sgst": str(r["sgst"].quantize(Decimal("0.01"))),
                    "igst": str(r["igst"].quantize(Decimal("0.01"))),
                    "other_tax": str(r["other_tax"].quantize(Decimal("0.01"))),
                    "tax_amount": str(r["tax_amount"].quantize(Decimal("0.01"))),
                    "total_value": str(r["total_value"].quantize(Decimal("0.01"))),
                }
                for r in sorted(hsn_map.values(), key=lambda x: (x["hsn_code"], x["unit"]))
            ],
            "itc_purchases": itc_purchases,
        })
    except Membership.DoesNotExist:
        return _error(PermissionDenied("You do not have access to this company."))
    except (ValueError, TypeError, InvalidOperation, PermissionDenied) as exc:
        return _error(exc if isinstance(exc, PermissionDenied) else ValidationError(str(exc)))
