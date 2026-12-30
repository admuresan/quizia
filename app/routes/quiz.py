"""
Quiz management routes.
"""
from flask import Blueprint, request, jsonify, session, send_file
from app.utils.quiz_storage import (
    save_quiz,
    load_quiz,
    list_quizes,
    delete_quiz,
    validate_quiz_json,
    generate_quiz_id,
    copy_quiz
)
from app.utils.room_manager import get_running_rooms_for_quizmaster, end_room
from pathlib import Path
import json
import time

bp = Blueprint('quiz', __name__, url_prefix='/api/quiz')


def _request_is_localhost():
    """True only for the local dev server, not the proxied living-room app."""
    if request.headers.get('X-Forwarded-Prefix'):
        return False
    host_name = (request.host or '').split(':')[0].strip('[]').lower()
    return host_name in ('localhost', '127.0.0.1', '::1')

@bp.route('/list', methods=['GET'])
def list_quizes_route():
    """
    List quizzes for current quizmaster (their own + public ones).
    
    Returns quiz objects with 'id' field. The 'id' must be used for all subsequent
    API calls (load, start, delete, etc.). Never use quiz name for lookups.
    """
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    quizes = list_quizes(username=username)
    return jsonify({'quizes': quizes}), 200

@bp.route('/save', methods=['POST'])
def save_quiz_route():
    """Save a quiz (quizmaster only)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    data = request.get_json(silent=True) or {}
    quiz_data = data.get('quiz')
    quiz_id = data.get('id')
    force_recreate = data.get('force_recreate', False)
    
    if not quiz_data:
        return jsonify({'error': 'Quiz data required'}), 400
    
    username = session.get('username')
    
    # If quiz_id is provided, check if quiz exists and user is creator
    from app.utils.quiz_storage import is_safe_quiz_id
    if quiz_id and not is_safe_quiz_id(quiz_id):
        return jsonify({'error': 'Invalid quiz ID'}), 400

    if quiz_id:
        existing_quiz = load_quiz(quiz_id)
        if existing_quiz and existing_quiz.get('creator') != username:
            return jsonify({'error': 'Only the creator can edit this quiz'}), 403
        # Preserve creator and public status from existing quiz
        if existing_quiz:
            quiz_data['creator'] = existing_quiz.get('creator')
            quiz_data['public'] = existing_quiz.get('public', False)
    else:
        # New quiz - generate ID and set creator
        quiz_id = generate_quiz_id()
        quiz_data['creator'] = username
        quiz_data['public'] = quiz_data.get('public', False)
    
    # Ensure name is set
    if 'name' not in quiz_data:
        quiz_data['name'] = 'Untitled Quiz'
    
    # Set ID in quiz data
    quiz_data['id'] = quiz_id
    
    result = save_quiz(quiz_id, quiz_data, force_recreate=force_recreate)
    if result['success']:
        return jsonify({'message': 'Quiz saved', 'id': quiz_id}), 200
    else:
        return jsonify({'error': result['error']}), 400

@bp.route('/load/<quiz_id>', methods=['GET'])
def load_quiz_route(quiz_id):
    """Load a quiz (quizmaster only, must have access)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    quiz = load_quiz(quiz_id)
    
    if not quiz:
        return jsonify({'error': 'Quiz not found'}), 404
    
    # Check if user has access (creator or public)
    quiz_creator = quiz.get('creator')
    is_public = quiz.get('public', False)
    
    if quiz_creator != username and not is_public:
        return jsonify({'error': 'Access denied'}), 403
    
    return jsonify({'quiz': quiz}), 200

