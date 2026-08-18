import frappe

@frappe.whitelist()
def get_algae_summary():
    """
    Fetches the total initial, current, and used algae volume 
    for the 'ALGAE SECTION' shed.
    """
    query = """
        SELECT
            'Today' AS "Label",
            SUM(initial_algae_volume) AS "Initial Algae",
            SUM(current_algae_volume) AS "Current Algae",
            SUM(used_algae_volume) AS "Used Algae"
        FROM `tabHatchery Tank`
        WHERE shed = %(shed)s
    """
    
    # Execute query with parameterized values for security
    result = frappe.db.sql(query, {"shed": "ALGAE SECTION"}, as_dict=True)
    
    # Return the first row since it's a summary/aggregate query
    return result[0] if result else {}


@frappe.whitelist()
def get_container_units_summary():
    """
    Fetches total units grouped by container type for algae production units.
    """
    query = """
        SELECT
            apu.container_type AS "Container Type",
            SUM(apu.no_of_units) AS "Units"
        FROM
            `tabAlgae Production Unit` apu
        INNER JOIN
            `tabAlgae Production Batch` apb
        ON
            apu.parent = apb.name
        WHERE
            apu.container_type IS NOT NULL
            AND apu.container_type != ''
        GROUP BY
            apu.container_type
        ORDER BY
            MIN(apu.idx)
    """
    
    # Execute and return results as a list of dictionaries
    return frappe.db.sql(query, as_dict=True)

@frappe.whitelist()
def get_batch_status_summary():
    """
    Fetches counts of Algae Production Batches grouped by status ('In Progress', 'Completed', 'Failed') 
    for the last 30 days.
    """
    queries = {
        "in_progress": """
            SELECT count(*) AS 'Active Batches' 
            FROM `tabAlgae Production Batch` 
            WHERE status = 'In Progress' 
              AND creation >= NOW() - INTERVAL 30 DAY
        """,
        "completed": """
            SELECT count(*) AS 'Active Batches' 
            FROM `tabAlgae Production Batch` 
            WHERE status = 'Completed' 
              AND creation >= NOW() - INTERVAL 30 DAY
        """,
        "failed": """
            SELECT count(*) AS 'Active Batches' 
            FROM `tabAlgae Production Batch` 
            WHERE status = 'Failed' 
              AND creation >= NOW() - INTERVAL 30 DAY
        """
    }
    
    summary = {}
    for key, query in queries.items():
        result = frappe.db.sql(query, as_dict=True)
        summary[key] = result[0]['Active Batches'] if result else 0
        
    return summary