import calendar
import html
import re
from datetime import date, datetime, timedelta
from typing import List, Dict, Optional, Tuple
from zoneinfo import ZoneInfo

from config import TIMEZONE
from database import queries


def _today_local() -> date:
    return datetime.now(ZoneInfo(TIMEZONE)).date()


def is_work_day_setting(work_days_setting: str, weekday: int) -> bool:
    """weekday: 0=Dushanba .. 6=Yakshanba."""
    if work_days_setting == "all":
        return True
    if work_days_setting == "workdays":
        return weekday < 5
    if work_days_setting == "workdays_sat":
        return weekday < 6
    return True


def _esc(val) -> str:
    return html.escape(str(val or ""), quote=False)


def _parse_iso_date(val: Optional[str]) -> Optional[date]:
    """YYYY-MM-DD satrini date obyektiga o'giradi."""
    if not val or not isinstance(val, str):
        return None
    try:
        return date.fromisoformat(val.strip())
    except ValueError:
        return None


def is_member_away_on_date(member: Optional[dict], check_date: date) -> bool:
    """A'zo berilgan sanada safarda / uyda yo'q ekanligini tekshiradi."""
    if not member:
        return False
    from_d = _parse_iso_date(member.get("away_from"))
    until_d = _parse_iso_date(member.get("away_until"))
    if not from_d and not until_d:
        return False
    if from_d and until_d:
        return from_d <= check_date <= until_d
    if until_d:
        return check_date <= until_d
    return check_date >= from_d


def _find_next_available_index(members: List[dict], start_index: int, check_date: date) -> int:
    """Safarda bo'lmagan birinchi a'zoning indeksini topadi."""
    if not members:
        return 0
    n = len(members)
    base = start_index % n
    for offset in range(n):
        idx = (base + offset) % n
        if not is_member_away_on_date(members[idx], check_date):
            return idx
    return base


def _next_workday_after(ref_day: date, work_days: str) -> date:
    """ref_day dan keyingi birinchi ish kunini topadi."""
    for step in range(1, 15):
        cand = ref_day + timedelta(days=step)
        if is_work_day_setting(work_days, cand.weekday()):
            return cand
    return ref_day + timedelta(days=1)


def parse_members_text(text: str) -> List[Dict[str, str]]:
    """
    Foydalanuvchi kiritgan matndan navbatchilar ro'yxatini ajratib oladi.
    Formatlar misollari:
      1. @hojiakbar (Hojiakbar)
      2. Nodirbek (@nodir)
      3. @jasur
      4. Sardor
      5. Ali, Vali, G'ani (bir qatorda vergul bilan yozilsa ham)
    """
    if not text or not text.strip():
        return []

    raw_lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    # Agar faqat bitta qator bo'lsa va vergul bilan ajratilgan bo'lsa (masalan: "Ali, Vali, Sardor")
    if len(raw_lines) == 1 and "," in raw_lines[0]:
        lines = [part.strip() for part in raw_lines[0].split(",") if part.strip()]
    else:
        lines = raw_lines

    members = []

    for line in lines:
        line = line.strip()
        if not line:
            continue

        # Boshidagi tartib raqamlari va belgilarni tozalash (masalan "1.", "1)", "1 -", "-", "•")
        cleaned = re.sub(r"^\s*(?:\d+\s*[\.\)\-:]?|\-|\*|•)\s*", "", line).strip()
        if not cleaned:
            continue

        # Username qidirish (@username — kamida 3 ta belgi)
        username_match = re.search(r"@([a-zA-Z0-9_]{3,32})", cleaned)
        username = username_match.group(1) if username_match else ""

        # Qolgan matndan ismni ajratish
        name_candidate = re.sub(r"@([a-zA-Z0-9_]{3,32})", "", cleaned)
        # Qavslar va ajratuvchi tirelarni (" - ", " — ") tozalash (Mirzo-Ulug'bek kabi ismlarni buzmasdan)
        name = re.sub(r"[\(\)\[\]]", " ", name_candidate)
        name = re.sub(r"(?:^\s*[\-—]+\s*|\s+[\-—]+\s+|\s*[\-—]+\s*$)", " ", name)
        name = re.sub(r"\s+", " ", name).strip()

        # Agar ism qolmasa, username ning o'zini ism sifatida ishlatamiz
        if not name and username:
            name = f"@{username}"
        elif not name and not username:
            name = cleaned

        members.append({
            "name": name,
            "username": username
        })

    return members


