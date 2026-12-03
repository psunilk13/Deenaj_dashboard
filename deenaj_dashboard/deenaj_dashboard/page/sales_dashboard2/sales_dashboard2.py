import frappe
from frappe.utils import today, getdate, add_days, flt, cint
import traceback


def get_context(context):
    context.title = "Realisation & Sales Analytics"


def _get_default_company():
    """Return user's default company or the first available company."""
    company = frappe.defaults.get_user_default("company")
    if company:
        return company
    return frappe.db.get_value("Company", {}, "name")


# Town/mandal keyword rules -> canonical Revenue District (AP post-2022 + Odisha)
_DISTRICT_RULES = [
    ("West Godavari", (
        "LOSARI", "PALAKOLLU", "KOLAMURU", "IBHIMAVARAM", "BHIMAVARAM",
        "THANUKU", "TANUKU", "CHINNAKAPAVARAM", "DIRUSUMARRU", "PODURU",
        "MATERU", "BONDADA LANKA", "BONDALALANKA", "JUVVALAPALEM",
        "PATHALA MERAKA", "AAKIVEEDU", "AKIVIDU", "YELURU PADU", "ELURUPADU",
        "WEST GODAVARI",
    )),
    ("Eluru", (
        "KAIKALURU", "POTUMARRU", "KORUKALLI", "KORUKOLLU", "CHERUKUMILLI",
        "KONDANDI", "KONDANGI", "BAIRAV PATNAM", "BHAIRAVAPATNAM",
        "KALDINDI", "MUDENEPALLI", "MUDINEPALLI", "PIPPARA", "GANAPAVARAM",
        "ELURU",
    )),
    ("Konaseema", (
        "MUMMIDIVARAM", "MANDAPETA", "MALKIPURAM", "KOMARAGIRI", "CHEYYURU",
        "CHEYYERU", "KOTTA LENKA", "KOTHALANKA", "ANATHA VARAM", "ANANTHAVARAM",
        "PEDAPATNAM", "AMALAPURAM", "KONASEEMA",
    )),
    ("Krishna", (
        "BANTUMILLI", "MACHILIPATNAM", "TUMMIDI", "KRISHNA",
    )),
    ("Kakinada", (
        "KAKINADA",
    )),
    ("Srikakulam", (
        "SRIKURMAM", "SRI KURMAM", "TEKKALI", "KOLLI PADU", "SRIKAKULAM",
    )),
    ("Anakapalli", (
        "SARVASIDDI", "ANAKAPALLI",
    )),
    ("Ganjam (Berhampur)", (
        "BHARAMPUR", "BERHAMPUR", "BRAHMAPUR", "GANJAM",
    )),
    ("Visakhapatnam", (
        "VISAKHAPATNAM", "VIZAG",
    )),
    ("Vizianagaram", (
        "VIZIANAGARAM", "BHOGAPURAM", "BHOGHAPURAM",
    )),
    ("East Godavari", (
        "RAJAHMUNDRY", "RAJAMAHENDRAVARAM", "EAST GODAVARI",
    )),
    ("Nellore", (
        "NELLORE",
    )),
    ("Prakasam", (
        "PRAKASAM", "ONGOLE", "CHIRALA",
    )),
    ("Bapatla", (
        "BAPATLA",
    )),
]

_TOWN_CLEANUPS = {
    "IBHIMAVARAM": "Bhimavaram",
    "BHIMAVARAM": "Bhimavaram",
    "THANUKU": "Tanuku",
    "TANUKU": "Tanuku",
    "BONDALALANKA": "Bondada Lanka",
    "BONDADA LANKA": "Bondada Lanka",
    "PODURU MATERU": "Poduru / Materu",
    "KOLLI PADU TEKKALI": "Tekkali",
    "PATHALA MERAKA JUVVALAPALEM": "Juvvalapalem",
    "SARVASIDDI VILLAGE": "Sarvasiddi",
    "BHARAMPUR": "Berhampur",
    "ANATHA VARAM": "Ananthavaram",
    "KOTTA LENKA": "Kothalanka",
    "BAIRAV PATNAM": "Bhairavapatnam",
    "YELURU PADU": "Elurupadu",
    "AAKIVEEDU": "Akividu",
}

