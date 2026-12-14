from __future__ import annotations

import asyncio
from typing import Optional

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import authenticate_websocket, get_current_user
from app.db.models import ActivityLog, AdminUser
from app.db.session import get_db
from app.schemas.logs import ActivityLogListResponse, ActivityLogResponse
from app.utils.logger import log_manager

router = APIRouter(prefix="/logs", tags=["Logs"])


@router.get("", response_model=ActivityLogListResponse)
async def get_logs(
    limit: int = Query(default=100, ge=1, le=500),
    level: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ActivityLogListResponse:
    filters = []
    if level:
        filters.append(ActivityLog.level == level.upper())
    if category:
        filters.append(ActivityLog.category == category.lower())

    total_res = await db.execute(select(func.count(ActivityLog.id)).where(*filters))
    total = int(total_res.scalar_one() or 0)

    stmt = (
        select(ActivityLog)
        .where(*filters)
        .order_by(ActivityLog.id.desc())
        .limit(limit)
    )
    rows = list((await db.execute(stmt)).scalars().all())
    rows.reverse()

    return ActivityLogListResponse(
        items=[ActivityLogResponse.model_validate(r) for r in rows],
        total=total,
    )


@router.delete("")
async def clear_logs(
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    await db.execute(delete(ActivityLog))
    await db.commit()
    return {"cleared": True}


@router.websocket("/ws")
async def stream_logs_ws(websocket: WebSocket) -> None:
    user = await authenticate_websocket(websocket)
    if user is None:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    await websocket.accept()
    queue = log_manager.subscribe()
    try:
        # Send recent buffered logs immediately so console has context
        for event in log_manager.get_recent_buffer():
            await websocket.send_json({"type": "log", "data": event})

        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=25.0)
                await websocket.send_json({"type": "log", "data": event})
            except asyncio.TimeoutError:
                await websocket.send_json({"type": "ping"})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        log_manager.unsubscribe(queue)
