# pyrefly: ignore[missing-import]
import frappe
# pyrefly: ignore[missing-import, unused-import]
from frappe import _
# pyrefly: ignore[missing-import]
from frappe.utils import (
    today,
    getdate,
    add_months,
    add_days,
    flt,
    cint,
    get_first_day,
    get_last_day
)
import json
import datetime


@frappe.whitelist()
def get_filter_meta():
    """Returns available companies, customers, and data date range."""
    companies = frappe.get_all("Company", fields=["name", "default_currency"], order_by="name asc")
    default_company = frappe.defaults.get_user_default("company")
    if not default_company and companies:
        default_company = companies[0].name

    customers = frappe.get_all("Customer", fields=["name", "customer_name"], order_by="customer_name asc", limit=500)
    
    # Get date range bounds from Sales Invoices
    date_bounds = frappe.db.sql("""
        SELECT MIN(posting_date) AS min_date, MAX(posting_date) AS max_date
        FROM `tabSales Invoice`
        WHERE docstatus = 1
    """, as_dict=True)

    min_date = date_bounds[0].min_date if date_bounds and date_bounds[0].min_date else add_months(today(), -1)
    max_date = date_bounds[0].max_date if date_bounds and date_bounds[0].max_date else today()

    return {
        "companies": companies,
        "default_company": default_company,
        "customers": customers,
        "min_date": str(min_date),
        "max_date": str(max_date),
        "today": str(today())
    }