_SLAB_DEFS = [
    ("Under ₹2 L", "< 200k", 0.0, 200000.0),
    ("₹2 L – ₹4 L", "200k – 400k", 200000.0, 400000.0),
    ("₹4 L – ₹6 L", "400k – 600k", 400000.0, 600000.0),
    ("₹6 L – ₹10 L", "600k – 1M", 600000.0, 1000000.0),
    ("Above ₹10 L", "> 1M", 1000000.0, None),
]


def _normalize_whitespace(raw):
    if not raw:
        return ""
    return " ".join(part.strip() for part in str(raw).replace(",", " ").splitlines() if part.strip())


def _resolve_district_and_town(custom_addr, territory, addr_city, addr_state):
    """Map customer/invoice location fields cleanly to (revenue_district, cleaned_town)."""
    raw = (
        _normalize_whitespace(custom_addr)
        or _normalize_whitespace(addr_city)
        or _normalize_whitespace(territory)
        or _normalize_whitespace(addr_state)
    )
    if not raw:
        return "Unspecified", "Unspecified"

    upper = raw.upper()
    town = _TOWN_CLEANUPS.get(upper, raw.title())

    for district, keywords in _DISTRICT_RULES:
        for kw in keywords:
            if kw in upper:
                return district, town

    return town, town


def _resolve_period_scope(period, as_of_date):
    """Resolve ALL or Fiscal Year bounds cleanly."""
    all_fys = frappe.get_all(
        "Fiscal Year",
        fields=["name", "year_start_date", "year_end_date"],
        order_by="year_start_date desc",
    )
    fy_options = [
        {
            "value": "ALL",
            "label": "All Time (All Cycles)",
            "start_date": None,
            "end_date": str(as_of_date),
        }
    ]
    selected = None
    for fy in all_fys:
        fy_end = min(getdate(fy.year_end_date), as_of_date)
        opt = {
            "value": fy.name,
            "label": f"FY {fy.name}",
            "start_date": str(fy.year_start_date),
            "end_date": str(fy_end),
        }
        fy_options.append(opt)
        if period and period == fy.name:
            selected = opt

    if selected is None:
        selected = fy_options[0]

    return selected, fy_options


def _compute_slabs(entities, total_unique_customers, total_sales_amount):
    """Group customer-level or invoice-level entities into sales amount brackets."""
    slabs = []
    for label, sub_label, lo, hi in _SLAB_DEFS:
        matched = [
            e
            for e in entities
            if e["sales_amount"] >= lo and (hi is None or e["sales_amount"] < hi)
        ]
        matched.sort(key=lambda x: x["sales_amount"], reverse=True)

        unique_custs = {e["customer"] for e in matched}
        cust_cnt = len(unique_custs)
        inv_cnt = sum(cint(e["invoice_count"]) for e in matched)
        slab_qty = sum(flt(e["total_qty"]) for e in matched)
        slab_amt = sum(flt(e["sales_amount"]) for e in matched)
        slab_list_val = sum(flt(e["list_value"]) for e in matched)

        rate_1k = (slab_amt / slab_qty * 1000.0) if slab_qty > 0 else 0.0
        rate_pl = (slab_amt / slab_qty) if slab_qty > 0 else 0.0
        cust_share = (cust_cnt / total_unique_customers * 100.0) if total_unique_customers > 0 else 0.0
        sales_share = (slab_amt / total_sales_amount * 100.0) if total_sales_amount > 0 else 0.0
        disc_amt = max(0.0, slab_list_val - slab_amt)

        slabs.append(
            {
                "label": label,
                "sub_label": sub_label,
                "min_amount": lo,
                "max_amount": hi,
                "customer_count": cust_cnt,
                "customer_share_pct": round(cust_share, 1),
                "invoice_count": inv_cnt,
                "total_qty": flt(slab_qty),
                "sales_amount": round(slab_amt, 2),
                "sales_share_pct": round(sales_share, 1),
                "rate_per_1000": round(rate_1k, 2),
                "rate_per_pl": round(rate_pl, 4),
                "discount_amount": round(disc_amt, 2),
                "details": matched,
            }
        )
    return slabs


