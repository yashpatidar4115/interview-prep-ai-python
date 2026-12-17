import uuid
from datetime import datetime, timezone

from sqlalchemy import String, Text, Boolean, Integer, DateTime, ForeignKey, JSON
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def new_id() -> str:
    return uuid.uuid4().hex


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat().replace("+00:00", "Z")


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password: Mapped[str] = mapped_column(String(255))
    profile_photo: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    sessions = relationship("Session", back_populates="user", cascade="all, delete-orphan")
    test_results = relationship("TestResult", back_populates="user", cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id, "name": self.name, "email": self.email,
            "profilePhoto": self.profile_photo or "",
            "createdAt": iso(self.created_at), "updatedAt": iso(self.updated_at),
        }


class Session(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(200))
    experience: Mapped[str] = mapped_column(String(50))
    description: Mapped[str] = mapped_column(Text, default="")
    difficulty: Mapped[str] = mapped_column(String(10), default="Medium")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    user = relationship("User", back_populates="sessions")
    questions = relationship("Question", back_populates="session", cascade="all, delete-orphan",
                             order_by="Question.created_at")

    def to_dict(self, with_questions=False):
        d = {
            "id": self.id, "userId": self.user_id, "role": self.role, "experience": self.experience,
            "description": self.description or "", "difficulty": self.difficulty,
            "createdAt": iso(self.created_at), "updatedAt": iso(self.updated_at),
        }
        if with_questions:
            d["questions"] = [q.to_dict() for q in self.questions]
        return d


class Question(Base):
    __tablename__ = "questions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"), index=True)
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text, default="")
    explanation: Mapped[str] = mapped_column(Text, default="")
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    session = relationship("Session", back_populates="questions")

    def to_dict(self):
        return {
            "id": self.id, "sessionId": self.session_id, "question": self.question,
            "answer": self.answer or "", "explanation": self.explanation or "",
            "isPinned": self.is_pinned, "isRead": self.is_read,
            "createdAt": iso(self.created_at), "updatedAt": iso(self.updated_at),
        }


class TestResult(Base):
    __tablename__ = "test_results"
    __test__ = False  # keep pytest from collecting this class
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    session_id: Mapped[str] = mapped_column(String(32))
    role: Mapped[str] = mapped_column(String(200))
    difficulty: Mapped[str] = mapped_column(String(10), default="Medium")
    total_questions: Mapped[int] = mapped_column(Integer)
    correct_count: Mapped[int] = mapped_column(Integer)
    percentage: Mapped[int] = mapped_column(Integer)
    time_taken: Mapped[int] = mapped_column(Integer, default=0)
    timer_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    results: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    user = relationship("User", back_populates="test_results")

    def to_dict(self, with_results=True):
        d = {
            "id": self.id, "userId": self.user_id, "sessionId": self.session_id, "role": self.role,
            "difficulty": self.difficulty, "totalQuestions": self.total_questions,
            "correctCount": self.correct_count, "percentage": self.percentage,
            "timeTaken": self.time_taken, "timerEnabled": self.timer_enabled,
            "createdAt": iso(self.created_at),
        }
        if with_results:
            d["results"] = self.results or []
        return d
