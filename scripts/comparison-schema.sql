CREATE TABLE IF NOT EXISTS motor (
    id CHAR(16) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    make VARCHAR(255) NOT NULL,
    model VARCHAR(255) NOT NULL,
    spec JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS motor_year (
    motor_id CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    year SMALLINT UNSIGNED NOT NULL,
    registrations INT UNSIGNED NOT NULL,
    mass DOUBLE, liters DOUBLE, kwh DOUBLE,
    braked_min INT, braked_max INT, unbraked_min INT, unbraked_max INT,
    PRIMARY KEY (motor_id, year),
    FOREIGN KEY (motor_id) REFERENCES motor(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS motor_year_evidence (
    motor_id CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    year SMALLINT UNSIGNED NOT NULL,
    braked_known INT UNSIGNED NOT NULL,
    unbraked_known INT UNSIGNED NOT NULL,
    PRIMARY KEY (motor_id, year),
    FOREIGN KEY (motor_id, year) REFERENCES motor_year(motor_id, year) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS example (
    id VARCHAR(191) PRIMARY KEY,
    record JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS price_observation (
    url_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    observed_on DATE NOT NULL,
    url TEXT NOT NULL,
    provider VARCHAR(128) NOT NULL,
    example_id VARCHAR(191),
    motor_id CHAR(16) CHARACTER SET ascii COLLATE ascii_bin,
    year SMALLINT UNSIGNED,
    price_eur INT UNSIGNED NOT NULL,
    odometer_km INT UNSIGNED,
    record JSON NOT NULL,
    PRIMARY KEY (url_hash, observed_on),
    KEY price_motor_year (motor_id, year),
    FOREIGN KEY (example_id) REFERENCES example(id),
    CHECK (price_eur > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS published_offer (
    position_index INT UNSIGNED PRIMARY KEY,
    url_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    observed_on DATE NOT NULL,
    FOREIGN KEY (url_hash, observed_on) REFERENCES price_observation(url_hash, observed_on)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS comparison_meta (
    id TINYINT PRIMARY KEY,
    snapshot_date DATE NOT NULL
) ENGINE=InnoDB;
