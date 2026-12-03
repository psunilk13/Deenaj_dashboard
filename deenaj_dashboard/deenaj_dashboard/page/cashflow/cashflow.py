import frappe
from frappe.utils import today, getdate, add_days, add_months, get_first_day, get_last_day, flt, cint
import traceback


def get_context(context):
    context.title = "Cash Flow & Position"


def _get_default_company():
    """Return user's default company or the first available company."""
    company = frappe.defaults.get_user_default("company")
    if company:
        return company
    return frappe.db.get_value("Company", {}, "name")


def _classify_outflow_head(item_group=None, expense_account=None, item_code=None, supplier=None):
    """Map Purchase Item Group / Expense Account / Supplier into clean operational cash outflow heads."""
    ig = (item_group or "").strip().upper()
    acc = (expense_account or "").strip().upper()
    ic = (item_code or "").strip().upper()
    sup = (supplier or "").strip().upper()

    if ig == "LEASE" or "LEASE" in sup:
        return "Hatchery Lease"
    if ig == "NAUPLI" or "NAUPLI" in acc or "NAUPLI" in sup:
        return "Nauplii & Broodstock"
    if ig == "ARTEMIA" or "ARTEMIA" in acc:
        return "Artemia & Live Feed"
    if ig in ("FEED", "ARTIFICIAL FEEDS", "LIQUID FEEDS", "SUPPLEMENTS", "MINERALS"):
        return "Feeds & Supplements"
    if ig in ("PACKING MATERIALS", "MESHES") or "OXYGEN" in acc or "OXYGEN" in sup or "PACKING" in acc:
        return "Packing & Oxygen"
    if "TRANSPORT" in acc or "TRANSPORT" in ic or "TRANSPORT" in sup or "FREIGHT" in acc:
        return "Freight & Transport"
    if ig in ("CHEMICALS", "CHEMICALS & PROBIOTICS & PHAGES", "WATER TESTING KITS") or "LAB" in acc:
        return "Chemicals & Lab QC"
    if "FRESH WATER" in ic or "WATER" in acc or "WATER" in sup or "ELECTRIC" in acc or "APEPDCL" in sup or "DIESEL" in ic or "DIESEL" in acc or "FUEL" in sup or "PETROL" in ic or "GAS" in acc:
        return "Utilities, Power & Fuel"
    if "SALARY" in acc or "SALARIES" in acc or "PAYROLL" in acc or "CANTEEN" in acc or ig == "CANTEEN ITEMS":
        return "Payroll & Welfare"
    if ig in ("HATCHERY MAINTENENSE", "PVC MATERIALS", "FACILITIES", "SUB ASSEMBLIES", "RAW MATERIAL") or "MAINTENANCE" in acc or "PVC" in acc:
        return "Maintenance & Infra"
    if "BANK CHARGES" in sup or "LOAN" in sup or "INTEREST" in acc or "COMMISSION" in acc:
        return "Finance & Charges"
    if "CONSULT" in ic or "CONSULT" in sup or "LEGAL" in acc or "SERVICE" in ig:
        return "Services & Contracting"
    return "Other Operating Spend"


