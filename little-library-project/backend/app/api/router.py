"""Collects every route module under the API prefix."""

from fastapi import APIRouter

from app.api.routes import (
    ai,
    assistant,
    auth,
    backup,
    books,
    catalog,
    categories,
    covers,
    health,
    history,
    notebook,
    notebook_uploads,
    personalization,
    preferences,
    search,
    stamps,
    stats,
    sync,
    tags,
)

api_router = APIRouter()
api_router.include_router(ai.router)
api_router.include_router(assistant.router)
api_router.include_router(auth.router)
api_router.include_router(backup.router)
api_router.include_router(health.router)
api_router.include_router(preferences.router)
api_router.include_router(personalization.router)
api_router.include_router(sync.router)
api_router.include_router(books.router)
api_router.include_router(catalog.router)
api_router.include_router(covers.router)
api_router.include_router(notebook.router)
api_router.include_router(notebook_uploads.router)
api_router.include_router(categories.router)
api_router.include_router(tags.router)
api_router.include_router(stamps.router)
api_router.include_router(history.router)
api_router.include_router(stats.router)
api_router.include_router(search.router)