def parse_tasks_text(text: str) -> List[str]:
    """
    Foydalanuvchi kiritgan matndan vazifalar ro'yxatini ajratib oladi.
    """
    if not text or not text.strip():
        return []

    raw_lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    if len(raw_lines) == 1 and "," in raw_lines[0]:
        lines = [part.strip() for part in raw_lines[0].split(",") if part.strip()]
    else:
        lines = raw_lines

    tasks = []

    for line in lines:
        line = line.strip()
        if not line:
            continue

        # Boshidagi tartib raqamlarini tozalash
        cleaned = re.sub(r"^\s*(?:\d+\s*[\.\)\-:]?|\-|\*|•)\s*", "", line).strip()
        if cleaned:
            tasks.append(cleaned)

    return tasks


async def get_current_duty_info(chat_id: int, today: Optional[date] = None) -> Tuple[Optional[dict], List[dict], int]:
    """
    Guruhdagi ayni damdagi navbatchi, barcha a'zolar va hozirgi indeksni qaytaradi.
    Safarda bo'lgan a'zolarni avtomatik chetlab o'tadi; vaqtinchalik (swap/skip/kalendar)
    o'zgarishlar bo'lsa shuni ko'rsatadi.
    """
    members = await queries.get_members(chat_id)
    if not members:
        return None, [], 0

    group = await queries.get_group(chat_id)
    if not group:
        await queries.register_or_update_group(chat_id, "Smart Kvartira")
        group = await queries.get_group(chat_id) or {"current_index": 0}

    ref_today = today or _today_local()
    raw_index = (group.get("current_index") or 0) % len(members)
    current_index = _find_next_available_index(members, raw_index, ref_today)
    original_member = members[current_index]

    # 1. Bugungi sana uchun kalendar almashtiruvi (duty_overrides) bormi?
    today_str = ref_today.strftime("%Y-%m-%d")
    override = await queries.get_duty_override_for_date(chat_id, today_str)
    if override:
        ov_member = next((m for m in members if m["id"] == override["member_id"]), None)
        if ov_member:
            current_member = dict(ov_member)
            current_member["is_temporary"] = ov_member["id"] != original_member["id"]
            current_member["temp_duty_type"] = "calendar_swap"
            current_member["original_member"] = original_member
            current_member["swap_note"] = override.get("note", "")
            return current_member, members, current_index
        else:
            await queries.delete_duty_override(chat_id, today_str)

    # 2. Bot tugmalari orqali 1 martalik swap / skip
    temp_duty_id = group.get("temp_duty_member_id")
    if temp_duty_id:
        temp_member = next((m for m in members if m["id"] == temp_duty_id), None)
        if temp_member:
            current_member = dict(temp_member)
            current_member["is_temporary"] = True
            current_member["temp_duty_type"] = group.get("temp_duty_type", "swap")
            current_member["original_member"] = original_member
            return current_member, members, current_index
        else:
            # Eskirgan temp_duty_member_id bo'lsa tozalab yuboramiz
            await queries.clear_temp_duty(chat_id)

    current_member = dict(original_member)
    current_member["is_temporary"] = False
    return current_member, members, current_index


def format_member_html(member: dict, bold: bool = True) -> str:
    """
    A'zoni HTML formatida xavfsiz ko'rsatish (username bo'lsa @mention, bo'lmasa faqat ismi).
    """
    raw_name = str(member.get("name") or "Noma'lum").strip()
    raw_username = str(member.get("username") or "").replace("@", "").strip()
    safe_name = _esc(raw_name)
    safe_username = _esc(raw_username)

    if safe_username:
        mention = f"@{safe_username}"
        if raw_name and raw_name != f"@{raw_username}":
            return f"<b>{mention}</b> ({safe_name})" if bold else f"{mention} ({safe_name})"
        return f"<b>{mention}</b>" if bold else mention
    return f"<b>{safe_name}</b>" if bold else safe_name


