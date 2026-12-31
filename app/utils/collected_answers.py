"""Runtime helpers for collected text answers and sourced multiple-choice options."""

from app.utils.question_utils import (
    find_question_record,
    questions_for_element,
    write_question_config,
)


def find_question(quiz, question_id):
    record = find_question_record(quiz, question_id)
    if not record:
        return None
    element, _element_id, config, found_id = record
    view = dict(element)
    view['id'] = found_id
    view['question_config'] = config
    return view


def question_config(element):
    if not element:
        return {}
    config = element.get('question_config')
    return config if isinstance(config, dict) else {}


def question_shows_answers_anonymously(quiz, question_id):
    return bool(question_config(find_question(quiz, question_id)).get('anonymous_answers'))


def collect_text_answers(room, question_id):
    """Return unique non-empty text answers in submission order."""
    answers = ((room or {}).get('answers') or {}).get(question_id) or {}
    items = []
    for data in answers.values():
        if not isinstance(data, dict) or data.get('answer') is None:
            continue
        text = str(data.get('answer')).strip()
        if not text:
            continue
        items.append((data.get('timestamp') or 0, text))
    items.sort(key=lambda item: item[0])

    seen = set()
    options = []
    for _, text in items:
        key = text.casefold()
        if key in seen:
            continue
        seen.add(key)
        options.append(text)
    return options


def apply_collected_question_options(room):
    """Fill multiple-choice options from collected answers. Returns True if anything changed."""
    if not room:
        return False
    quiz = room.get('quiz') or {}
    answers = room.get('answers') or {}
    changed = False

    for page in quiz.get('pages') or []:
        for element_id, element in (page.get('elements') or {}).items():
            if not element or not element.get('is_question'):
                continue
            for question_id, config in questions_for_element(element, element_id):
                source_id = config.get('options_from_question_id')
                if not source_id:
                    continue
                # Keep the option list stable once voting has started.
                if answers.get(question_id):
                    continue
                options = collect_text_answers(room, source_id)
                if config.get('options') != options:
                    config['options'] = options
                    write_question_config(element, element_id, question_id, config)
                    changed = True
    return changed


def current_page_uses_collected_options(room):
    quiz = (room or {}).get('quiz') or {}
    pages = quiz.get('pages') or []
    index = (room or {}).get('current_page', 0)
    if index < 0 or index >= len(pages):
        return False
    for element_id, element in (pages[index].get('elements') or {}).items():
        for _question_id, config in questions_for_element(element, element_id):
            if config.get('options_from_question_id'):
                return True
    return False