@frappe.whitelist()
def get_sales_dashboard_data(filters=None):
    """
    Main API endpoint for Sales Dashboard.
    Accepts filters:
        - from_date (YYYY-MM-DD)
        - to_date (YYYY-MM-DD)
        - company (optional)
        - customer (optional)
    """
    try:
        if isinstance(filters, str):
            filters = json.loads(filters)
        filters = filters or {}

        # 1. Resolve Company
        company = filters.get("company")
        if not company:
            company = frappe.defaults.get_user_default("company")
            if not company:
                first_comp = frappe.get_all("Company", pluck="name", limit=1)
                company = first_comp[0] if first_comp else None

        company_currency = "INR"
        if company:
            company_currency = frappe.db.get_value("Company", company, "default_currency") or "INR"

        # 2. Resolve Dates
        curr_today = getdate(today())
        to_date = getdate(filters.get("to_date")) if filters.get("to_date") else curr_today
        from_date = getdate(filters.get("from_date")) if filters.get("from_date") else get_first_day(to_date)
        
        # Ensure from_date <= to_date
        if from_date > to_date:
            from_date, to_date = to_date, from_date

        customer_filter = filters.get("customer")

        # 3. Calculate KPIs
        # 3.1 Outstanding Amount (Total submitted sales invoices with outstanding amount > 0)
        outstanding_params = {"company": company}
        company_cond = "AND company = %(company)s" if company else ""

        total_outstanding_query = f"""
            SELECT COALESCE(SUM(outstanding_amount), 0) AS total_outstanding,
                   COUNT(name) AS unpaid_invoices_count
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND outstanding_amount > 0.01
              {company_cond}
        """
        outstanding_res = frappe.db.sql(total_outstanding_query, outstanding_params, as_dict=True)
        total_outstanding = flt(outstanding_res[0].total_outstanding) if outstanding_res else 0.0
        unpaid_invoices_count = cint(outstanding_res[0].unpaid_invoices_count) if outstanding_res else 0

        # Period-specific outstanding
        period_outstanding_query = f"""
            SELECT COALESCE(SUM(outstanding_amount), 0) AS period_outstanding
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND posting_date BETWEEN %(from_date)s AND %(to_date)s
              AND outstanding_amount > 0.01
              {company_cond}
        """
        p_out_res = frappe.db.sql(period_outstanding_query, {
            "company": company, "from_date": from_date, "to_date": to_date
        }, as_dict=True)
        period_outstanding = flt(p_out_res[0].period_outstanding) if p_out_res else 0.0

        # 3.2 Payment Today Received
        payment_today_query = f"""
            SELECT COALESCE(SUM(base_received_amount), SUM(paid_amount), 0) AS today_payment,
                   COUNT(name) AS entry_count
            FROM `tabPayment Entry`
            WHERE docstatus = 1
              AND payment_type = 'Receive'
              AND posting_date = %(today)s
              {company_cond}
        """
        pay_today_res = frappe.db.sql(payment_today_query, {"company": company, "today": curr_today}, as_dict=True)
        today_payment = flt(pay_today_res[0].today_payment) if pay_today_res else 0.0
        today_payment_count = cint(pay_today_res[0].entry_count) if pay_today_res else 0

        # Period Payments Received
        payment_period_query = f"""
            SELECT COALESCE(SUM(base_received_amount), SUM(paid_amount), 0) AS period_payment,
                   COUNT(name) AS entry_count
            FROM `tabPayment Entry`
            WHERE docstatus = 1
              AND payment_type = 'Receive'
              AND posting_date BETWEEN %(from_date)s AND %(to_date)s
              {company_cond}
        """
        pay_period_res = frappe.db.sql(payment_period_query, {
            "company": company, "from_date": from_date, "to_date": to_date
        }, as_dict=True)
        period_payment = flt(pay_period_res[0].period_payment) if pay_period_res else 0.0
        period_payment_count = cint(pay_period_res[0].entry_count) if pay_period_res else 0

        # 3.3 Today Sales Amount
        today_sales_query = f"""
            SELECT COALESCE(SUM(base_grand_total), 0) AS today_sales,
                   COUNT(name) AS today_inv_count
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND posting_date = %(today)s
              {company_cond}
        """
        today_sales_res = frappe.db.sql(today_sales_query, {"company": company, "today": curr_today}, as_dict=True)
        today_sales = flt(today_sales_res[0].today_sales) if today_sales_res else 0.0
        today_sales_count = cint(today_sales_res[0].today_inv_count) if today_sales_res else 0

        # Period Sales Amount
        period_sales_query = f"""
            SELECT COALESCE(SUM(base_grand_total), 0) AS period_sales,
                   COUNT(name) AS period_inv_count
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND posting_date BETWEEN %(from_date)s AND %(to_date)s
              {company_cond}
        """
        period_sales_res = frappe.db.sql(period_sales_query, {
            "company": company, "from_date": from_date, "to_date": to_date
        }, as_dict=True)
        period_sales = flt(period_sales_res[0].period_sales) if period_sales_res else 0.0
        period_sales_count = cint(period_sales_res[0].period_inv_count) if period_sales_res else 0

        # 3.4 Monthly Sales Amount (Month of to_date)
        month_start_date = get_first_day(to_date)
        month_end_date = get_last_day(to_date)
        month_name = to_date.strftime("%B %Y")

        monthly_sales_query = f"""
            SELECT COALESCE(SUM(base_grand_total), 0) AS monthly_sales,
                   COUNT(name) AS month_inv_count
            FROM `tabSales Invoice`
            WHERE docstatus = 1
              AND posting_date BETWEEN %(month_start)s AND %(month_end)s
              {company_cond}
        """
        month_sales_res = frappe.db.sql(monthly_sales_query, {
            "company": company, "month_start": month_start_date, "month_end": month_end_date
        }, as_dict=True)
        monthly_sales = flt(month_sales_res[0].monthly_sales) if month_sales_res else 0.0
        monthly_sales_count = cint(month_sales_res[0].month_inv_count) if month_sales_res else 0

        # 4. Report: Sales Invoices with Items, Outstanding & Overdue Status
        report_conditions = [
            "si.docstatus = 1",
            "si.posting_date BETWEEN %(from_date)s AND %(to_date)s"
        ]
        report_params = {
            "from_date": from_date,
            "to_date": to_date,
            "curr_today": curr_today
        }

        if company:
            report_conditions.append("si.company = %(company)s")
            report_params["company"] = company

        if customer_filter:
            report_conditions.append("si.customer = %(customer)s")
            report_params["customer"] = customer_filter

        report_where = "WHERE " + " AND ".join(report_conditions)

        customer_item_query = f"""
            SELECT
                si.name AS invoice_no,
                si.posting_date,
                si.due_date,
                si.customer,
                COALESCE(NULLIF(si.customer_name, ''), si.customer) AS customer_name,
                COALESCE(SUM(sii.qty), 0) AS total_qty,
                COALESCE(NULLIF(MAX(sii.stock_uom), ''), 'Nos') AS uom,
                ROUND(si.base_grand_total, 2) AS total_amount,
                ROUND(si.outstanding_amount, 2) AS outstanding_amount,
                ROUND(si.base_grand_total - si.outstanding_amount, 2) AS paid_amount,
                CASE
                    WHEN si.outstanding_amount > 0.01 AND (si.due_date < %(curr_today)s OR si.status = 'Overdue') THEN 'Overdue'
                    WHEN si.outstanding_amount > 0.01 THEN 'Unpaid'
                    ELSE 'Paid'
                END AS status
            FROM `tabSales Invoice` si
            LEFT JOIN `tabSales Invoice Item` sii ON sii.parent = si.name
            {report_where}
            GROUP BY si.name, si.posting_date, si.due_date, si.customer, customer_name, si.base_grand_total, si.outstanding_amount
            ORDER BY si.posting_date DESC, si.creation DESC
        """
        report_data = frappe.db.sql(customer_item_query, report_params, as_dict=True)

        # Aggregate report summaries
        report_total_qty = 0.0
        report_total_amount = 0.0
        report_total_paid = 0.0
        report_total_outstanding = 0.0
        report_total_overdue = 0.0
        unique_customers = set()

        for row in report_data:
            if row.get("posting_date"):
                row["posting_date"] = str(row["posting_date"])
            if row.get("due_date"):
                row["due_date"] = str(row["due_date"])

            qty = flt(row.total_qty)
            amt = flt(row.total_amount)
            paid = flt(row.paid_amount)
            out = flt(row.outstanding_amount)
            report_total_qty += qty
            report_total_amount += amt
            report_total_paid += paid
            report_total_outstanding += out
            if row.status == "Overdue":
                report_total_overdue += out
            unique_customers.add(row.customer)

        # Compute percentage contribution
        for row in report_data:
            row.contribution_pct = round((flt(row.total_amount) / report_total_amount * 100), 2) if report_total_amount > 0 else 0.0

        # 5. Sales Trend dynamically filtered based on date filter (from_date to to_date)
        delta_days = (to_date - from_date).days
        trend_labels = []
        trend_values = []
        trend_counts = []

        if delta_days <= 45:
            # Daily Trend for short ranges / single month - plot actual sales dates
            trend_unit = "daily"
            trend_title = "Daily Sales Trend"
            trend_subtitle = f"({from_date.strftime('%d %b %Y')} to {to_date.strftime('%d %b %Y')})"
            trend_query = f"""
                SELECT
                    DATE_FORMAT(posting_date, '%%Y-%%m-%%d') AS d_key,
                    DATE_FORMAT(posting_date, '%%d %%b') AS d_label,
                    ROUND(SUM(base_grand_total), 2) AS total_sales,
                    COUNT(name) AS invoice_count
                FROM `tabSales Invoice`
                WHERE docstatus = 1
                  AND posting_date BETWEEN %(from_date)s AND %(to_date)s
                  {company_cond}
                GROUP BY d_key, d_label
                ORDER BY d_key ASC
            """
            trend_raw = frappe.db.sql(trend_query, {
                "company": company, "from_date": from_date, "to_date": to_date
            }, as_dict=True)

            for r in trend_raw:
                trend_labels.append(r.d_label)
                trend_values.append(flt(r.total_sales))
                trend_counts.append(cint(r.invoice_count))

        else:
            # Monthly Trend across the selected date range - plot actual sales months
            trend_unit = "monthly"
            trend_title = "Monthly Sales Trend"
            trend_subtitle = f"({from_date.strftime('%b %Y')} to {to_date.strftime('%b %Y')})"
            trend_start_month = get_first_day(from_date)
            trend_query = f"""
                SELECT
                    DATE_FORMAT(posting_date, '%%Y-%%m') AS ym,
                    DATE_FORMAT(posting_date, '%%b %%y') AS month_label,
                    ROUND(SUM(base_grand_total), 2) AS total_sales,
                    COUNT(name) AS invoice_count
                FROM `tabSales Invoice`
                WHERE docstatus = 1
                  AND posting_date BETWEEN %(trend_start)s AND %(trend_end)s
                  {company_cond}
                GROUP BY ym, month_label
                ORDER BY ym ASC
            """
            trend_raw = frappe.db.sql(trend_query, {
                "company": company,
                "trend_start": trend_start_month,
                "trend_end": to_date
            }, as_dict=True)

            for r in trend_raw:
                trend_labels.append(r.month_label)
                trend_values.append(flt(r.total_sales))
                trend_counts.append(cint(r.invoice_count))

        # 6. Top 5 Customers in period
        top_customers_query = f"""
            SELECT
                COALESCE(NULLIF(si.customer_name, ''), si.customer) AS customer_name,
                ROUND(SUM(si.base_grand_total), 2) AS total_amount,
                COUNT(si.name) AS invoice_count
            FROM `tabSales Invoice` si
            {report_where}
            GROUP BY si.customer, customer_name
            ORDER BY total_amount DESC
            LIMIT 6
        """
        top_customers = frappe.db.sql(top_customers_query, report_params, as_dict=True)

        # 7. Top Selling Items in period
        top_items_query = f"""
            SELECT
                COALESCE(NULLIF(sii.item_name, ''), sii.item_code) AS item_name,
                sii.item_code,
                ROUND(SUM(sii.qty), 2) AS total_qty,
                ROUND(SUM(sii.base_net_amount), 2) AS total_amount
            FROM `tabSales Invoice Item` sii
            JOIN `tabSales Invoice` si ON sii.parent = si.name
            {report_where}
            GROUP BY sii.item_code, item_name
            ORDER BY total_amount DESC
            LIMIT 6
        """
        top_items = frappe.db.sql(top_items_query, report_params, as_dict=True)

        # 6. Shrimp Batch Sales Qty & Value per batch cycle
        shrimp_batches = frappe.get_all(
            "Shrimp Batch",
            fields=["name", "cycle_no", "start_date", "status"],
            order_by="start_date asc"
        )
        batch_chart_data = []
        for i, b in enumerate(shrimp_batches):
            b_start = b.start_date
            if not b_start:
                continue

            if i + 1 < len(shrimp_batches) and shrimp_batches[i + 1].start_date:
                b_next_start = shrimp_batches[i + 1].start_date
                b_end = add_days(b_next_start, -1)
                b_date_cond = "si.posting_date >= %(b_start)s AND si.posting_date < %(b_next_start)s"
                b_params = {"b_start": b_start, "b_next_start": b_next_start}
            else:
                b_end = curr_today
                b_date_cond = "si.posting_date >= %(b_start)s"
                b_params = {"b_start": b_start}

            if company:
                b_date_cond += " AND si.company = %(company)s"
                b_params["company"] = company

            b_sales = frappe.db.sql(f"""
                SELECT 
                    COALESCE(SUM(sii.qty), 0) AS total_qty,
                    COALESCE(SUM(sii.base_net_amount), 0) AS total_amount,
                    COALESCE(NULLIF(MAX(sii.stock_uom), ''), 'Nos') AS uom,
                    COUNT(DISTINCT si.name) AS invoice_count
                FROM `tabSales Invoice Item` sii
                JOIN `tabSales Invoice` si ON sii.parent = si.name
                WHERE si.docstatus = 1 AND {b_date_cond}
            """, b_params, as_dict=True)

            r_batch = b_sales[0] if b_sales else {}
            batch_chart_data.append({
                "id": b.name,
                "cycle_no": b.cycle_no or b.name,
                "start_date": str(b_start),
                "end_date": str(b_end) if b_end else "",
                "status": b.status or "Completed",
                "total_qty": flt(r_batch.get("total_qty") or 0),
                "total_amount": flt(r_batch.get("total_amount") or 0),
                "uom": r_batch.get("uom") or "Nos",
                "invoice_count": cint(r_batch.get("invoice_count") or 0)
            })

        return {
            "success": True,
            "currency": company_currency,
            "company": company,
            "filters": {
                "from_date": str(from_date),
                "to_date": str(to_date),
                "month_name": month_name,
                "customer": customer_filter
            },
            "kpis": {
                "total_outstanding": total_outstanding,
                "unpaid_invoices_count": unpaid_invoices_count,
                "period_outstanding": period_outstanding,
                "today_payment": today_payment,
                "today_payment_count": today_payment_count,
                "period_payment": period_payment,
                "period_payment_count": period_payment_count,
                "today_sales": today_sales,
                "today_sales_count": today_sales_count,
                "period_sales": period_sales,
                "period_sales_count": period_sales_count,
                "monthly_sales": monthly_sales,
                "monthly_sales_count": monthly_sales_count,
                "report_total_qty": report_total_qty,
                "report_total_amount": report_total_amount,
                "report_total_paid": report_total_paid,
                "report_total_outstanding": report_total_outstanding,
                "report_total_overdue": report_total_overdue,
                "active_customers_count": len(unique_customers),
                "items_count": len(top_items) if top_items else 0
            },
            "customer_item_report": report_data,
            "trend": {
                "unit": trend_unit,
                "title": trend_title,
                "subtitle": trend_subtitle,
                "labels": trend_labels,
                "values": trend_values,
                "counts": trend_counts
            },
            "shrimp_batches": batch_chart_data,
            "top_customers": top_customers,
            "top_items": top_items,
            "recent_invoices": [],
            "recent_payments": []
        }

    except Exception as e:
        frappe.log_error(frappe.get_traceback(), "Sales Dashboard API Error")
        return {
            "success": False,
            "error": str(e)
        }