async def build_duty_message(chat_id: int, is_automatic: bool = False, rating_summary: Optional[dict] = None) -> Optional[str]:
    """
    Guruh uchun navbatchilik xabari matnini (HTML formatida) tayyorlaydi.
    """
    current_member, members, current_index = await get_current_duty_info(chat_id)
    if not current_member:
        return None

    tasks = await queries.get_tasks(chat_id)

    # Navbatchini belgilash (agar username bo'lsa tag qilamiz, bo'lmasa faqat ismini chiqaramiz)
    duty_tag = format_member_html(current_member, bold=True)

    # Vaqtinchalik holat izohi (Swap yoki Skip)
    temp_note = ""
    if current_member.get("is_temporary"):
        orig = current_member.get("original_member", {})
        orig_raw_user = str(orig.get("username") or "").replace("@", "").strip()
        orig_raw_name = str(orig.get("name") or "Asl navbatchi").strip()
        orig_tag = f"@{_esc(orig_raw_user)}" if orig_raw_user else _esc(orig_raw_name)
        if current_member.get("temp_duty_type") == "swap":
            temp_note = f"\n🔄 <i>(Navbat <b>{orig_tag}</b> bilan 1 martaga almashildi. Keyingi navbatda joyiga qaytadi)</i>"
        elif current_member.get("temp_duty_type") == "calendar_swap":
            temp_note = f"\n🔄 <i>(Kalendar orqali <b>{orig_tag}</b> bilan almashildi)</i>"
        elif current_member.get("temp_duty_type") == "skip":
            temp_note = f"\n⏭️ <i>(<b>{orig_tag}</b> bugungi navbatini 1 martaga o'tkazib yubordi. Keyingi navbatda joyiga qaytadi)</i>"

    # Keyingi navbatchini ham ko'rsatish (qulaylik uchun)
    next_member_text = ""
    if len(members) > 1:
        if current_member.get("is_temporary") and current_member.get("temp_duty_type") == "skip":
            orig = current_member.get("original_member", {})
            orig_raw_user = str(orig.get("username") or "").replace("@", "").strip()
            orig_raw_name = str(orig.get("name") or "").strip()
            next_tag = f"@{_esc(orig_raw_user)}" if orig_raw_user else _esc(orig_raw_name)
            next_member_text = f"\n<i>(Keyingi navbat o'z joyiga qaytadi: {next_tag})</i>"
        else:
            group_info = await queries.get_group(chat_id)
            work_days = (group_info.get("work_days") if group_info else None) or "workdays_sat"
            next_wd = _next_workday_after(_today_local(), work_days)
            next_index = _find_next_available_index(members, (current_index + 1) % len(members), next_wd)
            next_mem = members[next_index]
            next_raw_user = str(next_mem.get("username") or "").replace("@", "").strip()
            next_raw_name = str(next_mem.get("name") or "").strip()
            next_tag = f"@{_esc(next_raw_user)}" if next_raw_user else _esc(next_raw_name)
            next_member_text = f"\n<i>(Ertangi navbatchi: {next_tag})</i>"

    # Sarlavha
    if is_automatic:
        header = "🧹 <b>BUGUNGI NAVBATCHILIK</b> 🔔"
    else:
        header = "📌 <b>HOZIRGI NAVBATCHILIK MA'LUMOTI</b>"

    lines = [
        header,
        "",
        f"👤 <b>Bugungi navbatchi:</b> {duty_tag}{temp_note}{next_member_text}",
        ""
    ]

    # Oldingi navbatchilik bahosi natijasi (agar mavjud bo'lsa)
    if rating_summary:
        prev_name = _esc(rating_summary.get("member_name"))
        likes = rating_summary.get("likes_count", 0)
        dislikes = rating_summary.get("dislikes_count", 0)
        total = likes + dislikes
        if total > 0:
            if likes > dislikes:
                status_note = "🌟 A'lo darajada!"
            elif likes == dislikes:
                status_note = "✅ Qoniqarli!"
            else:
                status_note = "⚠️ Kamchiliklar bor"
        else:
            status_note = "ℹ️ Baholanmadi"

        lines.append(f"📊 <b>Oldingi navbatchilik bahosi ({prev_name}):</b>")
        lines.append(f"   👍 {likes} ta  |  👎 {dislikes} ta — <i>{status_note}</i>")
        lines.append("")

    # Vazifalar
    if tasks:
        lines.append("📋 <b>Bugungi vazifalar:</b>")
        for idx, t in enumerate(tasks, start=1):
            safe_task = _esc(t.get("task_text"))
            lines.append(f"  <b>{idx}.</b> {safe_task}")
    else:
        lines.append("📋 <b>Bugungi vazifalar:</b> Belgilanmagan (/vazifalar_sozlash orqali qo'shishingiz mumkin)")

    lines.append("")
    lines.append("✨ <i>Iltimos, vazifalarni o'z vaqtida va mas'uliyat bilan bajaring!</i>")

    return "\n".join(lines)


