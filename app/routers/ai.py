import json
import random
from io import BytesIO

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession

from .. import ai_service as ai
from ..database import get_db
from ..deps import get_current_user
from ..models import User, Session, Question
from .questions import get_owned_question
from .sessions import get_owned_session

router = APIRouter(prefix="/api/ai", tags=["ai"])


class GenerateIn(BaseModel):
    role: str | None = None
    experience: str | int | float | None = None
    sessionId: str | None = None
    numberOfQuestions: int = 5


class ExplainIn(BaseModel):
    questionId: str | None = None


class QuizIn(BaseModel):
    sessionId: str | None = None
    numberOfQuestions: int | None = None


class QuizAnswer(BaseModel):
    questionId: str
    selectedIndex: int = -1
    correctIndex: int = -1
    selectedOption: str = ""
    correctOption: str = ""


class EvaluateQuizIn(BaseModel):
    sessionId: str | None = None
    quizAnswers: list[QuizAnswer] | None = None


class TestAnswer(BaseModel):
    questionId: str
    userAnswer: str = ""


class EvaluateTestIn(BaseModel):
    sessionId: str | None = None
    answers: list[TestAnswer] | None = None


def _years(value) -> int:
    try:
        return int(float(str(value).split()[0]))
    except (ValueError, IndexError):
        return 0