def _resolve_cashflow_period(period, as_of_date):
    """Resolve active/selected Month or FY YTD bounds, defaulting to latest active month when current MTD has zero cash/bill flow."""
    company = _get_default_company()

    # Discover months with either Payment Entry or Purchase Invoice activity
    pe_months = frappe.db.sql(
        """
        SELECT DISTINCT DATE_FORMAT(posting_date, '%%Y-%%m') AS ym
        FROM `tabPayment Entry`
        WHERE docstatus = 1 AND company = %(company)s AND posting_date <= %(as_of)s
        ORDER BY ym DESC
        """,
        {"company": company, "as_of": as_of_date},
        as_dict=True,
    )
    pi_months = frappe.db.sql(
        """
        SELECT DISTINCT DATE_FORMAT(posting_date, '%%Y-%%m') AS ym
        FROM `tabPurchase Invoice`
        WHERE docstatus = 1 AND company = %(company)s AND posting_date <= %(as_of)s
        ORDER BY ym DESC
        """,
        {"company": company, "as_of": as_of_date},
        as_dict=True,
    )

    current_ym = as_of_date.strftime("%Y-%m")
    all_yms = sorted({r.ym for r in pe_months} | {r.ym for r in pi_months} | {current_ym}, reverse=True)

    # Active FY bounds
    fy_doc = frappe.db.get_value(
        "Fiscal Year",
        {"year_start_date": ["<=", as_of_date], "year_end_date": [">=", as_of_date]},
        ["name", "year_start_date", "year_end_date"],
        as_dict=True,
    ) or frappe.db.get_value(
        "Fiscal Year", {}, ["name", "year_start_date", "year_end_date"], order_by="year_start_date desc", as_dict=True
    )

    options = []
    latest_active_ym = None

    for ym in all_yms:
        y, m = int(ym.split("-")[0]), int(ym.split("-")[1])
        m_start = getdate(f"{y:04d}-{m:02d}-01")
        m_end = min(get_last_day(m_start), as_of_date) if ym == current_ym else get_last_day(m_start)

        has_pe = any(r.ym == ym for r in pe_months)
        has_pi = any(r.ym == ym for r in pi_months)
        if not latest_active_ym and (has_pe or has_pi):
            latest_active_ym = ym

        tag = " (Current MTD)" if ym == current_ym else ""
        options.append(
            {
                "value": ym,
                "label": f"{m_start.strftime('%b %Y')}{tag}",
                "short_label": m_start.strftime("%b %Y"),
                "start_date": str(m_start),
                "end_date": str(m_end),
                "is_current_month": ym == current_ym,
                "has_activity": has_pe or has_pi,
            }
        )

    if fy_doc:
        fy_end = min(getdate(fy_doc.year_end_date), as_of_date)
        options.append(
            {
                "value": f"FY:{fy_doc.name}",
                "label": f"FY {fy_doc.name} (YTD)",
                "short_label": f"FY {fy_doc.name}",
                "start_date": str(fy_doc.year_start_date),
                "end_date": str(fy_end),
                "is_current_month": False,
                "has_activity": True,
            }
        )

    # Smart default: current month if it has activity, otherwise latest active month (e.g. Nov 2026 on Dec 1)
    selected = None
    if period:
        for opt in options:
            if opt["value"] == period:
                selected = opt
                break

    if not selected:
        cur_opt = next((o for o in options if o["value"] == current_ym), None)
        if cur_opt and cur_opt["has_activity"]:
            selected = cur_opt
        elif latest_active_ym:
            selected = next((o for o in options if o["value"] == latest_active_ym), options[0])
        else:
            selected = options[0]

    return selected, options, fy_doc


