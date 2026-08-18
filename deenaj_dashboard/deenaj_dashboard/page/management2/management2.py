import frappe

@frappe.whitelist()
def get_reservoirs():
    data = frappe.db.sql("""
        SELECT
            name as "Reservoir",
            current_volume as "Current Volume",
            capacity as "Capacity(T)",
            current_stage as "Stage"
        FROM
            `tabReservoir`
        ORDER BY
            name
    """, as_dict=True)
    
    return data


@frappe.whitelist()
def get_hatchery_tanks(shed=None):
    data = frappe.db.sql("""
        SELECT
            tank_no AS "Tank No:Data:120",
            current_population AS "Current Population (Lakhs):Float:200",
            shed AS "Shed"
        FROM
            `tabHatchery Tank`
        WHERE
            docstatus < 2
            AND shed IN ('Shed - A', 'Shed - B', 'Shed - C', 'Shed - D')
            AND (
                %(shed)s IS NULL
                OR %(shed)s = ''
                OR shed = %(shed)s
            )
        ORDER BY
            shed,
            CAST(REGEXP_REPLACE(tank_no, '[^0-9]', '') AS UNSIGNED)
    """, {"shed": shed}, as_dict=True)
    
    return data


@frappe.whitelist()
def get_available_water_summary():
    data = frappe.db.sql("""
        SELECT
            CASE
                WHEN tank_type = 'Ozonation' AND deozonation = 'Completed'
                    THEN 'De-Ozonation'
                ELSE tank_type
            END AS "Tank Type",

            SUM(current_volume) AS "Total Available Volume"

        FROM `tabReservoir`

        WHERE reservoir_status = 'Active'
        AND tank_type != 'Collection Reservoir'

        GROUP BY
            CASE
                WHEN tank_type = 'Ozonation' AND deozonation = 'Completed'
                    THEN 'De-Ozonation'
                ELSE tank_type
            END

        ORDER BY "Tank Type"
    """, as_dict=True)
    
    return data


@frappe.whitelist()
def get_water_request_summary():
    data = frappe.db.sql("""
        SELECT
            days.day_name AS "Day:Data:180",

            SUM(CASE WHEN parent.shed = 'ALGAE SECTION'
                     THEN child.sea_water ELSE 0 END) AS "ALGAE SECTION:Float:150",

            SUM(CASE WHEN parent.shed = 'Shed - A'
                     THEN child.sea_water ELSE 0 END) AS "Shed - A:Float:150"

        FROM (
            SELECT CURDATE() AS req_date, 'Today' AS day_name
            UNION ALL
            SELECT DATE_ADD(CURDATE(), INTERVAL 1 DAY), 'Tomorrow'
            UNION ALL
            SELECT DATE_ADD(CURDATE(), INTERVAL 2 DAY), 'Day After Tomorrow'
        ) days

        LEFT JOIN `tabWater Request` parent
            ON parent.requested_for_date = days.req_date
            AND parent.docstatus = 1

        LEFT JOIN `tabWater Request Details` child
            ON child.parent = parent.name

        GROUP BY
            days.req_date,
            days.day_name

        ORDER BY
            days.req_date
    """, as_dict=True)
    
    return data


