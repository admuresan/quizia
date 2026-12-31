"""
Room management utilities.
Handles quiz room creation, expiration, and participant management.
"""
import string
import random
import time
from threading import Lock
from pathlib import Path
from app.utils.file_utils import read_json, write_json_atomic

# In-memory storage for active rooms
rooms = {}
rooms_lock = Lock()

# Room expiration time: 3 hours in seconds
ROOM_EXPIRATION = 3 * 60 * 60

# Room persistence folder
ROOMS_FOLDER = Path(__file__).parent.parent / 'rooms'
ROOMS_FOLDER.mkdir(exist_ok=True)

def _get_room_file_path(room_code):
    """Get the file path for a room's state file."""
    return ROOMS_FOLDER / f'{room_code}.json'

def _save_room_state(room_code, room_data):
    """Save room state to disk."""
    try:
        file_path = _get_room_file_path(room_code)
        # Create a copy without socket_id (not serializable and not needed for persistence)
        room_copy = {}
        for key, value in room_data.items():
            if key == 'participants':
                # Remove socket_id from participants for persistence
                participants_copy = {}
                for pid, participant in value.items():
                    participant_copy = participant.copy()
                    participant_copy.pop('socket_id', None)  # Remove socket_id
                    participants_copy[pid] = participant_copy
                room_copy[key] = participants_copy
            elif key in ('media_ready', 'media_percent', 'media_load_by_display'):
                continue
            else:
                room_copy[key] = value
        
        write_json_atomic(file_path, room_copy)
    except Exception as e:
        # Log error but don't fail - persistence is best effort
        print(f"Warning: Failed to save room {room_code}: {e}")

def _load_room_state(room_code):
    """Load room state from disk."""
    try:
        file_path = _get_room_file_path(room_code)
        if not file_path.exists():
            return None
        
        room_data = read_json(file_path, default=None)
        if not room_data:
            return None
        
        # Restore socket_id fields (set to None, will be updated when participants reconnect)
        if 'participants' in room_data:
            for participant in room_data['participants'].values():
                participant['socket_id'] = None
                participant['connected'] = False  # Mark as disconnected until they reconnect
        
        return room_data
    except Exception as e:
        print(f"Warning: Failed to load room {room_code}: {e}")
        return None

def _delete_room_file(room_code):
    """Delete room state file from disk."""
    try:
        file_path = _get_room_file_path(room_code)
        if file_path.exists():
            file_path.unlink()
    except Exception as e:
        print(f"Warning: Failed to delete room file {room_code}: {e}")

def generate_room_code():
    """Generate a unique 4-character alphanumeric room code."""
    characters = string.ascii_uppercase + string.digits
    while True:
        code = ''.join(random.choice(characters) for _ in range(4))
        with rooms_lock:
            if code not in rooms:
                # Also check if file exists to avoid conflicts after restart
                if not _get_room_file_path(code).exists():
                    return code

def prepare_quiz_for_session(quiz):
    """Set initial element visibility for a newly started quiz session."""
    for page in quiz.get('pages', []):
        if page.get('elements'):
            for element_data in page['elements'].values():
                appearance_config = element_data.get('appearance_config', {})
                appearance_type = appearance_config.get('appearance_type', 'on_load')
                if appearance_type in ('control', 'timer'):
                    element_data['appearance_visible'] = False
                else:
                    element_data['appearance_visible'] = True
    return quiz


def create_room(quiz_id, quiz_name, quiz_data, quizmaster_username):
    """Create a new quiz room."""
    room_code = generate_room_code()
    
    room = {
        'code': room_code,
        'quiz_id': quiz_id,
        'quiz_name': quiz_name,
        'quiz': quiz_data,
        'quizmaster': quizmaster_username,
        'created_at': time.time(),
        'last_activity': time.time(),
        'current_page': 0,
        'page_start_time': time.time(),
        'question_start_times': {},  # Track when each question becomes visible
        'stopwatch_started': {},
        'participants': {},
        'answers': {},
        'scores': {},
        'state': {},
        'ended': False,
        'public': False,  # Mark run as public (available for future use)
        'version': 1
    }
    
    with rooms_lock:
        rooms[room_code] = room
        # Save room state immediately
        _save_room_state(room_code, room)
    
    return room_code

def get_room(room_code):
    """Get a room by code. Returns None if not found or expired."""
    with rooms_lock:
        if room_code not in rooms:
            restored = _load_room_state(room_code)
            if not restored or restored.get('ended', False):
                return None
            last_activity = restored.get('last_activity', 0)
            if time.time() - last_activity > ROOM_EXPIRATION:
                _delete_room_file(room_code)
                return None
            if 'version' not in restored:
                restored['version'] = 1
            rooms[room_code] = restored
        
        room = rooms[room_code]
        
        # Check expiration
        if time.time() - room['last_activity'] > ROOM_EXPIRATION:
            # Room expired - end it but don't delete quiz
            room['ended'] = True
            del rooms[room_code]
            # Delete room file
            _delete_room_file(room_code)
            return None
        
        # Update last activity (but don't save on every get_room call to avoid excessive I/O)
        # We'll save periodically when state actually changes
        room['last_activity'] = time.time()
        return room

