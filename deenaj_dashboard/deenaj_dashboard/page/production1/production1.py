import re
import traceback

import frappe
from frappe.utils import today, getdate, flt, cint

from deenaj_dashboard.deenaj_dashboard.page.sales_dashboard2.sales_dashboard2 import (
    _get_default_company,
    _resolve_district_and_town,
    _build_cycle_windows,
    _find_cycle_for_date,
)


def get_context(context):
    context.title = "Sales & Customers"


def _parse_pl_stage_num(stage_str):
    """Return numeric PL stage (e.g. 'PL9' -> 9, 'PL12' -> 12, 'M3/PL' -> 0)."""
    if not stage_str:
        return None
    m = re.match(r"^\s*PL[-\s]*(\d+)", str(stage_str).strip(), re.IGNORECASE)
    if m:
        return cint(m.group(1))
    return 0


def _resolve_cycle_scope(cycle, cycles, as_of_date):
    """Resolve ALL or specific Shrimp Batch cycle selection, defaulting to Running/latest cycle."""
    cycle_options = [
        {
            "value": "ALL",
            "label": "All Cycles (Overall)",
            "short_label": "All Cycles",
            "start_date": None,
            "end_date": str(as_of_date),
            "is_running": False,
        }
    ]
    selected = None
    running_opt = None

    for c in reversed(cycles):
        is_run = (c["status"] or "").lower() == "running" or c["is_latest"]
        tag = f"{c['cycle_no']} ({c['status']})"
        opt = {
            "value": c["id"],
            "label": tag,
            "short_label": c["cycle_no"],
            "start_date": str(c["start_date"]),
            "end_date": str(c["end_date"]),
            "is_running": is_run,
        }
        cycle_options.append(opt)
        if is_run and running_opt is None:
            running_opt = opt
        if cycle and cycle == c["id"]:
            selected = opt

    if cycle == "ALL":
        selected = cycle_options[0]
    elif selected is None:
        selected = running_opt or cycle_options[0]

    return selected, cycle_options


