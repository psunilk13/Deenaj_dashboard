import frappe
from frappe.utils import today, getdate, add_days, add_months, get_first_day, get_last_day, flt, cint
import traceback


def get_context(context):
    context.title = "Receivables & Collections"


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
def get_receivables_kpis():
    """Return live Receivables & Collections KPI metrics from ERPNext data."""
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
        roll30_start = add_days(as_of_date, -29)

        # 1. Open Receivables & Overdue (> 30 days past due/invoice date)
        # Note: All invoices without explicit credit days share due_date == posting_date,
        # so aging > 30 days separates overdue balances from current-cycle invoices.
        rec_summary = frappe.db.sql(
            """
            SELECT
                COALESCE(SUM(outstanding_amount), 0) AS total_receivable,
                COUNT(CASE WHEN ABS(outstanding_amount) > 0.01 THEN 1 END) AS open_invoices_count,
                COUNT(DISTINCT CASE WHEN ABS(outstanding_amount) > 0.01 THEN customer END) AS open_customers_count,
                COALESCE(SUM(CASE
                    WHEN outstanding_amount > 0.01 AND DATEDIFF(%(as_of)s, due_date) <= 30
                    THEN outstanding_amount ELSE 0
                END), 0) AS current_0_30_amount,
                COALESCE(SUM(CASE
                    WHEN outstanding_amount > 0.01 AND DATEDIFF(%(as_of)s, due_date) > 30
                    THEN outstanding_amount ELSE 0
                END), 0) AS overdue_gt_30_amount,
                COUNT(CASE
                    WHEN outstanding_amount > 0.01 AND DATEDIFF(%(as_of)s, due_date) > 30
                    THEN 1
                END) AS overdue_gt_30_invoices,
                COUNT(DISTINCT CASE
                    WHEN outstanding_amount > 0.01 AND DATEDIFF(%(as_of)s, due_date) > 30
                    THEN customer
                END) AS overdue_gt_30_customers,
                COALESCE(SUM(CASE
                    WHEN outstanding_amount > 0.01 AND DATEDIFF(%(as_of)s, due_date) > 90
                    THEN outstanding_amount ELSE 0
                END), 0) AS overdue_gt_90_amount,
                COALESCE(SUM(CASE
                    WHEN outstanding_amount > 0.01
                    THEN outstanding_amount * GREATEST(DATEDIFF(%(as_of)s, posting_date), 0) ELSE 0
                END), 0) AS weighted_age_numerator,
                COALESCE(SUM(CASE
                    WHEN outstanding_amount > 0.01
                    THEN outstanding_amount ELSE 0
                END), 0) AS positive_receivable
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND company = %(company)s
              AND ABS(outstanding_amount) > 0.01
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )[0]

        total_receivable = flt(rec_summary.total_receivable)
        positive_receivable = flt(rec_summary.positive_receivable)
        current_0_30_amount = flt(rec_summary.current_0_30_amount)
        overdue_amount = flt(rec_summary.overdue_gt_30_amount)
        overdue_gt_90_amount = flt(rec_summary.overdue_gt_90_amount)

        overdue_pct = round((overdue_amount / total_receivable * 100), 1) if total_receivable > 0 else 0.0
        weighted_avg_age = (
            round(flt(rec_summary.weighted_age_numerator) / positive_receivable, 1)
            if positive_receivable > 0
            else 0.0
        )

        # 2. Billed Revenue (YTD & Rolling 90d & Rolling 30d)
        billed_stats = frappe.db.sql(
            """
            SELECT
                COALESCE(SUM(CASE WHEN posting_date BETWEEN %(fy_start)s AND %(as_of)s THEN base_grand_total ELSE 0 END), 0) AS ytd_billed,
                COALESCE(SUM(CASE WHEN posting_date BETWEEN %(r90_start)s AND %(as_of)s THEN base_grand_total ELSE 0 END), 0) AS r90_billed,
                COALESCE(SUM(CASE WHEN posting_date BETWEEN %(r30_start)s AND %(as_of)s THEN base_grand_total ELSE 0 END), 0) AS r30_billed,
                COUNT(CASE WHEN posting_date BETWEEN %(fy_start)s AND %(as_of)s THEN 1 END) AS ytd_invoice_count
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND company = %(company)s
              AND posting_date <= %(as_of)s
            """,
            {"company": company, "fy_start": fy_start, "r90_start": roll90_start, "r30_start": roll30_start, "as_of": as_of_date},
            as_dict=True,
        )[0]

        ytd_billed = flt(billed_stats.ytd_billed)
        r90_billed = flt(billed_stats.r90_billed)
        r30_billed = flt(billed_stats.r30_billed)

        # 3. Collections (Payment Entry - Receive from Customers)
        collection_stats = frappe.db.sql(
            """
            SELECT
                COALESCE(SUM(CASE WHEN posting_date BETWEEN %(fy_start)s AND %(as_of)s THEN paid_amount ELSE 0 END), 0) AS ytd_collected,
                COUNT(CASE WHEN posting_date BETWEEN %(fy_start)s AND %(as_of)s THEN 1 END) AS ytd_payment_count,
                COALESCE(SUM(CASE WHEN posting_date BETWEEN %(r30_start)s AND %(as_of)s THEN paid_amount ELSE 0 END), 0) AS r30_collected,
                COALESCE(SUM(CASE WHEN unallocated_amount > 0.01 THEN unallocated_amount ELSE 0 END), 0) AS total_unallocated
            FROM `tabPayment Entry`
            WHERE docstatus = 1
              AND company = %(company)s
              AND payment_type = 'Receive'
              AND party_type = 'Customer'
              AND posting_date <= %(as_of)s
            """,
            {"company": company, "fy_start": fy_start, "r30_start": roll30_start, "as_of": as_of_date},
            as_dict=True,
        )[0]

        ytd_collected = flt(collection_stats.ytd_collected)
        r30_collected = flt(collection_stats.r30_collected)

        # DSO & Collection Efficiency
        dso_ytd = round((total_receivable / ytd_billed) * ytd_days, 1) if ytd_billed > 0 else 0.0
        dso_90d = round((total_receivable / r90_billed) * 90, 1) if r90_billed > 0 else 0.0

        collection_efficiency_ytd = round((ytd_collected / ytd_billed) * 100, 1) if ytd_billed > 0 else 0.0
        collection_efficiency_30d = round((r30_collected / r30_billed) * 100, 1) if r30_billed > 0 else 0.0

        # 4. Ageing Buckets (Horizontal Bar Chart — aligned with ERPNext AR Summary ranges 30/60/90/120)
        ageing_rows = frappe.db.sql(
            """
            SELECT
                CASE
                    WHEN DATEDIFF(%(as_of)s, due_date) <= 30 THEN '0–30 Days'
                    WHEN DATEDIFF(%(as_of)s, due_date) <= 60 THEN '31–60 Days'
                    WHEN DATEDIFF(%(as_of)s, due_date) <= 90 THEN '61–90 Days'
                    WHEN DATEDIFF(%(as_of)s, due_date) <= 120 THEN '91–120 Days'
                    ELSE 'Over 120 Days'
                END AS bucket,
                COALESCE(SUM(outstanding_amount), 0) AS amount,
                COUNT(*) AS invoice_count,
                COUNT(DISTINCT customer) AS customer_count
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND company = %(company)s
              AND outstanding_amount > 0.01
            GROUP BY bucket
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )
        ageing_map = {r.bucket: r for r in ageing_rows}
        bucket_defs = [
            ("0–30 Days", "#3b82f6"),
            ("31–60 Days", "#f59e0b"),
            ("61–90 Days", "#ea580c"),
            ("91–120 Days", "#ef4444"),
            ("Over 120 Days", "#b91c1c"),
        ]
        ageing_buckets = []
        for label, color in bucket_defs:
            row = ageing_map.get(label)
            amt = flt(row.amount) if row else 0.0
            share_pct = round((amt / positive_receivable) * 100, 1) if positive_receivable > 0 else 0.0
            ageing_buckets.append(
                {
                    "label": label,
                    "amount": amt,
                    "share_pct": share_pct,
                    "invoice_count": cint(row.invoice_count) if row else 0,
                    "customer_count": cint(row.customer_count) if row else 0,
                    "color": color,
                }
            )

        # 5. Days Sales Outstanding — Last 6 Months (Closing AR via GL Entry + FY YTD Sales)
        all_fys = frappe.get_all(
            "Fiscal Year",
            fields=["name", "year_start_date", "year_end_date"],
            order_by="year_start_date desc",
        )

        def _fy_start_for_date(target_d):
            for f in all_fys:
                if getdate(f.year_start_date) <= target_d <= getdate(f.year_end_date):
                    return getdate(f.year_start_date)
            return fy_start

        dso_points = []
        cur_month_start = get_first_day(as_of_date)
        for offset in range(-5, 1):
            m_start = add_months(cur_month_start, offset)
            m_end = as_of_date if offset == 0 else get_last_day(m_start)

            ar_bal = flt(
                frappe.db.sql(
                    """
                    SELECT COALESCE(SUM(gle.debit - gle.credit), 0)
                    FROM `tabGL Entry` gle
                    JOIN `tabAccount` acc ON gle.account = acc.name
                    WHERE gle.is_cancelled = 0
                      AND gle.company = %(company)s
                      AND acc.account_type = 'Receivable'
                      AND gle.posting_date <= %(m_end)s
                    """,
                    {"company": company, "m_end": m_end},
                )[0][0]
            )

            m_fy_start = _fy_start_for_date(m_end)
            m_ytd_days = max(1, (m_end - m_fy_start).days + 1)
            m_r90_start = add_days(m_end, -89)

            sales_row = frappe.db.sql(
                """
                SELECT
                    COALESCE(SUM(CASE WHEN posting_date BETWEEN %(fy_start)s AND %(m_end)s THEN base_grand_total ELSE 0 END), 0) AS ytd_sales,
                    COALESCE(SUM(CASE WHEN posting_date BETWEEN %(r90_start)s AND %(m_end)s THEN base_grand_total ELSE 0 END), 0) AS r90_sales
                FROM `tabSales Invoice`
                WHERE docstatus = 1
                  AND company = %(company)s
                  AND posting_date <= %(m_end)s
                """,
                {"company": company, "fy_start": m_fy_start, "r90_start": m_r90_start, "m_end": m_end},
                as_dict=True,
            )[0]

            m_ytd_sales = flt(sales_row.ytd_sales)
            m_r90_sales = flt(sales_row.r90_sales)

            # Match KPI Card 3 YTD formula (fallback to 90d rolling if start-of-FY has no YTD invoices yet)
            if m_ytd_sales > 0:
                m_dso = round((ar_bal / m_ytd_sales) * m_ytd_days, 1)
            elif m_r90_sales > 0:
                m_dso = round((ar_bal / m_r90_sales) * 90, 1)
            else:
                m_dso = 0.0

            m_dso_90d = round((ar_bal / m_r90_sales) * 90, 1) if m_r90_sales > 0 else 0.0

            dso_points.append(
                {
                    "label": m_start.strftime("%b %y"),
                    "month_full": m_start.strftime("%B %Y"),
                    "as_of": str(m_end),
                    "dso": max(0.0, m_dso),
                    "dso_90d": max(0.0, m_dso_90d),
                    "ar_balance": ar_bal,
                    "ytd_sales": m_ytd_sales,
                    "ytd_days": m_ytd_days,
                }
            )

        # 6. Largest Overdue Balances Report (Customer, District, Balance, Days, Last Paid)
        customer_rows = frappe.db.sql(
            """
            SELECT
                si.customer,
                COALESCE(NULLIF(MAX(si.customer_name), ''), si.customer) AS customer_name,
                MAX(c.custom_customer_address) AS raw_address,
                MAX(c.territory) AS raw_territory,
                COALESCE(SUM(CASE WHEN DATEDIFF(%(as_of)s, si.due_date) > 30 THEN si.outstanding_amount ELSE 0 END), 0) AS overdue_balance,
                COALESCE(SUM(si.outstanding_amount), 0) AS total_balance,
                MAX(CASE WHEN DATEDIFF(%(as_of)s, si.due_date) > 30 THEN DATEDIFF(%(as_of)s, si.due_date) ELSE 0 END) AS overdue_days,
                MAX(DATEDIFF(%(as_of)s, si.due_date)) AS max_age_days,
                COUNT(CASE WHEN DATEDIFF(%(as_of)s, si.due_date) > 30 THEN 1 END) AS overdue_invoices,
                COUNT(*) AS open_invoices,
                pe_agg.last_paid_date AS last_paid
            FROM `tabSales Invoice` si
            LEFT JOIN `tabCustomer` c ON c.name = si.customer
            LEFT JOIN (
                SELECT party, MAX(posting_date) AS last_paid_date
                FROM `tabPayment Entry`
                WHERE docstatus = 1
                  AND company = %(company)s
                  AND payment_type = 'Receive'
                  AND party_type = 'Customer'
                GROUP BY party
            ) pe_agg ON pe_agg.party = si.customer
            WHERE si.docstatus = 1
              AND si.company = %(company)s
              AND si.outstanding_amount > 0.01
            GROUP BY si.customer, pe_agg.last_paid_date
            ORDER BY overdue_balance DESC, total_balance DESC
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )

        overdue_balances = []
        for row in customer_rows:
            raw_loc = (row.raw_address or "").strip() or (row.raw_territory or "").strip()
            district = ", ".join(part.strip() for part in raw_loc.splitlines() if part.strip()) if raw_loc else "—"
            overdue_balances.append(
                {
                    "customer": row.customer,
                    "customer_name": row.customer_name,
                    "district": district,
                    "overdue_balance": flt(row.overdue_balance),
                    "total_balance": flt(row.total_balance),
                    "overdue_days": cint(row.overdue_days),
                    "max_age_days": cint(row.max_age_days),
                    "overdue_invoices": cint(row.overdue_invoices),
                    "open_invoices": cint(row.open_invoices),
                    "last_paid": str(row.last_paid) if row.last_paid else None,
                }
            )

        return {
            "success": True,
            "company": company,
            "as_of_date": as_of_str,
            "fiscal_year": fy_name,
            "ytd_days": ytd_days,
            "kpis": {
                "total_receivable": total_receivable,
                "open_customers_count": cint(rec_summary.open_customers_count),
                "open_invoices_count": cint(rec_summary.open_invoices_count),
                "current_0_30_amount": current_0_30_amount,
                "overdue_amount": overdue_amount,
                "overdue_pct": overdue_pct,
                "overdue_customers_count": cint(rec_summary.overdue_gt_30_customers),
                "overdue_invoices_count": cint(rec_summary.overdue_gt_30_invoices),
                "overdue_gt_90_amount": overdue_gt_90_amount,
                "dso_ytd": dso_ytd,
                "dso_90d": dso_90d,
                "weighted_avg_age": weighted_avg_age,
                "collection_efficiency_ytd": collection_efficiency_ytd,
                "collection_efficiency_30d": collection_efficiency_30d,
                "ytd_billed": ytd_billed,
                "ytd_collected": ytd_collected,
                "ytd_payment_count": cint(collection_stats.ytd_payment_count),
                "unallocated_amount": flt(collection_stats.total_unallocated),
            },
            "ageing": {
                "total": positive_receivable,
                "buckets": ageing_buckets,
            },
            "dso_trend": {
                "target_days": 25,
                "points": dso_points,
            },
            "overdue_balances": overdue_balances,
        }
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Receivables2 KPI Error")
        return {"success": False, "error": str(e)}

