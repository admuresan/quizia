"""Fetch a remote image URL and return bytes plus a safe filename."""
import ipaddress
import re
import socket
from urllib.parse import unquote, urljoin, urlparse

import requests

MAX_IMAGE_BYTES = 80 * 1024 * 1024
MAX_REDIRECTS = 5
REQUEST_TIMEOUT = (10, 30)
IMAGE_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'}
CONTENT_TYPE_EXTENSIONS = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
}
BLOCKED_HOSTS = {
    'localhost',
    'localhost.localdomain',
    'metadata.google.internal',
    'metadata.google.com',
}
USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'


def _is_blocked_ip(ip_str):
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return bool(
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _hostname_is_blocked(hostname):
    host = (hostname or '').strip().lower().rstrip('.')
    if not host:
        return True
    if host in BLOCKED_HOSTS or host.endswith('.local') or host.endswith('.localhost'):
        return True
    try:
        ipaddress.ip_address(host)
        return _is_blocked_ip(host)
    except ValueError:
        pass
    try:
        results = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return True
    if not results:
        return True
    for result in results:
        sockaddr = result[4]
        if sockaddr and _is_blocked_ip(sockaddr[0]):
            return True
    return False


def validate_remote_image_url(url):
    """Return a cleaned http(s) URL or raise ValueError."""
    cleaned = (url or '').strip()
    if not cleaned:
        raise ValueError('Enter an image URL')
    parsed = urlparse(cleaned)
    if parsed.scheme not in ('http', 'https'):
        raise ValueError('Image URL must start with http:// or https://')
    if parsed.username or parsed.password:
        raise ValueError('Image URL cannot include a username or password')
    if not parsed.hostname:
        raise ValueError('Image URL is missing a host')
    if _hostname_is_blocked(parsed.hostname):
        raise ValueError('That image URL cannot be fetched')
    return cleaned


def _filename_from_content_disposition(header_value):
    if not header_value:
        return ''
    match = re.search(r"filename\*=UTF-8''([^;]+)", header_value, re.I)
    if match:
        return unquote(match.group(1)).strip().strip('"')
    match = re.search(r'filename="?([^";]+)"?', header_value, re.I)
    if match:
        return match.group(1).strip()
    return ''


def _extension_from_name(filename):
    if not filename or '.' not in filename:
        return ''
    return filename.rsplit('.', 1)[1].lower()


def _sniff_image_extension(content, content_type):
    if content.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if content.startswith(b'\xff\xd8\xff'):
        return 'jpg'
    if content.startswith(b'GIF87a') or content.startswith(b'GIF89a'):
        return 'gif'
    if len(content) >= 12 and content.startswith(b'RIFF') and content[8:12] == b'WEBP':
        return 'webp'
    sample = content[:512].lstrip().lower()
    if sample.startswith(b'<svg') or (sample.startswith(b'<?xml') and b'<svg' in content[:4096].lower()):
        return 'svg'
    mapped = CONTENT_TYPE_EXTENSIONS.get((content_type or '').split(';')[0].strip().lower())
    if mapped:
        return mapped
    return ''


def _safe_filename(candidate, extension):
    name = (candidate or '').replace('\\', '/').split('/')[-1].strip()
    name = ''.join(c for c in name if c.isalnum() or c in (' ', '-', '_', '.')).strip()
    if not name or name in ('.', '..'):
        name = f'image.{extension}'
    ext = _extension_from_name(name)
    if ext not in IMAGE_EXTENSIONS:
        stem = name.rsplit('.', 1)[0] if '.' in name else name
        stem = stem or 'image'
        name = f'{stem}.{extension}'
    elif extension == 'jpg' and ext == 'jpeg':
        pass
    elif ext != extension and not (ext == 'jpg' and extension == 'jpeg'):
        stem = name.rsplit('.', 1)[0] or 'image'
        name = f'{stem}.{extension}'
    return name


def apply_custom_filename(save_name, detected_filename):
    """Use an optional user-provided save name, keeping the detected image extension."""
    detected_ext = _extension_from_name(detected_filename) or 'png'
    if detected_ext == 'jpeg':
        detected_ext = 'jpg'
    custom = (save_name or '').strip()
    if not custom:
        return detected_filename
    return _safe_filename(custom, detected_ext)


def fetch_remote_image(url):
    """Download an image from a public http(s) URL.

    Returns {'filename': str, 'content': bytes}.
    Raises ValueError with a user-facing message on failure.
    """
    current_url = validate_remote_image_url(url)
    session = requests.Session()
    session.headers.update({'User-Agent': USER_AGENT, 'Accept': 'image/*,*/*;q=0.8'})

    response = None
    for _ in range(MAX_REDIRECTS + 1):
        validate_remote_image_url(current_url)
        try:
            response = session.get(
                current_url,
                timeout=REQUEST_TIMEOUT,
                allow_redirects=False,
                stream=True,
            )
        except requests.RequestException:
            raise ValueError('Could not download that image URL')

        if response.is_redirect or response.status_code in (301, 302, 303, 307, 308):
            location = response.headers.get('Location')
            response.close()
            if not location:
                raise ValueError('Could not download that image URL')
            current_url = urljoin(current_url, location)
            continue
        break
    else:
        raise ValueError('That image URL redirected too many times')

    if response is None:
        raise ValueError('Could not download that image URL')

    try:
        if response.status_code != 200:
            raise ValueError('Could not download that image URL')
        content_type = (response.headers.get('Content-Type') or '').lower()
        if content_type.startswith('text/html'):
            raise ValueError('That URL did not return an image')

        content_length = response.headers.get('Content-Length')
        if content_length:
            try:
                if int(content_length) > MAX_IMAGE_BYTES:
                    raise ValueError('File is too large')
            except ValueError as exc:
                if str(exc) == 'File is too large':
                    raise
                pass

        chunks = []
        total = 0
        for chunk in response.iter_content(chunk_size=64 * 1024):
            if not chunk:
                continue
            total += len(chunk)
            if total > MAX_IMAGE_BYTES:
                raise ValueError('File is too large')
            chunks.append(chunk)
        content = b''.join(chunks)
        if not content:
            raise ValueError('That URL did not return an image')

        content_type = response.headers.get('Content-Type', '')
        sniffed = _sniff_image_extension(content, content_type)
        if sniffed not in IMAGE_EXTENSIONS:
            raise ValueError('That URL did not return an image')

        disposition_name = _filename_from_content_disposition(response.headers.get('Content-Disposition'))
        path_name = unquote(urlparse(current_url).path).replace('\\', '/').split('/')[-1]
        filename = _safe_filename(disposition_name or path_name, sniffed)
        return {'filename': filename, 'content': content}
    finally:
        response.close()
        session.close()
