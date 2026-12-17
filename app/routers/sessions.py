from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession

from ..database import get_db
from ..deps import get_current_user
from ..models import User, Session

router = APIRouter(prefix="/api/session", tags=["session"])


class SessionIn(BaseModel):
    role: str | None = None
    experience: str | int | float | None = None
    description: str | None = ""
    difficulty: str | None = "Medium"


def get_owned_session(db: DBSession, session_id: str, user: User) -> Session:
    s = db.query(Session).filter(Session.id == session_id, Session.user_id == user.id).first()
    if not s:
        raise HTTPException(404, "Session not found")
    return s


@router.post("/create", status_code=201)
def create_session(body: SessionIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.role or body.experience is None or str(body.experience).strip() == "":
        raise HTTPException(400, "Role and experience are required")
    try:
        if float(body.experience) < 0:
            raise HTTPException(400, "Experience cannot be negative")
    except ValueError:
        pass
    difficulty = body.difficulty if body.difficulty in ("Easy", "Medium", "Hard") else "Medium"
    s = Session(user_id=user.id, role=body.role.strip(), experience=str(body.experience),
                description=body.description or "", difficulty=difficulty)
    db.add(s)
    db.commit()
    return s.to_dict()


@router.get("/all")
def all_sessions(user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    rows = db.query(Session).filter(Session.user_id == user.id).order_by(Session.created_at.desc()).all()
    return [s.to_dict(with_questions=True) for s in rows]


@router.get("/{session_id}")
def get_session(session_id: str, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    return get_owned_session(db, session_id, user).to_dict(with_questions=True)


@router.delete("/{session_id}")
def delete_session(session_id: str, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    db.delete(get_owned_session(db, session_id, user))
    db.commit()
    return {"message": "Session deleted successfully"}
