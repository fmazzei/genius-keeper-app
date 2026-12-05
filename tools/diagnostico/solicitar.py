"""Genera el manifiesto público y guarda el material efímero fuera del checkout."""
import argparse
import json
from pathlib import Path
import subprocess
from consultar import REQUEST, criteria

def main():
    p = argparse.ArgumentParser()
    p.add_argument("inicio", help="UTC, p. ej. 2026-01-01T00:00:00Z")
    p.add_argument("fin")
    p.add_argument("--ubicacion", required=True)
    p.add_argument("--tipo", choices=("servicio", "mcp"), default="mcp")
    p.add_argument("--privado", type=Path, required=True, help="Directorio NUEVO fuera del repositorio")
    args = p.parse_args()
    repo = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip()).resolve()
    private = args.privado.resolve()
    if private.is_relative_to(repo):
        p.error("Elegir un directorio privado fuera del repositorio")
    private.mkdir(mode=0o700, exist_ok=False)
    cert = private / "cert.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:3072", "-nodes", "-days", "2",
                    "-subj", "/CN=Lacteoca diagnostic", "-keyout", str(private/"key.pem"),
                    "-out", str(cert)], check=True, stderr=subprocess.DEVNULL)
    request = {"inicio": args.inicio, "fin": args.fin, "tipo": args.tipo, "ubicacion": args.ubicacion,
               "certificado": cert.read_text()}
    criteria(request)
    (repo/REQUEST).write_text(json.dumps(request, indent=2) + "\n")


if __name__ == "__main__":
    main()
