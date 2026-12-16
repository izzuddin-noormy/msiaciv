"""One spelling for every state and district, so DOSM tables join the DOSM boundary file.

The boundary file (dosm_geo, 160 districts) is the reference. Tables spell some districts differently, and
from 2025 DOSM tables add six districts that were carved out of older ones (Sabah 2023, Sarawak 2024) and are
not in the boundary file yet. Those are folded back into their parent districts (`MERGED_INTO`), so a district's
figures cover the same land in every year and match its outline on the map.
"""

from __future__ import annotations

import re

STATE_ALIASES = {
    "WP Kuala Lumpur": "W.P. Kuala Lumpur", "W.P Kuala Lumpur": "W.P. Kuala Lumpur", "Kuala Lumpur": "W.P. Kuala Lumpur",
    "WP Labuan": "W.P. Labuan", "Labuan": "W.P. Labuan",
    "WP Putrajaya": "W.P. Putrajaya", "Putrajaya": "W.P. Putrajaya",
    "Penang": "Pulau Pinang", "Malacca": "Melaka",
}

# (state, table spelling) → boundary-file spelling
DISTRICT_ALIASES = {
    ("Perak", "Larut & Matang"): "Larut Dan Matang",
    ("Perak", "Larut dan Matang"): "Larut Dan Matang",
    ("Perak", "Larut, Matang & Selama"): "Larut Dan Matang",
    ("Perak", "Manjung (Dinding)"): "Manjung",
    ("Pahang", "Cameron Highland"): "Cameron Highlands",
    ("Pulau Pinang", "S.P. Selatan"): "Seberang Perai Selatan",
    ("Pulau Pinang", "S.P.Tengah"): "Seberang Perai Tengah",
    ("Pulau Pinang", "S.P. Tengah"): "Seberang Perai Tengah",
    ("Pulau Pinang", "S.P.Utara"): "Seberang Perai Utara",
    ("Pulau Pinang", "S.P. Utara"): "Seberang Perai Utara",
    ("Pulau Pinang", "Barat Daya (Pulau Pinang)"): "Barat Daya",
    ("Pulau Pinang", "Timur Laut (Pulau Pinang)"): "Timur Laut",
    ("Sarawak", "Lubok antu"): "Lubok Antu",
    ("Sarawak", "Tanjong Manis"): "Tanjung Manis",
    ("Selangor", "Hulu Langat"): "Ulu Langat",
    ("Selangor", "Hulu Selangor"): "Ulu Selangor",
    ("Terengganu", "Hulu"): "Hulu Terengganu",
    ("Johor", "Kulaijaya"): "Kulai", ("Johor", "Ledang"): "Tangkak",
    ("Sabah", "Kota Penyu"): "Kuala Penyu", ("Sabah", "Tongad"): "Tongod",
    ("Sarawak", "Meradong"): "Maradong", ("Sarawak", "Pantau"): "Pantu",
    # Ministry of Education district offices (PPD) → administrative district. A PPD covering two districts is
    # credited to the first; the second then has no education figures of its own.
    ("Johor", "Pasir Gudang"): "Johor Bahru",
    ("Kedah", "Kuala Muda/Yan"): "Kuala Muda", ("Kedah", "Kulim/Bandar Baharu"): "Kulim",
    ("Kelantan", "Pasir Putih"): "Pasir Puteh",
    ("Negeri Sembilan", "Jempol/Jelebu"): "Jempol",
    ("Pahang", "Kuala Lipis"): "Lipis",
    ("Perak", "Kinta Selatan"): "Kinta", ("Perak", "Kinta Utara"): "Kinta",
    ("Perak", "Larut Matang & Selama"): "Larut Dan Matang", ("Perak", "Larut/Matang/Selama"): "Larut Dan Matang",
    ("Sabah", "Pensiangan"): "Nabawan", ("Sabah", "Telupid/Tongod"): "Telupid",
    ("Sarawak", "Baram"): "Marudi", ("Sarawak", "Padawan"): "Kuching", ("Sarawak", "Tatau/Sebauh"): "Tatau",
    ("Selangor", "Petaling Perdana"): "Petaling", ("Selangor", "Petaling Utama"): "Petaling",
}

# Districts gazetted after the boundary file was drawn → the district they were carved from.
MERGED_INTO = {
    ("Sabah", "Membakut"): "Beaufort",
    ("Sarawak", "Gedong"): "Simunjan",
    ("Sarawak", "Sebuyau"): "Simunjan",
    ("Sarawak", "Lingga"): "Sri Aman",
    ("Sarawak", "Pantu"): "Sri Aman",
    ("Sarawak", "Siburan"): "Kuching",
}

# States without districts appear in district tables under their own name (or a variant).
SINGLE_DISTRICT = {"Perlis", "W.P. Kuala Lumpur", "W.P. Labuan", "W.P. Putrajaya"}


def state(name: str) -> str:
    name = re.sub(r"\s+", " ", str(name)).strip()
    return STATE_ALIASES.get(name, name)


def district(st: str, name: str) -> str | None:
    """Boundary-file district name for a table row, or None for an aggregate row ('All Districts', 'Supra')."""
    st = state(st)
    name = re.sub(r"\s+", " ", str(name)).strip()
    if name.lower() in ("all districts", "supra", "overall", "malaysia", "all"):
        return None
    if st in SINGLE_DISTRICT:
        return st
    name = DISTRICT_ALIASES.get((st, name), name)
    if (st, name) not in DISTRICT_ALIASES and name.endswith(")") and "(" in name:  # "Kinta (Ipoh)" → "Kinta"
        name = name[: name.index("(")].strip()
        name = DISTRICT_ALIASES.get((st, name), name)
    return MERGED_INTO.get((st, name), name)


def key(st: str, name: str) -> tuple[str, str] | None:
    d = district(st, name)
    return None if d is None else (state(st), d)