def end_room(room_code):
    """End a room and remove it from active rooms."""
    with rooms_lock:
        if room_code in rooms:
            rooms[room_code]['ended'] = True
            # Remove the room immediately so it's no longer accessible
            del rooms[room_code]
        # Delete room file
        _delete_room_file(room_code)

def add_participant(room_code, name, avatar, socket_id):
    """
    Add a participant to a room.
    Participants are uniquely identified by avatar+name combo.
    Returns participant_id (avatar+name combo) or None if combo already exists.
    """
    room = get_room(room_code)
    if not room:
        return None
    
    # Create unique participant ID from avatar+name combo
    import hashlib
    combo_string = f"{avatar}|{name}"
    participant_id = hashlib.md5(combo_string.encode()).hexdigest()[:16]  # 16-char ID
    
    with rooms_lock:
        # Check if this combo already exists
        if participant_id in room.get('participants', {}):
            # Participant with this combo already exists
            return None
        
        participant = {
            'id': participant_id,
            'name': name,
            'avatar': avatar,
            'socket_id': socket_id,
            'joined_at': time.time(),
            'score': 0,
            'connected': True
        }
        
        room['participants'][participant_id] = participant
        room['last_activity'] = time.time()
        # Save room state when participants change
        _save_room_state(room_code, room)
    
    return participant_id

def find_participant_by_combo(room_code, name, avatar):
    """
    Find a participant by avatar+name combo.
    Returns participant_id if found, None otherwise.
    """
    room = get_room(room_code)
    if not room:
        return None
    
    import hashlib
    combo_string = f"{avatar}|{name}"
    participant_id = hashlib.md5(combo_string.encode()).hexdigest()[:16]
    
    if participant_id in room.get('participants', {}):
        return participant_id
    
    return None

def remove_participant(room_code, participant_id):
    """Remove a participant from a room."""
    room = get_room(room_code)
    if not room:
        return False
    
    with rooms_lock:
        if participant_id in room['participants']:
            room['participants'][participant_id]['connected'] = False
            room['last_activity'] = time.time()
            # Save room state when participants change
            _save_room_state(room_code, room)
            return True
    
    return False

def get_participants(room_code):
    """Get all participants in a room, returned as a dictionary keyed by participant_id."""
    room = get_room(room_code)
    if not room:
        return {}
    
    # Return a copy to prevent external modification
    return {pid: {k: v for k, v in p.items() if k != 'socket_id'} 
            for pid, p in room.get('participants', {}).items()}

def update_room_state(room_code, state_updates):
    """Update room state."""
    room = get_room(room_code)
    if not room:
        return False
    
    with rooms_lock:
        room['state'].update(state_updates)
        room['last_activity'] = time.time()
        # Save room state when state changes
        _save_room_state(room_code, room)
    
    return True

def get_running_rooms_for_quizmaster(quizmaster_username):
    """Get all running (non-ended) rooms for a specific quizmaster."""
    current_time = time.time()
    running_rooms = []
    expired_codes = []
    
    with rooms_lock:
        for code, room in rooms.items():
            # Check if room belongs to this quizmaster and is not ended
            if room.get('quizmaster') == quizmaster_username and not room.get('ended', False) and not room.get('preview'):
                # Check if room is still active (not expired)
                if current_time - room['last_activity'] <= ROOM_EXPIRATION:
                    running_rooms.append({
                        'code': code,
                        'quiz_name': room.get('quiz_name', 'Unknown'),
                        'created_at': room.get('created_at', current_time),
                        'last_activity': room.get('last_activity', current_time),
                        'current_page': room.get('current_page', 0),
                        'participant_count': len(room.get('participants', {})),
                        'public': room.get('public', False)
                    })
                else:
                    expired_codes.append(code)
        for code in expired_codes:
            rooms[code]['ended'] = True
            del rooms[code]
            _delete_room_file(code)
    
    return running_rooms

