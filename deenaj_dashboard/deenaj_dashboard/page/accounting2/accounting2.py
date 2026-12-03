import frappe
from frappe.utils import today, add_years, getdate, add_months, flt
import traceback


def _get_default_company():
    """Return user's default company or the first available company."""
    company = frappe.defaults.get_user_default("company")
    if company:
        return company
    return frappe.db.get_value("Company", {}, "name")


def _resolve_fiscal_year(fiscal_year=None):
    """Resolve explicit, user-default, current-date, or latest Fiscal Year."""
    if fiscal_year:
        return fiscal_year
    fy = frappe.defaults.get_user_default("fiscal_year")
    if fy:
        return fy
    fy = frappe.db.get_value(
        "Fiscal Year",
        {"year_start_date": ["<=", today()], "year_end_date": [">=", today()]},
        "name",
    )
    if fy:
        return fy
    return frappe.db.get_value("Fiscal Year", {}, "name", order_by="year_start_date desc")


# 1. KPI Endpoint
@frappe.whitelist()
def get_ytd_kpis():
    try:
        company = _get_default_company()
        if not company:
            return {"error": "No Company configured in the system."}

        fiscal_year = _resolve_fiscal_year()
        if not fiscal_year:
            return {"error": "Active Fiscal Year not found."}

        c_start = frappe.db.get_value("Fiscal Year", fiscal_year, "year_start_date")
        c_end = today()
        p_start = add_years(c_start, -1)
        p_end = add_years(c_end, -1)

        def get_balance(start, end, account_condition, is_expense=False):
            math_logic = "debit - credit" if is_expense else "credit - debit"
            query = f"""
                SELECT COALESCE(SUM({math_logic}), 0) FROM `tabGL Entry` gle
                JOIN `tabAccount` acc ON gle.account = acc.name
                WHERE gle.is_cancelled = 0
                  AND gle.voucher_type != 'Period Closing Voucher'
                  AND gle.company = %s
                  AND gle.posting_date BETWEEN %s AND %s
                  AND {account_condition}
            """
            result = frappe.db.sql(query, (company, start, end))
            return flt(result[0][0]) if result else 0.0

        itda_cond = (
            "acc.root_type = 'Expense' AND ("
            "acc.account_type IN ('Depreciation', 'Tax') "
            "OR acc.name LIKE '%%Finance%%' "
            "OR acc.name LIKE '%%Interest%%' "
            "OR acc.name LIKE '%%Amortization%%' "
            "OR acc.name LIKE '%%Tax%%'"
            ")"
        )

        rev_c = get_balance(c_start, c_end, "acc.root_type = 'Income'")
        cogs_c = get_balance(c_start, c_end, "acc.account_type = 'Cost of Goods Sold'", True)
        exp_c = get_balance(c_start, c_end, "acc.root_type = 'Expense'", True)
        dep_c = get_balance(c_start, c_end, "acc.account_type = 'Depreciation'", True)
        itda_c = get_balance(c_start, c_end, itda_cond, True)

        rev_p = get_balance(p_start, p_end, "acc.root_type = 'Income'")
        cogs_p = get_balance(p_start, p_end, "acc.account_type = 'Cost of Goods Sold'", True)
        exp_p = get_balance(p_start, p_end, "acc.root_type = 'Expense'", True)
        itda_p = get_balance(p_start, p_end, itda_cond, True)

        gp_c = rev_c - cogs_c
        gm_pct_c = (gp_c / rev_c * 100) if rev_c > 0 else 0.0
        np_c = rev_c - exp_c
        np_pct_c = (np_c / rev_c * 100) if rev_c > 0 else 0.0
        ebitda_c = np_c + itda_c
        ebitda_pct_c = (ebitda_c / rev_c * 100) if rev_c > 0 else 0.0

        gp_p = rev_p - cogs_p
        gm_pct_p = (gp_p / rev_p * 100) if rev_p > 0 else 0.0
        np_p = rev_p - exp_p
        ebitda_p = np_p + itda_p

        return {
            "fiscal_year": fiscal_year,
            "revenue": rev_c,
            "revenue_change_pct": ((rev_c - rev_p) / rev_p * 100) if rev_p > 0 else 0.0,
            "gm_pct": gm_pct_c,
            "gm_pts_change": gm_pct_c - gm_pct_p,
            "gm_pct_p": gm_pct_p,
            "ebitda": ebitda_c,
            "ebitda_pct": ebitda_pct_c,
            "ebitda_change": (ebitda_c - ebitda_p),
            "np": np_c,
            "np_pct": np_pct_c,
            "depreciation": dep_c,
        }
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Accounting2 KPIs Error")
        return {"error": str(e)}


