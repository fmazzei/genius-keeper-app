"""Sube un archivo a una sesión GCS de un único objeto, sin una identidad de Google local."""
import argparse
import base64
import hashlib
import hmac
import os
import json
from pathlib import Path
import re
import sys
import time
from urllib.parse import parse_qs, urlsplit

from contextlib import closing
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def put(opener, uri, data, headers):
    request = Request(uri, method="PUT", data=data, headers=headers)
    try:
        response = opener.open(request, timeout=60)
    except HTTPError as error:
        response = error
    with closing(response):
        status = response.getcode()
        item = json.load(response) if status in (200, 201) else None
        return status, response.headers, item


def file_hashes(stream):
    sha = hashlib.sha256()
    md5 = hashlib.md5(usedforsecurity=False)
    while chunk := stream.read(1024 * 1024):
        sha.update(chunk)
        md5.update(chunk)
    return sha.hexdigest(), base64.b64encode(md5.digest()).decode()


def upload(stream, uri, total, md5, bucket, name):
    chunk_size = 1024 * 1024
    offset = None
    failures = 0
    opener = build_opener(NoRedirect())
    while failures < 10:
        headers = {'Content-Range': f'bytes */{total}'}
        data = b''
        if offset is not None and offset < total:
            stream.seek(offset)
            data = stream.read(min(chunk_size, total - offset))
            headers['Content-Range'] = f'bytes {offset}-{offset + len(data) - 1}/{total}'
        try:
            status, reply, item = put(opener, uri, data, headers)
        except (URLError, TimeoutError, HTTPException, ConnectionError):
            status = None
        if status is not None:
            if status in (200, 201):
                expected = (bucket, name, str(total), md5)
                actual = tuple(item.get(key) for key in ('bucket', 'name', 'size', 'md5Hash'))
                if actual != expected or not item.get('generation'):
                    raise ValueError('Los metadatos de destino no coinciden.')
                print(f'Objeto verificado, generación {item["generation"]}, {total} bytes.')
                return
            if status == 308:
                received = reply.get('Range')
                match = re.fullmatch(r'bytes=0-(\d+)', received) if received else None
                if received and not match:
                    raise ValueError('La respuesta de progreso no es válida.')
                following = int(match[1]) + 1 if match else 0
                if following > total or (offset is not None and following < offset):
                    raise ValueError('Progreso incoherente del servidor.')
                if data and following == offset:
                    failures += 1
                    time.sleep(min(2 ** failures, 20))
                elif following != total and data:
                    failures = 0
                elif following == total:
                    failures += 1
                offset = following
                continue
            if status == 413 and chunk_size > 256 * 1024:
                chunk_size //= 2
            elif status not in (408, 429, 500, 502, 503, 504):
                raise ValueError(f'Google devolvió HTTP {status}.')
        failures += 1
        offset = None
        time.sleep(min(2 ** failures, 30))
    raise ValueError('Se agotaron los reintentos. La misma sesión permite continuar.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('archivo', 'sha256', 'bucket', 'objeto', 'sesion'):
        parser.add_argument(arg)
    args = parser.parse_args()
    session_file = Path(args.sesion)
    if os.stat(session_file).st_mode & 0o077:
        raise ValueError('El archivo temporal de sesión requiere permisos 0600.')
    uri = session_file.read_text().strip()
    parsed = urlsplit(uri)
    if (parsed.scheme != 'https' or parsed.netloc != 'storage.googleapis.com'
            or parsed.path != f'/upload/storage/v1/b/{args.bucket}/o'
            or not parse_qs(parsed.query).get('upload_id')):
        raise ValueError('El destino de la sesión no corresponde al bucket indicado.')
    with open(args.archivo, 'rb') as stream:
        sha, md5 = file_hashes(stream)
        if not hmac.compare_digest(sha, args.sha256):
            raise ValueError('El archivo difiere del SHA-256 aprobado.')
        upload(stream, uri, stream.tell(), md5, args.bucket, args.objeto)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as exc:
        sys.exit(str(exc))
