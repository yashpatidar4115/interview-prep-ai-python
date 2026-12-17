"""All Groq / LLM interaction lives here."""
import json
import re

from fastapi import HTTPException
from groq import Groq

from .config import GROQ_API_KEY, GROQ_MODEL

_client: Groq | None = None


def _get_client() -> Groq:
    global _client
    if not GROQ_API_KEY:
        raise HTTPException(500, "GROQ_API_KEY is not configured on the server")
    if _client is None:
        _client = Groq(api_key=GROQ_API_KEY)
    return _client


def chat(prompt: str, temperature: float | None = None) -> str:
    kwargs = {"messages": [{"role": "user", "content": prompt}], "model": GROQ_MODEL}
    if temperature is not None:
        kwargs["temperature"] = temperature
    try:
        completion = _get_client().chat.completions.create(**kwargs)
    except HTTPException:
        raise
    except Exception as e:  # network / auth / rate limit
        raise HTTPException(500, f"AI request failed: {e}")
    return completion.choices[0].message.content or ""


def clean_json(text: str):
    """Strip <think> blocks / markdown fences and parse the first JSON value found."""
    text = re.sub(r"<think>[\s\S]*?</think>", "", text, flags=re.I)
    text = re.sub(r"```json|```", "", text).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        for opener, closer in (("[", "]"), ("{", "}")):
            s, e = text.find(opener), text.rfind(closer)
            if s != -1 and e > s:
                try:
                    return json.loads(text[s:e + 1])
                except json.JSONDecodeError:
                    pass
        raise ValueError("invalid json")


def difficulty_detail(difficulty: str) -> str:
    d = difficulty.lower()
    if d == "easy":
        return ("EASY LEVEL: Focus strictly on basic concepts, syntax, fundamental definitions, and core "
                "principles. Questions MUST be simple, clear, and easy to answer for a beginner. Avoid "
                "complex scenarios or deep architecture.")
    if d == "hard":
        return ("HARD LEVEL: Focus strictly on complex internal mechanisms, advanced system architecture, "
                "low-level optimization, memory management, tricky edge cases, and high-concurrency "
                "scenarios. Questions MUST be highly challenging.")
    return ("MEDIUM LEVEL: Focus on practical application, real-world code implementation, API design, "
            "common design patterns, and standard debugging scenarios.")


def experience_detail(years: int) -> str:
    if years <= 1:
        return (f"FOR {years} YEARS EXPERIENCE (Entry Level / Junior): Tailor questions specifically for "
                "beginner developers. Focus on foundational understanding and basic coding logic.")
    if years <= 4:
        return (f"FOR {years} YEARS EXPERIENCE (Mid Level): Tailor questions specifically for mid-level "
                "developers. Focus on hands-on project experience, framework features, database queries, "
                "and clean code practices.")
    return (f"FOR {years} YEARS EXPERIENCE (Senior / Lead): Tailor questions specifically for senior "
            "engineers. Focus on high-level system architecture, microservices, scalability, security "
            "trade-offs, and tech lead decision-making.")
