CREATE TABLE student_profile_details (
 student_id TEXT PRIMARY KEY REFERENCES students(id), gender TEXT, division TEXT, category TEXT, level TEXT,
 dominant_hand TEXT CHECK(dominant_hand IS NULL OR dominant_hand IN ('left','right','ambidextrous')),
 distance_m REAL CHECK(distance_m IS NULL OR distance_m BETWEEN 1 AND 100),
 bow_type TEXT, bow_poundage REAL CHECK(bow_poundage IS NULL OR bow_poundage BETWEEN 1 AND 200),
 brace REAL CHECK(brace IS NULL OR brace BETWEEN 1 AND 100),draw_length REAL CHECK(draw_length IS NULL OR draw_length BETWEEN 1 AND 100),
 guardian_name TEXT,guardian_phone TEXT,guardian_email TEXT,guardian_dni TEXT
);
