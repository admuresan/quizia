"""Live Socket.IO flow against a running Quizia server."""
import time
import requests
import socketio

BASE = 'http://localhost:6005'
QUIZ_ID = 'a1dc98c8-aada-4efc-a557-ac119a8d1a57'


def wait_event(bucket, name, timeout=8):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if name in bucket:
            return bucket[name]
        time.sleep(0.05)
    raise AssertionError(f'Timed out waiting for {name}; got {list(bucket)}')


def main():
    session = requests.Session()
    login = session.post(BASE + '/api/auth/login', json={
        'username': 'quizmaster',
        'password': 'masterquiz',
    })
    assert login.ok, login.text
    cookies = session.cookies.get_dict()
    cookie_header = '; '.join(f'{k}={v}' for k, v in cookies.items())

    master = socketio.Client()
    master_events = {}

    @master.on('quiz_started')
    def on_started(data):
        master_events['quiz_started'] = data

    @master.on('error')
    def on_master_error(data):
        master_events['error'] = data

    master.connect(BASE, headers={'Cookie': cookie_header}, transports=['polling'], wait_timeout=10)
    master.emit('quizmaster_start_quiz', {'quiz_id': QUIZ_ID})
    started = wait_event(master_events, 'quiz_started')
    room = started['room_code']
    print('room', room)

    control = socketio.Client()
    control_events = {}

    @control.on('joined_control')
    def on_joined_control(data):
        control_events['joined_control'] = data

    @control.on('score_updated')
    def on_score(data):
        control_events.setdefault('score_updated', []).append(data)

    @control.on('answer_submitted')
    def on_answer(data):
        control_events['answer_submitted'] = data

    control.connect(BASE, headers={'Cookie': cookie_header}, transports=['polling'], wait_timeout=10)
    control.emit('quizmaster_join_control', {'room_code': room})
    joined_control = wait_event(control_events, 'joined_control')
    quiz = joined_control['quiz']

    display = socketio.Client()
    display_events = {}

    @display.on('display_state')
    def on_display(data):
        display_events['display_state'] = data

    @display.on('score_updated')
    def on_display_score(data):
        display_events.setdefault('score_updated', []).append(data)

    @display.on('element_control')
    def on_element_control(data):
        display_events['element_control'] = data

    display.connect(BASE, transports=['polling'], wait_timeout=10)
    display.emit('display_join', {'room_code': room})
    display_state = wait_event(display_events, 'display_state')
    assert display_state['room_code'] == room

    participant = socketio.Client()
    participant_events = {}

    @participant.on('joined_room')
    def on_joined(data):
        participant_events['joined_room'] = data

    @participant.on('score_updated')
    def on_part_score(data):
        participant_events.setdefault('score_updated', []).append(data)

    @participant.on('page_changed')
    def on_page(data):
        participant_events['page_changed'] = data

    participant.connect(BASE, transports=['polling'], wait_timeout=10)
    participant.emit('participant_join', {
        'room_code': room,
        'name': 'Tester',
        'avatar': 'avatar_0',
    })
    joined = wait_event(participant_events, 'joined_room')
    pid = joined['participant_id']

    # Find first quiz page with a question and navigate there.
    question_id = None
    audio_id = None
    target_page = None
    for idx, page in enumerate(quiz.get('pages', [])):
        for eid, element in (page.get('elements') or {}).items():
            if element.get('is_question') and question_id is None:
                question_id = eid
                target_page = idx
            if (element.get('type') == 'audio' or element.get('media_type') == 'audio') and audio_id is None:
                audio_id = eid
                if target_page is None:
                    target_page = idx
        if question_id and audio_id:
            break

    if target_page:
        control.emit('quizmaster_navigate', {'room_code': room, 'page_index': target_page})
        wait_event(participant_events, 'page_changed')
        time.sleep(0.3)

    if audio_id:
        control.emit('quizmaster_control_element', {
            'room_code': room,
            'element_id': audio_id,
            'action': 'play',
        })
        play_event = wait_event(display_events, 'element_control')
        assert play_event['action'] == 'play'
        print('audio play event', audio_id)

    if question_id:
        display.emit('question_visible', {'room_code': room, 'question_id': question_id})
        time.sleep(0.2)
        participant.emit('participant_submit_answer', {
            'room_code': room,
            'participant_id': pid,
            'question_id': question_id,
            'answer': 'test answer',
            'answer_type': 'text',
        })
        submitted = wait_event(control_events, 'answer_submitted')
        assert submitted['participant_id'] == pid

        control.emit('quizmaster_mark_answer', {
            'room_code': room,
            'participant_id': pid,
            'question_id': question_id,
            'correct': True,
            'bonus_points': 5,
        })
        deadline = time.time() + 8
        while time.time() < deadline and 'score_updated' not in display_events:
            time.sleep(0.05)
        assert 'score_updated' in display_events, 'display did not receive score_updated'
        display_score = display_events['score_updated'][-1]
        assert display_score['scores'][pid] >= 100
        part_score = wait_event(participant_events, 'score_updated')[-1]
        assert part_score['scores'][pid] == display_score['scores'][pid]
        deadline = time.time() + 8
        while time.time() < deadline and 'score_updated' not in control_events:
            time.sleep(0.05)
        assert 'score_updated' in control_events, 'control did not receive score_updated'
        control_score = control_events['score_updated'][-1]
        assert control_score['answers'][question_id][pid]['correct'] is True
        print('scores synced', display_score['scores'][pid])

        state = session.get(BASE + f'/api/rooms/{room}/state')
        assert state.ok, state.text
        payload = state.json()
        assert payload['scores'][pid] == display_score['scores'][pid]
        assert payload['answers'][question_id][pid]['correct'] is True
        print('state snapshot ok', payload['version'])

        # Resubmit must not wipe the mark.
        participant.emit('participant_submit_answer', {
            'room_code': room,
            'participant_id': pid,
            'question_id': question_id,
            'answer': 'changed',
            'answer_type': 'text',
        })
        time.sleep(0.4)
        state2 = session.get(BASE + f'/api/rooms/{room}/state').json()
        assert state2['answers'][question_id][pid]['correct'] is True
        assert state2['answers'][question_id][pid]['answer'] == 'test answer'
        print('resubmit blocked')

    control.emit('quizmaster_end_quiz', {'room_code': room})
    time.sleep(0.3)
    for client in (participant, display, control, master):
        try:
            client.disconnect()
        except Exception:
            pass
    print('live flow passed')


if __name__ == '__main__':
    main()
