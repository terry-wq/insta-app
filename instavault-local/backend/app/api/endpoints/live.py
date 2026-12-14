from __future__ import annotations

from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.models import AdminUser, MediaItem
from app.db.session import get_db
from app.schemas.instagram import (
    InspectUrlRequest,
    LiveFollowingUser,
    LiveHighlightDetail,
    LiveHighlightItem,
    LiveHighlightSummary,
    LivePostItem,
    LivePostResource,
    LiveProfileLookupResponse,
    LiveStoryItem,
    SaveByUrlRequest,
    SaveHighlightRequest,
    SaveLivePostRequest,
    SaveLiveStoryRequest,
    SavePostResult,
)
from app.schemas.media import MediaItemResponse
from app.services.downloader import downloader_service
from app.services.ig_client import ig_service
from app.utils.files import is_allowed_ig_cdn_url

router = APIRouter(prefix="/live", tags=["Live Viewer"])


def _to_media_response(item: MediaItem) -> MediaItemResponse:
    return MediaItemResponse(
        id=item.id,
        ig_media_id=item.ig_media_id,
        ig_parent_pk=item.ig_parent_pk,
        ig_code=item.ig_code,
        username=item.username,
        source_type=item.source_type,
        media_type=item.media_type,
        file_url=f"/api/v1/media/file/{item.id}",
        file_rel_path=item.file_rel_path,
        file_size_bytes=item.file_size_bytes,
        mime_type=item.mime_type,
        duration_seconds=item.duration_seconds,
        caption=item.caption,
        taken_at=item.taken_at,
        downloaded_at=item.downloaded_at,
        is_favorite=item.is_favorite,
    )


async def _hydrate_live_post(post: dict, db: AsyncSession) -> LivePostItem:
    media_ids = [r["ig_media_id"] for r in post["resources"]]
    saved_res = await db.execute(select(MediaItem.ig_media_id).where(MediaItem.ig_media_id.in_(media_ids)))
    saved_ids = {row[0] for row in saved_res.all()}

    resources: list[LivePostResource] = []
    for r in post["resources"]:
        encoded_media = quote(r["media_url"], safe="")
        thumb = r.get("thumbnail_url")
        encoded_thumb = quote(thumb, safe="") if thumb else None
        resources.append(
            LivePostResource(
                ig_media_id=r["ig_media_id"],
                media_type=r["media_type"],
                media_url=r["media_url"],
                proxy_url=f"/api/v1/live/proxy?url={encoded_media}",
                thumbnail_url=thumb,
                proxy_thumbnail_url=f"/api/v1/live/proxy?url={encoded_thumb}" if encoded_thumb else None,
                duration_seconds=r.get("duration_seconds"),
                already_saved=r["ig_media_id"] in saved_ids,
            )
        )

    return LivePostItem(
        post_pk=post["post_pk"],
        ig_code=post.get("ig_code"),
        username=post["username"],
        user_pk=post["user_pk"],
        avatar_url=post.get("avatar_url"),
        source_type=post["source_type"],
        media_type=post["media_type"],
        caption=post.get("caption"),
        taken_at=post["taken_at"],
        resources=resources,
        already_saved=bool(resources) and all(r.already_saved for r in resources),
    )


@router.get("/following", response_model=list[LiveFollowingUser])
async def get_live_following(
    refresh: bool = Query(default=False),
    _current_user: AdminUser = Depends(get_current_user),
) -> list[LiveFollowingUser]:
    users = await ig_service.get_following(refresh=refresh)
    return [LiveFollowingUser(**u) for u in users]


@router.get("/stories/{user_pk}", response_model=list[LiveStoryItem])
async def get_live_user_stories(
    user_pk: str,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LiveStoryItem]:
    stories = await ig_service.get_user_stories(user_pk)
    if not stories:
        return []

    pks = [s["story_pk"] for s in stories]
    saved_res = await db.execute(select(MediaItem.ig_media_id).where(MediaItem.ig_media_id.in_(pks)))
    saved_ids = {row[0] for row in saved_res.all()}

    items: list[LiveStoryItem] = []
    for s in stories:
        encoded_url = quote(s["media_url"], safe="")
        items.append(
            LiveStoryItem(
                story_pk=s["story_pk"],
                ig_code=s.get("ig_code"),
                username=s["username"],
                user_pk=s["user_pk"],
                media_type=s["media_type"],
                media_url=s["media_url"],
                proxy_url=f"/api/v1/live/proxy?url={encoded_url}",
                thumbnail_url=s.get("thumbnail_url"),
                duration_seconds=s.get("duration_seconds"),
                taken_at=s["taken_at"],
                already_saved=s["story_pk"] in saved_ids,
            )
        )
    return items