def _build_cycle_windows(as_of_date):
    """Build sequential Shrimp Batch windows: start_date to (next_batch.start_date - 1) or as_of_date."""
    raw_batches = frappe.get_all(
        "Shrimp Batch",
        fields=["name", "cycle_no", "start_date", "status"],
        order_by="start_date asc, creation asc",
    )
    valid = [b for b in raw_batches if b.get("start_date")]
    cycles = []
    for i, b in enumerate(valid):
        b_start = getdate(b.start_date)
        if i + 1 < len(valid):
            b_next_start = getdate(valid[i + 1].start_date)
            b_end = add_days(b_next_start, -1)
            is_latest = False
        else:
            b_next_start = None
            b_end = as_of_date if as_of_date >= b_start else b_start
            is_latest = True

        cycles.append(
            {
                "id": b.name,
                "cycle_no": b.cycle_no or b.name,
                "start_date": b_start,
                "end_date": b_end,
                "next_start_date": b_next_start,
                "status": b.status or ("Running" if is_latest else "Completed"),
                "is_latest": is_latest,
            }
        )
    return cycles


def _find_cycle_for_date(posting_date, cycles):
    """Find the Shrimp Batch cycle whose [start_date, next_start_date) window contains posting_date."""
    for c in cycles:
        if c["next_start_date"]:
            if c["start_date"] <= posting_date < c["next_start_date"]:
                return c
        else:
            if posting_date >= c["start_date"]:
                return c
    return None


