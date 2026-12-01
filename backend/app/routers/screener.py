from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..models import ScreenResult
from ..providers import yahoo

router = APIRouter(prefix="/api", tags=["screener"])


class ScreenRequest(BaseModel):
    query: dict[str, Any] = Field(..., description="Yahoo query tree: {operator, operands}")
    quote_type: Literal["EQUITY", "ETF", "MUTUALFUND"] = "EQUITY"
    sort_field: str = "percentchange"
    sort_type: Literal["ASC", "DESC"] = "DESC"
    size: int = Field(50, ge=1, le=250)
    offset: int = Field(0, ge=0)


@router.get("/screen/predefined")
def list_predefined() -> dict[str, list[str]]:
    return {"names": yahoo.PREDEFINED_NAMES}


@router.get("/screen/predefined/{name}", response_model=ScreenResult)
def predefined(
    name: str, size: int = Query(25, ge=1, le=250), offset: int = Query(0, ge=0)
) -> ScreenResult:
    try:
        return yahoo.predefined_screen(name, size=size, offset=offset)
    except KeyError:
        raise HTTPException(404, f"unknown screen '{name}'") from None


@router.post("/screen", response_model=ScreenResult)
def custom(req: ScreenRequest) -> ScreenResult:
    return yahoo.custom_screen(
        req.query,
        quote_type=req.quote_type,
        sort_field=req.sort_field,
        sort_type=req.sort_type,
        size=req.size,
        offset=req.offset,
    )
