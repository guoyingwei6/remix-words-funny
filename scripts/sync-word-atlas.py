#!/usr/bin/env python3
"""Pack Word Atlas media and UK/US audio shards, emit SQL parts and atlas-index.json, and upload to R2."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
from pathlib import Path
import subprocess
import sys

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC_DIR = REPO_ROOT / ".cache/word-atlas-src"
DEFAULT_OUT_DIR = REPO_ROOT / "data/word-atlas"
ATLAS_REPO_URL = "https://github.com/designfuchen/word-atlas.git"
R2_BUCKET_NAME = "wordsfunny-atlas"
PACK_COUNT = 32
AUDIO_PACK_COUNT = 10
INDEX_FILENAME = "atlas-index.json"
SQL_ROWS_PER_PART = 800
MAX_SQL_PART_BYTES = 1_000_000
UPLOAD_WORKERS = 6


def is_valid_mp3(data: bytes) -> bool:
    if len(data) < 4:
        return False
    if data[:3] == b"ID3":
        return True
    return data[0] == 0xFF and (data[1] & 0xE0) == 0xE0


def sql_str(value: object) -> str:
    cleaned = str(value if value is not None else "").replace("\x00", "")
    return "'" + cleaned.replace("'", "''") + "'"


def ensure_source_checkout(src_dir: Path) -> None:
    if not (src_dir / ".git").exists():
        src_dir.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                "git",
                "clone",
                "--depth",
                "1",
                "--filter=blob:none",
                "--sparse",
                ATLAS_REPO_URL,
                str(src_dir),
            ],
            check=True,
        )

    subprocess.run(
        [
            "git",
            "-C",
            str(src_dir),
            "sparse-checkout",
            "set",
            "--no-cone",
            "/data/word-atlas.json",
            "/public/atlas/index.json",
            "/public/atlas/img/",
            "/public/atlas/audio/ex/",
            "/public/atlas/audio/ex2/",
            "/public/atlas/audio/uk/",
            "/public/atlas/audio/us/",
        ],
        check=True,
    )

    for rel in (
        "data/word-atlas.json",
        "public/atlas/index.json",
        "public/atlas/img",
        "public/atlas/audio/ex",
        "public/atlas/audio/ex2",
        "public/atlas/audio/uk",
        "public/atlas/audio/us",
    ):
        target = src_dir / rel
        if not target.exists():
            raise FileNotFoundError(f"Missing required Word Atlas path: {target}")


def load_entries(src_dir: Path) -> list[dict]:
    raw_entries = json.loads((src_dir / "data/word-atlas.json").read_text(encoding="utf-8"))
    index_data = json.loads((src_dir / "public/atlas/index.json").read_text(encoding="utf-8"))

    index_ids = {row[0] for row in index_data.get("words", []) if row}
    seen_words: set[str] = set()
    dup_count = 0
    missing_from_index = 0
    entries: list[dict] = []

    for item in raw_entries:
        word = str(item.get("w", "")).replace("\x00", "").strip()
        atlas_id = str(item.get("id", "")).replace("\x00", "").strip()
        if not word or not atlas_id:
            continue
        word_lower = word.lower()
        if word_lower in seen_words:
            dup_count += 1
            continue
        seen_words.add(word_lower)
        if atlas_id not in index_ids:
            missing_from_index += 1

        ex_list = item.get("ex") or []
        ex1 = ex_list[0] if len(ex_list) >= 1 and isinstance(ex_list[0], dict) else {}
        ex2 = ex_list[1] if len(ex_list) >= 2 and isinstance(ex_list[1], dict) else {}

        entries.append(
            {
                "wordLower": word_lower,
                "atlasId": atlas_id,
                "cefr": str(item.get("cefr", "")).strip(),
                "topic": str(item.get("topic", "")).strip(),
                "tip": str(item.get("tip", "")).strip(),
                "ex1En": str(ex1.get("en", "")).strip(),
                "ex1Zh": str(ex1.get("zh", "")).strip(),
                "ex2En": str(ex2.get("en", "")).strip(),
                "ex2Zh": str(ex2.get("zh", "")).strip(),
            }
        )

    print(
        f"Loaded {len(entries)} entries (index words={len(index_ids)}, "
        f"duplicates skipped={dup_count}, not in index={missing_from_index})"
    )
    return entries


def write_balanced_packs(
    entries: list[dict],
    items_to_pack: list[tuple[int, str, Path, int]],
    packs_dir: Path,
    prefix: str,
    pack_count: int,
    pack_index_base: int = 0,
) -> tuple[list[Path], list[int], int]:
    total_bytes = sum(item[3] for item in items_to_pack)
    if total_bytes == 0:
        raise RuntimeError(f"No {prefix} files found to pack.")

    pack_paths: list[Path] = []
    pack_sizes: list[int] = []
    pack_idx = 0
    current_offset = 0
    total_written = 0

    current_path = packs_dir / f"{prefix}-{pack_idx:02d}.bin"
    current_fh = current_path.open("wb")
    pack_paths.append(current_path)

    try:
        for entry_idx, kind, path, size in items_to_pack:
            if pack_idx < pack_count - 1 and current_offset > 0:
                remaining_packs = pack_count - pack_idx
                remaining_target = (total_bytes - (total_written - current_offset)) / remaining_packs
                if current_offset + (size / 2) > remaining_target:
                    current_fh.close()
                    pack_sizes.append(current_offset)
                    pack_idx += 1
                    current_offset = 0
                    current_path = packs_dir / f"{prefix}-{pack_idx:02d}.bin"
                    current_fh = current_path.open("wb")
                    pack_paths.append(current_path)

            payload = path.read_bytes()
            if len(payload) != size:
                raise RuntimeError(f"Size changed while reading {path}: {len(payload)} != {size}")
            current_fh.write(payload)

            entry = entries[entry_idx]
            entry[f"{kind}Pack"] = pack_index_base + pack_idx
            entry[f"{kind}Offset"] = current_offset
            entry[f"{kind}Length"] = size

            current_offset += size
            total_written += size
    finally:
        if not current_fh.closed:
            current_fh.close()
        pack_sizes.append(current_offset)

    if len(pack_paths) != pack_count:
        raise RuntimeError(f"Expected {pack_count} {prefix} packs, got {len(pack_paths)}")
    if total_written != total_bytes:
        raise RuntimeError(f"Written bytes mismatch for {prefix}: {total_written} != {total_bytes}")

    for p, expected_size in zip(pack_paths, pack_sizes):
        actual_size = p.stat().st_size
        if actual_size != expected_size:
            raise RuntimeError(f"Pack size mismatch for {p.name}: {actual_size} != {expected_size}")

    return pack_paths, pack_sizes, total_written


def build_packs_and_sql(
    src_dir: Path,
    out_dir: Path,
    entries: list[dict],
) -> tuple[list[Path], list[Path]]:
    packs_dir = out_dir / "packs"
    sql_dir = out_dir / "sql"
    packs_dir.mkdir(parents=True, exist_ok=True)
    sql_dir.mkdir(parents=True, exist_ok=True)

    for old_file in packs_dir.glob("pack-*.bin"):
        old_file.unlink()
    for old_file in packs_dir.glob("audio-pack-*.bin"):
        old_file.unlink()
    for old_sql in sql_dir.glob("atlas-part-*.sql"):
        old_sql.unlink()

    media_specs = (
        ("img", src_dir / "public/atlas/img", ".webp"),
        ("ex1", src_dir / "public/atlas/audio/ex", ".mp3"),
        ("ex2", src_dir / "public/atlas/audio/ex2", ".mp3"),
    )
    audio_specs = (
        ("uk", src_dir / "public/atlas/audio/uk", ".mp3"),
        ("us", src_dir / "public/atlas/audio/us", ".mp3"),
    )

    items_to_pack: list[tuple[int, str, Path, int]] = []
    counts = {"img": 0, "ex1": 0, "ex2": 0, "uk": 0, "us": 0}
    bytes_by_kind = {"img": 0, "ex1": 0, "ex2": 0, "uk": 0, "us": 0}

    for entry_idx, entry in enumerate(entries):
        atlas_id = entry["atlasId"]
        for kind, folder, ext in media_specs:
            path = folder / f"{atlas_id}{ext}"
            if path.is_file():
                size = path.stat().st_size
                if size > 0:
                    items_to_pack.append((entry_idx, kind, path, size))
                    counts[kind] += 1
                    bytes_by_kind[kind] += size
                    continue
            entry[f"{kind}Pack"] = -1
            entry[f"{kind}Offset"] = 0
            entry[f"{kind}Length"] = 0

    audio_to_pack: list[tuple[int, str, Path, int]] = []
    for entry_idx, entry in enumerate(entries):
        atlas_id = entry["atlasId"]
        for kind, folder, ext in audio_specs:
            path = folder / f"{atlas_id}{ext}"
            if path.is_file():
                data = path.read_bytes()
                if is_valid_mp3(data):
                    size = len(data)
                    audio_to_pack.append((entry_idx, kind, path, size))
                    counts[kind] += 1
                    bytes_by_kind[kind] += size
                    continue
            entry[f"{kind}Pack"] = -1
            entry[f"{kind}Offset"] = 0
            entry[f"{kind}Length"] = 0

    media_pack_paths, media_pack_sizes, media_written = write_balanced_packs(
        entries, items_to_pack, packs_dir, "pack", PACK_COUNT, pack_index_base=0
    )
    if counts["uk"] != len(entries) or counts["us"] != len(entries):
        missing_uk = [e["atlasId"] for e in entries if e["ukPack"] < 0]
        missing_us = [e["atlasId"] for e in entries if e["usPack"] < 0]
        raise RuntimeError(
            f"Incomplete UK/US audio coverage (expected {len(entries)} each): "
            f"uk={counts['uk']} (missing={missing_uk[:10]}), "
            f"us={counts['us']} (missing={missing_us[:10]})"
        )
    audio_pack_paths, audio_pack_sizes, audio_written = write_balanced_packs(
        entries, audio_to_pack, packs_dir, "audio-pack", AUDIO_PACK_COUNT, pack_index_base=PACK_COUNT
    )
    all_pack_paths = media_pack_paths + audio_pack_paths

    # Emit compact packs/atlas-index.json
    index_obj = {
        "v": 1,
        "packs": [p.name for p in all_pack_paths],
        "items": {
            entry["atlasId"]: [
                entry["imgPack"],
                entry["imgOffset"],
                entry["imgLength"],
                entry["ex1Pack"],
                entry["ex1Offset"],
                entry["ex1Length"],
                entry["ex2Pack"],
                entry["ex2Offset"],
                entry["ex2Length"],
                entry["ukPack"],
                entry["ukOffset"],
                entry["ukLength"],
                entry["usPack"],
                entry["usOffset"],
                entry["usLength"],
            ]
            for entry in entries
        },
    }
    index_path = packs_dir / INDEX_FILENAME
    index_bytes = json.dumps(index_obj, separators=(",", ":")).encode("utf-8")
    index_path.write_bytes(index_bytes)
    all_pack_paths.append(index_path)

    # Emit WordAtlas SQL parts.
    sql_paths: list[Path] = []
    columns = (
        '"wordLower", "atlasId", "cefr", "topic", "tip", '
        '"ex1En", "ex1Zh", "ex2En", "ex2Zh", '
        '"imgPack", "imgOffset", "imgLength", '
        '"ex1Pack", "ex1Offset", "ex1Length", '
        '"ex2Pack", "ex2Offset", "ex2Length"'
    )
    for part_idx, start in enumerate(range(0, len(entries), SQL_ROWS_PER_PART)):
        chunk = entries[start : start + SQL_ROWS_PER_PART]
        lines = []
        for entry in chunk:
            values = ", ".join(
                (
                    sql_str(entry["wordLower"]),
                    sql_str(entry["atlasId"]),
                    sql_str(entry["cefr"]),
                    sql_str(entry["topic"]),
                    sql_str(entry["tip"]),
                    sql_str(entry["ex1En"]),
                    sql_str(entry["ex1Zh"]),
                    sql_str(entry["ex2En"]),
                    sql_str(entry["ex2Zh"]),
                    str(entry["imgPack"]),
                    str(entry["imgOffset"]),
                    str(entry["imgLength"]),
                    str(entry["ex1Pack"]),
                    str(entry["ex1Offset"]),
                    str(entry["ex1Length"]),
                    str(entry["ex2Pack"]),
                    str(entry["ex2Offset"]),
                    str(entry["ex2Length"]),
                )
            )
            lines.append(f'INSERT OR REPLACE INTO "WordAtlas" ({columns}) VALUES ({values});')

        sql_content = "\n".join(lines) + "\n"
        encoded = sql_content.encode("utf-8")
        if len(encoded) >= MAX_SQL_PART_BYTES:
            raise RuntimeError(
                f"SQL part {part_idx:02d} exceeded {MAX_SQL_PART_BYTES} bytes: {len(encoded)}"
            )
        sql_path = sql_dir / f"atlas-part-{part_idx:02d}.sql"
        sql_path.write_bytes(encoded)
        sql_paths.append(sql_path)

    print(
        f"Packed {counts['img']} img ({bytes_by_kind['img'] / (1024 * 1024):.1f} MiB), "
        f"{counts['ex1']} ex1 ({bytes_by_kind['ex1'] / (1024 * 1024):.1f} MiB), "
        f"{counts['ex2']} ex2 ({bytes_by_kind['ex2'] / (1024 * 1024):.1f} MiB), "
        f"{counts['uk']} uk ({bytes_by_kind['uk'] / (1024 * 1024):.1f} MiB), "
        f"{counts['us']} us ({bytes_by_kind['us'] / (1024 * 1024):.1f} MiB)"
    )
    print(
        f"Media packs: {len(media_pack_paths)} ({media_written / (1024 * 1024):.2f} MiB, "
        f"min={min(media_pack_sizes) / (1024 * 1024):.2f}, max={max(media_pack_sizes) / (1024 * 1024):.2f} MiB)"
    )
    print(
        f"Audio packs: {len(audio_pack_paths)} ({audio_written / (1024 * 1024):.2f} MiB, "
        f"min={min(audio_pack_sizes) / (1024 * 1024):.2f}, max={max(audio_pack_sizes) / (1024 * 1024):.2f} MiB)"
    )
    print(
        f"Emitted {index_path.name} ({len(index_bytes)} bytes, {len(entries)} items) and "
        f"{len(sql_paths)} SQL parts into {sql_dir} "
        f"(max={max(p.stat().st_size for p in sql_paths)} bytes)"
    )
    return all_pack_paths, sql_paths


def ensure_r2_bucket(wrangler_bin: Path) -> None:
    proc = subprocess.run(
        [str(wrangler_bin), "r2", "bucket", "create", R2_BUCKET_NAME],
        cwd=REPO_ROOT,
        input="n\n",
        capture_output=True,
        text=True,
    )
    if proc.returncode == 0:
        print(f"Created R2 bucket: {R2_BUCKET_NAME}")
        return
    combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
    if "already exists" in combined.lower():
        print(f"R2 bucket already exists: {R2_BUCKET_NAME}")
        return
    raise RuntimeError(f"Failed to create R2 bucket {R2_BUCKET_NAME}:\n{combined}")


def upload_one_pack(wrangler_bin: Path, pack_path: Path) -> tuple[str, int]:
    key = f"{R2_BUCKET_NAME}/packs/{pack_path.name}"
    content_type = "application/json" if pack_path.suffix == ".json" else "application/octet-stream"
    proc = subprocess.run(
        [
            str(wrangler_bin),
            "r2",
            "object",
            "put",
            key,
            f"--file={pack_path}",
            "--remote",
            "--content-type",
            content_type,
        ],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
        raise RuntimeError(f"Upload failed for {pack_path.name}:\n{combined}")
    return pack_path.name, pack_path.stat().st_size


def upload_packs(pack_paths: list[Path]) -> None:
    wrangler_bin = REPO_ROOT / "node_modules/.bin/wrangler"
    if not wrangler_bin.is_file():
        raise FileNotFoundError(f"Missing wrangler binary: {wrangler_bin}")

    ensure_r2_bucket(wrangler_bin)
    shard_paths = [p for p in pack_paths if p.name != INDEX_FILENAME]
    index_paths = [p for p in pack_paths if p.name == INDEX_FILENAME]
    uploaded_bytes = 0

    with ThreadPoolExecutor(max_workers=UPLOAD_WORKERS) as executor:
        futures = [executor.submit(upload_one_pack, wrangler_bin, p) for p in shard_paths]
        for idx, future in enumerate(as_completed(futures), start=1):
            name, size = future.result()
            uploaded_bytes += size
            print(f"[{idx}/{len(shard_paths)}] Uploaded shard {name} ({size} bytes)")

    for index_path in index_paths:
        name, size = upload_one_pack(wrangler_bin, index_path)
        uploaded_bytes += size
        print(f"Published index {name} ({size} bytes)")

    print(
        f"Uploaded all {len(pack_paths)} objects to R2 bucket {R2_BUCKET_NAME} "
        f"({uploaded_bytes} bytes total)"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Pack and upload Word Atlas assets to R2.")
    parser.add_argument("--src-dir", type=Path, default=DEFAULT_SRC_DIR)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--skip-upload", action="store_true")
    args = parser.parse_args()

    ensure_source_checkout(args.src_dir)
    entries = load_entries(args.src_dir)
    pack_paths, _sql_paths = build_packs_and_sql(args.src_dir, args.out_dir, entries)
    if not args.skip_upload:
        upload_packs(pack_paths)
    return 0


if __name__ == "__main__":
    sys.exit(main())
