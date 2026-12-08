"""Recibe un paquete con hash, tamaño y MD5 fijados en la rama protegida."""
import base64
import json
import os
from pathlib import Path
import ssl
import sys
from urllib.parse import urlencode
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "diagnostico"))
from consultar import seal

def main():
    with open(".github/lacteoca-mcp-release.json") as f:
        r = json.load(f)
    name = "stage/" + r["archivo"] + ".tar"
    bucket = os.environ["BUCKET"]
    args = urlencode({"name": name, "uploadType": "resumable", "ifGenerationMatch": 0})
    req = Request(f"https://storage.googleapis.com/upload/storage/v1/b/{bucket}/o?{args}",
                  data=json.dumps({"name": name, "md5Hash": r["md5"], "contentType": "application/x-tar"}).encode(),
                  headers={"Authorization": "Bearer " + os.environ["ACCESS_TOKEN"], "Content-Type": "application/json",
                           "X-Upload-Content-Length": str(r["bytes"]), "X-Upload-Content-Type": "application/x-tar"})
    with urlopen(req, timeout=25) as response:
        location = response.headers["Location"]
    cert = ssl.DER_cert_to_PEM_cert(base64.b64decode(r["certificado_der"], validate=True))
    seal({"bucket": bucket, "uri": location, "sha": r["archivo"]}, cert, Path(os.environ["RUNNER_TEMP"]) / "entrega.cms")

if __name__ == "__main__":
    main()