async def advance_to_next_duty(chat_id: int, notify_date: Optional[str] = None) -> Optional[dict]:
    """
    Navbatni keyingi a'zoga siljitadi (safardagilarni chetlab o'tadi) va yangi navbatchini qaytaradi.
    Agar vaqtinchalik bir martalik o'tkazib yuborish (skip) yoki almashtirish (swap)
    bo'lgan bo'lsa, bir martadan keyin o'z joyiga qaytaradi.
    """
    members = await queries.get_members(chat_id)
    if not members:
        return None

    group = await queries.get_group(chat_id)
    if not group:
        await queries.register_or_update_group(chat_id, "Smart Kvartira")
        group = await queries.get_group(chat_id) or {"current_index": 0}

    ref_date = _parse_iso_date(notify_date) or _today_local()
    temp_duty_type = group.get("temp_duty_type")
    current_index = group.get("current_index") or 0

    # 1. Skip bo'lgan bo'lsa: bir marta o'tkazib yuborildi, keyingi navbatchilikda joyiga qaytadi
    if temp_duty_type == "skip":
        new_index = _find_next_available_index(members, current_index % len(members), ref_date)
        await queries.clear_temp_duty(chat_id)
        await queries.update_group_index(chat_id, new_index, last_date=notify_date)
        return members[new_index]

    # 2. Swap bo'lgan bo'lsa: bir marta almashdi, keyingi navbatchilikda jadval o'z joyiga qaytadi
    if temp_duty_type == "swap":
        new_index = _find_next_available_index(members, (current_index + 1) % len(members), ref_date)
        await queries.clear_temp_duty(chat_id)
        await queries.update_group_index(chat_id, new_index, last_date=notify_date)
        return members[new_index]

    # 3. Odatiy navbat
    new_index = _find_next_available_index(members, (current_index + 1) % len(members), ref_date)
    await queries.update_group_index(chat_id, new_index, last_date=notify_date)
    return members[new_index]


def _workday_offset_from_today(target_day: date, today: date, work_days: str) -> Optional[int]:
    """
    Berilgan ish kuni `target_day` ning `today` ga nisbatan navbat qadamini (indeks siljishini) hisoblaydi.
    Dam olish kuni bo'lsa None qaytaradi.
    """
    if not is_work_day_setting(work_days, target_day.weekday()):
        return None

    if target_day == today:
        return 0

    today_is_work = is_work_day_setting(work_days, today.weekday())
    if target_day > today:
        count = 0
        cur = today + timedelta(days=1)
        while cur <= target_day:
            if is_work_day_setting(work_days, cur.weekday()):
                count += 1
            cur += timedelta(days=1)
        return count if today_is_work else count - 1

    # target_day < today
    count = 0
    cur = target_day
    while cur < today:
        if is_work_day_setting(work_days, cur.weekday()):
            count += 1
        cur += timedelta(days=1)
    return -count