@router.get("/proxy")
async def proxy_live_ig_media(
    url: str,
    request: Request,
    _current_user: AdminUser = Depends(get_current_user),
) -> Response:
    """Authenticated SSRF-safe proxy for Instagram CDN media when browser hotlinking is blocked."""
    if not is_allowed_ig_cdn_url(url):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Origen de URL no autorizado.",
        )

    req_headers = {
        "User-Agent": (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 336.0.0.23.90"
        )
    }
    if request.headers.get("range"):
        req_headers["Range"] = request.headers["range"]

    client = httpx.AsyncClient(timeout=30.0, follow_redirects=False)
    upstream = await client.send(client.build_request("GET", url, headers=req_headers), stream=True)

    if upstream.is_redirect and upstream.headers.get("location"):
        redir = upstream.headers["location"]
        await upstream.aclose()
        if not is_allowed_ig_cdn_url(redir):
            await client.aclose()
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Redirección bloqueada.")
        upstream = await client.send(client.build_request("GET", redir, headers=req_headers), stream=True)

    passthrough_headers = {}
    for hdr in ("content-type", "content-length", "content-range", "accept-ranges"):
        if hdr in upstream.headers:
            passthrough_headers[hdr] = upstream.headers[hdr]

    async def _stream() -> object:
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        _stream(),
        status_code=upstream.status_code,
        headers=passthrough_headers,
        media_type=upstream.headers.get("content-type", "application/octet-stream"),
    )


@router.post("/save", response_model=MediaItemResponse)
async def save_live_story_to_server(
    payload: SaveLiveStoryRequest,
    _current_user: AdminUser = Depends(get_current_user),
) -> MediaItemResponse:
    item = await downloader_service.save_live_story(user_pk=payload.user_pk, story_pk=payload.story_pk)
    return _to_media_response(item)


@router.get("/profile", response_model=LiveProfileLookupResponse)
async def lookup_live_profile(
    query: str = Query(min_length=1, max_length=256),
    _current_user: AdminUser = Depends(get_current_user),
) -> LiveProfileLookupResponse:
    profile = await ig_service.lookup_user(query)
    return LiveProfileLookupResponse(**profile)


@router.get("/posts/{user_pk}", response_model=list[LivePostItem])
async def get_live_user_posts(
    user_pk: str,
    amount: int = Query(default=18, ge=1, le=36),
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LivePostItem]:
    posts = await ig_service.get_user_posts_live(user_pk, amount=amount)
    if not posts:
        return []

    all_ids = [r["ig_media_id"] for p in posts for r in p["resources"]]
    saved_res = await db.execute(select(MediaItem.ig_media_id).where(MediaItem.ig_media_id.in_(all_ids)))
    saved_ids = {row[0] for row in saved_res.all()}

    hydrated: list[LivePostItem] = []
    for post in posts:
        resources: list[LivePostResource] = []
        for r in post["resources"]:
            encoded_media = quote(r["media_url"], safe="")
            thumb = r.get("thumbnail_url")
            encoded_thumb = quote(thumb, safe="") if thumb else None
            resources.append(
                LivePostResource(
                    ig_media_id=r["ig_media_id"],
                    media_type=r["media_type"],
                    media_url=r["media_url"],
                    proxy_url=f"/api/v1/live/proxy?url={encoded_media}",
                    thumbnail_url=thumb,
                    proxy_thumbnail_url=f"/api/v1/live/proxy?url={encoded_thumb}" if encoded_thumb else None,
                    duration_seconds=r.get("duration_seconds"),
                    already_saved=r["ig_media_id"] in saved_ids,
                )
            )
        hydrated.append(
            LivePostItem(
                post_pk=post["post_pk"],
                ig_code=post.get("ig_code"),
                username=post["username"],
                user_pk=post["user_pk"],
                avatar_url=post.get("avatar_url"),
                source_type=post["source_type"],
                media_type=post["media_type"],
                caption=post.get("caption"),
                taken_at=post["taken_at"],
                resources=resources,
                already_saved=bool(resources) and all(r.already_saved for r in resources),
            )
        )
    return hydrated


