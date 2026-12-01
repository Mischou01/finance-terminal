from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import store
from ..models import QuoteRow
from ..providers import yahoo

router = APIRouter(prefix="/api/watchlists", tags=["watchlists"])


class NewList(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)


class NewSymbol(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20)
    note: str | None = None


@router.get("")
def all_lists() -> list[dict]:
    return store.list_watchlists()


@router.post("")
def create(body: NewList) -> dict:
    try:
        return {"id": store.create_watchlist(body.name.strip())}
    except Exception as exc:
        raise HTTPException(409, f"a list named '{body.name}' already exists") from exc


@router.delete("/{list_id}")
def remove(list_id: int) -> dict:
    store.delete_watchlist(list_id)
    return {"deleted": list_id}


@router.get("/{list_id}/quotes", response_model=list[QuoteRow])
def quotes(list_id: int) -> list[QuoteRow]:
    lists = {w["id"]: w for w in store.list_watchlists()}
    if list_id not in lists:
        raise HTTPException(404, "no such list")
    return yahoo.quotes(lists[list_id]["symbols"])


@router.post("/{list_id}/symbols")
def add(list_id: int, body: NewSymbol) -> dict:
    store.add_symbol(list_id, body.symbol, body.note)
    return {"added": body.symbol.upper()}


@router.delete("/{list_id}/symbols/{symbol}")
def drop(list_id: int, symbol: str) -> dict:
    store.remove_symbol(list_id, symbol)
    return {"removed": symbol.upper()}