async def generate_monthly_schedule(
    chat_id: int,
    year: Optional[int] = None,
    month: Optional[int] = None,
    today: Optional[date] = None
) -> dict:
    """
    1 oylik navbatchilik kalendarini (har bir kun uchun navbatchi + safar cheklovlari + almashtirishlar) hisoblaydi.
    """
    ref_today = today or _today_local()
    target_year = year or ref_today.year
    target_month = month or ref_today.month

    group = await queries.get_group(chat_id)
    members = await queries.get_members(chat_id)
    work_days = (group.get("work_days") if group else None) or "workdays_sat"

    num_days = calendar.monthrange(target_year, target_month)[1]
    month_start = date(target_year, target_month, 1)
    month_end = date(target_year, target_month, num_days)
    first_str = month_start.strftime("%Y-%m-%d")
    last_str = month_end.strftime("%Y-%m-%d")
    overrides = await queries.get_duty_overrides(chat_id, first_str, last_str)

    raw_index = ((group.get("current_index") or 0) % len(members)) if members else 0
    temp_duty_id = group.get("temp_duty_member_id") if group else None
    temp_duty_type = group.get("temp_duty_type") if group else None

    base_idx_map: Dict[date, int] = {}
    if members:
        n = len(members)
        today_idx = _find_next_available_index(members, raw_index, ref_today)
        if is_work_day_setting(work_days, ref_today.weekday()):
            if month_start <= ref_today <= month_end:
                base_idx_map[ref_today] = today_idx
            next_start = (today_idx + 1) % n
        else:
            next_start = raw_index

        d_cur = ref_today + timedelta(days=1)
        end_scan = max(month_end, ref_today)
        while d_cur <= end_scan:
            if is_work_day_setting(work_days, d_cur.weekday()):
                assigned_idx = _find_next_available_index(members, next_start, d_cur)
                if month_start <= d_cur <= month_end:
                    base_idx_map[d_cur] = assigned_idx
                next_start = (assigned_idx + 1) % n
            d_cur += timedelta(days=1)

        prev_cursor = today_idx
        d_prev = ref_today - timedelta(days=1)
        while d_prev >= month_start:
            if is_work_day_setting(work_days, d_prev.weekday()):
                chosen = (prev_cursor - 1) % n
                for step in range(n):
                    cand = (prev_cursor - 1 - step) % n
                    if not is_member_away_on_date(members[cand], d_prev):
                        chosen = cand
                        break
                base_idx_map[d_prev] = chosen
                prev_cursor = chosen
            d_prev -= timedelta(days=1)

    days_list = []
    for day_num in range(1, num_days + 1):
        d = date(target_year, target_month, day_num)
        d_str = d.strftime("%Y-%m-%d")
        is_work = is_work_day_setting(work_days, d.weekday())

        base_member = None
        assigned_member = None
        is_swapped = False
        swap_note = ""

        if members and is_work and d in base_idx_map:
            base_member = members[base_idx_map[d]]
            assigned_member = base_member

            ov = overrides.get(d_str)
            if ov:
                ov_mem = next((m for m in members if m["id"] == ov["member_id"]), None)
                if ov_mem and not is_member_away_on_date(ov_mem, d):
                    assigned_member = ov_mem
                    is_swapped = True
                    swap_note = ov.get("note", "") or "Kalendar orqali almashtirilgan"
            elif d == ref_today and temp_duty_id:
                t_mem = next((m for m in members if m["id"] == temp_duty_id), None)
                if t_mem and not is_member_away_on_date(t_mem, d):
                    assigned_member = t_mem
                    is_swapped = True
                    swap_note = "1 martalik almashtirish" if temp_duty_type == "swap" else "1 martalik o'tkazish"

        days_list.append({
            "date": d_str,
            "day": day_num,
            "weekday": d.weekday(),
            "is_today": d == ref_today,
            "is_past": d < ref_today,
            "is_workday": is_work,
            "member_id": assigned_member["id"] if assigned_member else None,
            "member_name": assigned_member["name"] if assigned_member else None,
            "member_username": assigned_member.get("username", "") if assigned_member else "",
            "base_member_id": base_member["id"] if base_member else None,
            "base_member_name": base_member["name"] if base_member else None,
            "is_swapped": is_swapped,
            "swap_note": swap_note,
        })

    today_str = ref_today.strftime("%Y-%m-%d")
    away_members = [
        m for m in members
        if (m.get("away_until") or "") >= today_str
    ]

    return {
        "year": target_year,
        "month": target_month,
        "today": today_str,
        "work_days": work_days,
        "days": days_list,
        "away_members": away_members,
    }