# 2. Filter Helpers
@frappe.whitelist()
def get_fiscal_years():
    return frappe.get_all("Fiscal Year", pluck="name", order_by="year_start_date desc")


# 3. Chart Data Endpoint (Line Chart)
@frappe.whitelist()
def get_monthly_revenue_chart(fiscal_year=None):
    try:
        company = _get_default_company()
        if not company:
            return {"error": "No Company configured in the system."}

        fiscal_year = _resolve_fiscal_year(fiscal_year)
        if not fiscal_year:
            return {"error": "Active Fiscal Year not found."}

        fy_doc = frappe.db.get_value(
            "Fiscal Year", fiscal_year, ["year_start_date", "year_end_date"], as_dict=True
        )
        if not fy_doc:
            return {"error": f"Fiscal Year '{fiscal_year}' not found."}

        c_start, c_end_fy = fy_doc.year_start_date, fy_doc.year_end_date

        monthly_query = """
            SELECT YEAR(gle.posting_date) AS year_num,
                   MONTH(gle.posting_date) AS month_num,
                   COALESCE(SUM(gle.credit - gle.debit), 0) AS revenue
            FROM `tabGL Entry` gle
            JOIN `tabAccount` acc ON gle.account = acc.name
            WHERE gle.is_cancelled = 0
              AND gle.voucher_type != 'Period Closing Voucher'
              AND acc.root_type = 'Income'
              AND gle.company = %s
              AND gle.posting_date BETWEEN %s AND %s
            GROUP BY YEAR(gle.posting_date), MONTH(gle.posting_date)
        """
        monthly_data = frappe.db.sql(monthly_query, (company, c_start, c_end_fy), as_dict=True)
        revenue_map = {(d.year_num, d.month_num): flt(d.revenue) for d in monthly_data}

        chart_labels, chart_values = [], []
        current_date, end_date = getdate(c_start), getdate(c_end_fy)
        cur_today = getdate(today())

        while current_date <= end_date:
            chart_labels.append(current_date.strftime("%b"))
            if (current_date.year, current_date.month) > (cur_today.year, cur_today.month):
                # Do not plot zero drops for upcoming months not yet reached
                chart_values.append(None)
            else:
                chart_values.append(revenue_map.get((current_date.year, current_date.month), 0.0))
            current_date = add_months(current_date, 1)

        return {"chart_labels": chart_labels, "chart_values": chart_values, "active_fy": fiscal_year}
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Accounting2 Revenue Chart Error")
        return {"error": str(e)}


# 4. Expense Breakdown Endpoint (Bar Chart)
@frappe.whitelist()
def get_expense_breakdown(fiscal_year=None):
    try:
        company = _get_default_company()
        if not company:
            return {"error": "No Company configured in the system."}

        fiscal_year = _resolve_fiscal_year(fiscal_year)
        if not fiscal_year:
            return {"error": "Active Fiscal Year not found."}

        fy_doc = frappe.db.get_value(
            "Fiscal Year", fiscal_year, ["year_start_date", "year_end_date"], as_dict=True
        )
        if not fy_doc:
            return {"error": f"Fiscal Year '{fiscal_year}' not found."}

        c_start, c_end_fy = fy_doc.year_start_date, fy_doc.year_end_date

        query = """
            SELECT a.account_name AS category_name,
                   SUM(g.debit - g.credit) AS amount,
                   COALESCE(ROUND((SUM(g.debit - g.credit) / NULLIF(total_rev.revenue, 0)) * 100, 2), 0) AS percentage_of_revenue
            FROM `tabGL Entry` g
            JOIN `tabAccount` a ON g.account = a.name
            CROSS JOIN (
                SELECT SUM(t1.credit - t1.debit) AS revenue
                FROM `tabGL Entry` t1
                JOIN `tabAccount` a1 ON t1.account = a1.name
                WHERE a1.root_type = 'Income'
                  AND t1.is_cancelled = 0
                  AND t1.voucher_type != 'Period Closing Voucher'
                  AND t1.company = %s
                  AND t1.posting_date BETWEEN %s AND %s
            ) total_rev
            WHERE a.root_type = 'Expense'
              AND g.is_cancelled = 0
              AND g.voucher_type != 'Period Closing Voucher'
              AND g.company = %s
              AND g.posting_date BETWEEN %s AND %s
            GROUP BY a.account_name, total_rev.revenue
            HAVING amount > 0
            ORDER BY amount DESC
            LIMIT 15
        """
        return frappe.db.sql(query, (company, c_start, c_end_fy, company, c_start, c_end_fy), as_dict=True)
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Accounting2 Expense Breakdown Error")
        return {"error": str(e)}


