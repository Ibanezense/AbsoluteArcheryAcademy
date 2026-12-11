-- Los horarios se activarán cuando estén disponibles su administración y pruebas.
CREATE TABLE IF NOT EXISTS weekly_schedules (
 id TEXT PRIMARY KEY NOT NULL,
 location_id TEXT NOT NULL REFERENCES locations(id),
 weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 starts_at TEXT NOT NULL,
 ends_at TEXT NOT NULL CHECK(ends_at>starts_at),
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 500),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 UNIQUE(location_id,weekday,starts_at,ends_at)
);
