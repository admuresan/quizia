"""Helpers for elements that can hold one or more question configs."""


QUESTION_CONFIG_KEYS = (
    'question_type',
    'question_title',
    'question_correct_answer',
    'options',
    'timer_start_method',
    'timer_play_control_id',
    'anonymous_answers',
    'options_from_question_id',
    'show_on_main_image',
    'draw_background',
    'draw_background_image',
)


def default_question_config():
    return {
        'question_type': 'text',
        'question_title': '',
        'question_correct_answer': '',
    }


def _as_config(value):
    return dict(value) if isinstance(value, dict) else {}


def questions_for_element(element, element_id):
    """Return [(question_id, config), ...] for a question element.

    The first question keeps the element id so existing quizzes keep working.
    Extra questions use their own ids stored on element['questions'].
    """
    if not element or not element.get('is_question') or not element_id:
        return []

    stored = element.get('questions')
    result = []
    if isinstance(stored, list) and stored:
        for index, item in enumerate(stored):
            if not isinstance(item, dict):
                continue
            question_id = item.get('id') or (element_id if index == 0 else None)
            if not question_id:
                continue
            config = {key: item[key] for key in QUESTION_CONFIG_KEYS if key in item}
            if index == 0 and not config:
                config = _as_config(element.get('question_config'))
            if 'question_type' not in config:
                config['question_type'] = (_as_config(element.get('question_config')).get('question_type')
                                           if index == 0 else 'text') or 'text'
            result.append((question_id, config))
        if result:
            return result

    config = _as_config(element.get('question_config'))
    if not config.get('question_type'):
        config['question_type'] = 'text'
    return [(element_id, config)]


def find_question_record(quiz, question_id):
    """Return (element, element_id, config, question_id) for a question id."""
    if not quiz or not question_id:
        return None
    for page in quiz.get('pages') or []:
        for element_id, element in (page.get('elements') or {}).items():
            for found_id, config in questions_for_element(element, element_id):
                if found_id == question_id:
                    return element, element_id, config, found_id
    return None


def find_question_on_page(page, question_id):
    if not page or not question_id:
        return None
    for element_id, element in (page.get('elements') or {}).items():
        for found_id, config in questions_for_element(element, element_id):
            if found_id == question_id:
                return element, element_id, config, found_id
    return None


def question_ids_on_page(page):
    ids = []
    for element_id, element in ((page or {}).get('elements') or {}).items():
        for question_id, _config in questions_for_element(element, element_id):
            ids.append(question_id)
    return ids


def question_ids_in_quiz(quiz):
    ids = set()
    for page in (quiz or {}).get('pages') or []:
        ids.update(question_ids_on_page(page))
    return ids


def parent_element_id_for_question(page, question_id):
    record = find_question_on_page(page, question_id)
    return record[1] if record else None


def write_question_config(element, element_id, question_id, config):
    """Write a question config back onto the parent element."""
    if not element or not question_id:
        return
    config = _as_config(config)
    stored = element.get('questions')
    if isinstance(stored, list) and stored:
        for index, item in enumerate(stored):
            if not isinstance(item, dict):
                continue
            item_id = item.get('id') or (element_id if index == 0 else None)
            if item_id == question_id:
                item.update(config)
                item['id'] = question_id
                if index == 0 or question_id == element_id:
                    element['question_config'] = _as_config(item)
                    element['question_config'].pop('id', None)
                return
    if question_id == element_id:
        element['question_config'] = config


def strip_correct_answers(element):
    if not isinstance(element, dict):
        return
    question_config = element.get('question_config')
    if isinstance(question_config, dict):
        question_config.pop('question_correct_answer', None)
    element.pop('question_correct_answer', None)
    stored = element.get('questions')
    if isinstance(stored, list):
        for item in stored:
            if isinstance(item, dict):
                item.pop('question_correct_answer', None)
