"""One-time reception for the pre-existing 4cc992e archive. Save the sealed receipt in the private staging bucket."""
import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

SHA = "d827953d2cd57daa0c4bc113c551309300956b892075730fe3ef7b970852f6cf"
SIZE = 96245760


def main():
    bucket = os.environ["BUCKET"]
    name = "stage/" + SHA + ".tar"
    query = urlencode({"name":name, "uploadType":"resumable", "ifGenerationMatch":0})
    url = f"https://storage.googleapis.com/upload/storage/v1/b/{bucket}/o?{query}"
    meta = {"name":name, "contentType":"application/x-tar", "md5Hash":"OegdH+B8SvT5fbB+zFVvhQ=="}
    request = Request(url, data=json.dumps(meta).encode(), headers={"Content-Type":"application/json",
                      "Authorization":"Bearer "+os.environ["ACCESS_TOKEN"],
                      "X-Upload-Content-Length":str(SIZE),"X-Upload-Content-Type":"application/x-tar"})
    with tempfile.TemporaryDirectory() as directory:
        cert = Path(directory) / "receptor.pem"
        cert.write_text(os.environ["IMPORT_CERT"])
        subprocess.run(["openssl","x509","-in",str(cert),"-checkend","0","-noout"],check=True,stdout=subprocess.DEVNULL)
        with urlopen(request, timeout=30) as r:
            uri = r.headers["Location"]
        sealed = subprocess.check_output(["openssl","cms","-encrypt","-binary","-aes-256-cbc",
                                          "-outform","DER",str(cert)],input=uri.encode())
    run_id = os.environ["GITHUB_RUN_ID"]
    attempt = os.environ["GITHUB_RUN_ATTEMPT"]
    if not run_id.isdecimal() or not attempt.isdecimal():
        raise ValueError("Invalid run identifier")
    receipt = f"stage/receipts/{run_id}-{attempt}.cms"
    args = urlencode({"name":receipt, "uploadType":"media", "ifGenerationMatch":0})
    url = f"https://storage.googleapis.com/upload/storage/v1/b/{bucket}/o?{args}"
    headers = {"Authorization":"Bearer "+os.environ["ACCESS_TOKEN"], "Content-Type":"application/pkcs7-mime"}
    with urlopen(Request(url, data=sealed, headers=headers), timeout=30) as response:
        info = json.load(response)
    if info.get("name") != receipt or info.get("bucket") != bucket or not info.get("generation"):
        raise ValueError("Receipt was not verified")



if __name__ == "__main__":
    main()
