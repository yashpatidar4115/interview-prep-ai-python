from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session as DBSession

from .database import get_db
from .models import User
from .security import decode_token


def get_current_user(request: Request, db: DBSession = Depends(get_db)) -> User:
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        raise HTTPException(401, "Not authorized, no token provided")
    user_id = decode_token(header.split(" ", 1)[1])
    if not user_id:
        raise HTTPException(401, "Token invalid or expired")
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(401, "User not found")
    return user
