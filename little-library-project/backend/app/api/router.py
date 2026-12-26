"""Collects every route module under the API prefix."""

from fastapi import APIRouter

from app.api.routes import books, catalog, covers, health

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(books.router)
api_router.include_router(catalog.router)
api_router.include_router(covers.router)
