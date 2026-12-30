"""Optional, database-independent AI provider abstraction (Version 7).

Providers receive only a sanitised prompt and a read-only context string. They
never touch the database, storage or user secrets beyond their env API key, and
they may only return a structured reply plus a whitelisted read-only tool
proposal. All real operations still happen in validated backend services.
"""

import json
import re
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.core.config import Settings

TOOLS = (
    "find_book",
    "find_local_books",
    "show_reading",
    "search_notes",
    "recommend",
    "related",
    "suggest_categories",
    "organize",
    "delete_book_request",
)

SYSTEM_PROMPT = (
    "You are the assistant to a private personal book catalogue. "
    "Reply with ONLY a JSON object: "
    '{"reply": "short friendly message", "tool": {"name": "<tool>", "args": {"query": "<text>"}} or null}. '
    "Allowed tool names: " + ", ".join(TOOLS) + ". "
    "Rules: never invent book titles, authors, notes or ids; never propose writing, "
    "updating or deleting data; use delete_book_request ONLY to ask which book the "
    "reader means (it never deletes anything); keep queries under 200 characters."
)

BUILTIN_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(pattern, re.I), name)
    for pattern, name in [
        (r"\b(my currently reading|currently reading|what am i reading|reading shelf|books? i('m| am) reading)\b", "show_reading"),
        (r"\b(notes?|quotes?|passages?|snippets?|code)\b.*\b(about|on|wrote|written|write|saved|find|search|show|from)\b|\b(find|search|show)\b.*\b(notes?|quotes?|code)\b", "search_notes"),
        (r"\b(recommend|suggest (a |some )?book|what should i read|reading next)\b", "recommend"),
        (r"\b(related|similar (books?|to)|more like)\b", "related"),
        (r"\b(suggest categor|which categor|categor(y|ies) for)\b", "suggest_categories"),
        (r"\b(organi[sz]e|tidy|clean up|group) (my )?(collection|library|shelves?|notes?)\b", "organize"),
        (r"\b(delete|remove|get rid of|erase)\b", "delete_book_request"),
        (r"\b(subject|about|on the topic of|books? (on|about))\b", "find_book"),
        (r"\b(in my (library|collection|shelves?)|already (have|own)|do i have|on my shelves?)\b", "find_local_books"),
        (r"\b(find|look (up|for)|search|get me|add|shelve)\b", "find_book"),
    ]
]


@dataclass
class AiCompletion:
    reply: str
    tool: dict[str, Any] | None
    source: str
    provider: str
    model: str


class AiProvider(Protocol):
    id: str
    label: str
    description: str
    models: list[str]

    @property
    def configured(self) -> bool: ...

    def complete(self, message: str, context: str, model: str) -> AiCompletion: ...


