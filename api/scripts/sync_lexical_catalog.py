#!/usr/bin/env python3
"""Synchronize the normalized lexical catalog from installed course words."""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.services.lexical_catalog_service import synchronize_lexical_catalog


def main() -> None:
    db = SessionLocal()
    try:
        result = synchronize_lexical_catalog(db)
        db.commit()
        print(result)
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