@frappe.whitelist()
def get_production_sales_data(cycle=None):
    """
    Return Production -> Sales & Customers KPIs, Bookings by District,
    Booked & Billed Volume across Cycles, Receivable Ageing, and Open Orders.
    """
    try:
        company = _get_default_company()
        if not company:
            return {"success": False, "error": "No Company configured."}

        as_of_date = getdate(today())
        cycles = _build_cycle_windows(as_of_date)
        scope, cycle_options = _resolve_cycle_scope(cycle, cycles, as_of_date)

        # ------------------------------------------------------------------
        # 1. LIVE HATCHERY TANK STOCK (1 unit in Hatchery Tank/TS = 1 Lakh = 100,000 PL)
        # ------------------------------------------------------------------
        live_tanks = frappe.db.sql(
            """
            SELECT name, tank_no, shed, status, current_stage,
                   COALESCE(initial_stock, 0) AS initial_lakhs,
                   COALESCE(current_population, 0) AS pop_lakhs
            FROM `tabHatchery Tank`
            WHERE shed IN ('Shed - A', 'Shed - B', 'Shed - C', 'Shed - D')
            ORDER BY shed, tank_no
            """,
            as_dict=True,
        )

        ready_pl9_plus_qty = 0.0
        ready_pl9_plus_tanks = 0
        pipeline_qty = 0.0
        pipeline_tanks = 0
        shed_breakdown = {}

        for t in live_tanks:
            if (t.status or "").strip() != "Active":
                continue
            pop_pieces = flt(t.pop_lakhs) * 100000.0
            st_num = _parse_pl_stage_num(t.current_stage)
            is_ready = st_num is not None and st_num >= 9
            if is_ready:
                ready_pl9_plus_qty += pop_pieces
                ready_pl9_plus_tanks += 1
            else:
                pipeline_qty += pop_pieces
                pipeline_tanks += 1

            sh = t.shed or "Other"
            sb = shed_breakdown.setdefault(sh, {"shed": sh, "tanks": 0, "ready_qty": 0.0, "total_qty": 0.0, "stages": set()})
            sb["tanks"] += 1
            sb["total_qty"] += pop_pieces
            if is_ready:
                sb["ready_qty"] += pop_pieces
            if t.current_stage:
                sb["stages"].add(t.current_stage)

        total_live_tank_qty = ready_pl9_plus_qty + pipeline_qty
        tank_sheds = [
            {
                "shed": v["shed"],
                "tanks": v["tanks"],
                "ready_m": round(v["ready_qty"] / 1e6, 2),
                "total_m": round(v["total_qty"] / 1e6, 2),
                "stages": ", ".join(sorted(v["stages"])),
            }
            for v in sorted(shed_breakdown.values(), key=lambda x: x["shed"])
        ]

        # Initial stocked per Shrimp Batch from Tank Stocking + tankwise quantity
        stocked_rows = frappe.db.sql(
            """
            SELECT ts.shrimp_batch,
                   COALESCE(SUM(CAST(COALESCE(NULLIF(tq.quantity, ''), '0') AS DECIMAL(18, 2))), 0) AS stocked_lakhs,
                   COUNT(tq.name) AS tank_count
            FROM `tabTank Stocking` ts
            JOIN `tabtankwise quantity` tq ON tq.parent = ts.name
            WHERE ts.docstatus = 1
            GROUP BY ts.shrimp_batch
            """,
            as_dict=True,
        )
        stocked_by_cycle = {r.shrimp_batch: flt(r.stocked_lakhs) * 100000.0 for r in stocked_rows}

        # ------------------------------------------------------------------
        # 2. SALES ORDERS, ENQUIRIES, INVOICES & COLLECTIONS
        # ------------------------------------------------------------------
        cust_loc_rows = frappe.db.sql(
            """
            SELECT
                c.name AS customer,
                COALESCE(NULLIF(TRIM(c.customer_name), ''), c.name) AS customer_name,
                COALESCE(c.custom_customer_address, '') AS custom_addr,
                COALESCE(c.territory, '') AS territory,
                COALESCE(addr.city, '') AS addr_city,
                COALESCE(addr.state, '') AS addr_state,
                COALESCE(oe.customer_address, '') AS oe_addr
            FROM `tabCustomer` c
            LEFT JOIN `tabAddress` addr ON addr.name = c.customer_primary_address
            LEFT JOIN (
                SELECT customer, MAX(NULLIF(TRIM(customer_address), '')) AS customer_address
                FROM `tabOrder Enquiry`
                GROUP BY customer
            ) oe ON oe.customer = c.name
            """,
            as_dict=True,
        )
        cust_meta = {}
        for cr in cust_loc_rows:
            loc_str = cr.custom_addr or cr.oe_addr
            district, town = _resolve_district_and_town(loc_str, cr.territory, cr.addr_city, cr.addr_state)
            cust_meta[cr.customer] = {
                "customer_name": cr.customer_name,
                "district": district,
                "town": town,
            }

        so_rows = frappe.db.sql(
            """
            SELECT
                so.name,
                so.customer,
                COALESCE(NULLIF(so.customer_name, ''), so.customer) AS customer_name,
                so.transaction_date,
                so.delivery_date,
                COALESCE(so.total_qty, 0) AS total_qty,
                COALESCE(so.base_grand_total, 0) AS grand_total,
                COALESCE(so.advance_paid, 0) AS advance_paid,
                so.status,
                COALESCE(so.per_delivered, 0) AS per_delivered,
                COALESCE(so.per_billed, 0) AS per_billed,
                ROUND(COALESCE(so.total_qty, 0) * GREATEST(0, 1 - COALESCE(so.per_delivered, 0) / 100.0), 2) AS pending_delivery_qty,
                COALESCE(addr.city, '') AS so_city,
                COALESCE(addr.state, '') AS so_state
            FROM `tabSales Order` so
            LEFT JOIN `tabAddress` addr ON addr.name = COALESCE(so.shipping_address_name, so.customer_address)
            WHERE so.docstatus = 1 AND so.company = %(company)s AND so.transaction_date <= %(as_of)s
            ORDER BY so.transaction_date DESC, so.name DESC
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )

        oe_rows = frappe.db.sql(
            """
            SELECT name, date, customer, COALESCE(total_quantity, 0) AS total_qty, COALESCE(total_amount, 0) AS total_amount
            FROM `tabOrder Enquiry`
            WHERE company = %(company)s AND date <= %(as_of)s
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )

        si_rows = frappe.db.sql(
            """
            SELECT
                si.name,
                si.posting_date,
                COALESCE(si.due_date, si.posting_date) AS due_date,
                si.customer,
                COALESCE(NULLIF(si.customer_name, ''), si.customer) AS customer_name,
                COALESCE(si.total_qty, 0) AS total_qty,
                COALESCE(si.base_grand_total, 0) AS grand_total,
                COALESCE(si.outstanding_amount, 0) AS outstanding_amount,
                COALESCE(addr.city, '') AS si_city,
                COALESCE(addr.state, '') AS si_state
            FROM `tabSales Invoice` si
            LEFT JOIN `tabAddress` addr ON addr.name = COALESCE(si.shipping_address_name, si.customer_address)
            WHERE si.docstatus = 1 AND si.company = %(company)s AND si.posting_date <= %(as_of)s
            ORDER BY si.posting_date DESC, si.name DESC
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )

        # Customer payment timing per Sales Invoice (pre/same-day collections act as advance/spot settlement)
        pe_timing_rows = frappe.db.sql(
            """
            SELECT
                per.reference_name AS invoice_no,
                SUM(per.allocated_amount) AS total_collected,
                SUM(CASE WHEN pe.posting_date <= si.posting_date THEN per.allocated_amount ELSE 0 END) AS adv_or_spot_amt,
                SUM(CASE WHEN pe.posting_date < si.posting_date THEN per.allocated_amount ELSE 0 END) AS pre_si_amt
            FROM `tabPayment Entry Reference` per
            JOIN `tabPayment Entry` pe ON pe.name = per.parent
            JOIN `tabSales Invoice` si ON si.name = per.reference_name
            WHERE pe.docstatus = 1
              AND pe.company = %(company)s
              AND pe.payment_type = 'Receive'
              AND per.reference_doctype = 'Sales Invoice'
              AND pe.posting_date <= %(as_of)s
            GROUP BY per.reference_name
            """,
            {"company": company, "as_of": as_of_date},
            as_dict=True,
        )
        pe_by_si = {r.invoice_no: r for r in pe_timing_rows}

        last_paid_rows = frappe.db.sql(
            """
            SELECT party AS customer, MAX(posting_date) AS last_paid_date
            FROM `tabPayment Entry`
            WHERE docstatus = 1 AND company = %(company)s AND payment_type = 'Receive' AND party_type = 'Customer'
            GROUP BY party
            """,
            {"company": company},
            as_dict=True,
        )
        last_paid_map = {r.customer: str(r.last_paid_date) for r in last_paid_rows if r.last_paid_date}

        # Filter helper for selected cycle vs ALL
        start_bound = getdate(scope["start_date"]) if scope["start_date"] else None
        end_bound = getdate(scope["end_date"])

        def _in_scope(dt):
            d = getdate(dt)
            if d > end_bound:
                return False
            if start_bound and d < start_bound:
                return False
            return True

        scoped_sos = [r for r in so_rows if _in_scope(r.transaction_date)]
        scoped_oes = [r for r in oe_rows if _in_scope(r.date)]
        scoped_sis = [r for r in si_rows if _in_scope(r.posting_date)]

        so_booked_qty = sum(flt(r.total_qty) for r in scoped_sos)
        so_booked_amt = sum(flt(r.grand_total) for r in scoped_sos)
        oe_booked_qty = sum(flt(r.total_qty) for r in scoped_oes)
        si_billed_qty = sum(flt(r.total_qty) for r in scoped_sis)
        si_billed_amt = sum(flt(r.grand_total) for r in scoped_sis)

        # Stocked denominator for KPI #1
        if scope["value"] == "ALL":
            stocked_scope_qty = sum(stocked_by_cycle.values())
        else:
            stocked_scope_qty = stocked_by_cycle.get(scope["value"], 0.0)

        # Open pending-delivery SOs (global across active pipeline, plus scoped subset)
        open_deliv_all = [r for r in so_rows if (r.status or "") == "To Deliver and Bill" and flt(r.pending_delivery_qty) > 0]
        pending_delivery_qty = sum(flt(r.pending_delivery_qty) for r in open_deliv_all)
        unbooked_ready_qty = max(0.0, ready_pl9_plus_qty - pending_delivery_qty)

        # Advance / Same-day Collections (A2)
        adv_spot_collected = sum(flt(pe_by_si[si.name].adv_or_spot_amt) for si in scoped_sis if si.name in pe_by_si)
        total_collected_scope = sum(flt(pe_by_si[si.name].total_collected) for si in scoped_sis if si.name in pe_by_si)
        so_adv_field_sum = sum(flt(r.advance_paid) for r in scoped_sos)

        # If cycle has Sales Invoices, denominator is si_billed_amt (otherwise so_booked_amt)
        collection_denom = si_billed_amt if si_billed_amt > 0 else so_booked_amt
        adv_collected_pct = round((adv_spot_collected / collection_denom * 100.0), 1) if collection_denom > 0 else 0.0
        total_collected_pct = round((total_collected_scope / si_billed_amt * 100.0), 1) if si_billed_amt > 0 else 0.0

        # ------------------------------------------------------------------
        # 3. DISTRICT BREAKDOWN (Bookings SO + Billed SI)
        # ------------------------------------------------------------------
        def _cust_district(cust_id, doc_city="", doc_state=""):
            cm = cust_meta.get(cust_id)
            if cm and cm["district"] != "Unspecified":
                return cm["district"]
            if doc_city or doc_state:
                d, _ = _resolve_district_and_town("", "", doc_city, doc_state)
                return d
            return (cm and cm["district"]) or "Unspecified"

        so_dist_map = {}
        for r in scoped_sos:
            dist = _cust_district(r.customer, r.so_city, r.so_state)
            entry = so_dist_map.setdefault(dist, {"district": dist, "qty": 0.0, "amount": 0.0, "orders": 0, "customers": set()})
            entry["qty"] += flt(r.total_qty)
            entry["amount"] += flt(r.grand_total)
            entry["orders"] += 1
            entry["customers"].add(r.customer)

        si_dist_map = {}
        for r in scoped_sis:
            dist = _cust_district(r.customer, r.si_city, r.si_state)
            entry = si_dist_map.setdefault(dist, {"district": dist, "qty": 0.0, "amount": 0.0, "orders": 0, "customers": set()})
            entry["qty"] += flt(r.total_qty)
            entry["amount"] += flt(r.grand_total)
            entry["orders"] += 1
            entry["customers"].add(r.customer)

        def _format_dist_list(dmap):
            rows = []
            tot_q = sum(v["qty"] for v in dmap.values())
            for v in sorted(dmap.values(), key=lambda x: x["qty"], reverse=True):
                rows.append(
                    {
                        "district": v["district"],
                        "qty": v["qty"],
                        "qty_m": round(v["qty"] / 1e6, 2),
                        "amount": round(v["amount"], 2),
                        "orders": v["orders"],
                        "customers": len(v["customers"]),
                        "share_pct": round((v["qty"] / tot_q * 100.0), 1) if tot_q > 0 else 0.0,
                    }
                )
            return rows

        so_districts = _format_dist_list(so_dist_map)
        si_districts = _format_dist_list(si_dist_map)

        # ------------------------------------------------------------------
        # 4. BOOKED & BILLED VOLUME ACROSS ALL SHRIMP CYCLES
        # ------------------------------------------------------------------
        cycle_map = {
            c["id"]: {
                "cycle": c["cycle_no"],
                "cycle_id": c["id"],
                "status": c["status"],
                "window": f"{c['start_date']} .. {c['end_date']}",
                "stocked_m": round(stocked_by_cycle.get(c["id"], 0.0) / 1e6, 2),
                "booked_so_m": 0.0,
                "booked_so_amt": 0.0,
                "so_cnt": 0,
                "billed_si_m": 0.0,
                "billed_si_amt": 0.0,
                "si_cnt": 0,
            }
            for c in cycles
        }

        for r in so_rows:
            cy = _find_cycle_for_date(getdate(r.transaction_date), cycles)
            if cy and cy["id"] in cycle_map:
                cycle_map[cy["id"]]["booked_so_m"] += flt(r.total_qty) / 1e6
                cycle_map[cy["id"]]["booked_so_amt"] += flt(r.grand_total)
                cycle_map[cy["id"]]["so_cnt"] += 1

        for r in si_rows:
            cy = _find_cycle_for_date(getdate(r.posting_date), cycles)
            if cy and cy["id"] in cycle_map:
                cycle_map[cy["id"]]["billed_si_m"] += flt(r.total_qty) / 1e6
                cycle_map[cy["id"]]["billed_si_amt"] += flt(r.grand_total)
                cycle_map[cy["id"]]["si_cnt"] += 1

        cycle_series = []
        for c in cycles:
            row = cycle_map[c["id"]]
            row["booked_so_m"] = round(row["booked_so_m"], 2)
            row["booked_so_amt"] = round(row["booked_so_amt"], 2)
            row["billed_si_m"] = round(row["billed_si_m"], 2)
            row["billed_si_amt"] = round(row["billed_si_amt"], 2)
            cycle_series.append(row)

        # ------------------------------------------------------------------
        # 5. RECEIVABLE AGEING (A3: 0-30d, 31-60d, 61-90d, 90+d) & CUSTOMER CONTROL
        # ------------------------------------------------------------------
        open_so_by_cust = {}
        open_order_rows = []
        for r in so_rows:
            if (r.status or "") != "Completed":
                cm = cust_meta.get(r.customer) or {}
                cs = open_so_by_cust.setdefault(r.customer, {"open_so_cnt": 0, "to_deliver_qty": 0.0, "to_bill_cnt": 0})
                cs["open_so_cnt"] += 1
                if (r.status or "") == "To Deliver and Bill":
                    cs["to_deliver_qty"] += flt(r.pending_delivery_qty)
                else:
                    cs["to_bill_cnt"] += 1
                open_order_rows.append(
                    {
                        "so_name": r.name,
                        "customer": r.customer,
                        "customer_name": r.customer_name,
                        "district": _cust_district(r.customer, r.so_city, r.so_state),
                        "transaction_date": str(r.transaction_date),
                        "delivery_date": str(r.delivery_date) if r.delivery_date else str(r.transaction_date),
                        "total_qty_m": round(flt(r.total_qty) / 1e6, 2),
                        "pending_deliv_m": round(flt(r.pending_delivery_qty) / 1e6, 2) if (r.status or "") == "To Deliver and Bill" else 0.0,
                        "pending_deliv_qty": round(flt(r.pending_delivery_qty), 0) if (r.status or "") == "To Deliver and Bill" else 0.0,
                        "amount": round(flt(r.grand_total), 2),
                        "status": r.status,
                    }
                )

        unpaid_sis = [r for r in si_rows if flt(r.outstanding_amount) > 0.01]
        bucket_defs = [
            ("0_30", "Current (0–30 days)", 0, 30, "Normal", "ok"),
            ("31_60", "31–60 days", 31, 60, "Follow up", "info"),
            ("61_90", "61–90 days", 61, 90, "Hold loads", "warn"),
            ("90_plus", "Over 90 days", 91, None, "Escalate", "bad"),
        ]
        bucket_acc = {
            k: {"key": k, "label": lbl, "action": act, "level": lvl, "customers": set(), "invoices": 0, "pl_qty": 0.0, "amount": 0.0}
            for k, lbl, _, _, act, lvl in bucket_defs
        }

        cust_ar_map = {}
        total_ar = 0.0
        for r in unpaid_sis:
            out_amt = flt(r.outstanding_amount)
            total_ar += out_amt
            age_days = max(0, (as_of_date - getdate(r.due_date)).days)
            b_key = "90_plus"
            for k, _, lo, hi, _, _ in bucket_defs:
                if age_days >= lo and (hi is None or age_days <= hi):
                    b_key = k
                    break

            b = bucket_acc[b_key]
            b["customers"].add(r.customer)
            b["invoices"] += 1
            b["pl_qty"] += flt(r.total_qty)
            b["amount"] += out_amt

            ca = cust_ar_map.setdefault(
                r.customer,
                {
                    "customer": r.customer,
                    "customer_name": r.customer_name,
                    "district": _cust_district(r.customer, r.si_city, r.si_state),
                    "invoices": 0,
                    "pl_qty": 0.0,
                    "outstanding": 0.0,
                    "max_days": 0,
                    "oldest_date": str(r.posting_date),
                    "last_paid_date": last_paid_map.get(r.customer),
                    "buckets": {},
                },
            )
            ca["invoices"] += 1
            ca["pl_qty"] += flt(r.total_qty)
            ca["outstanding"] += out_amt
            ca["max_days"] = max(ca["max_days"], age_days)
            if str(r.posting_date) < ca["oldest_date"]:
                ca["oldest_date"] = str(r.posting_date)

            cb = ca["buckets"].setdefault(
                b_key,
                {
                    "invoices": 0,
                    "pl_qty": 0.0,
                    "amount": 0.0,
                    "max_days": 0,
                    "oldest_date": str(r.posting_date),
                },
            )
            cb["invoices"] += 1
            cb["pl_qty"] += flt(r.total_qty)
            cb["amount"] += out_amt
            cb["max_days"] = max(cb["max_days"], age_days)
            if str(r.posting_date) < cb["oldest_date"]:
                cb["oldest_date"] = str(r.posting_date)

        ageing_buckets = []
        for k, _, _, _, _, _ in bucket_defs:
            b = bucket_acc[k]
            ageing_buckets.append(
                {
                    "key": b["key"],
                    "label": b["label"],
                    "farmers": len(b["customers"]),
                    "invoices": b["invoices"],
                    "pl_m": round(b["pl_qty"] / 1e6, 2),
                    "amount": round(b["amount"], 2),
                    "share_pct": round((b["amount"] / total_ar * 100.0), 1) if total_ar > 0 else 0.0,
                    "action": b["action"],
                    "level": b["level"],
                }
            )

        farmer_ar_rows = []
        overdue_gt30_custs = set()
        overdue_gt30_amt = round(sum(b["amount"] for b in ageing_buckets if b["key"] != "0_30"), 2)
        unpaid_with_open_deliv = []

        for c_id, ca in cust_ar_map.items():
            if ca["max_days"] > 30:
                overdue_gt30_custs.add(c_id)

            so_info = open_so_by_cust.get(c_id) or {}
            to_deliv_m = round(flt(so_info.get("to_deliver_qty", 0.0)) / 1e6, 2)
            open_so_cnt = cint(so_info.get("open_so_cnt", 0))

            if to_deliv_m > 0:
                unpaid_with_open_deliv.append(f"{ca['customer_name']} (AR ₹{round(ca['outstanding']/100000, 2):.2f} L · Pending {to_deliv_m:.2f} M)")

            if ca["max_days"] > 90:
                act_lbl, act_lvl, b_key = "Escalate", "bad", "90_plus"
            elif ca["max_days"] > 60:
                act_lbl, act_lvl, b_key = "Hold loads", "warn", "61_90"
            elif ca["max_days"] > 30:
                act_lbl, act_lvl, b_key = "Follow up", "info", "31_60"
            elif to_deliv_m > 0:
                act_lbl, act_lvl, b_key = "Verify before load", "warn", "0_30"
            else:
                act_lbl, act_lvl, b_key = "Normal", "ok", "0_30"

            bucket_details = {
                bk: {
                    "invoices": bv["invoices"],
                    "pl_m": round(bv["pl_qty"] / 1e6, 2),
                    "amount": round(bv["amount"], 2),
                    "max_days": bv["max_days"],
                    "oldest_date": bv["oldest_date"],
                }
                for bk, bv in ca["buckets"].items()
            }

            farmer_ar_rows.append(
                {
                    "customer": ca["customer"],
                    "customer_name": ca["customer_name"],
                    "district": ca["district"],
                    "invoices": ca["invoices"],
                    "pl_m": round(ca["pl_qty"] / 1e6, 2),
                    "outstanding": round(ca["outstanding"], 2),
                    "max_days": ca["max_days"],
                    "oldest_date": ca["oldest_date"],
                    "last_paid_date": ca["last_paid_date"] or "Never",
                    "to_deliver_m": to_deliv_m,
                    "open_so_cnt": open_so_cnt,
                    "bucket_key": b_key,
                    "bucket_keys": list(ca["buckets"].keys()),
                    "bucket_details": bucket_details,
                    "action": act_lbl,
                    "level": act_lvl,
                }
            )

        farmer_ar_rows.sort(key=lambda x: (-x["max_days"], -x["outstanding"]))

        # Annotate open_order_rows with customer AR status
        for o in open_order_rows:
            ca = cust_ar_map.get(o["customer"])
            o["cust_ar"] = round(ca["outstanding"], 2) if ca else 0.0
            o["cust_max_days"] = ca["max_days"] if ca else 0
            if o["cust_max_days"] > 30:
                o["credit_flag"], o["credit_level"] = f"Overdue {o['cust_max_days']}d", "bad"
            elif o["cust_ar"] > 0 and o["pending_deliv_m"] > 0:
                o["credit_flag"], o["credit_level"] = f"Unpaid ₹{round(o['cust_ar']/100000, 2):.2f} L", "warn"
            elif o["cust_ar"] > 0:
                o["credit_flag"], o["credit_level"] = "Open AR (<=30d)", "info"
            else:
                o["credit_flag"], o["credit_level"] = "Clear", "ok"

        # ------------------------------------------------------------------
        # 6. OPERATIONAL ALERTS
        # ------------------------------------------------------------------
        alerts = []
        over_90_amt = ageing_buckets[3]["amount"]
        over_60_amt = ageing_buckets[2]["amount"] + over_90_amt
        over_60_farmers = len({c_id for c_id, ca in cust_ar_map.items() if ca["max_days"] > 60})
        if over_60_amt > 0:
            alerts.append(
                {
                    "level": "bad",
                    "text": f"₹{round(over_60_amt/100000, 2):.2f} L past 60 days across {over_60_farmers} farmers ({round(over_60_amt/total_ar*100, 1) if total_ar else 0:.1f}% of AR).",
                }
            )
        if unpaid_with_open_deliv:
            alerts.append(
                {
                    "level": "warn",
                    "text": f"Customer with pending SO delivery also has unpaid AR: {unpaid_with_open_deliv[0]}.",
                }
            )
        alerts.append(
            {
                "level": "ok" if unbooked_ready_qty < 5000000 else "info",
                "text": f"{round(unbooked_ready_qty/1e6, 2):.2f} M PL9+ unbooked ready stock ({round(ready_pl9_plus_qty/1e6, 2):.2f} M ready across Shed A/B minus {round(pending_delivery_qty/1e6, 2):.2f} M pending delivery).",
            }
        )

        # Pick effective headline booked qty (SO if > 0 else billed SI for historical Cycles 07/08)
        booked_display_qty = so_booked_qty if so_booked_qty > 0 else si_billed_qty
        booked_source = "Sales Orders" if so_booked_qty > 0 else "Sales Invoices (pre-SO cycle)"

        return {
            "success": True,
            "company": company,
            "as_of_date": str(as_of_date),
            "cycle": scope,
            "cycle_options": cycle_options,
            "kpis": {
                "booked_qty_m": round(booked_display_qty / 1e6, 2),
                "booked_so_m": round(so_booked_qty / 1e6, 2),
                "booked_source": booked_source,
                "so_count": len(scoped_sos),
                "so_amount": round(so_booked_amt, 2),
                "enquired_m": round(oe_booked_qty / 1e6, 2),
                "oe_count": len(scoped_oes),
                "billed_m": round(si_billed_qty / 1e6, 2),
                "billed_amount": round(si_billed_amt, 2),
                "si_count": len(scoped_sis),
                "stocked_m": round(stocked_scope_qty / 1e6, 2),
                "booked_pct_of_stocked": round((booked_display_qty / stocked_scope_qty * 100.0), 1) if stocked_scope_qty > 0 else 0.0,
                "unbooked_ready_m": round(unbooked_ready_qty / 1e6, 2),
                "ready_pl9_plus_m": round(ready_pl9_plus_qty / 1e6, 2),
                "ready_pl9_plus_tanks": ready_pl9_plus_tanks,
                "pending_delivery_m": round(pending_delivery_qty / 1e6, 2),
                "pending_delivery_orders": len(open_deliv_all),
                "total_live_tank_m": round(total_live_tank_qty / 1e6, 2),
                "pipeline_m": round(pipeline_qty / 1e6, 2),
                "adv_spot_pct": adv_collected_pct,
                "adv_spot_amount": round(adv_spot_collected, 2),
                "total_collected_pct": total_collected_pct,
                "total_collected_amount": round(total_collected_scope, 2),
                "so_adv_field_amount": round(so_adv_field_sum, 2),
                "policy_adv_pct": 50.0,
                "overdue_farmers_gt30": len(overdue_gt30_custs),
                "overdue_gt30_amount": round(overdue_gt30_amt, 2),
                "total_ar_amount": round(total_ar, 2),
                "total_ar_farmers": len(cust_ar_map),
                "open_ar_invoices": len(unpaid_sis),
            },
            "tank_sheds": tank_sheds,
            "districts": {
                "default_mode": "so" if so_districts else "si",
                "so": so_districts,
                "si": si_districts,
            },
            "cycle_series": cycle_series,
            "ageing": {
                "total_ar": round(total_ar, 2),
                "total_farmers": len(cust_ar_map),
                "total_pl_m": round(sum(r.total_qty for r in unpaid_sis) / 1e6, 2),
                "buckets": ageing_buckets,
                "farmers": farmer_ar_rows,
                "open_orders": open_order_rows,
            },
            "alerts": alerts,
        }
    except Exception as e:
        frappe.log_error(traceback.format_exc(), "Production1 Sales & Customers Dashboard Error")
        return {"success": False, "error": str(e)}
