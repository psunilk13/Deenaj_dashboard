import frappe
from frappe.utils import today, getdate, add_days, add_months, get_first_day, flt, cint
# pyrefly: ignore[missing-import]
from erpnext.accounts.report.accounts_payable_summary.accounts_payable_summary import (
    execute as ap_summary_execute,
)
import traceback


def get_context(context):
    context.title = "Payables & Procurement"


def _get_default_company():
    """Return user's default company or the first available company."""
    company = frappe.defaults.get_user_default("company")
    if company:
        return company
    return frappe.db.get_value("Company", {}, "name")


def _resolve_fiscal_year(as_of_date):
    """Resolve active Fiscal Year containing as_of_date, with fallback to latest."""
    fy = frappe.defaults.get_user_default("fiscal_year")
    if fy:
        doc = frappe.db.get_value(
            "Fiscal Year", fy, ["name", "year_start_date", "year_end_date"], as_dict=True
        )
        if doc:
            return doc

    doc = frappe.db.get_value(
        "Fiscal Year",
        {"year_start_date": ["<=", as_of_date], "year_end_date": [">=", as_of_date]},
        ["name", "year_start_date", "year_end_date"],
        as_dict=True,
    )
    if doc:
        return doc

    return frappe.db.get_value(
        "Fiscal Year",
        {},
        ["name", "year_start_date", "year_end_date"],
        order_by="year_start_date desc",
        as_dict=True,
    )


