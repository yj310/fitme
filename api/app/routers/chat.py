"""/chat (SSE) and /chat/latest (F05–F07, F09)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints, model_validator

from app.agent import service
from app.deps import Ctx, get_ctx

router = APIRouter(tags=["chat"])


class Answer(BaseModel):
    ask_id: str
    value: str = Field(max_length=100)


class ChatReq(BaseModel):
    conversation_id: str | None = None
    message: str = Field("", max_length=1000)
    answer: Answer | None = None


@router.post("/chat")
async def chat(body: ChatReq, ctx: Ctx = Depends(get_ctx)):
    stream = service.chat_stream(ctx, body.conversation_id, body.message,
                                 body.answer.model_dump() if body.answer else None)
    return StreamingResponse(stream, media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/chat/latest")
async def latest(ctx: Ctx = Depends(get_ctx)):
    return await service.latest_chat(ctx)


@router.get("/chat/conversations")
async def conversations(
    q: Annotated[str | None, Query(max_length=60)] = None,
    before: datetime | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 30,
    saved: bool = False,
    ctx: Ctx = Depends(get_ctx),
):
    """Chat list: `q` title search, `before` = previous page's `next_before`, `saved` = has a saved outfit."""
    return await service.list_chats(ctx, q=q, before=before, limit=limit, saved=saved)


@router.get("/chat/conversations/{cid}")
async def conversation(cid: UUID, ctx: Ctx = Depends(get_ctx)):
    return await service.open_chat(ctx, str(cid))


ChatTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class ChatPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: ChatTitle | None = None
    pinned: StrictBool | None = None

    @model_validator(mode="after")
    def _something(self) -> ChatPatch:
        if self.title is None and self.pinned is None:
            raise ValueError("title or pinned is required")
        return self


@router.patch("/chat/conversations/{cid}")
async def update_conversation(cid: UUID, body: ChatPatch, ctx: Ctx = Depends(get_ctx)):
    return await service.update_chat(ctx, str(cid), body.title, body.pinned)


@router.delete("/chat/conversations/{cid}", status_code=204)
async def delete_conversation(cid: UUID, ctx: Ctx = Depends(get_ctx)):
    await service.delete_chat(ctx, str(cid))
    return Response(status_code=204)
