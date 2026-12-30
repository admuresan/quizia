"""Remote image URL validation and fetch tests."""
import sys
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.utils.remote_media import apply_custom_filename, fetch_remote_image, validate_remote_image_url


PNG_BYTES = (
    b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01'
    b'\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01'
    b'\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82'
)


def test_rejects_non_http_urls():
    for url in ('', 'file:///tmp/a.png', 'ftp://example.com/a.png', 'javascript:alert(1)'):
        try:
            validate_remote_image_url(url)
            raise AssertionError(f'expected rejection for {url!r}')
        except ValueError:
            pass


def test_rejects_localhost_and_private_hosts():
    for url in (
        'http://localhost/image.png',
        'http://127.0.0.1/image.png',
        'http://192.168.1.10/image.png',
        'http://10.0.0.5/image.png',
        'http://[::1]/image.png',
    ):
        try:
            validate_remote_image_url(url)
            raise AssertionError(f'expected rejection for {url!r}')
        except ValueError:
            pass


def _mock_response(status_code=200, content=PNG_BYTES, headers=None, is_redirect=False):
    response = Mock()
    response.status_code = status_code
    response.is_redirect = is_redirect
    response.headers = headers or {'Content-Type': 'image/png'}
    response.iter_content = Mock(return_value=[content] if content else [])
    response.close = Mock()
    return response


def test_fetch_saves_png_from_url():
    response = _mock_response(headers={
        'Content-Type': 'image/png',
        'Content-Disposition': 'attachment; filename="logo.png"',
    })
    session = Mock()
    session.get.return_value = response
    session.close = Mock()
    session.headers = {}

    with patch('app.utils.remote_media.requests.Session', return_value=session), \
         patch('app.utils.remote_media.validate_remote_image_url', side_effect=lambda url: url):
        result = fetch_remote_image('https://cdn.example.com/logo.png')

    assert result['filename'] == 'logo.png'
    assert result['content'] == PNG_BYTES


def test_fetch_rejects_html_page():
    response = _mock_response(
        content=b'<html><body>not an image</body></html>',
        headers={'Content-Type': 'text/html'},
    )
    session = Mock()
    session.get.return_value = response
    session.close = Mock()
    session.headers = {}

    with patch('app.utils.remote_media.requests.Session', return_value=session), \
         patch('app.utils.remote_media.validate_remote_image_url', side_effect=lambda url: url):
        try:
            fetch_remote_image('https://cdn.example.com/page')
            raise AssertionError('expected HTML response to be rejected')
        except ValueError as exc:
            assert 'image' in str(exc).lower()


def test_extract_media_references_includes_link_ids():
    from app.utils.migration import extract_media_references
    refs = extract_media_references({
        'pages': [{
            'elements': {
                'element-1': {
                    'properties': {
                        'file_name': 'link_abc123',
                        'media_url': 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
                    }
                }
            }
        }]
    })
    assert 'link_abc123' in refs


def test_save_media_link_rejects_non_http():
    from app.utils.media_storage import save_media_link
    result = save_media_link('javascript:alert(1)', 'Bad', 'quizmaster')
    assert result['success'] is False


def test_custom_save_name_keeps_detected_extension():
    assert apply_custom_filename('', 'logo.png') == 'logo.png'
    assert apply_custom_filename('Party Logo', 'photo.jpg') == 'Party Logo.jpg'
    assert apply_custom_filename('banner.gif', 'photo.png') == 'banner.png'


def test_fetch_follows_redirect_then_validates():
    redirect = _mock_response(
        status_code=302,
        content=b'',
        headers={'Location': 'https://cdn.example.com/final.png'},
        is_redirect=True,
    )
    final = _mock_response(headers={'Content-Type': 'image/png'})
    session = Mock()
    session.get.side_effect = [redirect, final]
    session.close = Mock()
    session.headers = {}

    with patch('app.utils.remote_media.requests.Session', return_value=session), \
         patch('app.utils.remote_media.validate_remote_image_url', side_effect=lambda url: url) as validate:
        result = fetch_remote_image('https://cdn.example.com/start')

    assert result['filename'] == 'final.png'
    assert validate.call_count >= 2


if __name__ == '__main__':
    test_rejects_non_http_urls()
    test_rejects_localhost_and_private_hosts()
    test_fetch_saves_png_from_url()
    test_fetch_rejects_html_page()
    test_extract_media_references_includes_link_ids()
    test_save_media_link_rejects_non_http()
    test_custom_save_name_keeps_detected_extension()
    test_fetch_follows_redirect_then_validates()
    print('ok')
