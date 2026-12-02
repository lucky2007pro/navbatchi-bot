from typing import List, Dict, Optional, Tuple
from database.db import get_db_connection
from config import DEFAULT_NOTIFY_TIME, DEFAULT_WORK_DAYS

# ==================== GURUHLAR BO'YICHA SO'ROVLAR ====================

async def register_or_update_group(chat_id: int, chat_title: str) -> None:
    """Guruhni bazaga qo'shadi yoki nomini yangilaydi."""
    async with get_db_connection() as conn:
        await conn.execute("""
            INSERT INTO groups (chat_id, chat_title, notify_time, work_days)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(chat_id) DO UPDATE SET
                chat_title = excluded.chat_title
        """, (chat_id, chat_title, DEFAULT_NOTIFY_TIME, DEFAULT_WORK_DAYS))
        await conn.commit()

async def get_group(chat_id: int) -> Optional[dict]:
    """Guruh ma'lumotlarini oladi."""
    async with get_db_connection() as conn:
        async with conn.execute("SELECT * FROM groups WHERE chat_id = ?", (chat_id,)) as cursor:
            row = await cursor.fetchone()
            if row:
                return dict(row)
            return None

async def get_all_active_groups() -> List[dict]:
    """Barcha faol guruhlar ro'yxatini qaytaradi."""
    async with get_db_connection() as conn:
        async with conn.execute("SELECT * FROM groups WHERE is_active = 1") as cursor:
            rows = await cursor.fetchall()
            return [dict(row) for row in rows]

async def update_group_settings(
    chat_id: int,
    notify_time: Optional[str] = None,
    work_days: Optional[str] = None,
    is_active: Optional[int] = None
) -> None:
    """Guruh sozlamalarini yangilaydi."""
    async with get_db_connection() as conn:
        updates = []
        params = []
        if notify_time is not None:
            updates.append("notify_time = ?")
            params.append(notify_time)
        if work_days is not None:
            updates.append("work_days = ?")
            params.append(work_days)
        if is_active is not None:
            updates.append("is_active = ?")
            params.append(is_active)

        if updates:
            params.append(chat_id)
            query = f"UPDATE groups SET {', '.join(updates)} WHERE chat_id = ?"
            await conn.execute(query, tuple(params))
            await conn.commit()

async def update_group_index(chat_id: int, new_index: int, last_date: Optional[str] = None) -> None:
    """Hozirgi navbatchi indeksini va oxirgi bildirishnoma sanasini yangilaydi."""
    async with get_db_connection() as conn:
        if last_date:
            await conn.execute("""
                UPDATE groups SET current_index = ?, last_notified_date = ? WHERE chat_id = ?
            """, (new_index, last_date, chat_id))
        else:
            await conn.execute("""
                UPDATE groups SET current_index = ? WHERE chat_id = ?
            """, (new_index, chat_id))
        await conn.commit()

# ==================== NAVBATCHILAR BO'YICHA SO'ROVLAR ====================

