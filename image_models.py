#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Image-generation model catalog for 跨领域.

Image models are intentionally separate from the chat model catalog: they are
only offered in the image-generation dialog, never in the chat-model switch
sheet.  Prices live in image_models.json and can be rewritten at runtime by
the upstream price watcher.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional


HERE = Path(__file__).resolve().parent
CATALOG_FILE = HERE / "image_models.json"


def load() -> Dict[str, Any]:
    data = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("models"), list):
        raise ValueError("image_models.json 格式不对")
    return data


def public_payload() -> Dict[str, Any]:
    """API-safe projection (no upstream cost information)."""
    data = load()
    disabled = set(str(x) for x in (data.get("disabled_models") or []))
    models: List[Dict[str, Any]] = []
    for m in data.get("models") or []:
        if not isinstance(m, dict) or str(m.get("id") or "") in disabled:
            continue
        item = {
            "id": m.get("id"),
            "name": m.get("name") or m.get("id"),
            "group": m.get("group") or "",
            "note": m.get("note") or "",
            "badge": m.get("badge") or "",
            "count_per_request": int(m.get("count_per_request") or 1),
            "max_reference_images": int(m.get("max_reference_images") or 0),
            "reference_mode": m.get("reference_mode") or "",
            "reference_help": m.get("reference_help") or "",
            "variants": [
                {
                    "key": v.get("key"),
                    "label": v.get("label") or v.get("key"),
                    "price_cents": int(v.get("price_cents") or 0),
                    "description": v.get("description") or "",
                }
                for v in (m.get("variants") or [])
                if isinstance(v, dict) and v.get("key")
            ],
        }
        models.append(item)
    return {
        "default_model": data.get("default_model") or "",
        "default_variant": data.get("default_variant") or "",
        "models": models,
    }


def get_model(model_id: str, catalog: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    data = catalog if catalog is not None else load()
    disabled = set(str(x) for x in (data.get("disabled_models") or []))
    if str(model_id or "") in disabled:
        return None
    for m in data.get("models") or []:
        if isinstance(m, dict) and str(m.get("id") or "") == str(model_id or ""):
            return m
    return None


def get_variant(model: Dict[str, Any], key: str) -> Optional[Dict[str, Any]]:
    for v in (model.get("variants") or []):
        if isinstance(v, dict) and str(v.get("key") or "") == str(key or ""):
            return v
    return None


def default_model_and_variant() -> tuple[str, str]:
    data = load()
    return str(data.get("default_model") or ""), str(data.get("default_variant") or "")


def default_image_price_cents(variant_key: str = "1K") -> int:
    model_id, default_variant = default_model_and_variant()
    model = get_model(model_id)
    if not model:
        return 0
    v = get_variant(model, variant_key or default_variant)
    return int(v.get("price_cents") or 0) if v else 0
