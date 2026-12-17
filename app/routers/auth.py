from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from ..database import get_db
from ..deps import get_current_user
from ..models import User, Session, Question, TestResult, iso
from ..security import hash_password, verify_password, create_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


class SignupIn(BaseModel):
    name: str | None = None
    email: str | None = None
    password: str | None = None


class LoginIn(BaseModel):
    email: str | None = None
    password: str | None = None


class ProfileIn(BaseModel):
    name: str | None = None
    email: str | None = None


class PhotoIn(BaseModel):
    photo: str | None = None


class PasswordIn(BaseModel):
    currentPassword: str | None = None
    newPassword: str | None = None


class TestResultIn(BaseModel):
    sessionId: str | None = None
    role: str | None = None
    difficulty: str | None = "Medium"
    totalQuestions: int | None = None
    correctCount: int = 0
    percentage: int = 0
    timeTaken: int = 0
    timerEnabled: bool = False
    results: list = []


def _short(user: User):
    return {"id": user.id, "name": user.name, "email": user.email}


@router.post("/signup", status_code=201)
def signup(body: SignupIn, db: DBSession = Depends(get_db)):
    if not body.name or not body.email or not body.password:
        raise HTTPException(400, "All fields are required")
    if len(body.password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    email = body.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(400, "Email already registered")
    user = User(name=body.name.strip(), email=email, password=hash_password(body.password))
    db.add(user)
    db.commit()
    return {"token": create_token(user.id), "user": _short(user)}


@router.post("/login")
def login(body: LoginIn, db: DBSession = Depends(get_db)):
    if not body.email or not body.password:
        raise HTTPException(400, "Email and password required")
    user = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if not user or not verify_password(body.password, user.password):
        raise HTTPException(401, "Invalid email or password")
    return {"token": create_token(user.id), "user": _short(user)}


@router.get("/profile")
def get_profile(user: User = Depends(get_current_user)):
    return user.to_dict()


@router.put("/profile")
def update_profile(body: ProfileIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if body.email:
        email = body.email.strip().lower()
        if email != user.email:
            if db.query(User).filter(User.email == email).first():
                raise HTTPException(400, "Email already in use")
            user.email = email
    if body.name:
        user.name = body.name.strip()
    db.commit()
    return {"message": "Profile updated", "user": _short(user)}


@router.put("/profile-photo")
def upload_photo(body: PhotoIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.photo:
        raise HTTPException(400, "Photo is required")
    if len(body.photo) > 667000:
        raise HTTPException(400, "Photo too large. Max 500KB.")
    user.profile_photo = body.photo
    db.commit()
    return {"message": "Photo uploaded", "profilePhoto": body.photo}


@router.delete("/profile-photo")
def remove_photo(user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    user.profile_photo = ""
    db.commit()
    return {"message": "Photo removed"}


@router.put("/change-password")
def change_password(body: PasswordIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.currentPassword or not body.newPassword:
        raise HTTPException(400, "Current and new passwords are required")
    if len(body.newPassword) < 6:
        raise HTTPException(400, "New password must be at least 6 characters")
    if not verify_password(body.currentPassword, user.password):
        raise HTTPException(400, "Current password is incorrect")
    user.password = hash_password(body.newPassword)
    db.commit()
    return {"message": "Password changed successfully"}


@router.get("/stats")
def get_stats(user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    sessions = db.query(Session).filter(Session.user_id == user.id).all()
    ids = [s.id for s in sessions]
    roles = list(dict.fromkeys(s.role for s in sessions))
    questions = db.query(Question).filter(Question.session_id.in_(ids)).all() if ids else []
    tests = db.query(TestResult).filter(TestResult.user_id == user.id).all()
    avg = round(sum(t.percentage for t in tests) / len(tests)) if tests else 0
    return {
        "totalSessions": len(sessions),
        "totalQuestions": len(questions),
        "pinnedQuestions": sum(1 for q in questions if q.is_pinned),
        "explainedQuestions": sum(1 for q in questions if (q.explanation or "").strip()),
        "rolesExplored": len(roles),
        "topRoles": roles[:5],
        "totalTests": len(tests),
        "avgScore": avg,
        "memberSince": iso(user.created_at),
        "profilePhoto": user.profile_photo or "",
    }


@router.post("/test-result", status_code=201)
def save_test_result(body: TestResultIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.sessionId or not body.role or body.totalQuestions is None:
        raise HTTPException(400, "Missing required fields")
    tr = TestResult(
        user_id=user.id, session_id=body.sessionId, role=body.role,
        difficulty=body.difficulty or "Medium", total_questions=body.totalQuestions,
        correct_count=body.correctCount, percentage=body.percentage, time_taken=body.timeTaken,
        timer_enabled=body.timerEnabled, results=body.results,
    )
    db.add(tr)
    db.commit()
    return {"message": "Test result saved", "testResult": tr.to_dict()}


@router.get("/test-history")
def test_history(user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    rows = (db.query(TestResult).filter(TestResult.user_id == user.id)
            .order_by(TestResult.created_at.desc()).limit(20).all())
    return [r.to_dict(with_results=False) for r in rows]


@router.get("/test-result/{result_id}")
def test_result_detail(result_id: str, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    tr = db.query(TestResult).filter(TestResult.id == result_id, TestResult.user_id == user.id).first()
    if not tr:
        raise HTTPException(404, "Test result not found")
    return tr.to_dict()


@router.delete("/delete-account")
def delete_account(user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    db.delete(user)  # cascades to sessions, questions, test results
    db.commit()
    return {"message": "Account deleted successfully"}
