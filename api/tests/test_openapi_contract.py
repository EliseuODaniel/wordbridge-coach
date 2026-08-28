"""Drift gate for the versioned frontend API contract."""

import json
from pathlib import Path

import pytest

from app.main import app
from scripts import export_openapi


def test_versioned_openapi_contract_matches_fastapi_application():
    contract_path = Path(__file__).resolve().parents[1] / "openapi.json"

    assert json.loads(contract_path.read_text(encoding="utf-8")) == app.openapi()


def test_export_openapi_check_is_read_only_and_detects_drift(tmp_path, monkeypatch):
    contract_path = tmp_path / "openapi.json"
    rendered = export_openapi.render_contract()
    contract_path.write_text(rendered, encoding="utf-8")
    monkeypatch.setattr(export_openapi, "OUTPUT_PATH", contract_path)
    monkeypatch.setattr("sys.argv", ["export_openapi.py", "--check"])

    export_openapi.main()
    assert contract_path.read_text(encoding="utf-8") == rendered

    contract_path.write_text("{}\n", encoding="utf-8")
    with pytest.raises(SystemExit, match="contract drift"):
        export_openapi.main()
    assert contract_path.read_text(encoding="utf-8") == "{}\n"
