from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession

from ..database import get_db
from ..deps import get_current_user
from ..models import User, Question
from .sessions import get_owned_session

router = APIRouter(prefix="/api/question", tags=["question"])


class AddIn(BaseModel):
    sessionId: str | None = None
    question: str | None = None
    answer: str | None = ""


class QIdIn(BaseModel):
    questionId: str | None = None


def get_owned_question(db: DBSession, qid: str | None, user: User) -> Question:
    q = db.get(Question, qid) if qid else None
    if not q:
        raise HTTPException(404, "Question not found")
    if q.session.user_id != user.id:
        raise HTTPException(403, "Not authorized")
    return q


@router.post("/add", status_code=201)
def add_question(body: AddIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.sessionId:
        raise HTTPException(404, "Session not found")
    get_owned_session(db, body.sessionId, user)
    if not body.question or not body.question.strip():
        raise HTTPException(400, "Question text is required")
    q = Question(session_id=body.sessionId, question=body.question.strip(), answer=body.answer or "")
    db.add(q)
    db.commit()
    return q.to_dict()


@router.patch("/pin")
def toggle_pin(body: QIdIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    q = get_owned_question(db, body.questionId, user)
    q.is_pinned = not q.is_pinned
    db.commit()
    return q.to_dict()


@router.patch("/read")
def toggle_read(body: QIdIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    q = get_owned_question(db, body.questionId, user)
    q.is_read = not q.is_read
    db.commit()
    return q.to_dict()
