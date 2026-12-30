"""Collected-answer option tests."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.utils.collected_answers import (
    apply_collected_question_options,
    collect_text_answers,
    question_shows_answers_anonymously,
)


def _room():
    return {
        'answers': {
            'q-text': {
                'a': {'answer': '  Pizza  ', 'timestamp': 2},
                'b': {'answer': 'Tacos', 'timestamp': 1},
                'c': {'answer': 'pizza', 'timestamp': 3},
                'd': {'answer': '   ', 'timestamp': 4},
            }
        },
        'quiz': {
            'pages': [
                {
                    'elements': {
                        'q-text': {
                            'is_question': True,
                            'question_config': {
                                'question_type': 'text',
                                'anonymous_answers': True,
                            },
                        }
                    }
                },
                {
                    'elements': {
                        'q-vote': {
                            'is_question': True,
                            'question_config': {
                                'question_type': 'radio',
                                'options_from_question_id': 'q-text',
                                'options': [],
                            },
                        }
                    }
                },
            ]
        },
    }


def test_collect_text_answers_unique_and_ordered():
    options = collect_text_answers(_room(), 'q-text')
    assert options == ['Tacos', 'Pizza']


def test_apply_collected_question_options():
    room = _room()
    assert apply_collected_question_options(room) is True
    vote = room['quiz']['pages'][1]['elements']['q-vote']
    assert vote['question_config']['options'] == ['Tacos', 'Pizza']
    assert apply_collected_question_options(room) is False


def test_options_freeze_after_vote():
    room = _room()
    apply_collected_question_options(room)
    room['answers']['q-vote'] = {'a': {'answer': 'Tacos'}}
    room['answers']['q-text']['e'] = {'answer': 'Sushi', 'timestamp': 5}
    assert apply_collected_question_options(room) is False
    vote = room['quiz']['pages'][1]['elements']['q-vote']
    assert vote['question_config']['options'] == ['Tacos', 'Pizza']


def test_anonymous_flag():
    room = _room()
    assert question_shows_answers_anonymously(room['quiz'], 'q-text') is True
    assert question_shows_answers_anonymously(room['quiz'], 'q-vote') is False
