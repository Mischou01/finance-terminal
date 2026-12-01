from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from ..models import ScreenResult, SectorDetail, SectorSummary
from ..providers import yahoo

router = APIRouter(prefix="/api", tags=["sectors"])


@router.get("/sectors", response_model=list[SectorSummary])
def list_sectors() -> list[SectorSummary]:
    return yahoo.list_sectors()


@router.get("/sectors/{key}", response_model=SectorDetail)
def get_sector(key: str) -> SectorDetail:
    if key not in yahoo.SECTOR_KEYS:
        raise HTTPException(404, f"unknown sector '{key}'")
    return yahoo.get_sector(key)


@router.get("/sectors/{key}/etfs", response_model=ScreenResult)
def sector_etfs(key: str, size: int = Query(25, ge=1, le=250)) -> ScreenResult:
    """ETFs categorised under this sector, largest first."""
    if key not in yahoo.SECTOR_KEYS:
        raise HTTPException(404, f"unknown sector '{key}'")
    return yahoo.sector_etfs(key, size=size)


@router.get("/sectors/{key}/browse", response_model=ScreenResult)
def browse_sector(
    key: str,
    kind: Literal["stocks", "etfs"] = "stocks",
    q: str = Query("", max_length=64),
    sort: str = Query("", pattern="^[a-z]*$"),
    size: int = Query(100, ge=1, le=250),
    offset: int = Query(0, ge=0),
) -> ScreenResult:
    """The sector's whole universe, searchable -- not just the fifty the sector
    document happens to name."""
    if key not in yahoo.SECTOR_KEYS:
        raise HTTPException(404, f"unknown sector '{key}'")
    if sort and sort not in yahoo.BROWSE_SORTS:
        raise HTTPException(400, f"unknown sort '{sort}'")
    return yahoo.browse_sector(key, kind=kind, q=q, sort=sort, size=size, offset=offset)


@router.get("/industries/{key}", response_model=SectorDetail)
def get_industry(key: str) -> SectorDetail:
    try:
        return yahoo.get_industry(key)
    except Exception as exc:
        raise HTTPException(404, f"unknown industry '{key}': {exc}") from exc