@router.post("/inspect-url", response_model=LivePostItem)
async def inspect_post_by_url(
    payload: InspectUrlRequest,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LivePostItem:
    post = await ig_service.get_media_by_url(payload.url)
    return await _hydrate_live_post(post, db)


@router.post("/save-post", response_model=SavePostResult)
async def save_live_post_to_server(
    payload: SaveLivePostRequest,
    _current_user: AdminUser = Depends(get_current_user),
) -> SavePostResult:
    items, newly_saved, already_existed = await downloader_service.save_live_post(payload.post_pk)
    return SavePostResult(
        saved_items=[_to_media_response(i) for i in items],
        newly_saved_count=newly_saved,
        already_existed_count=already_existed,
    )


@router.post("/save-url", response_model=SavePostResult)
async def save_post_from_url(
    payload: SaveByUrlRequest,
    _current_user: AdminUser = Depends(get_current_user),
) -> SavePostResult:
    items, newly_saved, already_existed = await downloader_service.save_post_by_url(payload.url)
    return SavePostResult(
        saved_items=[_to_media_response(i) for i in items],
        newly_saved_count=newly_saved,
        already_existed_count=already_existed,
    )


@router.get("/highlights/{user_pk}", response_model=list[LiveHighlightSummary])
async def get_live_user_highlights(
    user_pk: str,
    _current_user: AdminUser = Depends(get_current_user),
) -> list[LiveHighlightSummary]:
    highlights = await ig_service.get_user_highlights(user_pk)
    return [
        LiveHighlightSummary(
            highlight_pk=h["highlight_pk"],
            title=h["title"],
            cover_url=h.get("cover_url"),
            proxy_cover_url=(
                f"/api/v1/live/proxy?url={quote(h['cover_url'], safe='')}"
                if h.get("cover_url")
                else None
            ),
            media_count=h["media_count"],
            username=h["username"],
            user_pk=h["user_pk"],
        )
        for h in highlights
    ]


@router.get("/highlight/{highlight_pk}", response_model=LiveHighlightDetail)
async def get_live_highlight_detail(
    highlight_pk: str,
    _current_user: AdminUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LiveHighlightDetail:
    detail = await ig_service.get_highlight_detail(highlight_pk)
    pks = [it["story_pk"] for it in detail["items"]]
    saved_ids: set[str] = set()
    if pks:
        saved_res = await db.execute(select(MediaItem.ig_media_id).where(MediaItem.ig_media_id.in_(pks)))
        saved_ids = {row[0] for row in saved_res.all()}

    items = [
        LiveHighlightItem(
            story_pk=it["story_pk"],
            ig_code=it.get("ig_code"),
            username=it["username"],
            user_pk=it["user_pk"],
            media_type=it["media_type"],
            media_url=it["media_url"],
            proxy_url=f"/api/v1/live/proxy?url={quote(it['media_url'], safe='')}",
            thumbnail_url=it.get("thumbnail_url"),
            duration_seconds=it.get("duration_seconds"),
            taken_at=it["taken_at"],
            already_saved=it["story_pk"] in saved_ids,
        )
        for it in detail["items"]
    ]
    return LiveHighlightDetail(
        highlight_pk=detail["highlight_pk"],
        title=detail["title"],
        username=detail["username"],
        user_pk=detail["user_pk"],
        items=items,
        all_saved=bool(items) and all(i.already_saved for i in items),
    )


@router.post("/save-highlight", response_model=SavePostResult)
async def save_live_highlight_to_server(
    payload: SaveHighlightRequest,
    _current_user: AdminUser = Depends(get_current_user),
) -> SavePostResult:
    items, newly_saved, already_existed = await downloader_service.save_highlight(
        highlight_pk=payload.highlight_pk,
        story_pk=payload.story_pk,
    )
    return SavePostResult(
        saved_items=[_to_media_response(i) for i in items],
        newly_saved_count=newly_saved,
        already_existed_count=already_existed,
    )
