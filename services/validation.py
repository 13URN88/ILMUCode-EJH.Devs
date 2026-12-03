from fastapi import HTTPException
from store import CATALOGUE

CAMPUSES = {c[0] for c in CATALOGUE["campuses"]}


def check(condition, status, message):
    if not condition:
        raise HTTPException(status, message)


def text_field(form, name, limit=160):
    value = form.get(name)
    check(
        isinstance(value, str) and 0 < len(value.strip()) <= limit,
        422,
        "Check the " + name + " field.",
    )
    return value.strip()