@bp.route('/delete/<quiz_id>', methods=['DELETE'])
def delete_quiz_route(quiz_id):
    """Delete a quiz (quizmaster only, must be creator)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    quiz = load_quiz(quiz_id)
    
    if not quiz:
        return jsonify({'error': 'Quiz not found'}), 404
    
    if quiz.get('creator') != username:
        return jsonify({'error': 'Only the creator can delete this quiz'}), 403
    
    result = delete_quiz(quiz_id)
    if result['success']:
        return jsonify({'message': 'Quiz deleted'}), 200
    else:
        return jsonify({'error': result['error']}), 400

@bp.route('/download/<quiz_id>', methods=['GET'])
def download_quiz(quiz_id):
    """Download quiz as JSON file (quizmaster only, must have access)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    quiz = load_quiz(quiz_id)
    
    if not quiz:
        return jsonify({'error': 'Quiz not found'}), 404
    
    # Check if user has access (creator or public)
    quiz_creator = quiz.get('creator')
    is_public = quiz.get('public', False)
    
    if quiz_creator != username and not is_public:
        return jsonify({'error': 'Access denied'}), 403
    
    from flask import current_app
    from app.utils.quiz_storage import is_safe_quiz_id, get_quizes_folder
    if not is_safe_quiz_id(quiz_id):
        return jsonify({'error': 'Invalid quiz ID'}), 400
    quiz_file = Path(get_quizes_folder()) / f'{quiz_id}.json'
    
    # Use quiz name for download filename
    quiz_name = quiz.get('name', 'quiz')
    # Sanitize filename
    safe_name = "".join(c for c in quiz_name if c.isalnum() or c in (' ', '-', '_')).strip()
    safe_name = safe_name.replace(' ', '_')
    
    return send_file(quiz_file, as_attachment=True, download_name=f'{safe_name}.json')

@bp.route('/upload', methods=['POST'])
def upload_quiz():
    """Upload quiz from JSON file (quizmaster only)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400
    
    try:
        content = file.read().decode('utf-8')
        quiz_data = json.loads(content)
        
        # Validate quiz structure
        validation_result = validate_quiz_json(quiz_data)
        if not validation_result['valid']:
            return jsonify({'error': f'Invalid quiz: {validation_result["error"]}'}), 400
        
        # Generate new ID for uploaded quiz (always creates new quiz)
        quiz_id = generate_quiz_id()
        quiz_data['id'] = quiz_id
        # Track creator for uploaded quizzes
        quiz_data['creator'] = session.get('username')
        # Preserve public status if it exists, otherwise default to False
        if 'public' not in quiz_data:
            quiz_data['public'] = False
        
        result = save_quiz(quiz_id, quiz_data)
        
        if result['success']:
            return jsonify({'message': 'Quiz uploaded', 'id': quiz_id, 'name': quiz_data.get('name')}), 200
        else:
            return jsonify({'error': result['error']}), 400
    except json.JSONDecodeError:
        return jsonify({'error': 'Invalid JSON file'}), 400
    except Exception as e:
        return jsonify({'error': str(e)}), 400

@bp.route('/toggle-public/<quiz_id>', methods=['POST'])
def toggle_quiz_public(quiz_id):
    """Toggle public status of a quiz (quizmaster only, must be creator)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    quiz = load_quiz(quiz_id)
    
    if not quiz:
        return jsonify({'error': 'Quiz not found'}), 404
    
    # Only creator can toggle public status
    if quiz.get('creator') != username:
        return jsonify({'error': 'Only the creator can change public status'}), 403
    
    # Toggle public status
    quiz['public'] = not quiz.get('public', False)
    result = save_quiz(quiz_id, quiz)
    
    if result['success']:
        return jsonify({'message': 'Public status updated', 'public': quiz['public']}), 200
    else:
        return jsonify({'error': result['error']}), 400

@bp.route('/copy/<quiz_id>', methods=['POST'])
def copy_quiz_route(quiz_id):
    """Copy a public quiz to create a new editable quiz (quizmaster only)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    original_quiz = load_quiz(quiz_id)
    
    if not original_quiz:
        return jsonify({'error': 'Quiz not found'}), 404
    
    # Only allow copying public quizzes
    if not original_quiz.get('public', False):
        return jsonify({'error': 'Only public quizzes can be copied'}), 403
    
    # Create copy
    result = copy_quiz(quiz_id, username)
    
    if result['success']:
        return jsonify({
            'message': 'Quiz copied successfully',
            'id': result['id'],
            'name': result.get('name', original_quiz.get('name'))
        }), 200
    else:
        return jsonify({'error': result['error']}), 400

@bp.route('/running', methods=['GET'])
def get_running_quizzes():
    """Get all running quizzes for the current quizmaster."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    running_rooms = get_running_rooms_for_quizmaster(username)
    
    return jsonify({'running_quizzes': running_rooms}), 200

