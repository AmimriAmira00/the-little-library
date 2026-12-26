"""REST endpoints for external catalogue search and librarian import."""

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_catalog_service
from app.schemas.book import BookRead
from app.schemas.catalog import CatalogImportRequest, CatalogSearchResponse
from app.services.catalog_service import CatalogService

router = APIRouter(prefix="/catalog", tags=["catalog"])


@router.get("/search", response_model=CatalogSearchResponse)
async def search_catalog(
    q: str = Query(default=""),
    provider: str = Query(default="all"),
    limit: int = Query(default=12, ge=1, le=30),
    service: CatalogService = Depends(get_catalog_service),
) -> CatalogSearchResponse:
    return await service.search(q, provider, limit)


@router.post("/import", response_model=BookRead, status_code=201)
async def import_edition(
    payload: CatalogImportRequest, service: CatalogService = Depends(get_catalog_service)
) -> BookRead:
    return BookRead.model_validate(await service.import_edition(payload.edition))
