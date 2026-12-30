"""Scoring unit tests."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.utils.scoring import calculate_score, question_points_for_participant


def _room(answers):
    return {
        'participants': {
            'a': {'name': 'A'},
            'b': {'name': 'B'},
            'c': {'name': 'C'},
        },
        'answers': answers,
    }


def test_fastest_correct_gets_100():
    scores = calculate_score(_room({
        'q1': {
            'a': {'correct': True, 'submission_time': 2.0, 'bonus_points': 0},
            'b': {'correct': True, 'submission_time': 3.0, 'bonus_points': 0},
        }
    }))
    assert scores['a'] == 100
    assert scores['b'] == 50
    assert scores['c'] == 0


def test_bonus_applies_when_incorrect_and_others_are_correct():
    scores = calculate_score(_room({
        'q1': {
            'a': {'correct': True, 'submission_time': 2.0, 'bonus_points': 0},
            'b': {'correct': False, 'submission_time': 3.0, 'bonus_points': 10},
        }
    }))
    assert scores['a'] == 100
    assert scores['b'] == 10


def test_incorrect_without_bonus_scores_zero():
    scores = calculate_score(_room({
        'q1': {
            'a': {'correct': False, 'submission_time': 1.0, 'bonus_points': 0},
        }
    }))
    assert scores['a'] == 0


def test_zero_fastest_time_gives_full_points():
    scores = calculate_score(_room({
        'q1': {
            'a': {'correct': True, 'submission_time': 0, 'bonus_points': 5},
            'b': {'correct': True, 'submission_time': 0, 'bonus_points': 0},
        }
    }))
    assert scores['a'] == 105
    assert scores['b'] == 100


def test_question_points_only_include_marked_answers():
    room = _room({
        'q1': {
            'a': {'correct': True, 'submission_time': 2.0, 'bonus_points': 5, 'marked': True},
            'b': {'correct': True, 'submission_time': 3.0, 'bonus_points': 0, 'marked': True},
            'c': {'correct': False, 'submission_time': 4.0, 'bonus_points': 0},
        }
    })
    assert question_points_for_participant(room, 'a')['q1'] == 105
    assert question_points_for_participant(room, 'b')['q1'] == 50
    assert 'q1' not in question_points_for_participant(room, 'c')


if __name__ == '__main__':
    test_fastest_correct_gets_100()
    test_bonus_applies_when_incorrect_and_others_are_correct()
    test_incorrect_without_bonus_scores_zero()
    test_zero_fastest_time_gives_full_points()
    test_question_points_only_include_marked_answers()
    print('scoring tests passed')