@router.post("/generate-questions", status_code=201)
def generate_questions(body: GenerateIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.role or body.experience is None or not body.sessionId:
        raise HTTPException(400, "role, experience, sessionId are required")
    session = get_owned_session(db, body.sessionId, user)
    n = max(1, min(body.numberOfQuestions, 30))

    existing = [q.question for q in session.questions][-15:]
    exclude = ""
    if existing:
        exclude = ("\nCRITICAL UNIQUENESS REQUIREMENT:\nThe following questions have ALREADY been asked in this "
                   "session. You MUST NOT repeat, paraphrase, or ask anything similar to these:\n- "
                   + "\n- ".join(existing)
                   + f"\n\nGenerate COMPLETELY NEW, DIFFERENT, FRESH AND UNIQUE questions that cover different "
                     f"topics/aspects of {body.role}.")

    difficulty = session.difficulty or "Medium"
    years = _years(body.experience)
    prompt = f"""You are an expert technical interviewer. Generate exactly {n} technical interview questions for a candidate applying for a {body.role} position.

STRICT DIFFICULTY LEVEL: {difficulty.upper()}
Guidance: {ai.difficulty_detail(difficulty)}

STRICT EXPERIENCE LEVEL: {body.experience} YEARS
Guidance: {ai.experience_detail(years)}
{exclude}

CRITICAL RULES:
1. Make sure questions match the EXACT difficulty ({difficulty}) and experience level ({body.experience} years).
2. For Easy difficulty or 0-1 years exp, questions MUST be straightforward and accessible.
3. For Hard difficulty or 5+ years exp, questions MUST be challenging and deep.
4. Ensure every single question generated is FRESH, UNPRECEDENTED and DIFFERENT from previous questions.
5. Return ONLY a valid JSON array with no markdown formatting.
Format:
[
  {{
    "question": "Clear question text matching difficulty and experience",
    "answer": "Accurate and clear answer text"
  }}
]"""
    text = ai.chat(prompt, temperature=0.85)
    try:
        data = ai.clean_json(text)
        assert isinstance(data, list)
    except Exception:
        raise HTTPException(500, "AI returned an invalid response. Please try again.")

    saved = []
    for item in data:
        if not isinstance(item, dict) or not item.get("question"):
            continue
        q = Question(session_id=session.id, question=str(item["question"]), answer=str(item.get("answer", "")))
        db.add(q)
        saved.append(q)
    db.commit()
    return {"message": f"{len(saved)} questions generated", "questions": [q.to_dict() for q in saved]}


@router.post("/explain")
def explain_question(body: ExplainIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    q = get_owned_question(db, body.questionId, user)
    prompt = (f"Explain this interview question in detail. Question: {q.question} Answer: {q.answer} "
              "Cover why it is asked, key concepts, and tips to answer confidently.")
    explanation = ai.chat(prompt)
    q.explanation = explanation
    db.commit()
    return {"explanation": explanation, "question": q.to_dict()}


@router.post("/generate-quiz")
def generate_quiz(body: QuizIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.sessionId:
        raise HTTPException(400, "Valid sessionId is required")
    session = get_owned_session(db, body.sessionId, user)
    questions = list(session.questions)
    if not questions:
        raise HTTPException(400, "No questions in this session")
    random.shuffle(questions)
    if body.numberOfQuestions and body.numberOfQuestions < len(questions):
        questions = questions[: body.numberOfQuestions]
    payload = [{"questionId": q.id, "question": q.question, "correctAnswer": q.answer} for q in questions]

    prompt = f"""You are a quiz generator for technical interviews. For each question below, generate 4 multiple-choice options where exactly 1 is correct. The correct option must be based on the provided correct answer. The 3 wrong options should be plausible but clearly incorrect to someone who knows the topic.

IMPORTANT RULES:
- Return ONLY a valid JSON array with no markdown
- Each item must have: questionId, options (array of 4 strings), correctIndex (0-3 indicating which option is correct)
- Shuffle the correct answer position randomly (don't always put it first)
- Make options concise (1-2 sentences max each)
- Wrong options should be believable but wrong

Questions:
{json.dumps(payload, indent=2)}

Return format: [{{"questionId": "id", "options": ["option A", "option B", "option C", "option D"], "correctIndex": 2}}]"""
    try:
        data = ai.clean_json(ai.chat(prompt))
        assert isinstance(data, list)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(500, "AI returned an invalid quiz response. Please try again.")

    by_id = {p["questionId"]: p for p in payload}
    quiz = []
    for item in data:
        orig = by_id.get(item.get("questionId"))
        opts = item.get("options")
        if not orig or not isinstance(opts, list) or len(opts) < 2:
            continue
        idx = item.get("correctIndex", 0)
        quiz.append({"questionId": orig["questionId"], "question": orig["question"],
                     "options": opts, "correctIndex": idx if isinstance(idx, int) and 0 <= idx < len(opts) else 0})
    if not quiz:
        raise HTTPException(500, "AI returned an invalid quiz response. Please try again.")
    return {"quiz": quiz, "totalQuestions": len(quiz)}


@router.post("/evaluate-quiz")
def evaluate_quiz(body: EvaluateQuizIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.sessionId or body.quizAnswers is None:
        raise HTTPException(400, "sessionId and quizAnswers array are required")
    session = get_owned_session(db, body.sessionId, user)
    qmap = {q.id: q for q in session.questions}
    results, correct = [], 0
    for qa in body.quizAnswers:
        q = qmap.get(qa.questionId)
        ok = qa.selectedIndex == qa.correctIndex and qa.selectedIndex >= 0
        correct += ok
        results.append({
            "questionId": qa.questionId, "question": q.question if q else "",
            "correctAnswer": q.answer if q else "", "selectedIndex": qa.selectedIndex,
            "correctIndex": qa.correctIndex, "selectedOption": qa.selectedOption,
            "correctOption": qa.correctOption, "isCorrect": ok,
        })
    total = len(results)
    return {"correctCount": correct, "totalQuestions": total,
            "percentage": round(correct / total * 100) if total else 0, "results": results}


@router.post("/evaluate-test")
def evaluate_test(body: EvaluateTestIn, user: User = Depends(get_current_user), db: DBSession = Depends(get_db)):
    if not body.sessionId or body.answers is None:
        raise HTTPException(400, "sessionId and answers array are required")
    session = get_owned_session(db, body.sessionId, user)
    qmap = {q.id: q for q in session.questions}
    items = [{"questionId": a.questionId, "question": qmap[a.questionId].question if a.questionId in qmap else "",
              "correctAnswer": qmap[a.questionId].answer if a.questionId in qmap else "",
              "userAnswer": a.userAnswer or "(no answer provided)"} for a in body.answers]
    prompt = ('You are an interview answer evaluator. Evaluate each user answer by comparing it to the correct '
              'answer. For each question, provide a score from 0 to 10 and brief feedback (1-2 sentences). Be '
              'fair - partial answers deserve partial credit. Return ONLY a valid JSON array with no markdown: '
              '[{"questionId": "id", "score": 8, "feedback": "Good explanation but missed X concept"}]\n\n'
              f"Questions to evaluate:\n{json.dumps(items, indent=2)}")
    try:
        results = ai.clean_json(ai.chat(prompt))
        assert isinstance(results, list)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(500, "AI returned an invalid evaluation. Please try again.")
    by_id = {i["questionId"]: i for i in items}
    total = sum(int(r.get("score", 0) or 0) for r in results)
    max_score = len(results) * 10
    enriched = []
    for r in results:
        o = by_id.get(r.get("questionId"), {})
        enriched.append({**r, "question": o.get("question", ""), "correctAnswer": o.get("correctAnswer", ""),
                         "userAnswer": o.get("userAnswer", "")})
    return {"totalScore": total, "maxScore": max_score,
            "percentage": round(total / max_score * 100) if max_score else 0,
            "totalQuestions": len(results), "results": enriched}


@router.post("/generate-from-resume", status_code=201)
def generate_from_resume(
    resume: UploadFile = File(...),
    role: str = Form("Software Developer"),
    numberOfQuestions: int = Form(10),
    difficulty: str = Form("Medium"),
    user: User = Depends(get_current_user),
    db: DBSession = Depends(get_db),
):
    from pypdf import PdfReader

    if resume.content_type != "application/pdf" and not (resume.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Only PDF files are allowed")
    data = resume.file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(400, "File too large. Max 5MB.")
    try:
        text = "\n".join((p.extract_text() or "") for p in PdfReader(BytesIO(data)).pages)
    except Exception:
        raise HTTPException(400, "Could not read this PDF. Please upload a valid file.")
    if len(text.strip()) < 50:
        raise HTTPException(400, "Could not extract enough text from the resume. Please upload a valid PDF.")

    difficulty = difficulty if difficulty in ("Easy", "Medium", "Hard") else "Medium"
    role = role.strip() or "Software Developer"
    n = max(1, min(numberOfQuestions, 30))

    extract_prompt = ("Analyze this resume and extract: the candidate's name, top skills, experience level "
                      "(years), and key technologies. Return ONLY valid JSON with no markdown:\n"
                      '{"name": "...", "skills": ["skill1", "skill2"], "experience": "X years", '
                      '"technologies": ["tech1", "tech2"], "summary": "brief 1-line summary"}\n\n'
                      f"Resume text:\n{text[:3000]}")
    try:
        profile = ai.clean_json(ai.chat(extract_prompt))
        assert isinstance(profile, dict)
    except HTTPException:
        raise
    except Exception:
        profile = {"name": "Candidate", "skills": [], "experience": "Unknown", "technologies": [],
                   "summary": "Resume analyzed"}

    exp_num = _years(profile.get("experience"))
    q_prompt = f"""Based on this candidate's resume, generate {n} targeted {difficulty}-level interview questions for a {role} position.

Candidate Profile:
- Skills: {", ".join(map(str, profile.get("skills") or []))}
- Technologies: {", ".join(map(str, profile.get("technologies") or []))}
- Experience: {profile.get("experience", "Not specified")} ({ai.experience_detail(exp_num)})

STRICT REQUIREMENTS:
1. Questions MUST strictly match the {difficulty.upper()} difficulty level.
2. Questions MUST strictly match their experience level ({profile.get("experience", "Not specified")}).
3. Test their claimed skills and technologies for the {role} role.
4. Provide a mix of technical and scenario-based questions matching this level.

Return ONLY a valid JSON array with no markdown: [{{"question": "...", "answer": "..."}}]"""
    try:
        items = ai.clean_json(ai.chat(q_prompt))
        assert isinstance(items, list)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(500, "AI returned an invalid response. Please try again.")

    session = Session(user_id=user.id, role=role, experience=str(exp_num), difficulty=difficulty,
                      description=f"Resume-based: {profile.get('summary') or 'Questions generated from uploaded resume'}")
    db.add(session)
    db.flush()
    saved = []
    for it in items:
        if isinstance(it, dict) and it.get("question"):
            q = Question(session_id=session.id, question=str(it["question"]), answer=str(it.get("answer", "")))
            db.add(q)
            saved.append(q)
    db.commit()
    return {"message": f"{len(saved)} questions generated from your resume!", "session": session.to_dict(),
            "profile": profile, "questions": [q.to_dict() for q in saved]}