@frappe.whitelist()
def get_kpi_drilldown(kpi_type, from_date=None, to_date=None, company=None, customer=None, sub_type="default"):
    """
    Returns drill-down data records for KPI card pop-up dialog.
    Supported kpi_types:
      - 'today_sales'
      - 'monthly_sales'
      - 'outstanding'
      - 'qty_sold'
      - 'today_payment'
    """
    try:
        curr_today = getdate(today())
        to_date = getdate(to_date) if to_date else curr_today
        from_date = getdate(from_date) if from_date else get_first_day(to_date)
        if from_date > to_date:
            from_date, to_date = to_date, from_date

        if not company:
            company = frappe.defaults.get_user_default("company")

        company_cond = "AND company = %(company)s" if company else ""
        cust_cond = "AND customer = %(customer)s" if customer else ""
        cust_si_cond = "AND si.customer = %(customer)s" if customer else ""
        cust_pe_cond = "AND party = %(customer)s" if customer else ""

        params = {
            "company": company,
            "today": curr_today,
            "from_date": from_date,
            "to_date": to_date,
            "customer": customer
        }

        records = []
        summary = {}

        if kpi_type == "today_sales":
            # Count today vs period
            today_count_res = frappe.db.sql(f"""
                SELECT COUNT(name) AS cnt FROM `tabSales Invoice`
                WHERE docstatus = 1 AND posting_date = %(today)s {company_cond} {cust_cond}
            """, params, as_dict=True)
            today_count = cint(today_count_res[0].cnt) if today_count_res else 0

            period_count_res = frappe.db.sql(f"""
                SELECT COUNT(name) AS cnt FROM `tabSales Invoice`
                WHERE docstatus = 1 AND posting_date BETWEEN %(from_date)s AND %(to_date)s {company_cond} {cust_cond}
            """, params, as_dict=True)
            period_count = cint(period_count_res[0].cnt) if period_count_res else 0

            # Smart default: if today has no sales but period has sales, default to period
            if sub_type in (None, "default", ""):
                use_period = (today_count == 0 and period_count > 0)
            else:
                use_period = (sub_type == "period")

            date_cond = "posting_date BETWEEN %(from_date)s AND %(to_date)s" if use_period else "posting_date = %(today)s"
            title = f"Sales Invoices: {from_date.strftime('%d %b %Y')} to {to_date.strftime('%d %b %Y')}" if use_period else f"Today's Sales Invoices ({curr_today.strftime('%d %b %Y')})"
            
            query = f"""
                SELECT
                    name,
                    posting_date,
                    customer,
                    COALESCE(NULLIF(customer_name, ''), customer) AS customer_name,
                    ROUND(base_grand_total, 2) AS grand_total,
                    ROUND(outstanding_amount, 2) AS outstanding_amount,
                    status,
                    due_date
                FROM `tabSales Invoice`
                WHERE docstatus = 1
                  AND {date_cond}
                  {company_cond}
                  {cust_cond}
                ORDER BY posting_date DESC, creation DESC
            """
            records = frappe.db.sql(query, params, as_dict=True)
            total_amt = sum(flt(r.grand_total) for r in records)
            summary = {
                "title": title,
                "count": len(records),
                "total_amount": total_amt,
                "label": "Invoiced Total",
                "sub_type": "period" if use_period else "today",
                "today_count": today_count,
                "period_count": period_count
            }

        elif kpi_type == "monthly_sales":
            month_start = get_first_day(to_date)
            month_end = get_last_day(to_date)
            params["month_start"] = month_start
            params["month_end"] = month_end
            month_label = to_date.strftime("%B %Y")

            query = f"""
                SELECT
                    name,
                    posting_date,
                    customer,
                    COALESCE(NULLIF(customer_name, ''), customer) AS customer_name,
                    ROUND(base_grand_total, 2) AS grand_total,
                    ROUND(outstanding_amount, 2) AS outstanding_amount,
                    status,
                    due_date
                FROM `tabSales Invoice`
                WHERE docstatus = 1
                  AND posting_date BETWEEN %(month_start)s AND %(month_end)s
                  {company_cond}
                  {cust_cond}
                ORDER BY posting_date DESC, creation DESC
            """
            records = frappe.db.sql(query, params, as_dict=True)
            total_amt = sum(flt(r.grand_total) for r in records)
            summary = {
                "title": f"Monthly Sales Invoices ({month_label})",
                "count": len(records),
                "total_amount": total_amt,
                "label": "Month Invoiced Total"
            }

        elif kpi_type == "outstanding":
            all_count_res = frappe.db.sql(f"""
                SELECT COUNT(name) AS cnt FROM `tabSales Invoice`
                WHERE docstatus = 1 AND outstanding_amount > 0.01 {company_cond} {cust_cond}
            """, params, as_dict=True)
            all_count = cint(all_count_res[0].cnt) if all_count_res else 0

            period_count_res = frappe.db.sql(f"""
                SELECT COUNT(name) AS cnt FROM `tabSales Invoice`
                WHERE docstatus = 1 AND outstanding_amount > 0.01 AND posting_date BETWEEN %(from_date)s AND %(to_date)s {company_cond} {cust_cond}
            """, params, as_dict=True)
            period_count = cint(period_count_res[0].cnt) if period_count_res else 0

            use_period = (sub_type == "period")
            date_cond = "AND posting_date BETWEEN %(from_date)s AND %(to_date)s" if use_period else ""
            title = f"Unpaid Invoices in Filtered Period ({from_date} to {to_date})" if use_period else "Total Outstanding Receivables (All Unpaid Invoices)"

            query = f"""
                SELECT
                    name,
                    posting_date,
                    customer,
                    COALESCE(NULLIF(customer_name, ''), customer) AS customer_name,
                    ROUND(base_grand_total, 2) AS grand_total,
                    ROUND(outstanding_amount, 2) AS outstanding_amount,
                    status,
                    due_date,
                    GREATEST(0, DATEDIFF(CURDATE(), due_date)) AS overdue_days
                FROM `tabSales Invoice`
                WHERE docstatus = 1
                  AND outstanding_amount > 0.01
                  {date_cond}
                  {company_cond}
                  {cust_cond}
                ORDER BY outstanding_amount DESC
            """
            records = frappe.db.sql(query, params, as_dict=True)
            total_outstanding = sum(flt(r.outstanding_amount) for r in records)
            summary = {
                "title": title,
                "count": len(records),
                "total_amount": total_outstanding,
                "label": "Total Outstanding",
                "sub_type": "period" if use_period else "all",
                "all_count": all_count,
                "period_count": period_count
            }

        elif kpi_type == "qty_sold":
            title = f"Quantity Sold Breakdown ({from_date.strftime('%d %b %Y')} to {to_date.strftime('%d %b %Y')})"
            query = f"""
                SELECT
                    si.name AS invoice,
                    si.posting_date,
                    si.customer,
                    COALESCE(NULLIF(si.customer_name, ''), si.customer) AS customer_name,
                    sii.item_code,
                    COALESCE(NULLIF(sii.item_name, ''), sii.item_code) AS item_name,
                    ROUND(sii.qty, 2) AS qty,
                    COALESCE(NULLIF(sii.stock_uom, ''), NULLIF(sii.uom, ''), 'Nos') AS uom,
                    ROUND(sii.base_rate, 2) AS rate,
                    ROUND(sii.base_net_amount, 2) AS amount
                FROM `tabSales Invoice Item` sii
                JOIN `tabSales Invoice` si ON sii.parent = si.name
                WHERE si.docstatus = 1
                  AND si.posting_date BETWEEN %(from_date)s AND %(to_date)s
                  {company_cond.replace('company =', 'si.company =')}
                  {cust_si_cond}
                ORDER BY sii.qty DESC
            """
            records = frappe.db.sql(query, params, as_dict=True)
            total_qty = sum(flt(r.qty) for r in records)
            total_amt = sum(flt(r.amount) for r in records)
            summary = {
                "title": title,
                "count": len(records),
                "total_qty": total_qty,
                "total_amount": total_amt,
                "label": "Total Quantity Sold"
            }

        elif kpi_type == "today_payment":
            today_count_res = frappe.db.sql(f"""
                SELECT COUNT(name) AS cnt FROM `tabPayment Entry`
                WHERE docstatus = 1 AND payment_type = 'Receive' AND posting_date = %(today)s {company_cond} {cust_pe_cond}
            """, params, as_dict=True)
            today_count = cint(today_count_res[0].cnt) if today_count_res else 0

            period_count_res = frappe.db.sql(f"""
                SELECT COUNT(name) AS cnt FROM `tabPayment Entry`
                WHERE docstatus = 1 AND payment_type = 'Receive' AND posting_date BETWEEN %(from_date)s AND %(to_date)s {company_cond} {cust_pe_cond}
            """, params, as_dict=True)
            period_count = cint(period_count_res[0].cnt) if period_count_res else 0

            if sub_type in (None, "default", ""):
                use_period = (today_count == 0 and period_count > 0)
            else:
                use_period = (sub_type == "period")

            date_cond = "posting_date BETWEEN %(from_date)s AND %(to_date)s" if use_period else "posting_date = %(today)s"
            title = f"Collections: {from_date.strftime('%d %b %Y')} to {to_date.strftime('%d %b %Y')}" if use_period else f"Today's Collections ({curr_today.strftime('%d %b %Y')})"

            query = f"""
                SELECT
                    name,
                    posting_date,
                    party AS customer,
                    COALESCE(NULLIF(party_name, ''), party) AS customer_name,
                    mode_of_payment,
                    reference_no,
                    ROUND(COALESCE(base_received_amount, paid_amount, 0), 2) AS paid_amount
                FROM `tabPayment Entry`
                WHERE docstatus = 1
                  AND payment_type = 'Receive'
                  AND {date_cond}
                  {company_cond}
                  {cust_pe_cond}
                ORDER BY posting_date DESC, creation DESC
            """
            records = frappe.db.sql(query, params, as_dict=True)
            total_paid = sum(flt(r.paid_amount) for r in records)
            summary = {
                "title": title,
                "count": len(records),
                "total_amount": total_paid,
                "label": "Total Collected",
                "sub_type": "period" if use_period else "today",
                "today_count": today_count,
                "period_count": period_count
            }

        # Convert date objects to strings for JSON
        for r in records:
            if "posting_date" in r and r["posting_date"]:
                r["posting_date"] = str(r["posting_date"])
            if "due_date" in r and r["due_date"]:
                r["due_date"] = str(r["due_date"])

        return {
            "success": True,
            "kpi_type": kpi_type,
            "summary": summary,
            "records": records
        }

    except Exception as e:
        frappe.log_error(frappe.get_traceback(), "KPI Drilldown Error")
        return {
            "success": False,
            "error": str(e)
        }






