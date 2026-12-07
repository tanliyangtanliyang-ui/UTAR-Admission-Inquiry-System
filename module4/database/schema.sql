CREATE TABLE IF NOT EXISTS facilities (
 id INT PRIMARY KEY, name VARCHAR(160) NOT NULL, category VARCHAR(80) NOT NULL,
 description TEXT NOT NULL, photo_url VARCHAR(600), tour_url VARCHAR(600),
 source_url VARCHAR(600) NOT NULL, checked_on DATE NOT NULL
);
CREATE TABLE IF NOT EXISTS accommodation (
 id INT PRIMARY KEY, name VARCHAR(160) NOT NULL, room_type VARCHAR(20),
 monthly_rent DECIMAL(9,2), is_starting_price BOOLEAN NOT NULL DEFAULT FALSE,
 rent_from DECIMAL(9,2), rent_to DECIMAL(9,2), distance_km DECIMAL(7,2) NOT NULL,
 amenities JSON NOT NULL, source_url VARCHAR(600) NOT NULL, checked_on DATE NOT NULL
);
CREATE TABLE IF NOT EXISTS clubs (
 id INT PRIMARY KEY, name VARCHAR(160) NOT NULL, category VARCHAR(80) NOT NULL,
 description TEXT NOT NULL, source_url VARCHAR(600) NOT NULL, checked_on DATE NOT NULL
);
CREATE TABLE IF NOT EXISTS events LIKE clubs;
CREATE TABLE IF NOT EXISTS contacts (
 id INT PRIMARY KEY, name VARCHAR(160) NOT NULL, category VARCHAR(80) NOT NULL,
 description TEXT NOT NULL, email VARCHAR(160), phone VARCHAR(80),
 source_url VARCHAR(600) NOT NULL, checked_on DATE NOT NULL
);
CREATE TABLE IF NOT EXISTS faqs (
 id INT PRIMARY KEY, question VARCHAR(240) NOT NULL, category VARCHAR(80) NOT NULL,
 answer TEXT NOT NULL, source_url VARCHAR(600) NOT NULL, checked_on DATE NOT NULL
);
CREATE TABLE IF NOT EXISTS accommodation_details (
 id INT PRIMARY KEY, description TEXT NOT NULL, brochure_url VARCHAR(600),
 FOREIGN KEY (id) REFERENCES accommodation(id)
);
