"""Operational safety gates for the resumable editorial generator."""

import pytest

from scripts.generate_everyday_content import exclusive_catalog_lock


def test_catalog_generator_refuses_a_second_writer(tmp_path):
    output = tmp_path / "catalog.json"

    with exclusive_catalog_lock(output):
        with pytest.raises(RuntimeError, match="Another generator"):
            with exclusive_catalog_lock(output):
                pass
