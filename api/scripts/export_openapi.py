#!/usr/bin/env python3
"""Export the deterministic FastAPI contract consumed by frontend type generation."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app


OUTPUT_PATH = Path(__file__).resolve().parents[1] / "openapi.json"


def render_contract() -> str:
    return json.dumps(app.openapi(), ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Fail when the versioned contract differs without rewriting it",
    )
    args = parser.parse_args()
    rendered = render_contract()
    if args.check:
        if not OUTPUT_PATH.exists() or OUTPUT_PATH.read_text(encoding="utf-8") != rendered:
            raise SystemExit(
                "OpenAPI contract drift detected; run scripts/export_openapi.py and regenerate frontend types"
            )
        print(f"OpenAPI contract is current: {OUTPUT_PATH}")
        return

    OUTPUT_PATH.write_text(rendered, encoding="utf-8")
    print(f"Wrote {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
