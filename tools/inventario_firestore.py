"""Inventario estático de rutas para revisión. No importa el SDK ni conecta con Firestore."""
import csv
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PILOTO = {"facturas_vendedor", "kroma_milk_reception", "kroma_production_logs"}
RESERVADAS = {
    "tokens", "authenticators", "login_index", "users_metadata", "zoho_secure",
    "kroma_empresa_pins", "kroma_pin_intentos", "kroma_users", "dispositivos",
    "mcp_cambios", "mcp_auditoria", "mcp_rechazos", "delegation_invites",
    "correos_liberados", "errores_app", "gk_comandos", "kroma_inv_comandos",
}
MAESTROS = {
    "competitors", "almacenes_comerciales", "planes_venta", "kroma_materials",
    "kroma_products", "kroma_warehouses", "kroma_suppliers", "kroma_processes",
    "kroma_recipes", "kroma_fichas", "kroma_almacenes_destino",
}
CONFIG_MIXTA = {
    "reporters", "settings", "kroma_settings", "kroma_config", "kroma_empresas",
    "kroma_inv_config", "vigilancia_preferencias",
}


def permisos_propuestos(ruta, eventos):
    """Describe el camino de habilitación. Ningún valor se usa para autorizar."""
    if (RESERVADAS.intersection(ruta.split("/")) or ruta.startswith("mcp_")
            or ruta == "fusiones_pdv/{id}/docs"):
        return ("Sistema", "Excluida", "Bloqueada", "Bloqueada")
    if ruta in CONFIG_MIXTA:
        return ("Configuración o identidad mixta", "Proyección específica", "Bloqueada", "Bloqueada")
    if ruta == "simulador_escenarios":
        return ("Escenario", "Proyección por empresa", "Contrato de escenario", "Contrato de escenario")
    if ruta in MAESTROS and not eventos:
        return ("Maestro", "Proyección por ámbito", "Validar alta y recuperación", "Validar parche y versión")
    return ("Proceso de negocio", "Proyección por ámbito", "Solo por proceso validado", "Solo por proceso validado")


def inventario():
    fuentes = defaultdict(set)
    eventos = defaultdict(set)
    padres = []
    for n, linea in enumerate((ROOT / "firestore.rules").read_text().splitlines(), 1):
        match = re.match(r"^( *)match /([^ ]+) \{", linea)
        if not match or match[2].startswith("databases/"):
            continue
        nivel = len(match[1])
        while padres and padres[-1][0] >= nivel:
            padres.pop()
        ruta = "/".join([p for _, p in padres] + [match[2]])
        padres.append((nivel, match[2]))
        fuentes[ruta.rsplit("/", 1)[0]].add(f"firestore.rules:{n}")

    for archivo in sorted((ROOT / "functions/handlers").glob("*.js")):
        texto = archivo.read_text()
        constantes = dict(re.findall(r'const\s+(\w+)\s*=\s*"([\w-]+)"', texto))
        def registrar(ruta, pos):
            n = texto.count("\n", 0, pos) + 1
            fuentes[ruta].add(f"{archivo.relative_to(ROOT)}:{n}")
        for m in re.finditer(r'''(?:\bdb(?:\(\))?|admin\.firestore\(\))\.collection\((["'])([\w-]+)\1\)''', texto):
            if m[2] not in fuentes:
                registrar(m[2], m.start())
        for m in re.finditer(r'\bconst\s+(COL_\w+)\s*=\s*"([\w-]+)"', texto):
            if re.search(r'\.collection\(' + m[1] + r'\)|\$\{' + m[1] + r'\}/', texto):
                registrar(m[2], m.start())
        for m in re.finditer(r'''\.document\((["'`])(.+?)\1\)\s*\.on(Create|Update|Delete|Write)\(''', texto):
            ruta = re.sub(r'\$\{(\w+)\}', lambda x: constantes.get(x[1], x[0]), m[2]).rsplit("/", 1)[0]
            registrar(ruta, m.start())
            eventos[ruta].add(m[3])
    for carpeta in ("src", "kroma-standalone/src"):
        vistas = set()
        for archivo in sorted((ROOT / carpeta).rglob("*")):
            if archivo.suffix not in {".ts", ".tsx", ".js", ".jsx"}:
                continue
            texto = archivo.read_text()
            for m in re.finditer(r"""\b(?:collection|doc)\(\s*db\s*,\s*(["'])([\w-]+)\1""", texto):
                ruta = m[2]
                if ruta not in vistas:
                    linea = texto.count("\n", 0, m.start()) + 1
                    fuentes[ruta].add(f"{archivo.relative_to(ROOT)}:{linea}")
                    vistas.add(ruta)
    return fuentes, eventos


def main():
    fuentes, eventos = inventario()
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow([
        "ruta_coleccion", "lectura_piloto", "familia", "read_propuesto", "create_propuesto",
        "update_propuesto", "delete_inicial", "triggers_detectados", "fuentes",
    ])
    for ruta in sorted(fuentes):
        lectura = ""
        if ruta in PILOTO:
            lectura = "Proyección"
        elif ruta == "simulador_escenarios":
            lectura = "Resumen de escenarios"
        writer.writerow([
            ruta, lectura, *permisos_propuestos(ruta, eventos[ruta]), "Bloqueado",
            ",".join(sorted(eventos[ruta])), " | ".join(sorted(fuentes[ruta])),
        ])


if __name__ == "__main__":
    main()