def clean_args(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    result: dict[str, str] = {}
    for key, item in value.items():
        if isinstance(key, str) and isinstance(item, (str, int, float)):
            text = str(item).strip()[:200]
            if text:
                result[key[:40]] = text
    return result


def validate_completion(payload: Any, fallback: str, provider: str, model: str, source: str) -> AiCompletion:
    if not isinstance(payload, dict):
        return AiCompletion(fallback, None, source, provider, model)
    reply = payload.get("reply")
    reply = reply.strip()[:600] if isinstance(reply, str) and reply.strip() else fallback
    tool = payload.get("tool")
    validated: dict[str, Any] | None = None
    if isinstance(tool, dict) and tool.get("name") in TOOLS:
        validated = {"name": tool["name"], "args": clean_args(tool.get("args"))}
    return AiCompletion(reply, validated, source, provider, model)


def builtin_interpret(message: str) -> dict[str, Any] | None:
    """Deterministic tool proposal used when AI is off, offline or unavailable."""
    for pattern, name in BUILTIN_RULES:
        if pattern.search(message):
            args = {"query": " ".join(message.split())[:200]}
            return {"name": name, "args": args}
    return None


class BuiltinProvider:
    id = "builtin"
    label = "Built-in librarian (offline)"
    description = "Deterministic intent matching with no external model or API key."
    models = ["builtin-v1"]

    def __init__(self) -> None:
        self.configured = True

    def complete(self, message: str, context: str, model: str) -> AiCompletion:
        tool = builtin_interpret(message)
        reply = (
            "I can look that up in your library right away."
            if tool and tool["name"] != "delete_book_request"
            else "Tell me which book you mean and I will show its details before removing anything."
            if tool
            else "I can find books, search your notes, recommend something to read, or help organise the collection."
        )
        return AiCompletion(reply, tool, "builtin", self.id, self.models[0])


class OpenAiCompatibleProvider:
    id = "openai_compatible"
    label = "OpenAI-compatible endpoint"
    description = "Connect OpenAI, Ollama, LM Studio, OpenRouter or any compatible model via environment variables."

    def __init__(self, settings: Settings) -> None:
        self.base_url = (getattr(settings, "ai_openai_base_url", "") or "https://api.openai.com/v1").rstrip("/")
        self.api_key = getattr(settings, "ai_openai_api_key", "") or ""
        configured_models = getattr(settings, "ai_openai_models", "") or "gpt-4o-mini,gpt-4o"
        self.models = [m.strip() for m in configured_models.split(",") if m.strip()] or ["gpt-4o-mini"]
        self.configured = bool(self.api_key)

    def complete(self, message: str, context: str, model: str) -> AiCompletion:
        if model not in self.models:
            model = self.models[0]
        try:
            response = httpx.post(
                f"{self.base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
                json={
                    "model": model,
                    "temperature": 0,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": SYSTEM_PROMPT + "\nLibrary context:\n" + context[:6000]},
                        {"role": "user", "content": message[:2000]},
                    ],
                },
                timeout=12.0,
            )
            response.raise_for_status()
            payload = response.json()
            content = payload["choices"][0]["message"]["content"]
            return validate_completion(json.loads(content), "", self.id, model, "ai")
        except Exception:
            fallback = "The AI provider could not answer, so I am using my built-in catalogue lookup instead."
            return AiCompletion(fallback, builtin_interpret(message), "builtin", self.id, model)


class AnthropicProvider:
    id = "anthropic"
    label = "Anthropic Messages"
    description = "Connect Claude models by setting AI_ANTHROPIC_API_KEY in the environment."

    def __init__(self, settings: Settings) -> None:
        self.api_key = getattr(settings, "ai_anthropic_api_key", "") or ""
        configured_models = getattr(settings, "ai_anthropic_models", "") or "claude-3-5-haiku-latest"
        self.models = [m.strip() for m in configured_models.split(",") if m.strip()] or ["claude-3-5-haiku-latest"]
        self.configured = bool(self.api_key)

    def complete(self, message: str, context: str, model: str) -> AiCompletion:
        if model not in self.models:
            model = self.models[0]
        try:
            response = httpx.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": self.api_key,
                    "anthropic-version": "2023-06-01",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model,
                    "max_tokens": 400,
                    "system": SYSTEM_PROMPT + "\nLibrary context:\n" + context[:6000],
                    "messages": [{"role": "user", "content": message[:2000]}],
                },
                timeout=12.0,
            )
            response.raise_for_status()
            payload = response.json()
            content = next(
                (block.get("text", "") for block in payload.get("content", []) if block.get("type") == "text"),
                "",
            )
            return validate_completion(json.loads(content), "", self.id, model, "ai")
        except Exception:
            fallback = "The AI provider could not answer, so I am using my built-in catalogue lookup instead."
            return AiCompletion(fallback, builtin_interpret(message), "builtin", self.id, model)


def provider_registry(settings: Settings) -> dict[str, AiProvider]:
    providers: list[AiProvider] = [
        BuiltinProvider(),
        OpenAiCompatibleProvider(settings),
        AnthropicProvider(settings),
    ]
    return {provider.id: provider for provider in providers}


def describe_providers(settings: Settings, preferences: dict[str, Any]) -> dict[str, Any]:
    registry = provider_registry(settings)
    selected = str(preferences.get("ai_provider") or "builtin")
    if selected not in registry or not registry[selected].configured:
        selected = "builtin"
    selected_model = str(preferences.get("ai_model") or "")
    if selected_model not in registry[selected].models:
        selected_model = registry[selected].models[0]
    return {
        "providers": [
            {
                "id": p.id,
                "label": p.label,
                "description": p.description,
                "models": p.models,
                "configured": p.configured,
                "requires_api_key": p.id != "builtin",
            }
            for p in registry.values()
        ],
        "selected_provider": selected,
        "selected_model": selected_model,
        "ai_enabled": preferences.get("ai_enabled") is True and registry[selected].configured and selected != "builtin",
    }
