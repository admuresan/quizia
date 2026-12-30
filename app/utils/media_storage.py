"""
Media storage utilities.
"""
import json
import re
import uuid
from pathlib import Path
from threading import Lock
from flask import current_app
from urllib.parse import urlparse
from datetime import datetime, timezone
import os
import shutil
from app.utils.file_utils import read_json, write_json_atomic

_metadata_lock = Lock()

def _utc_now_iso():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')

def _created_at_from_meta_or_path(file_meta, file_path=None):
    created_at = (file_meta or {}).get('created_at')
    if created_at:
        return created_at
    if file_path is not None:
        try:
            return datetime.fromtimestamp(file_path.stat().st_mtime, timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
        except OSError:
            return None
    return None

def get_uploads_folder():
    """Get the uploads folder path."""
    try:
        return current_app.config['UPLOAD_FOLDER']
    except:
        # Fallback if not in app context
        return Path(__file__).parent.parent / 'uploads'

def get_media_metadata_file():
    """Get the path to media metadata file."""
    uploads_folder = get_uploads_folder()
    return uploads_folder / '.media_metadata.json'

def _load_media_metadata():
    """Load media metadata. A corrupt file is left untouched so ownership is not wiped."""
    metadata_file = get_media_metadata_file()
    if not metadata_file.exists():
        return {}
    data = read_json(metadata_file, default=None)
    if not isinstance(data, dict):
        raise ValueError('Media metadata is unreadable')
    return data

def _save_media_metadata(metadata):
    """Save media metadata."""
    metadata_file = get_media_metadata_file()
    uploads_folder = get_uploads_folder()
    uploads_folder.mkdir(exist_ok=True)
    write_json_atomic(Path(metadata_file), metadata)

def save_media_file(filename, file_content, username, public=False):
    """Save a media file and track metadata."""
    try:
        uploads_folder = get_uploads_folder()
        uploads_folder.mkdir(exist_ok=True)
        
        # Sanitize filename for storage
        safe_name = "".join(c for c in filename if c.isalnum() or c in (' ', '-', '_', '.')).strip()
        safe_name = safe_name.replace(' ', '_')
        
        if not safe_name:
            return {'success': False, 'error': 'Invalid filename'}
        
        # Check if a file with the same original_name already exists for this creator
        metadata = _load_media_metadata()
        original_name = filename
        duplicate_counter = None
        
        # Find all files with the same original_name created by this user
        for existing_file, existing_meta in metadata.items():
            if (existing_meta.get('creator') == username and 
                existing_meta.get('original_name') == original_name):
                # Found a duplicate - we'll need to number this one
                duplicate_counter = 1
                break
        
        # If we found a duplicate, find the highest number used
        if duplicate_counter is not None:
            # Extract base name and extension
            name_parts = original_name.rsplit('.', 1)
            if len(name_parts) == 2:
                base_name, ext = name_parts[0], name_parts[1]
            else:
                base_name, ext = original_name, ''
            
            # Find all numbered versions
            max_num = 0
            for existing_file, existing_meta in metadata.items():
                if existing_meta.get('creator') == username:
                    existing_original = existing_meta.get('original_name', '')
                    # Check if it matches the pattern "base_name (N).ext"
                    pattern = re.escape(base_name) + r'\s*\((\d+)\)'
                    if ext:
                        pattern += r'\.' + re.escape(ext)
                    else:
                        pattern += r'$'
                    match = re.match(pattern, existing_original)
                    if match:
                        num = int(match.group(1))
                        max_num = max(max_num, num)
                    # Also check if it's the exact original name (no number)
                    elif existing_original == original_name:
                        max_num = max(max_num, 0)
            
            # Set the duplicate counter to max_num + 1
            duplicate_counter = max_num + 1
            
            # Update original_name to include the number
            if ext:
                original_name = f"{base_name} ({duplicate_counter}).{ext}"
            else:
                original_name = f"{base_name} ({duplicate_counter})"
        
        # Ensure unique stored filename (for filesystem)
        file_path = uploads_folder / safe_name
        counter = 1
        while file_path.exists():
            name_parts = safe_name.rsplit('.', 1)
            if len(name_parts) == 2:
                safe_name = f"{name_parts[0]}_{counter}.{name_parts[1]}"
            else:
                safe_name = f"{safe_name}_{counter}"
            file_path = uploads_folder / safe_name
            counter += 1
        
        # Save file
        with open(file_path, 'wb') as f:
            f.write(file_content)
        
        # Update metadata with the potentially renamed original_name
        metadata[safe_name] = {
            'original_name': original_name,
            'creator': username,
            'public': public,
            'size': os.path.getsize(file_path),
            'created_at': _utc_now_iso()
        }
        _save_media_metadata(metadata)
        
        return {'success': True, 'filename': safe_name}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def save_media_link(url, display_name, username, public=False, media_type='video'):
    """Store a remote media URL without downloading the file."""
    try:
        cleaned = (url or '').strip()
        parsed = urlparse(cleaned)
        if parsed.scheme not in ('http', 'https') or not parsed.netloc:
            return {'success': False, 'error': 'Video URL must start with http:// or https://'}

        name = (display_name or '').strip() or cleaned
        link_id = 'link_' + uuid.uuid4().hex
        with _metadata_lock:
            metadata = _load_media_metadata()
            metadata[link_id] = {
                'original_name': name,
                'creator': username,
                'public': public,
                'size': 0,
                'source': 'link',
                'url': cleaned,
                'media_type': media_type or 'video',
                'created_at': _utc_now_iso()
            }
            _save_media_metadata(metadata)
        return {'success': True, 'filename': link_id, 'url': cleaned}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def delete_media_file(filename, username):
    """Delete a media file (only creator can delete)."""
    try:
        file_path = get_media_file_path(filename)
        safe_name = file_path.name
        if safe_name in ('.media_metadata.json', '__missing__'):
            return {'success': False, 'error': 'File not found'}

        with _metadata_lock:
            metadata = _load_media_metadata()
            file_meta = metadata.get(safe_name)
            if not file_meta:
                return {'success': False, 'error': 'File not found in metadata'}
            if file_meta.get('creator') != username:
                return {'success': False, 'error': 'Only the creator can delete this file'}
            if file_meta.get('source') == 'link':
                del metadata[safe_name]
                _save_media_metadata(metadata)
                return {'success': True}
            if not file_path.exists():
                return {'success': False, 'error': 'File not found'}
            file_path.unlink()
            del metadata[safe_name]
            _save_media_metadata(metadata)
        
        return {'success': True}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def list_media_files(username=None, include_reference_count=False):
    """List media files. If username provided, returns files created by user or public files."""
    try:
        uploads_folder = get_uploads_folder()
        uploads_folder.mkdir(exist_ok=True)
        
        metadata = _load_media_metadata()
        files = []
        reference_map = build_media_reference_map(username) if include_reference_count else {}
        
        for file_path in uploads_folder.iterdir():
            if file_path.is_file() and file_path.name != '.media_metadata.json':
                file_meta = metadata.get(file_path.name, {})
                file_creator = file_meta.get('creator')
                is_public = file_meta.get('public', False)
                
                # If username provided, filter by creator or public status
                if username:
                    if file_creator == username or is_public:
                        file_info = {
                            'filename': file_path.name,
                            'original_name': file_meta.get('original_name', file_path.name),
                            'creator': file_creator,
                            'public': is_public,
                            'size': file_meta.get('size', file_path.stat().st_size),
                            'created_at': _created_at_from_meta_or_path(file_meta, file_path)
                        }
                        if include_reference_count:
                            refs = reference_map.get(file_path.name, [])
                            file_info['referenced_quizzes'] = refs
                            file_info['reference_count'] = len(refs)
                        files.append(file_info)
                else:
                    # No filtering, return all
                    file_info = {
                        'filename': file_path.name,
                        'original_name': file_meta.get('original_name', file_path.name),
                        'creator': file_creator,
                        'public': is_public,
                        'size': file_meta.get('size', file_path.stat().st_size),
                        'created_at': _created_at_from_meta_or_path(file_meta, file_path)
                    }
                    if include_reference_count:
                        refs = reference_map.get(file_path.name, [])
                        file_info['referenced_quizzes'] = refs
                        file_info['reference_count'] = len(refs)
                    files.append(file_info)

        listed = {item['filename'] for item in files}
        for link_id, file_meta in metadata.items():
            if file_meta.get('source') != 'link' or link_id in listed:
                continue
            file_creator = file_meta.get('creator')
            is_public = file_meta.get('public', False)
            if username and file_creator != username and not is_public:
                continue
            file_info = {
                'filename': link_id,
                'original_name': file_meta.get('original_name', link_id),
                'creator': file_creator,
                'public': is_public,
                'size': file_meta.get('size', 0),
                'source': 'link',
                'url': file_meta.get('url', ''),
                'media_type': file_meta.get('media_type', 'video'),
                'created_at': _created_at_from_meta_or_path(file_meta)
            }
            if include_reference_count:
                refs = reference_map.get(link_id, [])
                file_info['referenced_quizzes'] = refs
                file_info['reference_count'] = len(refs)
            files.append(file_info)
        
        return files
    except Exception as e:
        return []

def get_media_file_path(filename):
    """Get the full path to a media file."""
    uploads_folder = Path(get_uploads_folder()).resolve()
    safe_name = Path(str(filename or '')).name
    if not safe_name or safe_name in ('.', '..'):
        return uploads_folder / '__missing__'
    file_path = (uploads_folder / safe_name).resolve()
    if uploads_folder not in file_path.parents and file_path != uploads_folder:
        return uploads_folder / '__missing__'
    return file_path

def toggle_media_public(filename, username):
    """Toggle public status of a media file (only creator can toggle)."""
    try:
        metadata = _load_media_metadata()
        file_meta = metadata.get(filename)
        
        if not file_meta:
            return {'success': False, 'error': 'File not found in metadata'}
        
        if file_meta.get('creator') != username:
            return {'success': False, 'error': 'Only the creator can change public status'}
        
        # Toggle public status
        file_meta['public'] = not file_meta.get('public', False)
        metadata[filename] = file_meta
        _save_media_metadata(metadata)
        
        return {'success': True, 'public': file_meta['public']}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def rename_media_display_name(filename, new_display_name, username):
    """Rename the display name (original_name) of a media file (only creator can rename)."""
    try:
        metadata = _load_media_metadata()
        file_meta = metadata.get(filename)
        
        if not file_meta:
            return {'success': False, 'error': 'File not found in metadata'}
        
        if file_meta.get('creator') != username:
            return {'success': False, 'error': 'Only the creator can rename the file'}
        
        # Validate new display name
        if not new_display_name or not new_display_name.strip():
            return {'success': False, 'error': 'Display name cannot be empty'}
        
        new_display_name = new_display_name.strip()
        
        # Update the original_name (display name) in metadata
        file_meta['original_name'] = new_display_name
        metadata[filename] = file_meta
        _save_media_metadata(metadata)
        
        return {'success': True, 'original_name': new_display_name}
    except Exception as e:
        return {'success': False, 'error': str(e)}

def build_media_reference_map(username=None):
    """Map each media filename to the quizzes that reference it."""
    reference_map = {}
    try:
        from app.utils.quiz_storage import get_quizes_folder, load_quiz
        from app.utils.migration import extract_media_references

        quizes_folder = get_quizes_folder()
        if not quizes_folder.exists():
            return reference_map

        for quiz_file in quizes_folder.glob('*.json'):
            try:
                quiz_data = load_quiz(quiz_file.stem)
                if not quiz_data:
                    continue
                quiz_creator = quiz_data.get('creator')
                is_public = quiz_data.get('public', False)
                if username and quiz_creator != username and not is_public:
                    continue
                quiz_info = {
                    'id': quiz_file.stem,
                    'name': quiz_data.get('name') or 'Untitled Quiz'
                }
                for filename in extract_media_references(quiz_data):
                    reference_map.setdefault(filename, []).append(quiz_info)
            except Exception:
                continue

        for filename, quizzes in reference_map.items():
            quizzes.sort(key=lambda item: ((item.get('name') or '').lower(), item.get('id') or ''))
        return reference_map
    except Exception:
        return reference_map

def count_media_references(filename):
    """Count how many quizzes reference a media file."""
    return len(build_media_reference_map().get(filename, []))