@frappe.whitelist()
def get_water_request_vs_available():
    requested_for_date = frappe.utils.today()
    
    data = frappe.db.sql("""
        SELECT
            req.day_label AS "day",
            req.required_sea_water AS "required_sea_water",
            req.required_fresh_water AS "required_fresh_water",
            (req.required_sea_water + req.required_fresh_water) AS "total_required",
            (
                CASE
                    WHEN req.day_label = 'Today' THEN rv.today_water
                    WHEN req.day_label = 'Tomorrow' THEN rv.tomorrow_water
                    WHEN req.day_label = 'Day After Tomorrow' THEN rv.day_after_water
                END
            ) AS "available_water",
            (
                (
                    CASE
                        WHEN req.day_label = 'Today' THEN rv.today_water
                        WHEN req.day_label = 'Tomorrow' THEN rv.tomorrow_water
                        WHEN req.day_label = 'Day After Tomorrow' THEN rv.day_after_water
                    END
                ) - (req.required_sea_water + req.required_fresh_water)
            ) AS "surplus_deficit",
            CASE
                WHEN (
                    CASE
                        WHEN req.day_label = 'Today' THEN rv.today_water
                        WHEN req.day_label = 'Tomorrow' THEN rv.tomorrow_water
                        WHEN req.day_label = 'Day After Tomorrow' THEN rv.day_after_water
                    END
                ) >= (req.required_sea_water + req.required_fresh_water)
                THEN 'SUFFICIENT'
                ELSE 'SHORTAGE'
            END AS "status"
        FROM
        (
            SELECT
                'Today' AS day_label,
                COALESCE(SUM(child.sea_water), 0) AS required_sea_water,
                COALESCE(SUM(child.fresh_water), 0) AS required_fresh_water
            FROM `tabWater Request Details` child
            INNER JOIN `tabWater Request` parent ON child.parent = parent.name
            WHERE parent.docstatus = 1 AND parent.requested_for_date = %(requested_for_date)s

            UNION ALL

            SELECT
                'Tomorrow',
                COALESCE(SUM(child.sea_water), 0),
                COALESCE(SUM(child.fresh_water), 0)
            FROM `tabWater Request Details` child
            INNER JOIN `tabWater Request` parent ON child.parent = parent.name
            WHERE parent.docstatus = 1 AND parent.requested_for_date = DATE_ADD(%(requested_for_date)s, INTERVAL 1 DAY)

            UNION ALL

            SELECT
                'Day After Tomorrow',
                COALESCE(SUM(child.sea_water), 0),
                COALESCE(SUM(child.fresh_water), 0)
            FROM `tabWater Request Details` child
            INNER JOIN `tabWater Request` parent ON child.parent = parent.name
            WHERE parent.docstatus = 1 AND parent.requested_for_date = DATE_ADD(%(requested_for_date)s, INTERVAL 2 DAY)
        ) req
        LEFT JOIN
        (
            SELECT
                SUM(CASE WHEN tank_type = 'Ozonation' AND deozonation = 'Completed' THEN current_volume ELSE 0 END) AS today_water,
                SUM(CASE WHEN tank_type = 'Ozonation' AND (deozonation IS NULL OR deozonation != 'Completed') THEN current_volume ELSE 0 END) AS tomorrow_water,
                SUM(CASE WHEN tank_type = 'De-chlorination' THEN current_volume ELSE 0 END) AS day_after_water
            FROM `tabReservoir`
            WHERE reservoir_status = 'Active' AND tank_type <> 'Collection Reservoir'
        ) rv ON 1 = 1
        ORDER BY FIELD(req.day_label, 'Today', 'Tomorrow', 'Day After Tomorrow')
    """, {"requested_for_date": requested_for_date}, as_dict=True)

    return data


def execute(filters=None):
    if not filters:
        filters = {}
    
    requested_for_date = filters.get("requested_for_date") or frappe.utils.today()
    
    columns = [
        {"label": "Day", "fieldname": "day", "fieldtype": "Data", "width": 150},
        {"label": "Required Sea Water", "fieldname": "required_sea_water", "fieldtype": "Float", "width": 160},
        {"label": "Required Fresh Water", "fieldname": "required_fresh_water", "fieldtype": "Float", "width": 160},
        {"label": "Total Required", "fieldname": "total_required", "fieldtype": "Float", "width": 150},
        {"label": "Available Water", "fieldname": "available_water", "fieldtype": "Float", "width": 150},
        {"label": "Surplus / Deficit", "fieldname": "surplus_deficit", "fieldtype": "Float", "width": 150},
        {"label": "Status", "fieldname": "status", "fieldtype": "Data", "width": 120}
    ]

    data = get_water_request_vs_available()

    return columns, data