@frappe.whitelist()
def get_sales_dashboard2_data(period="ALL"):
    """
    Return Realisation, Contribution, Break-Even Volume, Discount Leakage KPIs,
    Total Sale Amount by District chart data, and Sales Amount Slab reports.
    """
    try:
        company = _get_default_company()
        if not company:
            return {"success": False, "error": "No Company configured in the system."}

        as_of_date = getdate(today())
        scope, period_options = _resolve_period_scope(period, as_of_date)

        date_params = {"company": company}
        si_date_cond = ""
        pi_date_cond = ""
        gl_date_cond = ""
        if scope["start_date"]:
            date_params["from_date"] = getdate(scope["start_date"])
            date_params["to_date"] = getdate(scope["end_date"])
            si_date_cond = "AND si.posting_date BETWEEN %(from_date)s AND %(to_date)s"
            pi_date_cond = "AND pi.posting_date BETWEEN %(from_date)s AND %(to_date)s"
            gl_date_cond = "AND gle.posting_date BETWEEN %(from_date)s AND %(to_date)s"
        else:
            date_params["to_date"] = as_of_date
            si_date_cond = "AND si.posting_date <= %(to_date)s"
            pi_date_cond = "AND pi.posting_date <= %(to_date)s"
            gl_date_cond = "AND gle.posting_date <= %(to_date)s"

        # 1. Submitted Sales Invoices joined with pre-aggregated line items & customer location
        inv_rows = frappe.db.sql(
            f"""
            SELECT
                si.name AS invoice_no,
                si.posting_date,
                si.customer,
                COALESCE(NULLIF(si.customer_name, ''), si.customer) AS customer_name,
                ROUND(si.base_net_total, 2) AS net_sales,
                ROUND(si.base_grand_total, 2) AS grand_total,
                COALESCE(sii_agg.total_qty, 0) AS total_qty,
                COALESCE(NULLIF(sii_agg.uom, ''), 'Nos') AS uom,
                COALESCE(sii_agg.list_value, 0) AS list_value,
                COALESCE(sii_agg.discounted_lines, 0) AS discounted_lines,
                COALESCE(c.custom_customer_address, '') AS custom_addr,
                COALESCE(c.territory, '') AS territory,
                COALESCE(addr.city, '') AS addr_city,
                COALESCE(addr.state, '') AS addr_state
            FROM `tabSales Invoice` si
            LEFT JOIN (
                SELECT
                    parent,
                    SUM(qty) AS total_qty,
                    MAX(stock_uom) AS uom,
                    SUM(
                        CASE
                            WHEN COALESCE(price_list_rate, 0) > 0 THEN price_list_rate * qty
                            ELSE rate * qty
                        END
                    ) AS list_value,
                    SUM(
                        CASE
                            WHEN COALESCE(price_list_rate, 0) > rate + 0.0001
                              OR COALESCE(discount_amount, 0) > 0.0001
                              OR COALESCE(discount_percentage, 0) > 0.0001
                            THEN 1 ELSE 0
                        END
                    ) AS discounted_lines
                FROM `tabSales Invoice Item`
                GROUP BY parent
            ) sii_agg ON sii_agg.parent = si.name
            LEFT JOIN `tabCustomer` c ON c.name = si.customer
            LEFT JOIN `tabAddress` addr ON addr.name = COALESCE(NULLIF(si.customer_address, ''), c.customer_primary_address)
            WHERE si.docstatus = 1
              AND si.company = %(company)s
              {si_date_cond}
            ORDER BY si.posting_date DESC, si.creation DESC
            """,
            date_params,
            as_dict=True,
        )

        # 2. Operational Variable vs Fixed Costs (Zero double-counting: Purchase Invoices + non-PI GL Expenses)
        pi_costs = frappe.db.sql(
            f"""
            SELECT
                COALESCE(SUM(CASE WHEN i.item_group = 'LEASE' THEN pii.base_net_amount ELSE 0 END), 0) AS lease_cost,
                COALESCE(SUM(CASE WHEN i.item_group IN ('Canteen Items', 'Facilities') THEN pii.base_net_amount ELSE 0 END), 0) AS indirect_pi_cost,
                COALESCE(SUM(CASE WHEN i.item_group NOT IN ('LEASE', 'Canteen Items', 'Facilities') OR i.item_group IS NULL THEN pii.base_net_amount ELSE 0 END), 0) AS direct_pi_cost
            FROM `tabPurchase Invoice Item` pii
            JOIN `tabPurchase Invoice` pi ON pi.name = pii.parent
            LEFT JOIN `tabItem` i ON i.name = pii.item_code
            WHERE pi.docstatus = 1
              AND pi.company = %(company)s
              {pi_date_cond}
            """,
            date_params,
            as_dict=True,
        )[0]

        gl_nonpi_costs = frappe.db.sql(
            f"""
            SELECT
                COALESCE(SUM(
                    CASE
                        WHEN acc.parent_account IN (
                            'Stock Expenses - DSH', 'Core Production - DSH',
                            'Water & Utilities - DSH', 'Packing & Dispatch - DSH',
                            'Lab & Quality - DSH', 'Direct Expenses - DSH'
                        )
                        THEN gle.debit - gle.credit ELSE 0
                    END
                ), 0) AS nonpi_direct_gl,
                COALESCE(SUM(
                    CASE
                        WHEN acc.parent_account NOT IN (
                            'Stock Expenses - DSH', 'Core Production - DSH',
                            'Water & Utilities - DSH', 'Packing & Dispatch - DSH',
                            'Lab & Quality - DSH', 'Direct Expenses - DSH'
                        )
                        AND acc.account_type != 'Round Off'
                        THEN gle.debit - gle.credit ELSE 0
                    END
                ), 0) AS nonpi_indirect_gl
            FROM `tabGL Entry` gle
            JOIN `tabAccount` acc ON acc.name = gle.account
            WHERE gle.is_cancelled = 0
              AND gle.voucher_type NOT IN ('Period Closing Voucher', 'Purchase Invoice')
              AND acc.root_type = 'Expense'
              AND gle.company = %(company)s
              {gl_date_cond}
            """,
            date_params,
            as_dict=True,
        )[0]

        # 3. Aggregate totals, District map, Per-Customer & Per-Invoice structures
        total_net_sales = 0.0
        total_gross_sales = 0.0
        total_list_value = 0.0
        total_qty = 0.0
        discounted_lines_count = 0
        discounted_invoices_count = 0

        district_map = {}
        customer_map = {}
        invoice_entities = []

        cycles = _build_cycle_windows(as_of_date)
        cycle_stats = {
            c["id"]: {
                "id": c["id"],
                "cycle_no": c["cycle_no"],
                "start_date": str(c["start_date"]),
                "end_date": str(c["end_date"]),
                "is_latest": c["is_latest"],
                "status": c["status"],
                "total_qty": 0.0,
                "sales_amount": 0.0,
                "invoice_count": 0,
                "customers": set(),
                "uom": "Nos",
                "first_sale_date": None,
                "last_sale_date": None,
                "min_day_from_start": None,
                "max_day_from_start": None,
            }
            for c in cycles
        }

        for inv in inv_rows:
            qty = flt(inv.total_qty)
            net_amt = flt(inv.net_sales)
            grand_amt = flt(inv.grand_total)
            list_val = flt(inv.list_value) if flt(inv.list_value) > 0 else net_amt

            p_date = getdate(inv.posting_date)
            matched_cycle = _find_cycle_for_date(p_date, cycles)
            if matched_cycle:
                cst = cycle_stats[matched_cycle["id"]]
                day_from_start = (p_date - matched_cycle["start_date"]).days
                cst["total_qty"] += qty
                cst["sales_amount"] += net_amt
                cst["invoice_count"] += 1
                cst["customers"].add(inv.customer)
                if inv.uom:
                    cst["uom"] = inv.uom
                if cst["first_sale_date"] is None or p_date < cst["first_sale_date"]:
                    cst["first_sale_date"] = p_date
                if cst["last_sale_date"] is None or p_date > cst["last_sale_date"]:
                    cst["last_sale_date"] = p_date
                if cst["min_day_from_start"] is None or day_from_start < cst["min_day_from_start"]:
                    cst["min_day_from_start"] = day_from_start
                if cst["max_day_from_start"] is None or day_from_start > cst["max_day_from_start"]:
                    cst["max_day_from_start"] = day_from_start

            total_qty += qty
            total_net_sales += net_amt
            total_gross_sales += grand_amt
            total_list_value += list_val
            d_lines = cint(inv.discounted_lines)
            discounted_lines_count += d_lines
            if d_lines > 0 or (list_val - net_amt) > 1.0:
                discounted_invoices_count += 1

            district, town = _resolve_district_and_town(
                inv.custom_addr, inv.territory, inv.addr_city, inv.addr_state
            )

            # District bucket
            d_entry = district_map.get(district)
            if not d_entry:
                d_entry = {
                    "district": district,
                    "sales_amount": 0.0,
                    "total_qty": 0.0,
                    "invoice_count": 0,
                    "customers": set(),
                    "towns": {},
                }
                district_map[district] = d_entry
            d_entry["sales_amount"] += net_amt
            d_entry["total_qty"] += qty
            d_entry["invoice_count"] += 1
            d_entry["customers"].add(inv.customer)
            if town and town != "Unspecified":
                d_entry["towns"][town] = d_entry["towns"].get(town, 0.0) + net_amt

            # Customer bucket (sum of customer purchases for customer-level slab report)
            c_entry = customer_map.get(inv.customer)
            if not c_entry:
                c_entry = {
                    "id": inv.customer,
                    "customer": inv.customer,
                    "customer_name": inv.customer_name,
                    "district": district,
                    "town": town,
                    "invoice_count": 0,
                    "total_qty": 0.0,
                    "sales_amount": 0.0,
                    "list_value": 0.0,
                }
                customer_map[inv.customer] = c_entry
            c_entry["invoice_count"] += 1
            c_entry["total_qty"] += qty
            c_entry["sales_amount"] += net_amt
            c_entry["list_value"] += list_val

            inv_rate_1k = (net_amt / qty * 1000.0) if qty > 0 else 0.0
            invoice_entities.append(
                {
                    "id": inv.invoice_no,
                    "posting_date": str(inv.posting_date),
                    "customer": inv.customer,
                    "customer_name": inv.customer_name,
                    "district": district,
                    "town": town,
                    "invoice_count": 1,
                    "total_qty": flt(qty),
                    "sales_amount": round(net_amt, 2),
                    "list_value": round(list_val, 2),
                    "rate_per_1000": round(inv_rate_1k, 2),
                }
            )

        customer_entities = []
        for c_entry in customer_map.values():
            cq = c_entry["total_qty"]
            ca = c_entry["sales_amount"]
            customer_entities.append(
                {
                    **c_entry,
                    "sales_amount": round(ca, 2),
                    "list_value": round(c_entry["list_value"], 2),
                    "rate_per_1000": round((ca / cq * 1000.0) if cq > 0 else 0.0, 2),
                }
            )

        # 4. KPI Computations (Operational Input Cost Basis)
        variable_cost = flt(pi_costs.direct_pi_cost) + flt(gl_nonpi_costs.nonpi_direct_gl)
        fixed_cost = flt(pi_costs.lease_cost) + flt(pi_costs.indirect_pi_cost) + flt(gl_nonpi_costs.nonpi_indirect_gl)

        avg_realisation_per_1k = (total_net_sales / total_qty * 1000.0) if total_qty > 0 else 0.0
        avg_realisation_per_pl = (total_net_sales / total_qty) if total_qty > 0 else 0.0
        list_rate_per_1k = (total_list_value / total_qty * 1000.0) if total_qty > 0 else 0.0

        var_cost_per_1k = (variable_cost / total_qty * 1000.0) if total_qty > 0 else 0.0
        contribution_per_1k = avg_realisation_per_1k - var_cost_per_1k
        contribution_pct = (
            (contribution_per_1k / avg_realisation_per_1k * 100.0) if avg_realisation_per_1k > 0 else 0.0
        )
        total_contribution = total_net_sales - variable_cost

        breakeven_volume_pl = (
            (fixed_cost / (contribution_per_1k / 1000.0)) if contribution_per_1k > 0 else None
        )
        breakeven_coverage = (
            (total_qty / breakeven_volume_pl) if (breakeven_volume_pl and breakeven_volume_pl > 0) else None
        )

        discount_leakage_amount = max(0.0, total_list_value - total_net_sales)
        discount_leakage_pct = (
            (discount_leakage_amount / total_list_value * 100.0) if total_list_value > 0 else 0.0
        )

        # 5. Format District Chart Data (Named Districts sorted DESC by Sales Amount, Unspecified last)
        district_rows = []
        unspecified_row = None
        for dist_name, d_entry in district_map.items():
            amt = d_entry["sales_amount"]
            qty = d_entry["total_qty"]
            sorted_towns = [
                t_name for t_name, _ in sorted(d_entry["towns"].items(), key=lambda kv: kv[1], reverse=True)
            ]
            row_obj = {
                "district": dist_name,
                "sales_amount": round(amt, 2),
                "sales_lakhs": round(amt / 100000.0, 2),
                "share_pct": round((amt / total_net_sales * 100.0) if total_net_sales > 0 else 0.0, 1),
                "total_qty": flt(qty),
                "qty_millions": round(qty / 1000000.0, 2),
                "avg_rate_per_1k": round((amt / qty * 1000.0) if qty > 0 else 0.0, 2),
                "invoice_count": d_entry["invoice_count"],
                "customer_count": len(d_entry["customers"]),
                "towns": sorted_towns[:5],
                "is_unspecified": dist_name == "Unspecified",
                "color": "#94a3b8" if dist_name == "Unspecified" else "#3b82f6",
            }
            if dist_name == "Unspecified":
                unspecified_row = row_obj
            else:
                district_rows.append(row_obj)

        district_rows.sort(key=lambda r: r["sales_amount"], reverse=True)
        if unspecified_row:
            district_rows.append(unspecified_row)

        # 6. Build chronological Shrimp Batch cycle list
        cycle_list = []
        for c in cycles:
            cst = cycle_stats[c["id"]]
            cycle_list.append(
                {
                    "id": cst["id"],
                    "cycle_no": cst["cycle_no"],
                    "start_date": cst["start_date"],
                    "end_date": cst["end_date"],
                    "is_latest": cst["is_latest"],
                    "status": cst["status"],
                    "total_qty": flt(cst["total_qty"]),
                    "sales_amount": round(flt(cst["sales_amount"]), 2),
                    "invoice_count": cst["invoice_count"],
                    "customer_count": len(cst["customers"]),
                    "uom": cst["uom"],
                    "first_sale_date": str(cst["first_sale_date"]) if cst["first_sale_date"] else None,
                    "last_sale_date": str(cst["last_sale_date"]) if cst["last_sale_date"] else None,
                    "min_day_from_start": cst["min_day_from_start"],
                    "max_day_from_start": cst["max_day_from_start"],
                }
            )

        # 7. Sales Amount Slab Reports (Customer Spend + Per-Invoice)
        total_customers_count = len(customer_entities)
        slabs_by_customer = _compute_slabs(customer_entities, total_customers_count, total_net_sales)
        slabs_by_invoice = _compute_slabs(invoice_entities, total_customers_count, total_net_sales)

        return {
            "success": True,
            "company": company,
            "as_of_date": str(as_of_date),
            "period": scope,
            "period_options": period_options,
            "cycles": cycle_list,
            "kpis": {
                "total_sales_amount": round(total_net_sales, 2),
                "total_grand_amount": round(total_gross_sales, 2),
                "total_list_value": round(total_list_value, 2),
                "total_qty": flt(total_qty),
                "total_qty_millions": round(total_qty / 1000000.0, 2),
                "invoice_count": len(inv_rows),
                "customer_count": total_customers_count,
                "avg_realisation_per_1k": round(avg_realisation_per_1k, 2),
                "avg_realisation_per_pl": round(avg_realisation_per_pl, 4),
                "list_rate_per_1k": round(list_rate_per_1k, 2),
                "variable_cost": round(variable_cost, 2),
                "var_cost_per_1k": round(var_cost_per_1k, 2),
                "fixed_cost": round(fixed_cost, 2),
                "lease_cost": round(flt(pi_costs.lease_cost), 2),
                "contribution_per_1k": round(contribution_per_1k, 2),
                "contribution_pct": round(contribution_pct, 1),
                "total_contribution": round(total_contribution, 2),
                "breakeven_volume_pl": round(breakeven_volume_pl, 0) if breakeven_volume_pl is not None else None,
                "breakeven_volume_millions": (
                    round(breakeven_volume_pl / 1000000.0, 2) if breakeven_volume_pl is not None else None
                ),
                "breakeven_coverage": round(breakeven_coverage, 2) if breakeven_coverage is not None else None,
                "discount_leakage_amount": round(discount_leakage_amount, 2),
                "discount_leakage_pct": round(discount_leakage_pct, 2),
                "discounted_lines_count": discounted_lines_count,
                "discounted_invoices_count": discounted_invoices_count,
            },
            "districts": {
                "rows": district_rows,
                "total_sales_amount": round(total_net_sales, 2),
                "district_count": len([r for r in district_rows if not r["is_unspecified"]]),
                "has_unspecified": unspecified_row is not None,
            },
            "slabs": {
                "by_customer": slabs_by_customer,
                "by_invoice": slabs_by_invoice,
                "total_customers": total_customers_count,
                "total_invoices": len(inv_rows),
                "total_qty": flt(total_qty),
                "total_sales_amount": round(total_net_sales, 2),
                "overall_rate_per_1k": round(avg_realisation_per_1k, 2),
                "overall_rate_per_pl": round(avg_realisation_per_pl, 4),
            },
        }
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Sales Dashboard 2 Error")
        return {"success": False, "error": str(e)}
