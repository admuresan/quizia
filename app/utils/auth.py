"""
Authentication utilities.
"""
import json
import hashlib
from pathlib import Path
from datetime import datetime
import uuid
from app.utils.file_utils import write_json_atomic

AUTH_FILE = Path(__file__).parent.parent / 'data' / 'auth.json'
REQUESTS_FILE = Path(__file__).parent.parent / 'data' / 'requests.json'

def _ensure_data_dir():
    """Ensure data directory exists."""
    AUTH_FILE.parent.mkdir(exist_ok=True)
    if not AUTH_FILE.exists():
        with open(AUTH_FILE, 'w') as f:
            json.dump({'users': {}}, f)
    if not REQUESTS_FILE.exists():
        with open(REQUESTS_FILE, 'w') as f:
            json.dump({'requests': []}, f)

def _load_auth():
    """Load authentication data."""
    _ensure_data_dir()
    try:
        # Check if file exists and has content
        if AUTH_FILE.exists() and AUTH_FILE.stat().st_size > 0:
            with open(AUTH_FILE, 'r') as f:
                data = json.load(f)
                # Ensure it has the expected structure
                if 'users' not in data:
                    data = {'users': {}}
                return data
        else:
            # File doesn't exist or is empty, create default
            default_data = {'users': {}}
            _save_auth(default_data)
            return default_data
    except (json.JSONDecodeError, IOError, OSError) as e:
        print(f'Warning: failed to read auth data: {e}')
        return {'users': {}}

def _save_auth(data):
    """Save authentication data."""
    _ensure_data_dir()
    write_json_atomic(AUTH_FILE, data)

def _load_requests():
    """Load account requests."""
    _ensure_data_dir()
    try:
        # Check if file exists and has content
        if REQUESTS_FILE.exists() and REQUESTS_FILE.stat().st_size > 0:
            with open(REQUESTS_FILE, 'r') as f:
                data = json.load(f)
                # Ensure it has the expected structure
                if 'requests' not in data:
                    data = {'requests': []}
                return data
        else:
            # File doesn't exist or is empty, create default
            default_data = {'requests': []}
            _save_requests(default_data)
            return default_data
    except (json.JSONDecodeError, IOError, OSError) as e:
        print(f'Warning: failed to read account requests: {e}')
        return {'requests': []}

def _save_requests(data):
    """Save account requests."""
    _ensure_data_dir()
    write_json_atomic(REQUESTS_FILE, data)

def _hash_password(password):
    """Hash a password."""
    return hashlib.sha256(password.encode()).hexdigest()

def create_account_request(username, password):
    """Create an account request."""
    auth_data = _load_auth()
    
    # Check if username already exists
    if username in auth_data['users']:
        return {'success': False, 'error': 'Username already exists'}
    
    # Check if request already exists
    requests_data = _load_requests()
    for req in requests_data['requests']:
        if req['username'] == username and req['status'] == 'pending':
            return {'success': False, 'error': 'Request already pending'}
    
    # Create request
    request_id = str(uuid.uuid4())
    new_request = {
        'id': request_id,
        'username': username,
        'password_hash': _hash_password(password),
        'status': 'pending',
        'created_at': datetime.now().isoformat()
    }
    
    requests_data['requests'].append(new_request)
    _save_requests(requests_data)
    
    return {'success': True, 'request_id': request_id}

def approve_account_request(request_id):
    """Approve an account request."""
    requests_data = _load_requests()
    auth_data = _load_auth()
    
    # Find request
    request_found = None
    for req in requests_data['requests']:
        if req['id'] == request_id and req['status'] == 'pending':
            request_found = req
            break
    
    if not request_found:
        return {'success': False, 'error': 'Request not found'}
    
    # Create account
    username = request_found['username']
    if username in auth_data['users']:
        return {'success': False, 'error': 'Username already exists'}
    
    auth_data['users'][username] = {
        'password_hash': request_found['password_hash'],
        'created_at': request_found['created_at'],
        'approved_at': datetime.now().isoformat()
    }
    _save_auth(auth_data)
    
    # Update request status
    request_found['status'] = 'approved'
    request_found['approved_at'] = datetime.now().isoformat()
    _save_requests(requests_data)
    
    return {'success': True}

def reject_account_request(request_id):
    """Reject an account request."""
    requests_data = _load_requests()
    
    # Find and update request
    for req in requests_data['requests']:
        if req['id'] == request_id and req['status'] == 'pending':
            req['status'] = 'rejected'
            req['rejected_at'] = datetime.now().isoformat()
            _save_requests(requests_data)
            return {'success': True}
    
    return {'success': False, 'error': 'Request not found'}

def create_account_direct(username, password):
    """Create an account directly (by quizmaster)."""
    auth_data = _load_auth()
    
    if username in auth_data['users']:
        return {'success': False, 'error': 'Username already exists'}
    
    auth_data['users'][username] = {
        'password_hash': _hash_password(password),
        'created_at': datetime.now().isoformat(),
        'created_by_quizmaster': True
    }
    _save_auth(auth_data)
    
    return {'success': True}

def login(username, password):
    """Login a user."""
    auth_data = _load_auth()
    
    if username not in auth_data['users']:
        return {'success': False, 'error': 'Invalid username or password'}
    
    user = auth_data['users'][username]
    password_hash = _hash_password(password)
    
    if user['password_hash'] != password_hash:
        return {'success': False, 'error': 'Invalid username or password'}
    
    return {'success': True, 'username': username}

def get_account_requests():
    """Get all account requests."""
    requests_data = _load_requests()
    pending = []
    for req in requests_data['requests']:
        if req.get('status') == 'pending':
            pending.append({
                'id': req.get('id'),
                'username': req.get('username'),
                'status': req.get('status'),
                'requested_at': req.get('requested_at')
            })
    return pending

def get_all_quizmasters():
    """Get all quizmaster accounts."""
    auth_data = _load_auth()
    return list(auth_data['users'].keys())

