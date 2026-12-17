from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from ledger.models import BillOfMaterials, BOMLine, Company, CostCentre, InventoryItem, Membership


TALLYBIZ_BOMS = [
    {
        "code": "BOM-001",
        "name": "Cotton Fabrics(196gm) BOM",
        "output_sku": "FG-001",
        "output_quantity": Decimal("5.000"),
        "alt_output_quantity": Decimal("0.980"),
        "labor_cost": Decimal("20.00"),
        "overhead_cost": Decimal("15.00"),
        "notes": "Copied from TallyBIZ (5 Mtr batch = 0.98 Kg)",
        "lines": [
            {"sku": "RM-003", "quantity": Decimal("1.000"), "wastage_percent": Decimal("2.00")},
        ],
    },
    {
        "code": "BOM-002",
        "name": "Epoxy Shield Paint BOM",
        "output_sku": "FG-003",
        "output_quantity": Decimal("1.500"),
        "alt_output_quantity": Decimal("0.000"),
        "labor_cost": Decimal("20.00"),
        "overhead_cost": Decimal("15.00"),
        "notes": "Copied from TallyBIZ (1.5 Ltr batch)",
        "lines": [
            {"sku": "RM-001", "quantity": Decimal("1.000"), "wastage_percent": Decimal("2.00")},
            {"sku": "UTL-001", "quantity": Decimal("0.500"), "wastage_percent": Decimal("2.00")},
        ],
    },
    {
        "code": "BOM-003",
        "name": "Iron Rod (238gm) BOM",
        "output_sku": "FG-002",
        "output_quantity": Decimal("1.000"),
        "alt_output_quantity": Decimal("4.000"),
        "labor_cost": Decimal("30.00"),
        "overhead_cost": Decimal("25.00"),
        "notes": "Copied from TallyBIZ (1 Kg = 4 Nos)",
        "lines": [
            {"sku": "RM-002", "quantity": Decimal("1.000"), "wastage_percent": Decimal("5.00")},
        ],
    },
    {
        "code": "BOM-004",
        "name": "Iron Rod (330gm) BOM",
        "output_sku": "FG-005",
        "output_quantity": Decimal("1.000"),
        "alt_output_quantity": Decimal("3.000"),
        "labor_cost": Decimal("20.00"),
        "overhead_cost": Decimal("15.00"),
        "notes": "Copied from TallyBIZ (1 Kg = 3 Nos)",
        "lines": [
            {"sku": "RM-002", "quantity": Decimal("1.000"), "wastage_percent": Decimal("1.00")},
        ],
    },
    {
        "code": "BOM-005",
        "name": "White Denim Recipe",
        "output_sku": "ITM-0009",
        "output_quantity": Decimal("5.000"),
        "alt_output_quantity": Decimal("0.990"),
        "labor_cost": Decimal("30.00"),
        "overhead_cost": Decimal("25.00"),
        "notes": "Copied from TallyBIZ (5 Mtr batch = 0.99 Kg)",
        "lines": [
            {"sku": "RM-003", "quantity": Decimal("0.350"), "wastage_percent": Decimal("2.00")},
            {"sku": "ITM-0010", "quantity": Decimal("0.330"), "wastage_percent": Decimal("2.00")},
            {"sku": "ITM-0011", "quantity": Decimal("0.320"), "wastage_percent": Decimal("2.00")},
        ],
    },
]


class Command(BaseCommand):
    help = "Seed the 5 BOM recipes copied from TallyBIZ into UnitBiz India Pvt Ltd (UNIN)."

    @transaction.atomic
    def handle(self, *args, **options):
        company = Company.objects.filter(code="UNIN").first() or Company.objects.order_by("id").first()
        if not company:
            self.stdout.write(self.style.WARNING("No company found."))
            return
        factory_cc = CostCentre.objects.filter(company=company, code="FACTORY").first()
        if not factory_cc:
            factory_cc = CostCentre.objects.create(company=company, code="FACTORY", name="Factory")
        actor = (
            Membership.objects.filter(company=company, role=Membership.Role.ADMIN, active=True)
            .select_related("user")
            .first()
        )
        user = actor.user if actor else get_user_model().objects.order_by("id").first()
        if not user:
            self.stdout.write(self.style.WARNING("No user found."))
            return

        created_count = 0
        for spec in TALLYBIZ_BOMS:
            output_item = InventoryItem.objects.filter(company=company, sku=spec["output_sku"]).first()
            if not output_item:
                self.stdout.write(self.style.WARNING(f"Skipping {spec['code']}: missing {spec['output_sku']}"))
                continue
            bom, created = BillOfMaterials.objects.get_or_create(
                company=company,
                code=spec["code"],
                defaults={
                    "name": spec["name"],
                    "output_item": output_item,
                    "output_quantity": spec["output_quantity"],
                    "alt_output_quantity": spec["alt_output_quantity"],
                    "labor_cost": spec["labor_cost"],
                    "overhead_cost": spec["overhead_cost"],
                    "notes": spec["notes"],
                    "cost_centre": factory_cc,
                    "created_by": user,
                },
            )
            if created:
                created_count += 1
            if not bom.lines.exists():
                for ln in spec["lines"]:
                    comp_item = InventoryItem.objects.filter(company=company, sku=ln["sku"]).first()
                    if comp_item:
                        BOMLine.objects.create(
                            bom=bom,
                            item=comp_item,
                            quantity=ln["quantity"],
                            wastage_percent=ln["wastage_percent"],
                        )
        self.stdout.write(self.style.SUCCESS(f"Seeded {created_count} TallyBIZ BOMs for {company.code} ({company.name})."))