@frappe.whitelist()
def get_payables_kpis():
    """Return live Payables & Procurement KPI metrics from ERPNext data."""
    try:
        company = _get_default_company()
        if not company:
            return {"success": False, "error": "No Company configured in the system."}

        as_of_str = today()
        as_of_date = getdate(as_of_str)
        fy_doc = _resolve_fiscal_year(as_of_date)
        if not fy_doc:
            return {"success": False, "error": "No Fiscal Year found in the system."}

        fy_name = fy_doc.name
        fy_start = getdate(fy_doc.year_start_date)
        ytd_days = max(1, (as_of_date - fy_start).days + 1)
        roll90_start = add_days(as_of_date, -89)

        # 1. Authoritative Accounts Payable Summary (nets advances against supplier balances)
        _cols, ap_rows = ap_summary_execute(
            frappe._dict(
                {
                    "company": company,
                    "report_date": as_of_str,
                    "ageing_based_on": "Due Date",
                    "range1": 30,
                    "range2": 60,
                    "range3": 90,
                    "range4": 120,
                }
            )
        )

        total_payable = 0.0
        positive_payable = 0.0
        positive_suppliers_count = 0
        total_advances = 0.0
        overdue_gt_30_amount = 0.0
        overdue_gt_30_suppliers = 0
        top_supplier_name = None
        top_supplier_amount = 0.0

        for row in ap_rows or []:
            outstanding = flt(row.get("outstanding"))
            advance = flt(row.get("advance"))
            ovd = (
                flt(row.get("range2"))
                + flt(row.get("range3"))
                + flt(row.get("range4"))
                + flt(row.get("range5"))
            )
            total_payable += outstanding
            total_advances += advance

            if outstanding > 0.01:
                positive_payable += outstanding
                positive_suppliers_count += 1
                if outstanding > top_supplier_amount:
                    top_supplier_amount = outstanding
                    top_supplier_name = row.get("party_name") or row.get("party")

            if ovd > 0.01:
                overdue_gt_30_amount += ovd
                overdue_gt_30_suppliers += 1

        overdue_pct = round((overdue_gt_30_amount / total_payable) * 100, 1) if total_payable > 0 else 0.0
        top_supplier_pct = (
            round((top_supplier_amount / positive_payable) * 100, 1)
            if positive_payable > 0
            else 0.0
        )

        # 2. Purchase Invoice YTD Volume & Weighted Average Unpaid Age
        pi_stats = frappe.db.sql(
            """
            SELECT
                COALESCE(SUM(CASE WHEN posting_date BETWEEN %(fy_start)s AND %(as_of)s THEN base_grand_total ELSE 0 END), 0) AS ytd_billed,
                COALESCE(SUM(CASE WHEN posting_date BETWEEN %(r90_start)s AND %(as_of)s THEN base_grand_total ELSE 0 END), 0) AS r90_billed,
                COUNT(CASE WHEN ABS(outstanding_amount) > 0.01 THEN 1 END) AS open_invoices_count,
                COALESCE(SUM(CASE WHEN outstanding_amount > 0.01 THEN outstanding_amount * GREATEST(DATEDIFF(%(as_of)s, posting_date), 0) ELSE 0 END), 0) AS weighted_age_num,
                COALESCE(SUM(CASE WHEN outstanding_amount > 0.01 THEN outstanding_amount ELSE 0 END), 0) AS pi_pos_out
            FROM `tabPurchase Invoice`
            WHERE docstatus = 1
              AND company = %(company)s
              AND posting_date <= %(as_of)s
            """,
            {"company": company, "fy_start": fy_start, "r90_start": roll90_start, "as_of": as_of_date},
            as_dict=True,
        )[0]

        ytd_billed = flt(pi_stats.ytd_billed)
        r90_billed = flt(pi_stats.r90_billed)
        pi_pos_out = flt(pi_stats.pi_pos_out)
        weighted_avg_age = (
            round(flt(pi_stats.weighted_age_num) / pi_pos_out, 1) if pi_pos_out > 0 else 0.0
        )

        dpo_ytd = round((total_payable / ytd_billed) * ytd_days, 1) if ytd_billed > 0 else 0.0
        dpo_90d = round((total_payable / r90_billed) * 90, 1) if r90_billed > 0 else 0.0

        # Configured default payment terms credit days (if any)
        avg_terms_days = frappe.db.sql(
            """
            SELECT ROUND(AVG(COALESCE(ptd.credit_days, 0)), 0)
            FROM `tabSupplier` s
            JOIN `tabPayment Terms Template Detail` ptd ON ptd.parent = s.payment_terms
            WHERE COALESCE(s.payment_terms, '') != ''
            """
        )[0][0]
        if avg_terms_days is None:
            avg_terms_days = frappe.db.sql(
                "SELECT ROUND(AVG(credit_days), 0) FROM `tabPayment Terms Template Detail` WHERE credit_days > 0"
            )[0][0]

        # 3. Payable by Supplier (₹ L) Horizontal Bar Breakdown (Top 8 + Others)
        positive_rows = []
        for row in ap_rows or []:
            out = flt(row.get("outstanding"))
            if out > 0.01:
                ovd = (
                    flt(row.get("range2"))
                    + flt(row.get("range3"))
                    + flt(row.get("range4"))
                    + flt(row.get("range5"))
                )
                positive_rows.append(
                    {
                        "supplier": row.get("party"),
                        "supplier_name": row.get("party_name") or row.get("party"),
                        "amount": out,
                        "overdue": max(0.0, ovd),
                        "current": max(0.0, flt(row.get("range1"))),
                        "advance": flt(row.get("advance")),
                        "is_others": False,
                    }
                )

        positive_rows.sort(key=lambda r: r["amount"], reverse=True)
        top_limit = 8
        supplier_bars = []
        for item in positive_rows[:top_limit]:
            share_pct = round((item["amount"] / positive_payable) * 100, 1) if positive_payable > 0 else 0.0
            color = "#ef4444" if share_pct >= 25.0 else "#3b82f6"
            supplier_bars.append(
                {
                    "supplier": item["supplier"],
                    "label": item["supplier_name"],
                    "amount": item["amount"],
                    "amount_lakhs": round(item["amount"] / 100000.0, 2),
                    "share_pct": share_pct,
                    "overdue": item["overdue"],
                    "current": item["current"],
                    "advance": item["advance"],
                    "is_others": False,
                    "color": color,
                }
            )

        if len(positive_rows) > top_limit:
            tail = positive_rows[top_limit:]
            tail_amt = sum(x["amount"] for x in tail)
            tail_ovd = sum(x["overdue"] for x in tail)
            tail_cur = sum(x["current"] for x in tail)
            tail_adv = sum(x["advance"] for x in tail)
            tail_share = round((tail_amt / positive_payable) * 100, 1) if positive_payable > 0 else 0.0
            supplier_bars.append(
                {
                    "supplier": None,
                    "label": f"Others ({len(tail)} suppliers)",
                    "amount": tail_amt,
                    "amount_lakhs": round(tail_amt / 100000.0, 2),
                    "share_pct": tail_share,
                    "overdue": tail_ovd,
                    "current": tail_cur,
                    "advance": tail_adv,
                    "is_others": True,
                    "color": "#94a3b8",
                }
            )

        # 4. Purchase Spend by Month (₹ L) — Elapsed months in Active FY (Apr..Current)
        spend_rows = frappe.db.sql(
            """
            SELECT
                YEAR(posting_date) AS year_num,
                MONTH(posting_date) AS month_num,
                COALESCE(SUM(base_grand_total), 0) AS spend_amount,
                COUNT(*) AS invoice_count,
                COUNT(DISTINCT supplier) AS supplier_count
            FROM `tabPurchase Invoice`
            WHERE docstatus = 1
              AND company = %(company)s
              AND posting_date BETWEEN %(fy_start)s AND %(as_of)s
            GROUP BY YEAR(posting_date), MONTH(posting_date)
            """,
            {"company": company, "fy_start": fy_start, "as_of": as_of_date},
            as_dict=True,
        )
        spend_map = {(r.year_num, r.month_num): r for r in spend_rows}

        spend_points = []
        iter_m = get_first_day(fy_start)
        end_m = get_first_day(as_of_date)
        while iter_m <= end_m:
            row = spend_map.get((iter_m.year, iter_m.month))
            amt = flt(row.spend_amount) if row else 0.0
            spend_points.append(
                {
                    "label": iter_m.strftime("%b %y"),
                    "month_full": iter_m.strftime("%B %Y"),
                    "amount": amt,
                    "amount_lakhs": round(amt / 100000.0, 2),
                    "invoice_count": cint(row.invoice_count) if row else 0,
                    "supplier_count": cint(row.supplier_count) if row else 0,
                }
            )
            iter_m = add_months(iter_m, 1)

        total_spend_fy = sum(p["amount"] for p in spend_points)
        avg_monthly_lakhs = round((total_spend_fy / len(spend_points)) / 100000.0, 2) if spend_points else 0.0

        # 5. Purchase Orders Open (Submitted POs pending receipt/billing)
        po_rows = frappe.db.sql(
            """
            SELECT
                po.name,
                po.supplier,
                COALESCE(NULLIF(po.supplier_name, ''), po.supplier) AS supplier_name,
                po.schedule_date,
                po.base_grand_total,
                po.status AS po_status,
                DATEDIFF(%(as_of)s, po.schedule_date) AS overdue_days
            FROM `tabPurchase Order` po
            WHERE po.docstatus = 1
              AND po.company = %(company)s
              AND po.status NOT IN ('Completed', 'Closed', 'Cancelled', 'Delivered')
            ORDER BY po.schedule_date ASC, po.base_grand_total DESC
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )

        items_by_po = {}
        if po_rows:
            po_names = tuple(r.name for r in po_rows)
            item_rows = frappe.db.sql(
                """
                SELECT parent, COALESCE(NULLIF(item_name, ''), item_code) AS item_name, qty, COALESCE(uom, '') AS uom
                FROM `tabPurchase Order Item`
                WHERE parent IN %(po_names)s
                ORDER BY parent, idx
                """,
                {"po_names": po_names},
                as_dict=True,
            )
            for it in item_rows:
                qty_val = flt(it.qty)
                qty_str = f"{int(qty_val)}" if qty_val == int(qty_val) else f"{qty_val:g}"
                label = f"{it.item_name} ({qty_str} {it.uom})".strip()
                items_by_po.setdefault(it.parent, []).append(label)

        open_purchase_orders = []
        for po in po_rows:
            po_items = items_by_po.get(po.name, [])
            item_summary = ", ".join(po_items) if po_items else "—"
            ovd_days = cint(po.overdue_days)
            open_purchase_orders.append(
                {
                    "name": po.name,
                    "supplier": po.supplier,
                    "supplier_name": po.supplier_name,
                    "item": item_summary,
                    "value": flt(po.base_grand_total),
                    "promised_date": str(po.schedule_date) if po.schedule_date else None,
                    "overdue_days": ovd_days,
                    "po_status": po.po_status,
                    "is_overdue": ovd_days > 0,
                }
            )

        return {
            "success": True,
            "company": company,
            "as_of_date": as_of_str,
            "fiscal_year": fy_name,
            "ytd_days": ytd_days,
            "kpis": {
                "total_payable": total_payable,
                "positive_payable": positive_payable,
                "suppliers_count": positive_suppliers_count,
                "open_invoices_count": cint(pi_stats.open_invoices_count),
                "total_advances": total_advances,
                "overdue_amount": overdue_gt_30_amount,
                "overdue_pct": overdue_pct,
                "overdue_suppliers_count": overdue_gt_30_suppliers,
                "dpo_ytd": dpo_ytd,
                "dpo_90d": dpo_90d,
                "weighted_avg_age": weighted_avg_age,
                "avg_terms_days": cint(avg_terms_days) if avg_terms_days is not None else 0,
                "top_supplier_name": top_supplier_name or "—",
                "top_supplier_amount": top_supplier_amount,
                "top_supplier_pct": top_supplier_pct,
                "ytd_billed": ytd_billed,
            },
            "payable_by_supplier": {
                "total": positive_payable,
                "suppliers_count": positive_suppliers_count,
                "bars": supplier_bars,
            },
            "purchase_spend": {
                "total": total_spend_fy,
                "avg_lakhs": avg_monthly_lakhs,
                "points": spend_points,
            },
            "open_purchase_orders": open_purchase_orders,
        }
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Payable2 KPI Error")
        return {"success": False, "error": str(e)}