@bp.route('/end/<room_code>', methods=['POST'])
def end_running_quiz(room_code):
    """End a running quiz (quizmaster only, must be owner)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    
    # Check if room exists and belongs to this quizmaster
    from app.utils.room_manager import get_room, end_room
    room = get_room(room_code)
    
    if not room:
        return jsonify({'error': 'Room not found or expired'}), 404
    
    if room.get('quizmaster') != username:
        return jsonify({'error': 'Only the quizmaster who started this quiz can end it'}), 403
    
    # End the room - use the same logic as websocket handler
    # Wrap in try-except to ensure room is always ended even if stats/socket operations fail
    try:
        from app.utils.scoring import calculate_score
        from app.utils.stats import record_quiz_run
        from app import socketio
        
        # Calculate final scores
        scores = calculate_score(room)
        room['scores'] = scores
        room['ended'] = True
        room['last_activity'] = time.time()
        
        # Don't save state - we're about to delete the room file
        
        # Record quiz run completion (use quiz_id, not quiz_name)
        quiz_id = room.get('quiz_id')
        try:
            if quiz_id:
                record_quiz_run(quiz_id, username, room_code, completed=True)
        except Exception as e:
            # Log error but don't fail - stats recording is not critical
            print(f"Warning: Failed to record quiz run stats: {e}")
        
        # Get final rankings
        participants = room.get('participants', {})
        rankings = []
        for participant_id, participant in participants.items():
            rankings.append({
                'id': participant_id,
                'name': participant.get('name'),
                'avatar': participant.get('avatar'),
                'score': scores.get(participant_id, 0)
            })
        
        rankings.sort(key=lambda x: x['score'], reverse=True)
        for i, ranking in enumerate(rankings):
            ranking['rank'] = i + 1
        
        # Broadcast end to all rooms
        try:
            socketio.emit('quiz_ended', {
                'scores': scores,
                'final_rankings': rankings
            }, room=f'display_{room_code}')
            
            socketio.emit('quiz_ended', {
                'scores': scores,
                'final_rankings': rankings
            }, room=f'participant_{room_code}')
            
            socketio.emit('quiz_ended', {
                'scores': scores,
                'final_rankings': rankings
            }, room=f'control_{room_code}')
        except Exception as e:
            # Log error but don't fail - socket operations are not critical
            print(f"Warning: Failed to emit quiz_ended events: {e}")
        
        # Disconnect all clients from the rooms
        try:
            from flask_socketio import close_room
            close_room(f'display_{room_code}')
            close_room(f'participant_{room_code}')
            close_room(f'control_{room_code}')
        except Exception as e:
            # Log error but don't fail
            print(f"Warning: Failed to close rooms: {e}")
    except Exception as e:
        # Log the error but ensure room is still ended
        print(f"Error during quiz end operations: {e}")
    
    # Mark room as ended and remove it (always do this, even if other operations failed)
    try:
        end_room(room_code)
    except Exception as e:
        print(f"Warning: Failed to end room: {e}")
    
    return jsonify({'message': 'Quiz ended successfully'}), 200

@bp.route('/running/toggle-public/<room_code>', methods=['POST'])
def toggle_running_quiz_public(room_code):
    """Toggle public status for a running quiz (quizmaster only, must be owner)."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401
    
    username = session.get('username')
    
    # Check if room exists and belongs to this quizmaster
    from app.utils.room_manager import get_room, save_room_state_now
    room = get_room(room_code)
    
    if not room:
        return jsonify({'error': 'Room not found or expired'}), 404
    
    if room.get('quizmaster') != username:
        return jsonify({'error': 'Only the quizmaster who started this quiz can modify it'}), 403
    
    # Toggle public status
    room['public'] = not room.get('public', False)
    room['last_activity'] = time.time()
    
    # Save room state
    save_room_state_now(room_code)
    
    return jsonify({'success': True, 'public': room['public']}), 200

@bp.route('/migrate/<quiz_id>', methods=['POST'])
def migrate_quiz_route(quiz_id):
    """Migrate a quiz from localhost to server (only works on localhost)."""
    try:
        if not session.get('is_quizmaster'):
            return jsonify({'error': 'Unauthorized'}), 401
        
        if not _request_is_localhost():
            return jsonify({'error': 'Migration only available on localhost'}), 403
        
        username = session.get('username')
        quiz = load_quiz(quiz_id)
        
        if not quiz:
            return jsonify({'error': 'Quiz not found'}), 404
        
        # Only creator can migrate
        if quiz.get('creator') != username:
            return jsonify({'error': 'Only the creator can migrate this quiz'}), 403
        
        # Try to get JSON data, force parsing even if Content-Type isn't set correctly
        data = request.get_json(force=True, silent=True)
        if not data:
            return jsonify({'error': 'Invalid request: JSON body required'}), 400
        
        server_username = data.get('server_username')
        server_password = data.get('server_password')
        
        if not server_username or not server_password:
            return jsonify({'error': 'Server username and password required'}), 400
        
        # Perform migration
        from app.utils.migration import migrate_quiz
        result = migrate_quiz(quiz_id, server_username, server_password, use_ssh=False)
        
        if result['success']:
            return jsonify({'message': result['message']}), 200
        else:
            return jsonify({'error': result['error']}), 400
    except Exception as e:
        # Ensure we always return JSON, even on unexpected errors
        import traceback
        print(f"Error in migrate_quiz_route: {e}")
        print(traceback.format_exc())
        return jsonify({'error': f'Migration failed: {str(e)}'}), 500

