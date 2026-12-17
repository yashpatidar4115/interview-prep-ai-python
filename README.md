# 🎯 Interview Prep AI

**An AI-powered workspace for structured, role-specific interview preparation.**

Generate tailored questions, get in-depth explanations, take timed mock tests, and track your progress, all in one place.

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-2.0-D71F00)
![Groq](https://img.shields.io/badge/LLM-Groq-F55036)
![License](https://img.shields.io/badge/License-MIT-yellow.svg)



---

## 📖 Overview

**Interview Prep AI** helps candidates prepare for technical interviews with focus instead of guesswork.
Users create a *prep session* for a target role, experience level and difficulty. A large language model then
produces relevant questions with model answers, explains the reasoning behind each question, and turns the
material into timed multiple-choice mock tests. Results are stored so progress can be reviewed over time.

The application is a single deployable Python service: a **FastAPI** REST backend with a lightweight
**vanilla JavaScript** single-page frontend served from the same process. There is no separate frontend build
step and no CORS configuration to maintain.

## ✨ Features

| Area | Capabilities |
|---|---|
| **Prep sessions** | Create sessions by role, years of experience and difficulty (Easy / Medium / Hard); search and filter from the dashboard |
| **AI question generation** | Role-, level- and difficulty-aware questions with model answers; a uniqueness guard prevents repeats within a session, and you can generate more at any time |
| **AI explanations** | On-demand, detailed breakdowns covering why a question is asked, key concepts and answering tips, saved for later review |
| **Study tools** | Pin important questions, mark questions as mastered, filter to pinned only, add your own custom questions |
| **Mock tests** | AI-built four-option multiple-choice quizzes, optional countdown timer (up to 120 minutes), question navigator, scored review with model answers |
| **Resume-based prep** | Upload a PDF resume; skills and experience are extracted and used to generate a personalised session |
| **Progress tracking** | Profile dashboard with statistics, average score, test history and per-test detail view |
| **Account management** | JWT authentication, profile editing, avatar upload, password change, full account deletion |
| **UX** | Responsive layout, polished golden design system, light and dark themes |

## 🧱 Tech Stack

| Layer | Technology |
|---|---|
| Backend framework | FastAPI, Uvicorn |
| Database / ORM | SQLAlchemy 2.0 (SQLite by default; PostgreSQL and MySQL supported via `DATABASE_URL`) |
| Authentication | JSON Web Tokens (PyJWT), bcrypt password hashing |
| AI integration | Groq Python SDK (default model `openai/gpt-oss-120b`, configurable) |
| Document parsing | pypdf |
| Validation | Pydantic v2 |
| Frontend | HTML5, CSS3 , JavaScript |
| Testing | pytest, FastAPI TestClient |
| Packaging | Docker |

## 🏗️ Architecture

```
┌──────────────────────────┐        HTTPS / JSON        ┌───────────────────────────────┐
│  Browser (SPA)           │ ─────────────────────────► │  FastAPI application          │
│  static/index.html       │ ◄───────────────────────── │                               │
│  static/js/app.js        │      Bearer JWT auth       │  routers/  auth · sessions    │
│  static/css/style.css    │                            │            questions · ai     │
└──────────────────────────┘                            │  deps.py   auth dependency    │
                                                        │  models.py SQLAlchemy models  │
                                                        └───────┬───────────────┬───────┘
                                                                │               │
                                                     ┌──────────▼───┐   ┌───────▼────────┐
                                                     │  SQL database│   │  Groq LLM API  │
                                                     │  (SQLite/PG) │   │  ai_service.py │
                                                     └──────────────┘   └────────────────┘
```

**Design notes**

- **Layered structure:** routers handle HTTP, `ai_service.py` isolates every LLM interaction, `models.py` owns persistence, `security.py` and `deps.py` own authentication.
- **Ownership checks:** every session, question and test-result query is scoped to the authenticated user.
- **Resilient AI parsing:** model output is cleaned (reasoning tags, code fences, surrounding prose) before JSON parsing, and malformed responses return a clear, retryable error.
- **Consistent error contract:** all errors are returned as `{ "message": "..." }`.

## 📂 Project Structure

```
interview-prep-ai-python/
├── app/
│   ├── main.py             # Application factory, error handlers, static + SPA routing
│   ├── config.py           # Environment-based configuration
│   ├── database.py         # Engine, session factory, declarative base
│   ├── models.py           # User, Session, Question, TestResult
│   ├── security.py         # Password hashing and JWT helpers
│   ├── deps.py             # Current-user dependency
│   ├── ai_service.py       # Prompt helpers, Groq client, JSON sanitising
│   └── routers/
│       ├── auth.py         # Accounts, profile, stats, test history
│       ├── sessions.py     # Prep session CRUD
│       ├── questions.py    # Custom questions, pin / read toggles
│       └── ai.py           # Generation, explanations, quizzes, resume analysis
├── static/
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js           # Landing, dashboard, session, test mode, profile
├── tests/test_api.py       # End-to-end API tests (LLM mocked)
├── run.py                  # Development entry point
├── Dockerfile
├── requirements.txt
└── .env.example
```

## 🚀 Getting Started

### Prerequisites

- Python **3.10 or newer**
- A free [Groq API key](https://console.groq.com/keys)

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/<your-username>/interview-prep-ai-python.git
cd interview-prep-ai-python

# 2. Create and activate a virtual environment
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Configure environment variables
cp .env.example .env                 # Windows: copy .env.example .env
# Edit .env and add your GROQ_API_KEY and a strong JWT_SECRET

# 5. Start the application
python run.py
```

Open **http://localhost:8000** in your browser. Interactive API documentation is available at
**http://localhost:8000/docs**. Database tables are created automatically on first launch.

### Configuration

| Variable | Description | Default |
|---|---|---|
| `GROQ_API_KEY` | Groq API key (required for AI features) | none |
| `GROQ_MODEL` | Model used for generation and evaluation | `openai/gpt-oss-120b` |
| `JWT_SECRET` | Secret used to sign access tokens. **Use a long random value.** | development placeholder |
| `DATABASE_URL` | SQLAlchemy connection string | `sqlite:///./interview_prep.db` |
| `PORT` | HTTP port | `8000` |

> Restart the server after editing `.env`.

**Using PostgreSQL**

```bash
pip install psycopg2-binary
# .env
DATABASE_URL=postgresql+psycopg2://user:password@localhost:5432/interview_prep
```

### Docker

```bash
docker build -t interview-prep-ai .
docker run -p 8000:8000 --env-file .env interview-prep-ai
```

## 🧪 Testing

The test suite exercises the full user journey (authentication, sessions, question generation, explanations,
quizzes, scoring, history, profile management, cross-user isolation and account deletion) with the LLM mocked,
so it runs offline and deterministically.

```bash
python -m pytest -q
```

## 🔌 API Reference

All endpoints except sign-up and login require the header `Authorization: Bearer <token>`.

### Authentication & Profile

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/signup` | Register a new account |
| POST | `/api/auth/login` | Authenticate and receive a token |
| GET / PUT | `/api/auth/profile` | Read or update name and email |
| PUT / DELETE | `/api/auth/profile-photo` | Set or remove avatar (base64, max 500 KB) |
| PUT | `/api/auth/change-password` | Change password |
| GET | `/api/auth/stats` | Aggregate usage statistics |
| POST | `/api/auth/test-result` | Persist a completed test |
| GET | `/api/auth/test-history` | Recent test summaries |
| GET | `/api/auth/test-result/{id}` | Full detail of one test |
| DELETE | `/api/auth/delete-account` | Permanently delete account and data |

### Sessions & Questions

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/session/create` | Create a prep session |
| GET | `/api/session/all` | List sessions with their questions |
| GET | `/api/session/{id}` | Retrieve one session |
| DELETE | `/api/session/{id}` | Delete a session |
| POST | `/api/question/add` | Add a custom question |
| PATCH | `/api/question/pin` | Toggle pinned state |
| PATCH | `/api/question/read` | Toggle mastered state |

### AI Services

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/ai/generate-questions` | Generate unique questions for a session |
| POST | `/api/ai/explain` | Generate and store a detailed explanation |
| POST | `/api/ai/generate-quiz` | Build a multiple-choice quiz |
| POST | `/api/ai/evaluate-quiz` | Score submitted quiz answers |
| POST | `/api/ai/evaluate-test` | Grade free-text answers on a 0-10 scale with feedback |
| POST | `/api/ai/generate-from-resume` | Create a session from an uploaded PDF resume (multipart) |

## 🔐 Security

- Passwords are hashed with **bcrypt** (cost factor 12); plaintext is never stored.
- Stateless **JWT** authentication with 7-day expiry; the client signs out automatically on token expiry.
- Strict per-user data scoping on every query.
- All user-generated and AI-generated content is HTML-escaped before rendering.
- Uploads are validated (PDF only, 5 MB limit) and processed in memory.
- Secrets are loaded from environment variables; `.env` and local databases are excluded from version control.

## ☁️ Deployment

The service runs anywhere Python or Docker does (Render, Railway, Fly.io, a VPS, and so on).

```bash
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

Set the environment variables listed above. For multi-instance or production workloads, use PostgreSQL rather
than SQLite and set a strong `JWT_SECRET`.

## 🛠️ Troubleshooting

| Symptom | Resolution |
|---|---|
| `Invalid API Key` from the AI service | Verify `GROQ_API_KEY` in `.env` (no quotes or spaces), then restart. Also check that no system-level `GROQ_API_KEY` variable overrides it. |
| `GROQ_API_KEY is not configured` | The `.env` file is missing, misnamed (for example `.env.txt`) or not in the project root. |
| Windows "Application Control policy has blocked this file" | Install SQLAlchemy without its compiled extensions: `set DISABLE_SQLALCHEMY_CEXT=1` then `pip install --no-binary sqlalchemy --no-cache-dir sqlalchemy`. |
| AI returns an invalid response | Retry; occasionally the model output is malformed. |

## 🗺️ Roadmap

- [ ] Free-text answer practice with AI scoring in the UI
- [ ] Spaced-repetition review for pinned questions
- [ ] Export sessions to PDF / Markdown
- [ ] Performance analytics charts over time
- [ ] OAuth sign-in (Google / GitHub)
- [ ] Alembic database migrations

## 🤝 Contributing

Contributions, issues and feature requests are welcome.

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m "Add your feature"`
4. Push the branch: `git push origin feature/your-feature`
5. Open a Pull Request

Please run `python -m pytest -q` before submitting.

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for details.

## 👤 Author

Yash Patidar
GitHub: yashpatidar4115

---


