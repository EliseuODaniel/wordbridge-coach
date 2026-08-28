"""Drift gate for the versioned frontend API contract."""

import json
from pathlib import Path

from app.main import app


def test_versioned_openapi_contract_matches_fastapi_application():
    contract_path = Path(__file__).resolve().parents[1] / "openapi.json"

    assert json.loads(contract_path.read_text(encoding="utf-8")) == app.openapi()
