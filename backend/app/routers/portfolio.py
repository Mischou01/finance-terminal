from datetime import date
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from .. import benchmark, portfolio, store
from ..providers import yahoo

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])


class NewLot(BaseModel):
    symbol: str = Field(..., pattern=r"^[A-Za-z0-9.^=\-]{1,20}$")
    shares: float = Field(..., gt=0)
    cost: float = Field(..., ge=0, description="total paid in the base currency, fees included")
    bought_on: Optional[date] = None
    note: Optional[str] = Field(None, max_length=200)


@router.get("")
def snapshot() -> dict:
    return portfolio.snapshot()


@router.get("/benchmark")
def compare(symbol: str = Query("VWCE.DE", pattern=r"^[A-Za-z0-9.^=\-]{1,20}$")) -> dict:
    """Dated purchases against the same money in ``symbol`` on the same days."""
    symbol = symbol.strip().upper()
    try:
        return benchmark.snapshot(symbol)
    except LookupError:
        raise HTTPException(
            400,
            {"message": f"No usable price history for '{symbol}'", "suggestions": portfolio.suggest(symbol)},
        ) from None


@router.post("/lots")
def add_lot(body: NewLot) -> dict:
    symbol = body.symbol.strip().upper()
    # A typo would otherwise sit in the portfolio as an unpriceable row forever.
    if symbol not in yahoo.quote_map([symbol]):
        raise HTTPException(
            400,
            {"message": f"Yahoo has no quote for '{symbol}'", "suggestions": portfolio.suggest(symbol)},
        )
    lot_id = store.add_lot(
        symbol, body.shares, body.cost, body.bought_on.isoformat() if body.bought_on else None, body.note
    )
    return {"id": lot_id}


@router.delete("/lots/{lot_id}")
def delete_lot(lot_id: int) -> dict:
    if not store.delete_lot(lot_id):
        raise HTTPException(404, "no such lot")
    return {"deleted": lot_id}
