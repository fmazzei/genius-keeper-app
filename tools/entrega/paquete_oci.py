"""Reconstruye el archivo a partir de la base privada y los blobs verificados."""
import hashlib
import json
from pathlib import Path
import sys
import tarfile
import re

from solicitud import DIGEST_PRIVADO

BASE = "sha256:bfff097860080a54dae466ccff68a09a21ccfc41380a4f068de051daf4b7b883"


def completar(layout, paquete, destino):
    blobs = layout / "blobs" / "sha256"
    originales = json.loads((blobs / BASE[7:]).read_bytes())
    with tarfile.open(paquete, "r:") as f:
        indice = json.load(f.extractfile("index.json"))
        [descriptor] = indice["manifests"]
        if descriptor["digest"] != DIGEST_PRIVADO:
            raise ValueError("El manifiesto no coincide con la solicitud aprobada")
        for m in f:
            if m.name in {"index.json", "fuente.bundle"}:
                continue
            if not re.fullmatch(r"blobs/sha256/[0-9a-f]{64}", m.name) or not m.isfile() or m.size > 2**20:
                raise ValueError("Entrada inesperada")
            data = f.extractfile(m).read()
            nombre = m.name.rsplit("/", 1)[1]
            if hashlib.sha256(data).hexdigest() != nombre:
                raise ValueError("Blob inválido")
            (blobs / nombre).write_bytes(data)
        (layout / "index.json").write_text(json.dumps(indice))
    final = json.loads((blobs / DIGEST_PRIVADO[7:]).read_bytes())
    if final["layers"][:len(originales["layers"])] != originales["layers"]:
        raise ValueError("La base es distinta")
    with tarfile.open(destino, "w") as f:
        for name in ("oci-layout", "index.json", "blobs"):
            f.add(layout / name, arcname=name)


if __name__ == "__main__":
    completar(*(Path(s) for s in sys.argv[1:]))