async def swap_duty_dates(
    chat_id: int,
    date1: str,
    date2: str,
    swapped_by: str = "",
    today: Optional[date] = None
) -> Tuple[bool, str, Optional[dict]]:
    """
    Kalendardagi ikki ish kunining navbatchilarini o'zaro almashtiradi.
    """
    try:
        d1 = date.fromisoformat(date1)
        d2 = date.fromisoformat(date2)
    except ValueError:
        return False, "Noto'g'ri sana formati (YYYY-MM-DD kutilgan).", None

    if date1 == date2:
        return False, "Ikkita har xil kunni tanlang.", None

    ref_today = today or _today_local()
    if d1 < ref_today or d2 < ref_today:
        return False, "O'tib ketgan kunlarni almashtirib bo'lmaydi.", None

    sched1 = await generate_monthly_schedule(chat_id, d1.year, d1.month, today=ref_today)
    sched2 = (
        sched1
        if (d1.year == d2.year and d1.month == d2.month)
        else await generate_monthly_schedule(chat_id, d2.year, d2.month, today=ref_today)
    )

    info1 = next((x for x in sched1["days"] if x["date"] == date1), None)
    info2 = next((x for x in sched2["days"] if x["date"] == date2), None)

    if not info1 or not info2:
        return False, "Tanlangan kunlar topilmadi.", None
    if not info1["is_workday"] or not info2["is_workday"]:
        return False, "Faqat navbatchilik bor ish kunlarini almashtirish mumkin.", None
    if not info1["member_id"] or not info2["member_id"]:
        return False, "Tanlangan kunlar uchun navbatchi belgilanmagan.", None
    if info1["member_id"] == info2["member_id"]:
        return False, "Bir xil navbatchining kunlarini o'zaro almashtirib bo'lmaydi.", None

    m1_id, m1_name, m1_user = info1["member_id"], info1["member_name"], info1["member_username"]
    m2_id, m2_name, m2_user = info2["member_id"], info2["member_name"], info2["member_username"]

    members = await queries.get_members(chat_id)
    mem1_obj = next((m for m in members if m["id"] == m1_id), None)
    mem2_obj = next((m for m in members if m["id"] == m2_id), None)
    if is_member_away_on_date(mem1_obj, d2):
        return False, f"{m1_name} {date2} sanasida safarda, bu kunga almashtirib bo'lmaydi.", None
    if is_member_away_on_date(mem2_obj, d1):
        return False, f"{m2_name} {date1} sanasida safarda, bu kunga almashtirib bo'lmaydi.", None

    note1 = f"{date2} ({m2_name}) bilan almashdi"
    note2 = f"{date1} ({m1_name}) bilan almashdi"
    if swapped_by:
        note1 += f" • {swapped_by}"
        note2 += f" • {swapped_by}"

    await queries.set_duty_override(chat_id, date1, m2_id, note=note1)
    await queries.set_duty_override(chat_id, date2, m1_id, note=note2)

    today_str = ref_today.strftime("%Y-%m-%d")
    if date1 == today_str or date2 == today_str:
        await queries.clear_temp_duty(chat_id)

    msg = f"🔄 {date1} ({m1_name}) ↔ {date2} ({m2_name}) navbatlari almashtirildi!"
    return True, msg, {
        "date1": date1,
        "date2": date2,
        "member1": {"id": m1_id, "name": m1_name, "username": m1_user},
        "member2": {"id": m2_id, "name": m2_name, "username": m2_user},
    }


async def set_member_leave(
    chat_id: int,
    member_id: int,
    away_from: str,
    away_until: str,
    today: Optional[date] = None
) -> Tuple[bool, str, Optional[dict]]:
    """
    A'zo uchun safar / uyda yo'q sana oralig'ini belgilaydi.
    Agar bugun safarga kirsa va bugun uning navbati bo'lsa, darhol keyingi bor a'zoga o'tkazadi.
    """
    d_from = _parse_iso_date(away_from)
    d_until = _parse_iso_date(away_until)
    if not d_from or not d_until:
        return False, "Noto'g'ri sana formati (YYYY-MM-DD kutilgan).", None
    if d_from > d_until:
        return False, "Boshlanish sanasi tugash sanasidan katta bo'lmasligi kerak.", None

    updated = await queries.set_member_away(chat_id, member_id, d_from.isoformat(), d_until.isoformat())
    if not updated:
        return False, "A'zo topilmadi.", None

    # Oraliqdagi kalendar override larda bu a'zo bo'lsa tozalaymiz
    overrides = await queries.get_duty_overrides(chat_id, d_from.isoformat(), d_until.isoformat())
    for d_str, ov in overrides.items():
        if ov.get("member_id") == member_id:
            await queries.delete_duty_override(chat_id, d_str)

    ref_today = today or _today_local()
    shifted_to = None
    members = await queries.get_members(chat_id)
    group = await queries.get_group(chat_id)

    if group and members and d_from <= ref_today <= d_until:
        if group.get("temp_duty_member_id") == member_id:
            await queries.clear_temp_duty(chat_id)
        cur_idx = (group.get("current_index") or 0) % len(members)
        if members[cur_idx]["id"] == member_id:
            new_idx = _find_next_available_index(members, (cur_idx + 1) % len(members), ref_today)
            if new_idx != cur_idx:
                await queries.update_group_index(chat_id, new_idx)
                shifted_to = members[new_idx]

    msg = f"{updated['name']} {d_from.isoformat()} — {d_until.isoformat()} oralig'ida safarda deb belgilandi."
    return True, msg, {
        "member": updated,
        "shifted_to": shifted_to,
    }


async def clear_member_leave(chat_id: int, member_id: int) -> Tuple[bool, str, Optional[dict]]:
    """A'zoning safar holatini bekor qiladi va navbatga qaytaradi."""
    updated = await queries.clear_member_away(chat_id, member_id)
    if not updated:
        return False, "A'zo topilmadi.", None
    return True, f"{updated['name']} safardan qaytdi va yana navbatga qo'shildi.", updated