# -------------------------
# 5. Dynamic Multi-Year P&L Endpoint
# -------------------------
@frappe.whitelist()
def get_multi_year_pnl(from_year=None, to_year=None):
    try:
        company = _get_default_company()
        if not company:
            return {"error": "No Company configured in the system."}

        # 1. Handle defaults if filters aren't provided
        all_fys_docs = frappe.get_all(
            "Fiscal Year", fields=["name", "year_start_date"], order_by="year_start_date desc"
        )
        if not all_fys_docs:
            return {"error": "No Fiscal Years found in the system."}

        if not to_year:
            to_year = all_fys_docs[0].name
        if not from_year:
            from_index = min(2, len(all_fys_docs) - 1)
            from_year = all_fys_docs[from_index].name

        start_doc = frappe.db.get_value("Fiscal Year", from_year, "year_start_date", as_dict=True)
        end_doc = frappe.db.get_value("Fiscal Year", to_year, "year_start_date", as_dict=True)

        if not start_doc or not end_doc:
            return {"error": "Invalid Fiscal Year selected."}

        # 2. Swap if user puts a newer year in "From" and older year in "To"
        if start_doc.year_start_date > end_doc.year_start_date:
            from_year, to_year = to_year, from_year
            start_doc, end_doc = end_doc, start_doc

        # 3. Get chronologically ordered FYs for the pivot columns
        fys_in_range = frappe.get_all(
            "Fiscal Year",
            filters={"year_start_date": ["between", (start_doc.year_start_date, end_doc.year_start_date)]},
            order_by="year_start_date asc",
            pluck="name",
        )

        if not fys_in_range:
            return {
                "columns": ["Account Type", "Account Name", "Total"],
                "data": [],
                "from_year": from_year,
                "to_year": to_year,
            }

        # 4. Dynamically build the SQL SELECT clauses for the columns
        select_clauses = []
        net_profit_clauses = []

        for fy in fys_in_range:
            safe_alias = fy.replace("`", "")
            escaped_fy = frappe.db.escape(fy)
            select_clauses.append(f"""
                SUM(CASE WHEN g.fiscal_year = {escaped_fy} THEN
                    CASE WHEN a.root_type = 'Income' THEN (g.credit - g.debit) ELSE (g.debit - g.credit) END
                ELSE 0 END) AS `{safe_alias}`
            """)
            net_profit_clauses.append(f"""
                SUM(CASE WHEN g.fiscal_year = {escaped_fy} THEN (g.credit - g.debit) ELSE 0 END) AS `{safe_alias}`
            """)

        # 5. Build the final query scoped strictly to fys_in_range so Total matches visible columns
        query = f"""
            SELECT * FROM (
                SELECT
                    a.root_type AS "Account Type",
                    a.account_name AS "Account Name",
                    {", ".join(select_clauses)},
                    SUM(CASE WHEN a.root_type = 'Income' THEN (g.credit - g.debit) ELSE (g.debit - g.credit) END) AS "Total"
                FROM `tabGL Entry` g
                JOIN `tabAccount` a ON g.account = a.name
                WHERE a.report_type = 'Profit and Loss'
                  AND g.is_cancelled = 0
                  AND g.voucher_type != 'Period Closing Voucher'
                  AND g.company = %(company)s
                  AND g.fiscal_year IN %(fys)s
                GROUP BY a.root_type, a.account_name

                UNION ALL

                SELECT
                    'Summary' AS "Account Type",
                    'NET PROFIT / (LOSS)' AS "Account Name",
                    {", ".join(net_profit_clauses)},
                    SUM(g.credit - g.debit) AS "Total"
                FROM `tabGL Entry` g
                JOIN `tabAccount` a ON g.account = a.name
                WHERE a.report_type = 'Profit and Loss'
                  AND g.is_cancelled = 0
                  AND g.voucher_type != 'Period Closing Voucher'
                  AND g.company = %(company)s
                  AND g.fiscal_year IN %(fys)s
            ) AS combined
            ORDER BY
                CASE
                    WHEN `Account Type` = 'Income' THEN 1
                    WHEN `Account Type` = 'Expense' THEN 2
                    ELSE 3
                END,
                `Account Name`
        """

        raw_data = frappe.db.sql(
            query, {"company": company, "fys": tuple(fys_in_range)}, as_dict=True
        )

        # 6. Filter out zero-balance rows in Python for a cleaner report
        filtered_data = [
            row
            for row in raw_data
            if abs(flt(row.get("Total"))) > 0.01 or row.get("Account Type") == "Summary"
        ]

        columns = ["Account Type", "Account Name"] + fys_in_range + ["Total"]

        return {
            "columns": columns,
            "data": filtered_data,
            "from_year": from_year,
            "to_year": to_year,
        }

    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Multi Year P&L Error")
        return {"error": str(e)}
