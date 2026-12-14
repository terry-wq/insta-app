"""Initial InstaVault Local database schema.

Revision ID: 0001_initial_schema
Revises: 
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "admin_users",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("username", sa.String(length=64), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
    )
    op.create_index("ix_admin_users_username", "admin_users", ["username"], unique=True)

    op.create_table(
        "instagram_accounts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("username", sa.String(length=128), nullable=False),
        sa.Column("ig_user_id", sa.String(length=64), nullable=True),
        sa.Column("encrypted_password", sa.Text(), nullable=False),
        sa.Column("encrypted_session_blob", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="disconnected"),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("last_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
    )
    op.create_index("ix_instagram_accounts_username", "instagram_accounts", ["username"], unique=True)

    op.create_table(
        "bot_settings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("bot_enabled", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("interval_hours", sa.Float(), nullable=False, server_default=sa.text("4.0")),
        sa.Column("download_stories", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("download_posts", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("download_reels", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("min_delay_seconds", sa.Integer(), nullable=False, server_default=sa.text("4")),
        sa.Column("max_delay_seconds", sa.Integer(), nullable=False, server_default=sa.text("12")),
        sa.Column("max_posts_per_user", sa.Integer(), nullable=False, server_default=sa.text("12")),
        sa.Column("target_usernames", sa.JSON(), nullable=False),
        sa.Column("exclude_usernames", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "tracked_users",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("ig_user_id", sa.String(length=64), nullable=False),
        sa.Column("username", sa.String(length=128), nullable=False),
        sa.Column("full_name", sa.String(length=255), nullable=True),
        sa.Column("avatar_rel_path", sa.String(length=512), nullable=True),
        sa.Column("last_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_media_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("ig_user_id"),
        sa.UniqueConstraint("username"),
    )
    op.create_index("ix_tracked_users_ig_user_id", "tracked_users", ["ig_user_id"], unique=True)
    op.create_index("ix_tracked_users_username", "tracked_users", ["username"], unique=True)

    op.create_table(
        "media_items",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("ig_media_id", sa.String(length=128), nullable=False),
        sa.Column("ig_parent_pk", sa.String(length=64), nullable=False),
        sa.Column("ig_code", sa.String(length=64), nullable=True),
        sa.Column("tracked_user_id", sa.Integer(), nullable=False),
        sa.Column("username", sa.String(length=128), nullable=False),
        sa.Column("source_type", sa.String(length=16), nullable=False),
        sa.Column("media_type", sa.String(length=16), nullable=False),
        sa.Column("file_rel_path", sa.String(length=512), nullable=False),
        sa.Column("file_size_bytes", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("mime_type", sa.String(length=64), nullable=False),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column("duration_seconds", sa.Float(), nullable=True),
        sa.Column("caption", sa.Text(), nullable=True),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("downloaded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_favorite", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.ForeignKeyConstraint(["tracked_user_id"], ["tracked_users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("ig_media_id"),
        sa.UniqueConstraint("file_rel_path"),
    )
    op.create_index("ix_media_items_ig_media_id", "media_items", ["ig_media_id"], unique=True)
    op.create_index("ix_media_items_ig_parent_pk", "media_items", ["ig_parent_pk"], unique=False)
    op.create_index("ix_media_items_username", "media_items", ["username"], unique=False)
    op.create_index("ix_media_items_source_type", "media_items", ["source_type"], unique=False)
    op.create_index("ix_media_items_media_type", "media_items", ["media_type"], unique=False)
    op.create_index("ix_media_items_taken_at", "media_items", ["taken_at"], unique=False)
    op.create_index("ix_media_items_downloaded_at", "media_items", ["downloaded_at"], unique=False)
    op.create_index("ix_media_items_is_favorite", "media_items", ["is_favorite"], unique=False)

    op.create_table(
        "activity_logs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("level", sa.String(length=16), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_activity_logs_level", "activity_logs", ["level"], unique=False)
    op.create_index("ix_activity_logs_created_at", "activity_logs", ["created_at"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_activity_logs_created_at", table_name="activity_logs")
    op.drop_index("ix_activity_logs_level", table_name="activity_logs")
    op.drop_table("activity_logs")

    op.drop_index("ix_media_items_is_favorite", table_name="media_items")
    op.drop_index("ix_media_items_downloaded_at", table_name="media_items")
    op.drop_index("ix_media_items_taken_at", table_name="media_items")
    op.drop_index("ix_media_items_media_type", table_name="media_items")
    op.drop_index("ix_media_items_source_type", table_name="media_items")
    op.drop_index("ix_media_items_username", table_name="media_items")
    op.drop_index("ix_media_items_ig_parent_pk", table_name="media_items")
    op.drop_index("ix_media_items_ig_media_id", table_name="media_items")
    op.drop_table("media_items")

    op.drop_index("ix_tracked_users_username", table_name="tracked_users")
    op.drop_index("ix_tracked_users_ig_user_id", table_name="tracked_users")
    op.drop_table("tracked_users")

    op.drop_table("bot_settings")

    op.drop_index("ix_instagram_accounts_username", table_name="instagram_accounts")
    op.drop_table("instagram_accounts")

    op.drop_index("ix_admin_users_username", table_name="admin_users")
    op.drop_table("admin_users")
