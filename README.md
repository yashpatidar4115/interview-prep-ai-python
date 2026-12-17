# 🎯 Interview Prep AI (Python Edition)

AI-powered interview preparation: generate role-specific questions, get deep explanations, pin favourites,
take timed multiple-choice mock tests, build question sets from your resume, and track your progress.

This is a full **Python rewrite** of the original MERN project (React + Express + MongoDB).
The REST API contract is the same, so behaviour and features match 1:1.

## Tech stack

| Layer | Original | This version |
|---|---|---|
| Backend | Node.js + Express 5 | **Python 3.10+ + FastAPI** |
| Database | MongoDB (Mongoose) | **SQLite** via **SQLAlchemy 2** (swap to PostgreSQL/MySQL with one env var) |
| Auth | JWT + bcryptjs | **PyJWT + bcrypt** (7-day tokens) |
| AI | Groq SDK (`openai/gpt-oss-120b`) | **Groq Python SDK** (same model, configurable) |
| Resume parsing | pdf-parse + multer | **pypdf** + FastAPI `UploadFile` |
| Frontend | React 19 + Vite + Tailwind | **Vanilla JS SPA** (no build step) + the original golden CSS design system, light/dark theme |

## Features

- Sign up / log in (JWT), protected routes, auto-logout on expired token
- Create prep sessions by **role, experience, difficulty (Easy/Medium/Hard)**; search + filter on the dashboard
- **AI question generation** with uniqueness guard (never repeats earlier questions in a session) + "generate more"
- **AI explanations** for every question (saved to the DB)
- Pin / mark-as-read questions, pinned-only filter
- **Quiz / Test mode**: AI builds 4-option MCQs, optional countdown timer (≤120 min), question navigator, scored review
- **Resume-based questions**: upload a PDF, AI extracts skills and builds a tailored session
- **Profile**: stats, test history with detail view, edit name/email, profile photo, change password, delete account
- Dark / light theme

## Project structure

```
interview-prep-ai-python/
├── app/
│   ├── main.py            # FastAPI app, error shape, static + SPA fallback
│   ├── config.py          # env configuration
│   ├── database.py        # SQLAlchemy engine/session
│   ├── models.py          # User, Session, Question, TestResult
│   ├── security.py        # bcrypt + JWT helpers
│   ├── deps.py            # get_current_user (auth dependency)
│   ├── ai_service.py      # Groq calls, JSON cleaning, prompt helpers
│   └── routers/           # auth.py, sessions.py, questions.py, ai.py
├── static/
│   ├── index.html
│   ├── css/style.css      # golden design system + components
│   └── js/app.js          # SPA: landing, dashboard, session, test mode, profile
├── tests/test_api.py      # end-to-end API tests (AI mocked)
├── run.py  requirements.txt  Dockerfile  .env.example
```

## Quick start

```bash
# 1. clone & enter
git clone <your-repo-url> && cd interview-prep-ai-python

# 2. virtual env + dependencies
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# 3. configure
cp .env.example .env               # Windows: copy .env.example .env
#   -> set GROQ_API_KEY (free at https://console.groq.com) and a long random JWT_SECRET

# 4. run
python run.py
```

Open **http://localhost:8000**. Interactive API docs: http://localhost:8000/docs

Tables are created automatically on first start. No separate frontend build is needed.

### Run tests
```bash
python -m pytest -q
```

### Docker
```bash
docker build -t interview-prep-ai .
docker run -p 8000:8000 --env-file .env interview-prep-ai
```

### Environment variables

| Variable | Description | Default |
|---|---|---|
| `GROQ_API_KEY` | Groq API key (required for AI features) | – |
| `GROQ_MODEL` | Groq model name | `openai/gpt-oss-120b` |
| `JWT_SECRET` | Secret used to sign tokens (**change it!**) | dev value |
| `DATABASE_URL` | SQLAlchemy URL | `sqlite:///./interview_prep.db` |
| `PORT` | Server port | `8000` |

For PostgreSQL: `pip install psycopg2-binary` and set `DATABASE_URL=postgresql+psycopg2://user:pass@host/db`.

## API reference

All routes except signup/login need `Authorization: Bearer <token>`. Errors return `{"message": "..."}`.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/signup` · `/api/auth/login` | Register / log in |
| GET / PUT | `/api/auth/profile` | Get / update name & email |
| PUT / DELETE | `/api/auth/profile-photo` | Set / remove profile photo (base64, ≤500KB) |
| PUT | `/api/auth/change-password` | Change password |
| GET | `/api/auth/stats` | Dashboard stats |
| POST | `/api/auth/test-result` | Save a finished test |
| GET | `/api/auth/test-history` · `/api/auth/test-result/{id}` | Test history / detail |
| DELETE | `/api/auth/delete-account` | Delete account and all data |
| POST | `/api/session/create` | Create session |
| GET | `/api/session/all` · `/api/session/{id}` | List / get (with questions) |
| DELETE | `/api/session/{id}` | Delete session |
| POST | `/api/question/add` | Add custom question |
| PATCH | `/api/question/pin` · `/api/question/read` | Toggle pin / read |
| POST | `/api/ai/generate-questions` | AI question generation |
| POST | `/api/ai/explain` | AI explanation |
| POST | `/api/ai/generate-quiz` · `/api/ai/evaluate-quiz` | MCQ quiz + scoring |
| POST | `/api/ai/evaluate-test` | AI grading of free-text answers (0–10) |
| POST | `/api/ai/generate-from-resume` | PDF resume → new session (multipart) |

## Deploying

Any platform that runs Python works (Render, Railway, Fly.io, a VPS):
start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, set the env vars above.
Because the frontend is served by the same app there are no CORS or API-URL settings to manage.
For production prefer PostgreSQL over SQLite if you need multiple instances.

## Push to GitHub

```bash
git init
git add .
git commit -m "Interview Prep AI - Python/FastAPI version"
git branch -M main
git remote add origin https://github.com/<your-username>/interview-prep-ai-python.git
git push -u origin main
```
`.env` and the local database are in `.gitignore`, so your secrets are never pushed.

## License
MIT