def get_public_rooms():
    """Get all public running (non-ended) rooms."""
    current_time = time.time()
    public_rooms = []
    expired_codes = []
    
    with rooms_lock:
        for code, room in rooms.items():
            # Check if room is public, not ended, and still active
            if room.get('public', False) and not room.get('ended', False):
                # Check if room is still active (not expired)
                if current_time - room['last_activity'] <= ROOM_EXPIRATION:
                    quiz = room.get('quiz', {})
                    pages = quiz.get('pages', [])
                    total_pages = len(pages)
                    current_page = room.get('current_page', 0)
                    
                    public_rooms.append({
                        'code': code,
                        'quiz_name': room.get('quiz_name', 'Unknown'),
                        'quizmaster': room.get('quizmaster', 'Unknown'),
                        'current_page': current_page,
                        'total_pages': total_pages,
                        'participant_count': len(room.get('participants', {}))
                    })
                else:
                    expired_codes.append(code)
        for code in expired_codes:
            if code in rooms:
                rooms[code]['ended'] = True
                del rooms[code]
            _delete_room_file(code)
    
    return public_rooms

def cleanup_expired_rooms():
    """Clean up expired rooms. Should be called periodically."""
    current_time = time.time()
    expired_codes = []
    
    with rooms_lock:
        for code, room in rooms.items():
            if current_time - room['last_activity'] > ROOM_EXPIRATION:
                expired_codes.append(code)
        
        for code in expired_codes:
            del rooms[code]
            # Delete room file when expired
            _delete_room_file(code)
    
    return len(expired_codes)

def restore_rooms():
    """Restore all rooms from disk on server startup."""
    restored_count = 0
    current_time = time.time()
    
    with rooms_lock:
        # Find all room files
        for room_file in ROOMS_FOLDER.glob('*.json'):
            room_code = room_file.stem  # Get filename without extension
            
            # Load room state
            room_data = _load_room_state(room_code)
            if not room_data:
                continue
            
            # Check if room is expired
            last_activity = room_data.get('last_activity', 0)
            if current_time - last_activity > ROOM_EXPIRATION:
                # Room expired - delete file
                _delete_room_file(room_code)
                continue
            
            # Check if room was already ended
            if room_data.get('ended', False):
                # Room was ended - delete file
                _delete_room_file(room_code)
                continue
            
            # Ensure public field exists (for backward compatibility)
            # If public exists in saved data, it will be preserved as-is
            if 'public' not in room_data:
                room_data['public'] = False
            if 'version' not in room_data:
                room_data['version'] = 1
            
            # Restore room to memory (preserves all fields including public status)
            rooms[room_code] = room_data
            restored_count += 1
    
    return restored_count

def save_room_state_now(room_code):
    """Explicitly save room state (called when important state changes like page navigation)."""
    with rooms_lock:
        if room_code in rooms:
            _save_room_state(room_code, rooms[room_code])


def bump_version(room_code):
    """Increment persisted room version and save. Returns the new version."""
    with rooms_lock:
        room = rooms.get(room_code)
        if not room:
            return 0
        room['version'] = int(room.get('version', 0) or 0) + 1
        room['last_activity'] = time.time()
        _save_room_state(room_code, room)
        return room['version']


def public_participants(room):
    """Return participant names/avatars without socket ids."""
    return {
        pid: {'name': p.get('name'), 'avatar': p.get('avatar')}
        for pid, p in (room.get('participants') or {}).items()
    }


def _current_page_elements(room):
    pages = (room.get('quiz') or {}).get('pages', [])
    idx = room.get('current_page', 0)
    if idx >= len(pages):
        return {}
    return pages[idx].get('elements') or {}


def build_room_snapshot(room, include_answers=False, include_quiz=False):
    """Build a client snapshot from the live room. Server is the source of truth."""
    overlay = room.get('answer_overlay') or {}
    elements = _current_page_elements(room)
    visibility = {}
    media_playing = {}
    for element_id, element in elements.items():
        if 'appearance_visible' in element:
            visibility[element_id] = element.get('appearance_visible')
        if (element.get('type') in ['audio', 'video', 'counter', 'music_timer'] or
                element.get('media_type') in ['audio', 'video']):
            media_playing[element_id] = bool(element.get('media_playing'))

    snapshot = {
        'room_code': room.get('code'),
        'version': int(room.get('version', 0) or 0),
        'current_page': room.get('current_page', 0),
        'scores': room.get('scores', {}),
        'participants': public_participants(room),
        'ended': bool(room.get('ended', False)),
        'running': not bool(room.get('ended', False)),
        'visibility': visibility,
        'media_playing': media_playing,
        'media_ready': room.get('media_ready') or {},
        'media_percent': room.get('media_percent') or {},
        'stopwatch_started': room.get('stopwatch_started') or {},
        'answer_overlay': overlay if include_answers else {
            'visible': bool(overlay.get('visible')),
            'question_id': overlay.get('question_id'),
        },
    }
    if include_answers:
        snapshot['answers'] = room.get('answers', {})
    if include_quiz:
        snapshot['quiz'] = room.get('quiz', {})
        pages = (room.get('quiz') or {}).get('pages', [])
        idx = room.get('current_page', 0)
        snapshot['page'] = pages[idx] if idx < len(pages) else None
    return snapshot