@bp.route('/preview', methods=['POST'])
def start_preview_route():
    """Start a private preview room for the quiz editor."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401

    data = request.get_json(silent=True) or {}
    quiz_id = data.get('quiz_id')
    if not quiz_id:
        return jsonify({'error': 'Quiz ID required'}), 400

    from app.utils.quiz_storage import is_safe_quiz_id
    if not is_safe_quiz_id(quiz_id):
        return jsonify({'error': 'Invalid quiz ID'}), 400

    quiz = load_quiz(quiz_id)
    if not quiz:
        return jsonify({'error': 'Quiz not found'}), 404

    username = session.get('username')
    if quiz.get('creator') != username and not quiz.get('public', False):
        return jsonify({'error': 'Access denied'}), 403

    from app.utils.room_manager import create_room, get_room, prepare_quiz_for_session, save_room_state_now
    from app.utils.collected_answers import apply_collected_question_options

    prepare_quiz_for_session(quiz)
    quiz_name = quiz.get('name', 'Unknown Quiz')
    room_code = create_room(quiz_id, quiz_name, quiz, username)
    room = get_room(room_code)
    if not room:
        return jsonify({'error': 'Could not start preview'}), 500

    pages = quiz.get('pages') or []
    try:
        page_index = int(data.get('page_index', 0))
    except (TypeError, ValueError):
        page_index = 0
    if pages:
        page_index = max(0, min(page_index, len(pages) - 1))
    else:
        page_index = 0

    room['preview'] = True
    room['current_page'] = page_index
    try:
        apply_collected_question_options(room)
    except Exception:
        pass
    save_room_state_now(room_code)
    return jsonify({'room_code': room_code, 'page_index': page_index}), 200


@bp.route('/preview/refresh', methods=['POST'])
def refresh_preview_route():
    """Reload the saved quiz into a preview room."""
    if not session.get('is_quizmaster'):
        return jsonify({'error': 'Unauthorized'}), 401

    data = request.get_json(silent=True) or {}
    room_code = (data.get('room_code') or '').strip()
    if not room_code:
        return jsonify({'error': 'Room code required'}), 400

    from app.utils.room_manager import get_room, prepare_quiz_for_session, save_room_state_now
    from app.utils.collected_answers import apply_collected_question_options

    room = get_room(room_code)
    if not room or not room.get('preview'):
        return jsonify({'error': 'Preview not found'}), 404
    if room.get('quizmaster') != session.get('username'):
        return jsonify({'error': 'Access denied'}), 403

    quiz_id = room.get('quiz_id')
    quiz = load_quiz(quiz_id) if quiz_id else None
    if not quiz:
        return jsonify({'error': 'Quiz not found'}), 404

    prepare_quiz_for_session(quiz)
    pages = quiz.get('pages') or []
    current_page = int(room.get('current_page') or 0)
    if pages:
        current_page = max(0, min(current_page, len(pages) - 1))
    else:
        current_page = 0

    room['quiz'] = quiz
    room['quiz_name'] = quiz.get('name', 'Unknown Quiz')
    room['current_page'] = current_page
    room['preview'] = True
    try:
        apply_collected_question_options(room)
    except Exception:
        pass
    room['version'] = int(room.get('version', 0) or 0) + 1
    save_room_state_now(room_code)
    return jsonify({'success': True, 'page_index': current_page, 'version': room['version']}), 200


@bp.route('/check-localhost', methods=['GET'])
def check_localhost():
    """Check if the app is running on localhost."""
    is_local = _request_is_localhost()
    payload = {'is_localhost': is_local}
    if is_local:
        from app.utils.migration import get_server_url
        payload['migration_server_url'] = get_server_url()
    return jsonify(payload), 200

