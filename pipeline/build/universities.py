"""Main campus of each public university in DOSM/MOHE's academic-staff table (lecturers_uni).

All of a university's academic staff are counted at its main campus. This understates branch campuses
(UiTM especially has campuses in every state), which the Science yield's description says.
"""

UNIVERSITY_DISTRICT = {
    "Universiti Malaya (UM)": ("W.P. Kuala Lumpur", "W.P. Kuala Lumpur"),
    "Universiti Kebangsaan Malaysia (UKM)": ("Selangor", "Ulu Langat"),
    "Universiti Putra Malaysia (UPM)": ("Selangor", "Petaling"),
    "Universiti Teknologi MARA (UiTM)": ("Selangor", "Petaling"),
    "Universiti Islam Antarabangsa Malaysia (UIAM)": ("Selangor", "Gombak"),
    "Universiti Pertahanan Nasional Malaysia (UPNM)": ("W.P. Kuala Lumpur", "W.P. Kuala Lumpur"),
    "Universiti Sains Malaysia (USM)": ("Pulau Pinang", "Timur Laut"),
    "Universiti Teknologi Malaysia (UTM)": ("Johor", "Johor Bahru"),
    "Universiti Tun Hussein Onn Malaysia (UTHM)": ("Johor", "Batu Pahat"),
    "Universiti Utara Malaysia (UUM)": ("Kedah", "Kubang Pasu"),
    "Universiti Malaysia Perlis (UNIMAP)": ("Perlis", "Perlis"),
    "Universiti Pendidikan Sultan Idris (UPSI)": ("Perak", "Muallim"),
    "Universiti Sains Islam Malaysia (USIM)": ("Negeri Sembilan", "Seremban"),
    "Universiti Teknikal Malaysia Melaka (UTeM)": ("Melaka", "Alor Gajah"),
    "Universiti Malaysia Pahang (UMPSA)": ("Pahang", "Pekan"),
    "Universiti Malaysia Terengganu (UMT)": ("Terengganu", "Kuala Nerus"),
    "Universiti Sultan Zainal Abidin (UniSZA)": ("Terengganu", "Kuala Nerus"),
    "Universiti Malaysia Kelantan (UMK)": ("Kelantan", "Kota Bharu"),
    "Universiti Malaysia Sabah (UMS)": ("Sabah", "Kota Kinabalu"),
    "Universiti Malaysia Sarawak (UNIMAS)": ("Sarawak", "Samarahan"),
}
# The five research universities (Ministry of Higher Education designation).
RESEARCH_UNIVERSITIES = {
    "Universiti Malaya (UM)", "Universiti Kebangsaan Malaysia (UKM)", "Universiti Putra Malaysia (UPM)",
    "Universiti Sains Malaysia (USM)", "Universiti Teknologi Malaysia (UTM)",
}