async def set_members(chat_id: int, members: List[Dict[str, str]]) -> None:
    """
    Guruh navbatchilar ro'yxatini yangilaydi.
    members = [{"name": "Ali", "username": "ali"}, ...]
    """
    async with get_db_connection() as conn:
        # Guruh bazada mavjudligini kafolatlaymiz (aks holda bildirishnoma va navbatchi ishlamay qoladi)
        await conn.execute("""
            INSERT OR IGNORE INTO groups (chat_id, chat_title, notify_time, work_days)
            VALUES (?, 'Smart Kvartira', ?, ?)
        """, (chat_id, DEFAULT_NOTIFY_TIME, DEFAULT_WORK_DAYS))

        await conn.execute("DELETE FROM duty_members WHERE chat_id = ?", (chat_id,))
        order_idx = 1
        for m in members:
            raw_name = str(m.get("name") or "").strip()
            raw_username = str(m.get("username") or "").replace("@", "").strip()
            away_from = str(m.get("away_from") or "").strip()
            away_until = str(m.get("away_until") or "").strip()
            if not raw_name and raw_username:
                raw_name = f"@{raw_username}"
            if not raw_name:
                continue
            await conn.execute("""
                INSERT INTO duty_members (chat_id, order_num, name, username, away_from, away_until)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (chat_id, order_idx, raw_name, raw_username, away_from, away_until))
            order_idx += 1

        # Yangi ro'yxat kiritilganda navbatni boshidan boshlash va vaqtinchalik holatlarni tozalash
        await conn.execute("""
            UPDATE groups
            SET current_index = 0,
                last_notified_date = '',
                temp_duty_member_id = NULL,
                temp_duty_type = NULL,
                temp_duty_original_id = NULL
            WHERE chat_id = ?
        """, (chat_id,))
        await conn.execute("""
            UPDATE duty_swap_requests SET status = 'cancelled'
            WHERE chat_id = ? AND status = 'pending'
        """, (chat_id,))
        await conn.execute("DELETE FROM duty_overrides WHERE chat_id = ?", (chat_id,))
        await conn.commit()

async def get_members(chat_id: int) -> List[dict]:
    """Guruh navbatchilar ro'yxatini tartib bilan qaytaradi."""
    async with get_db_connection() as conn:
        async with conn.execute(
            "SELECT * FROM duty_members WHERE chat_id = ? ORDER BY order_num ASC", (chat_id,)
        ) as cursor:
            rows = await cursor.fetchall()
            return [dict(row) for row in rows]

async def clear_members(chat_id: int) -> None:
    """Guruh navbatchilarini o'chiradi."""
    async with get_db_connection() as conn:
        await conn.execute("DELETE FROM duty_members WHERE chat_id = ?", (chat_id,))
        await conn.execute("""
            UPDATE groups
            SET current_index = 0,
                last_notified_date = '',
                temp_duty_member_id = NULL,
                temp_duty_type = NULL,
                temp_duty_original_id = NULL
            WHERE chat_id = ?
        """, (chat_id,))
        await conn.execute("""
            UPDATE duty_swap_requests SET status = 'cancelled'
            WHERE chat_id = ? AND status = 'pending'
        """, (chat_id,))
        await conn.execute("DELETE FROM duty_overrides WHERE chat_id = ?", (chat_id,))
        await conn.commit()

async def reset_schedule_progress(chat_id: int) -> None:
    """Jadvalni 1-o'rindan yangidan boshlaydi va vaqtinchalik navbatlarni tozalaydi."""
    async with get_db_connection() as conn:
        await conn.execute("""
            UPDATE groups
            SET current_index = 0,
                last_notified_date = '',
                temp_duty_member_id = NULL,
                temp_duty_type = NULL,
                temp_duty_original_id = NULL
            WHERE chat_id = ?
        """, (chat_id,))
        await conn.execute("""
            UPDATE duty_swap_requests SET status = 'cancelled'
            WHERE chat_id = ? AND status = 'pending'
        """, (chat_id,))
        await conn.execute("DELETE FROM duty_overrides WHERE chat_id = ?", (chat_id,))
        await conn.commit()

# ==================== VAZIFALAR BO'YICHA SO'ROVLAR ====================

async def set_tasks(chat_id: int, tasks: List[str]) -> None:
    """
    Guruh kunlik vazifalar ro'yxatini yangilaydi.
    tasks = ["1-vazifa", "2-vazifa", ...]
    """
    async with get_db_connection() as conn:
        await conn.execute("DELETE FROM duty_tasks WHERE chat_id = ?", (chat_id,))
        for idx, task in enumerate(tasks, start=1):
            await conn.execute("""
                INSERT INTO duty_tasks (chat_id, order_num, task_text)
                VALUES (?, ?, ?)
            """, (chat_id, idx, task))
        await conn.commit()

async def get_tasks(chat_id: int) -> List[dict]:
    """Guruh vazifalar ro'yxatini tartib bilan qaytaradi."""
    async with get_db_connection() as conn:
        async with conn.execute(
            "SELECT * FROM duty_tasks WHERE chat_id = ? ORDER BY order_num ASC", (chat_id,)
        ) as cursor:
            rows = await cursor.fetchall()
            return [dict(row) for row in rows]

async def clear_tasks(chat_id: int) -> None:
    """Guruh vazifalarini o'chiradi."""
    async with get_db_connection() as conn:
        await conn.execute("DELETE FROM duty_tasks WHERE chat_id = ?", (chat_id,))
        await conn.commit()

# ==================== VAQTINCHALIK NAVBATCHILIK VA ALMASHTIRISH SO'ROVLARI ====================

async def get_member_by_id(member_id: int) -> Optional[dict]:
    """ID bo'yicha navbatchi ma'lumotlarini oladi."""
    async with get_db_connection() as conn:
        async with conn.execute("SELECT * FROM duty_members WHERE id = ?", (member_id,)) as cursor:
            row = await cursor.fetchone()
            return dict(row) if row else None

async def set_temp_duty(chat_id: int, member_id: int, duty_type: str, original_id: int) -> None:
    """
    Bir martalik vaqtinchalik navbatchini belgilaydi.
    duty_type: 'swap' (almashtirish) yoki 'skip' (o'tkazib yuborish).
    """
    async with get_db_connection() as conn:
        await conn.execute("""
            UPDATE groups
            SET temp_duty_member_id = ?, temp_duty_type = ?, temp_duty_original_id = ?
            WHERE chat_id = ?
        """, (member_id, duty_type, original_id, chat_id))
        await conn.commit()

async def clear_temp_duty(chat_id: int) -> None:
    """Bir martalik vaqtinchalik navbatchilikni tozalaydi (asl holiga qaytaradi)."""
    async with get_db_connection() as conn:
        await conn.execute("""
            UPDATE groups
            SET temp_duty_member_id = NULL, temp_duty_type = NULL, temp_duty_original_id = NULL
            WHERE chat_id = ?
        """, (chat_id,))
        await conn.commit()

async def create_swap_request(chat_id: int, from_member_id: int, to_member_id: int) -> int:
    """Navbatchilikni almashtirish taklifini yaratadi va uning ID sini qaytaradi."""
    async with get_db_connection() as conn:
        cursor = await conn.execute("""
            INSERT INTO duty_swap_requests (chat_id, from_member_id, to_member_id, status)
            VALUES (?, ?, ?, 'pending')
        """, (chat_id, from_member_id, to_member_id))
        await conn.commit()
        return cursor.lastrowid

async def get_swap_request(request_id: int) -> Optional[dict]:
    """Almashtirish taklifi ma'lumotlarini oladi."""
    async with get_db_connection() as conn:
        async with conn.execute("SELECT * FROM duty_swap_requests WHERE id = ?", (request_id,)) as cursor:
            row = await cursor.fetchone()
            return dict(row) if row else None

async def update_swap_request_status(request_id: int, status: str) -> None:
    """Almashtirish taklifi holatini yangilaydi ('accepted', 'rejected', etc.)."""
    async with get_db_connection() as conn:
        await conn.execute("""
            UPDATE duty_swap_requests SET status = ? WHERE id = ?
        """, (status, request_id))
        await conn.commit()

# ==================== KALENDAR BO'YICHA KUNLIK O'ZGARISHLAR ====================

async def get_duty_overrides(chat_id: int, start_date: str = "", end_date: str = "") -> Dict[str, dict]:
    """Belgilangan oraliqdagi kalendar almashtirishlarini {duty_date: dict} ko'rinishida qaytaradi."""
    async with get_db_connection() as conn:
        if start_date and end_date:
            query = """
                SELECT * FROM duty_overrides
                WHERE chat_id = ? AND duty_date >= ? AND duty_date <= ?
            """
            params = (chat_id, start_date, end_date)
        else:
            query = "SELECT * FROM duty_overrides WHERE chat_id = ?"
            params = (chat_id,)
        async with conn.execute(query, params) as cursor:
            rows = await cursor.fetchall()
            return {row["duty_date"]: dict(row) for row in rows}

async def get_duty_override_for_date(chat_id: int, duty_date: str) -> Optional[dict]:
    """Ma'lum bir sana uchun kalendar o'zgarishini oladi."""
    async with get_db_connection() as conn:
        async with conn.execute(
            "SELECT * FROM duty_overrides WHERE chat_id = ? AND duty_date = ?",
            (chat_id, duty_date)
        ) as cursor:
            row = await cursor.fetchone()
            return dict(row) if row else None

async def set_duty_override(chat_id: int, duty_date: str, member_id: int, note: str = "") -> None:
    """Ma'lum bir sana uchun navbatchini belgilaydi yoki yangilaydi."""
    async with get_db_connection() as conn:
        await conn.execute("""
            INSERT INTO duty_overrides (chat_id, duty_date, member_id, note)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(chat_id, duty_date) DO UPDATE SET
                member_id = excluded.member_id,
                note = excluded.note
        """, (chat_id, duty_date, member_id, note))
        await conn.commit()

async def delete_duty_override(chat_id: int, duty_date: str) -> None:
    """Ma'lum bir sana uchun kalendar o'zgarishini o'chiradi (asl jadvalga qaytaradi)."""
    async with get_db_connection() as conn:
        await conn.execute(
            "DELETE FROM duty_overrides WHERE chat_id = ? AND duty_date = ?",
            (chat_id, duty_date)
        )
        await conn.commit()

async def clear_duty_overrides(chat_id: int) -> None:
    """Guruhdagi barcha kalendar o'zgarishlarini tozalaydi."""
    async with get_db_connection() as conn:
        await conn.execute("DELETE FROM duty_overrides WHERE chat_id = ?", (chat_id,))
        await conn.commit()

async def set_member_away(chat_id: int, member_id: int, away_from: str, away_until: str) -> Optional[dict]:
    """A'zoning safar / uyda yo'q sana oralig'ini saqlaydi."""
    async with get_db_connection() as conn:
        await conn.execute("""
            UPDATE duty_members
            SET away_from = ?, away_until = ?
            WHERE id = ? AND chat_id = ?
        """, (away_from.strip(), away_until.strip(), member_id, chat_id))
        await conn.commit()
        async with conn.execute(
            "SELECT * FROM duty_members WHERE id = ? AND chat_id = ?",
            (member_id, chat_id)
        ) as cursor:
            row = await cursor.fetchone()
            return dict(row) if row else None

async def clear_member_away(chat_id: int, member_id: int) -> Optional[dict]:
    """A'zoning safar holatini bekor qiladi (navbatga qaytaradi)."""
    async with get_db_connection() as conn:
        await conn.execute("""
            UPDATE duty_members
            SET away_from = '', away_until = ''
            WHERE id = ? AND chat_id = ?
        """, (member_id, chat_id))
        await conn.commit()
        async with conn.execute(
            "SELECT * FROM duty_members WHERE id = ? AND chat_id = ?",
            (member_id, chat_id)
        ) as cursor:
            row = await cursor.fetchone()
            return dict(row) if row else None

