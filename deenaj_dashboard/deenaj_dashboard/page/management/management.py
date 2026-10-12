import frappe

@frappe.whitelist()
def get_in_progress_species_count():
    data = frappe.db.sql("""
        SELECT
            algae_species,
            COUNT(*) AS species_count
        FROM `tabAlgae Production Batch`
        WHERE docstatus = 1
          AND status = 'In Progress'
        GROUP BY algae_species
        ORDER BY species_count DESC
    """, as_dict=True)
    return data

@frappe.whitelist()
def get_batch_status_count():
    data = frappe.db.sql("""
        SELECT
            status,
            COUNT(*) AS status_count
        FROM `tabAlgae Production Batch`
        WHERE docstatus = 1
        GROUP BY status
        ORDER BY status_count DESC
    """, as_dict=True)
    return data

@frappe.whitelist()
def get_colour_distribution():
    data = frappe.db.sql("""
        SELECT
            unit.colour,
            SUM(unit.no_of_units) AS total_units
        FROM `tabAlgae Production Unit` AS unit
        INNER JOIN `tabAlgae Production Batch` AS batch
            ON unit.parent = batch.name
        WHERE batch.docstatus = 1
        GROUP BY unit.colour
        ORDER BY total_units DESC
    """, as_dict=True)
    return data

@frappe.whitelist()
def get_batch_details():
    data = frappe.db.sql("""
        SELECT
            b.name,
            b.algae_species,
            b.status,
            COALESCE(SUM(u.no_of_units), 0) AS no_of_units,
            u.colour
        FROM `tabAlgae Production Batch` b
        LEFT JOIN `tabAlgae Production Unit` u
            ON u.parent = b.name
            AND u.parenttype = 'Algae Production Batch'
        WHERE b.docstatus = 1
        GROUP BY
            b.name,
            b.algae_species,
            b.status,
            u.colour
    """, as_dict=True)
    return data

@frappe.whitelist()
def get_average_units_per_batch():
    result = frappe.db.sql("""
        SELECT
            AVG(batch_units.no_of_units) AS avg_no_of_units
        FROM (
            SELECT
                b.name,
                COALESCE(SUM(u.no_of_units), 0) AS no_of_units
            FROM `tabAlgae Production Batch` b
            LEFT JOIN `tabAlgae Production Unit` u
                ON u.parent = b.name
                AND u.parenttype = 'Algae Production Batch'
            WHERE b.docstatus = 1
            GROUP BY b.name
        ) AS batch_units;
    """)
    return result[0][0] if result and result[0][0] is not None else 0

@frappe.whitelist()
def get_environmental_data():
    # Fetching date, name, temp, and ph. Ordered by date for time-series charts.
    data = frappe.db.sql("""
        SELECT
            apb.date,
            apb.name,
            apb.room_temperature,
            apu.ph
        FROM `tabAlgae Production Batch` apb
        LEFT JOIN `tabAlgae Production Unit` apu
            ON apu.parent = apb.name
        WHERE apb.docstatus = 1
        ORDER BY apb.date ASC
    """, as_dict=True)
    return data