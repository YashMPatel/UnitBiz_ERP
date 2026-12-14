from django.contrib import admin

from .models import Account, Company, CostCentre, FinancialYear, GLEntry, InventoryItem, InventoryLot, Membership, Voucher, VoucherLine


@admin.register(GLEntry)
class GLEntryAdmin(admin.ModelAdmin):
    list_display = ("company", "voucher", "account", "cost_centre", "debit", "credit", "created_at")
    readonly_fields = [field.name for field in GLEntry._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Voucher)
class VoucherAdmin(admin.ModelAdmin):
    list_display = ("company", "number", "voucher_type", "voucher_date", "status", "created_by")
    readonly_fields = [field.name for field in Voucher._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(VoucherLine)
class VoucherLineAdmin(admin.ModelAdmin):
    readonly_fields = [field.name for field in VoucherLine._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.register([Company, CostCentre, Membership, Account, FinancialYear, InventoryItem, InventoryLot])