@frappe.whitelist()
def get_cashflow_dashboard_data(period=None):
    """Return Closing Balance, Collection & Payment MTD KPIs, 14-day Bank Balance trend, Outflow by Head, and Committed Outflows."""
    try:
        company = _get_default_company()
        if not company:
            return {"success": False, "error": "No Company configured in the system."}

        as_of_date = getdate(today())
        selected_period, period_options, fy_doc = _resolve_cashflow_period(period, as_of_date)

        p_start = getdate(selected_period["start_date"])
        p_end = getdate(selected_period["end_date"])
        fy_start = getdate(fy_doc.year_start_date) if fy_doc else get_first_day(as_of_date)

        # 1. Closing Balance by Active Bank & Cash Accounts
        account_rows = frappe.db.sql(
            """
            SELECT
                acc.name AS account,
                acc.account_name,
                acc.account_type,
                COALESCE(SUM(CASE WHEN gle.is_cancelled = 0 AND gle.posting_date <= %(as_of)s THEN gle.debit - gle.credit ELSE 0 END), 0) AS closing_balance
            FROM `tabAccount` acc
            LEFT JOIN `tabGL Entry` gle ON gle.account = acc.name AND gle.company = %(company)s
            WHERE acc.company = %(company)s
              AND acc.is_group = 0
              AND acc.account_type IN ('Bank', 'Cash')
            GROUP BY acc.name, acc.account_name, acc.account_type
            ORDER BY closing_balance DESC
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )

        bank_balance = 0.0
        cash_balance = 0.0
        active_accounts = []
        for a in account_rows:
            bal = flt(a.closing_balance)
            if abs(bal) > 0.01:
                active_accounts.append(
                    {
                        "account": a.account,
                        "account_name": a.account_name,
                        "account_type": a.account_type,
                        "balance": round(bal, 2),
                    }
                )
            if a.account_type == "Bank":
                bank_balance += bal
            else:
                cash_balance += bal

        closing_balance = bank_balance + cash_balance

        # 2. Collections & Payments in Selected Period (+ FY YTD reference)
        pe_summary = frappe.db.sql(
            """
            SELECT
                COALESCE(SUM(CASE WHEN payment_type = 'Receive' AND posting_date BETWEEN %(p_start)s AND %(p_end)s THEN COALESCE(base_received_amount, paid_amount, 0) ELSE 0 END), 0) AS coll_mtd,
                COUNT(CASE WHEN payment_type = 'Receive' AND posting_date BETWEEN %(p_start)s AND %(p_end)s THEN 1 END) AS coll_count,
                COALESCE(SUM(CASE WHEN payment_type = 'Pay' AND posting_date BETWEEN %(p_start)s AND %(p_end)s THEN COALESCE(base_paid_amount, paid_amount, 0) ELSE 0 END), 0) AS pay_cash_mtd,
                COUNT(CASE WHEN payment_type = 'Pay' AND posting_date BETWEEN %(p_start)s AND %(p_end)s THEN 1 END) AS pay_cash_count,
                COALESCE(SUM(CASE WHEN payment_type = 'Receive' AND posting_date BETWEEN %(fy_start)s AND %(as_of)s THEN COALESCE(base_received_amount, paid_amount, 0) ELSE 0 END), 0) AS coll_ytd,
                COALESCE(SUM(CASE WHEN payment_type = 'Pay' AND posting_date BETWEEN %(fy_start)s AND %(as_of)s THEN COALESCE(base_paid_amount, paid_amount, 0) ELSE 0 END), 0) AS pay_cash_ytd
            FROM `tabPayment Entry`
            WHERE docstatus = 1
              AND company = %(company)s
            """,
            {"company": company, "p_start": p_start, "p_end": p_end, "fy_start": fy_start, "as_of": as_of_date},
            as_dict=True,
        )[0]

        coll_by_mode = frappe.db.sql(
            """
            SELECT
                acc.account_type,
                COALESCE(SUM(gle.debit), 0) AS amt
            FROM `tabGL Entry` gle
            JOIN `tabAccount` acc ON acc.name = gle.account
            WHERE gle.is_cancelled = 0
              AND gle.company = %(company)s
              AND acc.account_type IN ('Bank', 'Cash')
              AND gle.voucher_type = 'Payment Entry'
              AND gle.debit > 0
              AND gle.posting_date BETWEEN %(p_start)s AND %(p_end)s
            GROUP BY acc.account_type
            """,
            {"company": company, "p_start": p_start, "p_end": p_end},
            as_dict=True,
        )
        coll_bank = sum(flt(r.amt) for r in coll_by_mode if r.account_type == "Bank")
        coll_cash = sum(flt(r.amt) for r in coll_by_mode if r.account_type == "Cash")

        # Operational Billed Spend (Purchase Invoices + non-PI Salary/Operating JVs) in selected period
        pi_outflow_rows = frappe.db.sql(
            """
            SELECT
                pi.name AS invoice_no,
                pi.supplier,
                COALESCE(NULLIF(pi.supplier_name, ''), pi.supplier) AS supplier_name,
                COALESCE(i.item_group, '') AS item_group,
                COALESCE(pii.expense_account, '') AS expense_account,
                COALESCE(pii.item_code, '') AS item_code,
                SUM(pii.base_net_amount) AS net_amt,
                SUM(pii.base_amount) AS amt
            FROM `tabPurchase Invoice Item` pii
            JOIN `tabPurchase Invoice` pi ON pi.name = pii.parent
            LEFT JOIN `tabItem` i ON i.name = pii.item_code
            WHERE pi.docstatus = 1
              AND pi.company = %(company)s
              AND pi.posting_date BETWEEN %(p_start)s AND %(p_end)s
            GROUP BY pi.name, pi.supplier, supplier_name, i.item_group, pii.expense_account, pii.item_code
            """,
            {"company": company, "p_start": p_start, "p_end": p_end},
            as_dict=True,
        )

        # Include exact grand_total taxes on PI proportionally (or base_grand_total vs base_net_total per PI)
        pi_totals_row = frappe.db.sql(
            """
            SELECT COUNT(*) AS pi_cnt, COALESCE(SUM(base_grand_total), 0) AS pi_grand_total
            FROM `tabPurchase Invoice`
            WHERE docstatus = 1 AND company = %(company)s AND posting_date BETWEEN %(p_start)s AND %(p_end)s
            """,
            {"company": company, "p_start": p_start, "p_end": p_end},
            as_dict=True,
        )[0]

        je_salary_rows = frappe.db.sql(
            """
            SELECT
                gle.account AS expense_account,
                SUM(gle.debit - gle.credit) AS amt,
                COUNT(DISTINCT gle.voucher_no) AS cnt
            FROM `tabGL Entry` gle
            JOIN `tabAccount` acc ON acc.name = gle.account
            WHERE gle.is_cancelled = 0
              AND gle.company = %(company)s
              AND gle.voucher_type = 'Journal Entry'
              AND acc.root_type = 'Expense'
              AND gle.posting_date BETWEEN %(p_start)s AND %(p_end)s
            GROUP BY gle.account
            HAVING amt > 0.01
            """,
            {"company": company, "p_start": p_start, "p_end": p_end},
            as_dict=True,
        )

        billed_head_map = {}
        billed_inv_sets = {}
        raw_pi_net_sum = 0.0
        for row in pi_outflow_rows:
            head = _classify_outflow_head(row.item_group, row.expense_account, row.item_code, row.supplier)
            amt = flt(row.net_amt)
            raw_pi_net_sum += amt
            billed_head_map[head] = billed_head_map.get(head, 0.0) + amt
            billed_inv_sets.setdefault(head, set()).add(row.invoice_no)

        # Allocate any PI GST/Taxes delta cleanly onto "Taxes & GST" if grand_total > net_total
        pi_tax_delta = flt(pi_totals_row.pi_grand_total) - raw_pi_net_sum
        if pi_tax_delta > 1.0:
            billed_head_map["GST & Taxes"] = billed_head_map.get("GST & Taxes", 0.0) + pi_tax_delta

        for jrow in je_salary_rows:
            head = _classify_outflow_head(expense_account=jrow.expense_account)
            if "Write Off" in (jrow.expense_account or ""):
                continue  # skip debtor balance write-off (non-cash accounting adjustment)
            billed_head_map[head] = billed_head_map.get(head, 0.0) + flt(jrow.amt)

        billed_spend_total = sum(billed_head_map.values())
        billed_heads = sorted(
            [
                {
                    "head": h,
                    "amount": round(amt, 2),
                    "amount_lakhs": round(amt / 100000.0, 2),
                    "share_pct": round((amt / billed_spend_total * 100.0) if billed_spend_total > 0 else 0.0, 1),
                    "count": len(billed_inv_sets.get(h, set())),
                }
                for h, amt in billed_head_map.items()
                if amt > 0.01
            ],
            key=lambda x: x["amount"],
            reverse=True,
        )

        # Cash/Bank Payouts by Head (Payment Entry Pay in selected period)
        pe_pay_rows = frappe.db.sql(
            """
            SELECT
                pe.name,
                pe.party,
                pe.party_type,
                COALESCE(NULLIF(pe.party_name, ''), pe.party) AS party_name,
                COALESCE(pe.base_paid_amount, pe.paid_amount, 0) AS paid_amt,
                COALESCE((
                    SELECT COALESCE(i.item_group, pii.expense_account)
                    FROM `tabPurchase Invoice Item` pii
                    JOIN `tabPurchase Invoice` pi ON pi.name = pii.parent
                    LEFT JOIN `tabItem` i ON i.name = pii.item_code
                    WHERE pi.docstatus = 1 AND pi.supplier = pe.party
                    GROUP BY COALESCE(i.item_group, pii.expense_account)
                    ORDER BY SUM(pii.base_net_amount) DESC
                    LIMIT 1
                ), '') AS inferred_ig
            FROM `tabPayment Entry` pe
            WHERE pe.docstatus = 1
              AND pe.company = %(company)s
              AND pe.payment_type = 'Pay'
              AND pe.posting_date BETWEEN %(p_start)s AND %(p_end)s
            """,
            {"company": company, "p_start": p_start, "p_end": p_end},
            as_dict=True,
        )

        cash_head_map = {}
        cash_party_sets = {}
        for prow in pe_pay_rows:
            head = _classify_outflow_head(item_group=prow.inferred_ig, supplier=prow.party)
            amt = flt(prow.paid_amt)
            cash_head_map[head] = cash_head_map.get(head, 0.0) + amt
            cash_party_sets.setdefault(head, set()).add(prow.party)

        cash_payout_total = sum(cash_head_map.values())
        cash_heads = sorted(
            [
                {
                    "head": h,
                    "amount": round(amt, 2),
                    "amount_lakhs": round(amt / 100000.0, 2),
                    "share_pct": round((amt / cash_payout_total * 100.0) if cash_payout_total > 0 else 0.0, 1),
                    "count": len(cash_party_sets.get(h, set())),
                }
                for h, amt in cash_head_map.items()
                if amt > 0.01
            ],
            key=lambda x: x["amount"],
            reverse=True,
        )

        # 3. Bank Balance — Last 14 Days (Daily running GL closing balance)
        start_14d = add_days(as_of_date, -13)
        open_14d_rows = frappe.db.sql(
            """
            SELECT
                acc.account_type,
                COALESCE(SUM(gle.debit - gle.credit), 0) AS bal
            FROM `tabGL Entry` gle
            JOIN `tabAccount` acc ON acc.name = gle.account
            WHERE gle.is_cancelled = 0
              AND gle.company = %(company)s
              AND acc.account_type IN ('Bank', 'Cash')
              AND gle.posting_date < %(start_14d)s
            GROUP BY acc.account_type
            """,
            {"company": company, "start_14d": start_14d},
            as_dict=True,
        )
        run_bank = sum(flt(r.bal) for r in open_14d_rows if r.account_type == "Bank")
        run_cash = sum(flt(r.bal) for r in open_14d_rows if r.account_type == "Cash")

        daily_14d_rows = frappe.db.sql(
            """
            SELECT
                gle.posting_date,
                acc.account_type,
                COALESCE(SUM(gle.debit), 0) AS inflow,
                COALESCE(SUM(gle.credit), 0) AS outflow,
                COUNT(*) AS txns
            FROM `tabGL Entry` gle
            JOIN `tabAccount` acc ON acc.name = gle.account
            WHERE gle.is_cancelled = 0
              AND gle.company = %(company)s
              AND acc.account_type IN ('Bank', 'Cash')
              AND gle.posting_date BETWEEN %(start_14d)s AND %(as_of)s
            GROUP BY gle.posting_date, acc.account_type
            ORDER BY gle.posting_date ASC
            """,
            {"company": company, "start_14d": start_14d, "as_of": as_of_date},
            as_dict=True,
        )
        daily_map = {}
        for dr in daily_14d_rows:
            k = str(dr.posting_date)
            daily_map.setdefault(k, {})[dr.account_type] = dr

        balance_14d_points = []
        for idx in range(14):
            d = add_days(start_14d, idx)
            d_key = str(d)
            d_entry = daily_map.get(d_key, {})
            b_rec = d_entry.get("Bank")
            c_rec = d_entry.get("Cash")

            b_in = flt(b_rec.inflow) if b_rec else 0.0
            b_out = flt(b_rec.outflow) if b_rec else 0.0
            c_in = flt(c_rec.inflow) if c_rec else 0.0
            c_out = flt(c_rec.outflow) if c_rec else 0.0

            run_bank += (b_in - b_out)
            run_cash += (c_in - c_out)
            tot_bal = run_bank + run_cash

            balance_14d_points.append(
                {
                    "date": d_key,
                    "label": d.strftime("%d %b"),
                    "bank_balance": round(run_bank, 2),
                    "bank_lakhs": round(run_bank / 100000.0, 2),
                    "cash_balance": round(run_cash, 2),
                    "cash_lakhs": round(run_cash / 100000.0, 2),
                    "total_balance": round(tot_bal, 2),
                    "total_lakhs": round(tot_bal / 100000.0, 2),
                    "inflow": round(b_in + c_in, 2),
                    "outflow": round(b_out + c_out, 2),
                    "txns": (cint(b_rec.txns) if b_rec else 0) + (cint(c_rec.txns) if c_rec else 0),
                }
            )

        # 4. Committed Outflows — Next 14 Days + Immediate Due/Overdue Bills & Payroll
        horizon_14d = add_days(as_of_date, 14)

        unpaid_pi_rows = frappe.db.sql(
            """
            SELECT
                pi.name AS voucher_no,
                pi.supplier,
                COALESCE(NULLIF(pi.supplier_name, ''), pi.supplier) AS payee,
                pi.posting_date,
                COALESCE(pi.due_date, pi.posting_date) AS due_date,
                DATEDIFF(COALESCE(pi.due_date, pi.posting_date), %(as_of)s) AS days_delta,
                ROUND(pi.outstanding_amount, 2) AS amount,
                (
                    SELECT COALESCE(i.item_group, pii.expense_account, '')
                    FROM `tabPurchase Invoice Item` pii
                    LEFT JOIN `tabItem` i ON i.name = pii.item_code
                    WHERE pii.parent = pi.name
                    ORDER BY pii.base_net_amount DESC
                    LIMIT 1
                ) AS top_ig,
                (
                    SELECT COALESCE(pii.item_code, '')
                    FROM `tabPurchase Invoice Item` pii
                    WHERE pii.parent = pi.name
                    ORDER BY pii.base_net_amount DESC
                    LIMIT 1
                ) AS top_ic
            FROM `tabPurchase Invoice` pi
            WHERE pi.docstatus = 1
              AND pi.company = %(company)s
              AND pi.outstanding_amount > 0.01
              AND COALESCE(pi.due_date, pi.posting_date) <= %(horizon_14d)s
            ORDER BY
                CASE WHEN COALESCE(pi.due_date, pi.posting_date) >= %(as_of)s THEN 0 ELSE 1 END,
                COALESCE(pi.due_date, pi.posting_date) DESC,
                pi.outstanding_amount DESC
            """,
            {"company": company, "as_of": as_of_date, "horizon_14d": horizon_14d},
            as_dict=True,
        )

        committed_rows = []
        next_14d_total = 0.0
        next_14d_count = 0
        overdue_total = 0.0
        overdue_count = 0

        for r in unpaid_pi_rows:
            dd = cint(r.days_delta)
            amt = flt(r.amount)
            head = _classify_outflow_head(item_group=r.top_ig, item_code=r.top_ic, supplier=r.supplier)
            is_upcoming = dd >= 0

            if is_upcoming:
                next_14d_total += amt
                next_14d_count += 1
                status_text = "Due Today" if dd == 0 else f"Due in {dd}d"
                status_level = "warn"
            else:
                overdue_total += amt
                overdue_count += 1
                status_text = f"Overdue {abs(dd)}d"
                status_level = "bad"

            committed_rows.append(
                {
                    "doctype": "Purchase Invoice",
                    "voucher_no": r.voucher_no,
                    "due_date": str(r.due_date),
                    "payee": r.payee,
                    "supplier": r.supplier,
                    "head": head,
                    "amount": round(amt, 2),
                    "days_delta": dd,
                    "is_upcoming_14d": is_upcoming,
                    "status_text": status_text,
                    "status_level": status_level,
                }
            )

        # Open Payroll Payable GL liability (if > 0)
        payroll_payable = flt(
            frappe.db.sql(
                """
                SELECT COALESCE(SUM(gle.credit - gle.debit), 0)
                FROM `tabGL Entry` gle
                WHERE gle.is_cancelled = 0
                  AND gle.company = %(company)s
                  AND gle.account LIKE '%%Payroll Payable%%'
                """,
                {"company": company},
            )[0][0]
        )
        if payroll_payable > 0.01:
            overdue_total += payroll_payable
            overdue_count += 1
            last_jv = frappe.db.get_value(
                "Journal Entry Account",
                {"account": ["like", "%Payroll Payable%"], "docstatus": 1},
                ["parent"],
                order_by="creation desc",
            )
            jv_date = frappe.db.get_value("Journal Entry", last_jv, "posting_date") if last_jv else as_of_date
            dd = (getdate(jv_date) - as_of_date).days
            committed_rows.insert(
                next_14d_count,
                {
                    "doctype": "Journal Entry" if last_jv else "Payroll Payable",
                    "voucher_no": last_jv or "Payroll Payable",
                    "due_date": str(jv_date),
                    "payee": "Staff Salaries (Payroll Payable)",
                    "supplier": "",
                    "head": "Payroll & Welfare",
                    "amount": round(payroll_payable, 2),
                    "days_delta": dd,
                    "is_upcoming_14d": dd >= 0,
                    "status_text": "Payroll Due",
                    "status_level": "warn",
                },
            )

        # Open Purchase Orders unbilled value scheduled <= horizon_14d
        open_pos = frappe.db.sql(
            """
            SELECT
                po.name AS voucher_no,
                po.supplier,
                COALESCE(NULLIF(po.supplier_name, ''), po.supplier) AS payee,
                COALESCE(po.schedule_date, po.transaction_date) AS due_date,
                DATEDIFF(COALESCE(po.schedule_date, po.transaction_date), %(as_of)s) AS days_delta,
                ROUND(po.base_grand_total * GREATEST(0, 1 - COALESCE(po.per_billed, 0) / 100.0), 2) AS unbilled_amt
            FROM `tabPurchase Order` po
            WHERE po.docstatus = 1
              AND po.company = %(company)s
              AND po.status NOT IN ('Completed', 'Closed', 'Cancelled', 'Delivered')
              AND COALESCE(po.schedule_date, po.transaction_date) <= %(horizon_14d)s
              AND COALESCE(po.per_billed, 0) < 100
            ORDER BY due_date DESC
            """,
            {"company": company, "as_of": as_of_date, "horizon_14d": horizon_14d},
            as_dict=True,
        )
        for po in open_pos:
            amt = flt(po.unbilled_amt)
            if amt <= 0.01:
                continue
            dd = cint(po.days_delta)
            is_upcoming = dd >= 0
            if is_upcoming:
                next_14d_total += amt
                next_14d_count += 1
            else:
                overdue_total += amt
                overdue_count += 1
            committed_rows.append(
                {
                    "doctype": "Purchase Order",
                    "voucher_no": po.voucher_no,
                    "due_date": str(po.due_date),
                    "payee": po.payee,
                    "supplier": po.supplier,
                    "head": "Open Purchase Order",
                    "amount": round(amt, 2),
                    "days_delta": dd,
                    "is_upcoming_14d": is_upcoming,
                    "status_text": f"PO Due {dd}d" if is_upcoming else f"PO Pending {abs(dd)}d",
                    "status_level": "info",
                }
            )

        pay_cash_mtd = flt(pe_summary.pay_cash_mtd)
        outflow_mode_default = "cash" if (pay_cash_mtd > 0 and billed_spend_total <= 0) else (
            "cash" if (pay_cash_mtd > 0 and selected_period["value"] == "2026-04") else "billed"
        )

        return {
            "success": True,
            "company": company,
            "as_of_date": str(as_of_date),
            "period": selected_period,
            "period_options": period_options,
            "kpis": {
                "closing_balance": round(closing_balance, 2),
                "bank_balance": round(bank_balance, 2),
                "cash_balance": round(cash_balance, 2),
                "accounts": active_accounts,
                "account_count": len(active_accounts),
                "collection_mtd": round(flt(pe_summary.coll_mtd), 2),
                "collection_count": cint(pe_summary.coll_count),
                "collection_bank": round(coll_bank, 2),
                "collection_cash": round(coll_cash, 2),
                "collection_ytd": round(flt(pe_summary.coll_ytd), 2),
                "payment_cash_mtd": round(pay_cash_mtd, 2),
                "payment_cash_count": cint(pe_summary.pay_cash_count),
                "payment_cash_ytd": round(flt(pe_summary.pay_cash_ytd), 2),
                "payment_billed_mtd": round(billed_spend_total, 2),
                "payment_billed_count": cint(pi_totals_row.pi_cnt),
            },
            "balance_14d": {
                "start_date": str(start_14d),
                "end_date": str(as_of_date),
                "points": balance_14d_points,
                "closing_bank": round(run_bank, 2),
                "closing_total": round(closing_balance, 2),
            },
            "outflow_by_head": {
                "default_mode": outflow_mode_default,
                "billed_total": round(billed_spend_total, 2),
                "billed_heads": billed_heads,
                "cash_total": round(cash_payout_total, 2),
                "cash_heads": cash_heads,
            },
            "committed_outflows": {
                "horizon_date": str(horizon_14d),
                "next_14d_total": round(next_14d_total, 2),
                "next_14d_count": next_14d_count,
                "overdue_total": round(overdue_total, 2),
                "overdue_count": overdue_count,
                "all_total": round(next_14d_total + overdue_total, 2),
                "all_count": len(committed_rows),
                "rows": committed_rows,
            },
        }
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Cash Flow Dashboard Error")
        return {"success": False, "error": str(e)}
