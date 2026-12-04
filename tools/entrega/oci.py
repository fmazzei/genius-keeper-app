"""Verify an OCI archive without extracting it or running the candidate."""
import gzip
import hashlib
import json
import re
import sys
import tarfile


def verify(path, sha, expected=None):
    with tarfile.open(path, "r:") as archive:
        def read(name):
            member = archive.getmember(name)
            if not member.isfile():
                raise ValueError("Unexpected OCI entry")
            return archive.extractfile(member)

        def blob(desc, parse=False):
            digest = desc["digest"]
            if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
                raise ValueError("Invalid descriptor")
            with read("blobs/sha256/" + digest[7:]) as stream:
                if stream.seek(0, 2) != desc["size"]:
                    raise ValueError("Incorrect blob size")
                stream.seek(0)
                if hashlib.file_digest(stream, "sha256").hexdigest() != digest[7:]:
                    raise ValueError("Incorrect blob digest")
                if parse:
                    stream.seek(0)
                    return json.load(stream)

        [descriptor] = json.load(read("index.json"))["manifests"]
        digest = descriptor["digest"]
        if expected and digest != expected:
            raise ValueError("Different manifest than approved")
        manifest = blob(descriptor, True)
        config = blob(manifest["config"], True)
        if (config["os"], config["architecture"], config["config"]["Labels"]["org.opencontainers.image.revision"]) != ("linux", "amd64", sha):
            raise ValueError("Incorrect platform or source revision")
        total = 0
        for layer, diff_id in zip(manifest["layers"], config["rootfs"]["diff_ids"], strict=True):
            blob(layer)
            with read("blobs/sha256/" + layer["digest"][7:]) as data, gzip.GzipFile(fileobj=data) as raw:
                checksum = hashlib.sha256()
                while chunk := raw.read(1024 * 1024):
                    total += len(chunk)
                    if total > 536870912:
                        raise ValueError("Uncompressed layers exceed 0.5 GiB")
                    checksum.update(chunk)
                if "sha256:" + checksum.hexdigest() != diff_id:
                    raise ValueError("Incorrect uncompressed layer")

        return digest


if __name__ == "__main__":
    print(verify(*sys.argv[1:]))
