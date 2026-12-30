"""
Scoring utilities.
Calculates scores based on speed and correctness.
"""


def calculate_score(room):
    """
    Calculate scores for all participants from stored marks.

    Scoring rules:
    - Fastest correct answer gets 100 points
    - Other correct answers get points based on speed:
      - If x% slower than fastest, get (1-x)% of points
      - Minimum 1 point per correct answer
    - Bonus points are added regardless of correctness
    """
    participants = room.get('participants', {})
    answers = room.get('answers', {})
    scores = {participant_id: 0 for participant_id in participants}

    for question_id, question_answers in answers.items():
        correct_answers = []
        for participant_id, answer_data in question_answers.items():
            try:
                bonus = int(answer_data.get('bonus_points', 0) or 0)
            except (TypeError, ValueError):
                bonus = 0
            if participant_id in scores:
                scores[participant_id] += max(0, bonus)
            if answer_data.get('correct', False):
                try:
                    submission_time = float(answer_data.get('submission_time', 0) or 0)
                except (TypeError, ValueError):
                    submission_time = 0.0
                correct_answers.append({
                    'participant_id': participant_id,
                    'submission_time': max(0.0, submission_time),
                })

        if not correct_answers:
            continue

        correct_answers.sort(key=lambda x: x['submission_time'])
        fastest_time = correct_answers[0]['submission_time']

        for answer in correct_answers:
            participant_id = answer['participant_id']
            if participant_id not in scores:
                continue
            submission_time = answer['submission_time']
            if fastest_time <= 0:
                base_points = 100
            else:
                time_diff = max(0.0, submission_time - fastest_time)
                percent_slower = time_diff / fastest_time
                base_points = max(1, int(round((1 - percent_slower) * 100)))
            scores[participant_id] += base_points

    return scores


def apply_scores(room):
    """Recalculate scores from marks and write them onto the room."""
    scores = calculate_score(room)
    room['scores'] = scores
    for pid, participant in room.get('participants', {}).items():
        participant['score'] = scores.get(pid, 0)
    return scores


def _answer_is_marked(answer_data):
    if not answer_data:
        return False
    if answer_data.get('marked'):
        return True
    # Older rooms marked answers without a flag. A correct mark or bonus means it was scored.
    if answer_data.get('correct'):
        return True
    try:
        return int(answer_data.get('bonus_points', 0) or 0) > 0
    except (TypeError, ValueError):
        return False


def question_points_for_participant(room, participant_id):
    """Return marked question points for one participant, including speed and bonus."""
    points = {}
    answers = room.get('answers', {})
    for question_id, question_answers in answers.items():
        mine = (question_answers or {}).get(participant_id)
        if not _answer_is_marked(mine):
            continue
        try:
            bonus = max(0, int(mine.get('bonus_points', 0) or 0))
        except (TypeError, ValueError):
            bonus = 0
        earned = bonus
        if mine.get('correct', False):
            correct_answers = []
            for other_id, answer_data in question_answers.items():
                if answer_data.get('correct', False):
                    try:
                        submission_time = float(answer_data.get('submission_time', 0) or 0)
                    except (TypeError, ValueError):
                        submission_time = 0.0
                    correct_answers.append({
                        'participant_id': other_id,
                        'submission_time': max(0.0, submission_time),
                    })
            if correct_answers:
                correct_answers.sort(key=lambda x: x['submission_time'])
                fastest_time = correct_answers[0]['submission_time']
                try:
                    submission_time = float(mine.get('submission_time', 0) or 0)
                except (TypeError, ValueError):
                    submission_time = 0.0
                submission_time = max(0.0, submission_time)
                if fastest_time <= 0:
                    earned += 100
                else:
                    time_diff = max(0.0, submission_time - fastest_time)
                    percent_slower = time_diff / fastest_time
                    earned += max(1, int(round((1 - percent_slower) * 100)))
        points[question_id] = earned
    return points
