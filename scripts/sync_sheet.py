#!/usr/bin/env python3
"""Sync Google Sheet fitness & nutrition data and encrypt for static hosting.

Pure Python 3 stdlib only (no third-party packages required).
Supports:
  --source gsheets       Read via local `gsheets readonly read-all` CLI
  --source apps-script   Read via APPS_SCRIPT_URL + APPS_SCRIPT_TOKEN env vars
  --source file          Read from a local JSON or read-all text file (--input)
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import secrets
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "config.json"
SITE_DIR = ROOT_DIR / "site"

PBKDF2_ITERATIONS = 10_000
CHACHA_CONSTANTS = (0x61707865, 0x3320646E, 0x79622D32, 0x6B206574)


# ---------------------------------------------------------------------------
# RFC 8439 ChaCha20 + PBKDF2-HMAC-SHA256 + Encrypt-then-MAC (HMAC-SHA256)
# ---------------------------------------------------------------------------

def _rotl32(v: int, n: int) -> int:
    return ((v << n) | (v >> (32 - n))) & 0xFFFFFFFF


def _quarter_round(state: list[int], a: int, b: int, c: int, d: int) -> None:
    state[a] = (state[a] + state[b]) & 0xFFFFFFFF
    state[d] = _rotl32(state[d] ^ state[a], 16)
    state[c] = (state[c] + state[d]) & 0xFFFFFFFF
    state[b] = _rotl32(state[b] ^ state[c], 12)
    state[a] = (state[a] + state[b]) & 0xFFFFFFFF
    state[d] = _rotl32(state[d] ^ state[a], 8)
    state[c] = (state[c] + state[d]) & 0xFFFFFFFF
    state[b] = _rotl32(state[b] ^ state[c], 7)


def _chacha20_block(key: bytes, counter: int, nonce: bytes) -> bytes:
    if len(key) != 32:
        raise ValueError("ChaCha20 key must be 32 bytes")
    if len(nonce) != 12:
        raise ValueError("ChaCha20 nonce must be 12 bytes")

    k = list(struct.unpack("<8I", key))
    n = list(struct.unpack("<3I", nonce))
    initial = [
        CHACHA_CONSTANTS[0], CHACHA_CONSTANTS[1], CHACHA_CONSTANTS[2], CHACHA_CONSTANTS[3],
        k[0], k[1], k[2], k[3],
        k[4], k[5], k[6], k[7],
        counter & 0xFFFFFFFF, n[0], n[1], n[2],
    ]
    working = initial[:]
    for _ in range(10):
        _quarter_round(working, 0, 4, 8, 12)
        _quarter_round(working, 1, 5, 9, 13)
        _quarter_round(working, 2, 6, 10, 14)
        _quarter_round(working, 3, 7, 11, 15)
        _quarter_round(working, 0, 5, 10, 15)
        _quarter_round(working, 1, 6, 11, 12)
        _quarter_round(working, 2, 7, 8, 13)
        _quarter_round(working, 3, 4, 9, 14)
    out = [(working[i] + initial[i]) & 0xFFFFFFFF for i in range(16)]
    return struct.pack("<16I", *out)


def chacha20_xor(key: bytes, nonce: bytes, data: bytes, initial_counter: int = 1) -> bytes:
    out = bytearray(len(data))
    counter = initial_counter
    for offset in range(0, len(data), 64):
        keystream = _chacha20_block(key, counter, nonce)
        chunk = data[offset : offset + 64]
        for idx, b in enumerate(chunk):
            out[offset + idx] = b ^ keystream[idx]
        counter += 1
    return bytes(out)


def encrypt_payload(plaintext_obj: Any, passcode: str, meta: dict[str, Any]) -> dict[str, Any]:
    raw = json.dumps(plaintext_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    salt = secrets.token_bytes(16)
    nonce = secrets.token_bytes(12)
    derived = hashlib.pbkdf2_hmac("sha256", passcode.encode("utf-8"), salt, PBKDF2_ITERATIONS, dklen=64)
    enc_key = derived[:32]
    mac_key = derived[32:]
    ciphertext = chacha20_xor(enc_key, nonce, raw, initial_counter=1)
    mac = hmac.new(mac_key, salt + nonce + ciphertext, hashlib.sha256).digest()
    return {
        "v": 1,
        "alg": "ChaCha20-HMAC-SHA256-PBKDF2",
        "iter": PBKDF2_ITERATIONS,
        "meta": meta,
        "salt": base64.b64encode(salt).decode("ascii"),
        "nonce": base64.b64encode(nonce).decode("ascii"),
        "mac": base64.b64encode(mac).decode("ascii"),
        "ciphertext": base64.b64encode(ciphertext).decode("ascii"),
    }


# ---------------------------------------------------------------------------
# Parsing & normalization helpers
# ---------------------------------------------------------------------------

def parse_num(val: Any) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip()
    if not s:
        return None
    s_clean = s.replace(",", "").replace("，", "").strip()
    if s_clean.endswith("."):
        s_clean = s_clean[:-1]
    if re.fullmatch(r"-?\d+(?:\.\d+)?", s_clean):
        return float(s_clean)
    return None


def round_opt(val: float | None, digits: int = 1) -> float | int | None:
    if val is None:
        return None
    r = round(float(val), digits)
    if digits == 0 or r.is_integer():
        return int(r)
    return r


def classify_day(day_type: str) -> str:
    if "双练" in day_type:
        return "double_train"
    is_rest_marker = any(k in day_type for k in ("无专项", "停训", "休息"))
    if any(k in day_type for k in ("训练", "力量", "网球")) and not is_rest_marker:
        return "train"
    if any(k in day_type for k in ("执飞", "航班", "驻外", "返程", "落地")):
        return "flight"
    return "rest"


def classify_status(actual_intake: float | None, watch_total: float | None, note: str) -> str:
    if actual_intake is None:
        return "planned"
    pending_kw = any(k in note for k in ("待补录", "待同步", "待用户确认同步"))
    if watch_total is None or (actual_intake < 1150 and pending_kw):
        return "partial"
    return "complete"


def extract_milestones(note: str) -> tuple[float | None, float | None]:
    waist = None
    skinfold = None
    m_waist = re.search(r"腰围\s*([0-9]+(?:\.[0-9]+)?)\s*cm", note, re.IGNORECASE)
    if m_waist:
        waist = float(m_waist.group(1))
    m_skin = re.search(r"体脂夹\s*([0-9]+(?:\.[0-9]+)?)\s*mm", note, re.IGNORECASE)
    if m_skin:
        skinfold = float(m_skin.group(1))
    return waist, skinfold


def avg_or_none(values: list[float | None], digits: int = 1) -> float | int | None:
    nums = [v for v in values if v is not None]
    if not nums:
        return None
    return round_opt(sum(nums) / len(nums), digits)


def parse_gsheets_read_all(raw_text: str) -> dict[str, list[list[Any]]]:
    parts = re.split(r"--- ([^\n]+) ---\r?\n", raw_text)
    tabs: dict[str, list[list[Any]]] = {}
    for i in range(1, len(parts), 2):
        tab_name = parts[i].strip()
        body = parts[i + 1].strip()
        tabs[tab_name] = json.loads(body)
    return tabs


def load_raw_tabs(source: str, spreadsheet_id: str, input_path: str | None) -> dict[str, list[list[Any]]]:
    if source == "gsheets":
        cmd = ["gsheets", "readonly", "read-all", spreadsheet_id, "--json"]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            raise RuntimeError(f"gsheets command failed ({proc.returncode}): {proc.stderr or proc.stdout}")
        return parse_gsheets_read_all(proc.stdout)

    if source == "apps-script":
        url = os.environ.get("APPS_SCRIPT_URL", "").strip()
        token = os.environ.get("APPS_SCRIPT_TOKEN", "").strip()
        if not url or not token:
            raise RuntimeError("APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN environment variables are required")
        sep = "&" if "?" in url else "?"
        full_url = f"{url}{sep}token={urllib.parse.quote(token)}"
        req = urllib.request.Request(full_url, headers={"User-Agent": "FitnessDashboardSync/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = resp.read().decode("utf-8")
        data = json.loads(payload)
        if isinstance(data, dict) and "error" in data:
            raise RuntimeError(f"Apps Script error: {data['error']}")
        return data

    if source == "file":
        if not input_path:
            raise RuntimeError("--input is required when --source file")
        content = Path(input_path).read_text(encoding="utf-8")
        if content.lstrip().startswith("{"):
            return json.loads(content)
        return parse_gsheets_read_all(content)

    raise ValueError(f"Unsupported source: {source}")


def build_dashboard_dataset(tabs: dict[str, list[list[Any]]], config: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    overview_rows = tabs.get("每日数据总览", [])
    meal_rows = tabs.get("每餐饮食明细", [])
    rules_rows = tabs.get("减脂方案配置", [])

    if len(overview_rows) < 2:
        raise RuntimeError("每日数据总览 sheet has no data rows")

    # 1. Group meals by date preserving chronological meal-type appearance
    meals_by_date: dict[str, list[dict[str, Any]]] = {}
    fiber_by_date: dict[str, float] = {}

    for row in meal_rows[1:]:
        if not row or not str(row[0]).strip():
            continue
        padded = list(row) + [""] * (10 - len(row))
        date_str = str(padded[0]).strip()
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_str):
            continue
        meal_name = str(padded[1]).strip() or "其他"
        item = {
            "food": str(padded[2]).strip(),
            "weightG": round_opt(parse_num(padded[3]), 1),
            "kcal": round_opt(parse_num(padded[4]), 1) or 0,
            "carbsG": round_opt(parse_num(padded[5]), 1) or 0,
            "proteinG": round_opt(parse_num(padded[6]), 1) or 0,
            "fatG": round_opt(parse_num(padded[7]), 1) or 0,
            "fiberG": round_opt(parse_num(padded[8]), 1) or 0,
            "note": str(padded[9]).strip(),
        }
        fiber_by_date[date_str] = round(fiber_by_date.get(date_str, 0.0) + float(item["fiberG"]), 1)

        day_meals = meals_by_date.setdefault(date_str, [])
        group = next((g for g in day_meals if g["meal"] == meal_name), None)
        if group is None:
            group = {
                "meal": meal_name,
                "kcal": 0.0,
                "carbsG": 0.0,
                "proteinG": 0.0,
                "fatG": 0.0,
                "fiberG": 0.0,
                "items": [],
            }
            day_meals.append(group)
        group["kcal"] = round(group["kcal"] + float(item["kcal"]), 1)
        group["carbsG"] = round(group["carbsG"] + float(item["carbsG"]), 1)
        group["proteinG"] = round(group["proteinG"] + float(item["proteinG"]), 1)
        group["fatG"] = round(group["fatG"] + float(item["fatG"]), 1)
        group["fiberG"] = round(group["fiberG"] + float(item["fiberG"]), 1)
        group["items"].append(item)

    for day_meals in meals_by_date.values():
        for g in day_meals:
            g["kcal"] = round_opt(g["kcal"], 1)
            g["carbsG"] = round_opt(g["carbsG"], 1)
            g["proteinG"] = round_opt(g["proteinG"], 1)
            g["fatG"] = round_opt(g["fatG"], 1)
            g["fiberG"] = round_opt(g["fiberG"], 1)

    # 2. Parse daily overview rows
    days: list[dict[str, Any]] = []
    for row in overview_rows[1:]:
        if not row or not str(row[0]).strip():
            continue
        padded = list(row) + [""] * (18 - len(row))
        date_str = str(padded[0]).strip()
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_str):
            continue

        day_type = str(padded[1]).strip()
        weight_raw = str(padded[2]).strip()
        weight_kg = parse_num(weight_raw)
        weight_note = weight_raw if (weight_kg is None and weight_raw) else ""

        bmr = round_opt(parse_num(padded[3]), 0)
        workout = str(padded[4]).strip()
        algo_workout_burn = round_opt(parse_num(padded[5]), 0)
        algo_total_burn = round_opt(parse_num(padded[6]), 0)
        watch_workout_burn = round_opt(parse_num(padded[7]), 0)
        watch_ring_burn = round_opt(parse_num(padded[8]), 0)
        watch_total_burn = round_opt(parse_num(padded[9]), 0)
        actual_intake = round_opt(parse_num(padded[10]), 0)
        algo_deficit = round_opt(parse_num(padded[11]), 0)
        watch_deficit = round_opt(parse_num(padded[12]), 0)
        carbs_g = round_opt(parse_num(padded[13]), 1)
        protein_g = round_opt(parse_num(padded[14]), 1)
        fat_g = round_opt(parse_num(padded[15]), 1)
        water_l = round_opt(parse_num(padded[16]), 2)
        note = str(padded[17]).strip()

        waist_cm, skinfold_mm = extract_milestones(note)
        status = classify_status(actual_intake, watch_total_burn, note)
        day_category = classify_day(day_type)
        day_meals = meals_by_date.get(date_str, [])
        fiber_g = round_opt(fiber_by_date[date_str], 1) if date_str in fiber_by_date else None

        c_kcal = (float(carbs_g) * 4.0) if carbs_g is not None else 0.0
        p_kcal = (float(protein_g) * 4.0) if protein_g is not None else 0.0
        f_kcal = (float(fat_g) * 9.0) if fat_g is not None else 0.0
        macro_total_kcal = c_kcal + p_kcal + f_kcal
        if macro_total_kcal > 0:
            macro_pct = {
                "carbs": round(c_kcal / macro_total_kcal * 100, 1),
                "protein": round(p_kcal / macro_total_kcal * 100, 1),
                "fat": round(f_kcal / macro_total_kcal * 100, 1),
            }
        else:
            macro_pct = {"carbs": 0.0, "protein": 0.0, "fat": 0.0}

        targets_cfg = config.get("targets", {})
        ratio_cfg = targets_cfg.get("macroRatio", {"carbs": 50, "protein": 20, "fat": 30})
        rest_kcal = float(targets_cfg.get("restDayKcal", 1600))
        if (algo_workout_burn or 0) > 0 and algo_total_burn is not None:
            target_kcal = max(0, round(float(algo_total_burn) - 100))
            target_mode = "train"
        else:
            target_kcal = round(rest_kcal)
            target_mode = "rest"

        macro_targets = {
            "kcal": target_kcal,
            "mode": target_mode,
            "carbsG": round(target_kcal * (float(ratio_cfg.get("carbs", 50)) / 100.0) / 4.0),
            "proteinG": round(target_kcal * (float(ratio_cfg.get("protein", 20)) / 100.0) / 4.0),
            "fatG": round(target_kcal * (float(ratio_cfg.get("fat", 30)) / 100.0) / 9.0),
        }

        d_obj = dt.date.fromisoformat(date_str)
        iso_year, iso_week, iso_wd = d_obj.isocalendar()
        weekday_zh = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"][iso_wd - 1]

        days.append({
            "date": date_str,
            "weekday": weekday_zh,
            "weekKey": f"{iso_year}-W{iso_week:02d}",
            "dayType": day_type,
            "dayCategory": day_category,
            "status": status,
            "weightKg": round_opt(weight_kg, 2),
            "weightNote": weight_note,
            "waistCm": waist_cm,
            "skinfoldMm": skinfold_mm,
            "bmrKcal": bmr,
            "workout": workout,
            "algoWorkoutBurn": algo_workout_burn,
            "algoTotalBurn": algo_total_burn,
            "watchWorkoutBurn": watch_workout_burn,
            "watchRingBurn": watch_ring_burn,
            "watchTotalBurn": watch_total_burn,
            "actualIntake": actual_intake,
            "algoDeficit": algo_deficit,
            "watchDeficit": watch_deficit,
            "carbsG": carbs_g,
            "proteinG": protein_g,
            "fatG": fat_g,
            "fiberG": fiber_g,
            "macroPct": macro_pct,
            "macroTargets": macro_targets,
            "waterL": water_l,
            "note": note,
            "meals": day_meals,
        })

    days.sort(key=lambda x: x["date"])

    # 3. Rules from tab 3
    rules = [str(r[0]).strip() for r in rules_rows[1:] if r and str(r[0]).strip()]

    # 4. Compute summary rollups strictly over `complete` days
    complete_days = [d for d in days if d["status"] == "complete"]
    default_date = complete_days[-1]["date"] if complete_days else (days[-1]["date"] if days else None)
    latest_date = days[-1]["date"] if days else None

    weighed_days = [d for d in days if d["weightKg"] is not None]
    start_weight = weighed_days[0]["weightKg"] if weighed_days else None
    latest_weight_day = weighed_days[-1] if weighed_days else None
    min_weight_day = min(weighed_days, key=lambda d: d["weightKg"]) if weighed_days else None

    waist_days = [d for d in days if d["waistCm"] is not None]
    skin_days = [d for d in days if d["skinfoldMm"] is not None]

    def build_period_stats(subset: list[dict[str, Any]]) -> dict[str, Any]:
        comp = [d for d in subset if d["status"] == "complete"]
        weighed = [d for d in subset if d["weightKg"] is not None]
        water_target = float(config["targets"].get("waterTargetL", 3.0))
        water_hits = sum(1 for d in comp if (d["waterL"] or 0) >= water_target)
        train_cnt = sum(1 for d in subset if d["dayCategory"] in ("train", "double_train"))
        double_cnt = sum(1 for d in subset if d["dayCategory"] == "double_train")
        return {
            "totalDays": len(subset),
            "completeDays": len(comp),
            "trainDays": train_cnt,
            "doubleTrainDays": double_cnt,
            "waterHitDays": water_hits,
            "avgWeightKg": avg_or_none([d["weightKg"] for d in weighed], 2),
            "weightChangeKg": round_opt(weighed[-1]["weightKg"] - weighed[0]["weightKg"], 2) if len(weighed) >= 2 else None,
            "avgIntake": avg_or_none([d["actualIntake"] for d in comp], 0),
            "avgWatchBurn": avg_or_none([d["watchTotalBurn"] for d in comp], 0),
            "avgAlgoBurn": avg_or_none([d["algoTotalBurn"] for d in comp], 0),
            "avgWatchDeficit": avg_or_none([d["watchDeficit"] for d in comp], 0),
            "avgAlgoDeficit": avg_or_none([d["algoDeficit"] for d in comp], 0),
            "avgCarbsG": avg_or_none([d["carbsG"] for d in comp], 1),
            "avgProteinG": avg_or_none([d["proteinG"] for d in comp], 1),
            "avgFatG": avg_or_none([d["fatG"] for d in comp], 1),
            "avgFiberG": avg_or_none([d["fiberG"] for d in comp], 1),
            "avgWaterL": avg_or_none([d["waterL"] for d in comp], 2),
        }

    # Window slices by calendar date relative to defaultDate (or latest complete)
    anchor_date = dt.date.fromisoformat(default_date) if default_date else dt.date.today()
    last_7_cut = (anchor_date - dt.timedelta(days=6)).isoformat()
    last_30_cut = (anchor_date - dt.timedelta(days=29)).isoformat()

    periods = {
        "7d": build_period_stats([d for d in days if last_7_cut <= d["date"] <= anchor_date.isoformat()]),
        "30d": build_period_stats([d for d in days if last_30_cut <= d["date"] <= anchor_date.isoformat()]),
        "all": build_period_stats(days),
    }

    # 5. ISO Mon-Sun weekly rollups
    week_buckets: dict[str, list[dict[str, Any]]] = {}
    for d in days:
        week_buckets.setdefault(d["weekKey"], []).append(d)

    weeks: list[dict[str, Any]] = []
    for wk in sorted(week_buckets.keys()):
        w_days = week_buckets[wk]
        d0 = dt.date.fromisoformat(w_days[0]["date"])
        monday = d0 - dt.timedelta(days=d0.isoweekday() - 1)
        sunday = monday + dt.timedelta(days=6)
        stats = build_period_stats(w_days)
        weeks.append({
            "weekKey": wk,
            "startDate": monday.isoformat(),
            "endDate": sunday.isoformat(),
            "label": f"{monday.strftime('%m/%d')} - {sunday.strftime('%m/%d')}",
            **stats,
        })

    tz_cn = dt.timezone(dt.timedelta(hours=8))
    synced_at = dt.datetime.now(tz_cn).strftime("%Y-%m-%d %H:%M")

    summary = {
        "startWeightKg": start_weight,
        "startWeightDate": weighed_days[0]["date"] if weighed_days else None,
        "latestWeightKg": latest_weight_day["weightKg"] if latest_weight_day else None,
        "latestWeightDate": latest_weight_day["date"] if latest_weight_day else None,
        "minWeightKg": min_weight_day["weightKg"] if min_weight_day else None,
        "minWeightDate": min_weight_day["date"] if min_weight_day else None,
        "totalWeightLossKg": round_opt(latest_weight_day["weightKg"] - start_weight, 2) if (latest_weight_day and start_weight is not None) else None,
        "latestWaistCm": waist_days[-1]["waistCm"] if waist_days else None,
        "latestWaistDate": waist_days[-1]["date"] if waist_days else None,
        "firstWaistCm": waist_days[0]["waistCm"] if waist_days else None,
        "latestSkinfoldMm": skin_days[-1]["skinfoldMm"] if skin_days else None,
        "latestSkinfoldDate": skin_days[-1]["date"] if skin_days else None,
        "firstSkinfoldMm": skin_days[0]["skinfoldMm"] if skin_days else None,
        "periods": periods,
    }

    dataset = {
        "title": config["title"],
        "subtitle": config["subtitle"],
        "syncedAt": synced_at,
        "defaultDate": default_date,
        "latestDate": latest_date,
        "targets": config["targets"],
        "rules": rules,
        "summary": summary,
        "weeks": weeks,
        "days": days,
    }

    meta = {
        "title": config["title"],
        "subtitle": config["subtitle"],
        "syncedAt": synced_at,
        "totalDays": len(days),
        "completeDays": len(complete_days),
        "latestDate": latest_date,
        "defaultDate": default_date,
    }
    return dataset, meta


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync fitness & nutrition sheet to encrypted static JSON.")
    parser.add_argument("--source", choices=["gsheets", "apps-script", "file"], default="gsheets")
    parser.add_argument("--input", help="Input file path when --source file")
    parser.add_argument("--config", default=str(CONFIG_PATH), help="Path to config.json")
    args = parser.parse_args()

    config = json.loads(Path(args.config).read_text(encoding="utf-8"))
    passcode = os.environ.get("SITE_PASSCODE", "").strip() or str(config.get("passcode", "2026"))

    tabs = load_raw_tabs(args.source, config["spreadsheetId"], args.input)
    dataset, meta = build_dashboard_dataset(tabs, config)
    encrypted = encrypt_payload(dataset, passcode, meta)

    SITE_DIR.mkdir(parents=True, exist_ok=True)
    (SITE_DIR / "data.enc.json").write_text(
        json.dumps(encrypted, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    (SITE_DIR / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    (SITE_DIR / ".nojekyll").write_text("", encoding="utf-8")

    total_meals = sum(len(g["items"]) for d in dataset["days"] for g in d["meals"])
    print(
        f"Synced {len(dataset['days'])} days ({meta['completeDays']} complete), "
        f"{total_meals} meal items, {len(dataset['rules'])} rules -> site/data.enc.json "
        f"(defaultDate={dataset['defaultDate']}, syncedAt={dataset['syncedAt']})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
