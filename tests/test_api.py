import json
import os
import tempfile

os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"
os.environ["JWT_SECRET"] = "test-secret"

import pytest
from fastapi.testclient import TestClient

from app import ai_service
from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def fake_chat(prompt, temperature=None):
    if "quiz generator" in prompt:
        ids = [l.split('"')[3] for l in prompt.splitlines() if '"questionId"' in l and "options" not in l]
        return "```json\n" + json.dumps([{"questionId": i, "options": ["a", "b", "c", "d"], "correctIndex": 2} for i in ids]) + "\n```"
    if "Generate exactly" in prompt:
        return json.dumps([{"question": f"Q{i}?", "answer": f"A{i}"} for i in range(3)])
    return "An explanation"


@pytest.fixture(autouse=True)
def mock_ai(monkeypatch):
    monkeypatch.setattr(ai_service, "chat", fake_chat)


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_full_flow(client):
    # signup / login
    r = client.post("/api/auth/signup", json={"name": "Ann", "email": "Ann@x.com", "password": "secret1"})
    assert r.status_code == 201
    token = r.json()["token"]
    assert client.post("/api/auth/signup", json={"name": "A", "email": "ann@x.com", "password": "secret1"}).status_code == 400
    assert client.post("/api/auth/login", json={"email": "ann@x.com", "password": "bad"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "ann@x.com", "password": "secret1"}).status_code == 200
    assert client.get("/api/session/all").status_code == 401

    # session
    s = client.post("/api/session/create", headers=auth(token),
                    json={"role": "Python Dev", "experience": "2", "difficulty": "Hard"}).json()
    sid = s["id"]
    assert s["difficulty"] == "Hard"

    # generate questions (twice -> uniqueness prompt path)
    r = client.post("/api/ai/generate-questions", headers=auth(token),
                    json={"role": "Python Dev", "experience": "2", "sessionId": sid, "numberOfQuestions": 3})
    assert r.status_code == 201 and len(r.json()["questions"]) == 3
    client.post("/api/ai/generate-questions", headers=auth(token),
                json={"role": "Python Dev", "experience": "2", "sessionId": sid})
    detail = client.get(f"/api/session/{sid}", headers=auth(token)).json()
    assert len(detail["questions"]) == 6
    qid = detail["questions"][0]["id"]

    # pin / read / explain / add
    assert client.patch("/api/question/pin", headers=auth(token), json={"questionId": qid}).json()["isPinned"] is True
    assert client.patch("/api/question/read", headers=auth(token), json={"questionId": qid}).json()["isRead"] is True
    ex = client.post("/api/ai/explain", headers=auth(token), json={"questionId": qid}).json()
    assert ex["explanation"] == "An explanation" and ex["question"]["explanation"]
    assert client.post("/api/question/add", headers=auth(token),
                       json={"sessionId": sid, "question": "Custom?", "answer": "yes"}).status_code == 201

    # quiz
    quiz = client.post("/api/ai/generate-quiz", headers=auth(token),
                       json={"sessionId": sid, "numberOfQuestions": 3}).json()
    assert quiz["totalQuestions"] == 3
    answers = [{"questionId": q["questionId"], "selectedIndex": 2 if i == 0 else 0, "correctIndex": q["correctIndex"],
                "selectedOption": "c", "correctOption": "c"} for i, q in enumerate(quiz["quiz"])]
    ev = client.post("/api/ai/evaluate-quiz", headers=auth(token), json={"sessionId": sid, "quizAnswers": answers}).json()
    assert ev["correctCount"] == 1 and ev["percentage"] == 33

    saved = client.post("/api/auth/test-result", headers=auth(token), json={
        "sessionId": sid, "role": "Python Dev", "difficulty": "Hard", "totalQuestions": 3,
        "correctCount": 1, "percentage": 33, "timeTaken": 12, "results": ev["results"]})
    assert saved.status_code == 201
    hist = client.get("/api/auth/test-history", headers=auth(token)).json()
    assert len(hist) == 1 and "results" not in hist[0]
    assert len(client.get(f"/api/auth/test-result/{hist[0]['id']}", headers=auth(token)).json()["results"]) == 3

    stats = client.get("/api/auth/stats", headers=auth(token)).json()
    assert stats["totalSessions"] == 1 and stats["totalQuestions"] == 7 and stats["pinnedQuestions"] == 1
    assert stats["explainedQuestions"] == 1 and stats["totalTests"] == 1 and stats["avgScore"] == 33

    # profile
    assert client.put("/api/auth/profile", headers=auth(token), json={"name": "Anna"}).json()["user"]["name"] == "Anna"
    assert client.put("/api/auth/profile-photo", headers=auth(token), json={"photo": "data:image/png;base64,xx"}).status_code == 200
    assert client.delete("/api/auth/profile-photo", headers=auth(token)).status_code == 200
    assert client.put("/api/auth/change-password", headers=auth(token),
                      json={"currentPassword": "nope", "newPassword": "newpass1"}).status_code == 400
    assert client.put("/api/auth/change-password", headers=auth(token),
                      json={"currentPassword": "secret1", "newPassword": "newpass1"}).status_code == 200
    assert client.post("/api/auth/login", json={"email": "ann@x.com", "password": "newpass1"}).status_code == 200

    # isolation: another user can't see it
    t2 = client.post("/api/auth/signup", json={"name": "Bob", "email": "bob@x.com", "password": "secret1"}).json()["token"]
    assert client.get(f"/api/session/{sid}", headers=auth(t2)).status_code == 404
    assert client.patch("/api/question/pin", headers=auth(t2), json={"questionId": qid}).status_code == 403

    # delete session + account
    assert client.delete(f"/api/session/{sid}", headers=auth(token)).status_code == 200
    assert client.get("/api/session/all", headers=auth(token)).json() == []
    assert client.delete("/api/auth/delete-account", headers=auth(token)).status_code == 200
    assert client.get("/api/auth/profile", headers=auth(token)).status_code == 401


def test_spa_and_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/dashboard").status_code == 200
