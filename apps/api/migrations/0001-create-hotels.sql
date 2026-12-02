-- KAN-5: hotels table. One column per Hotel schema field (packages/mcp-hotel), in snake_case.
CREATE TABLE hotels (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  name            VARCHAR(255) NOT NULL,
  city            VARCHAR(100) NOT NULL,
  price_per_night INT          NOT NULL,  -- integer pennies, GBP
  rating          DECIMAL(2,1) NOT NULL,
  max_guests      INT          NOT NULL,
  total_rooms     INT          NOT NULL,
  phone           VARCHAR(16)  NOT NULL,  -- E.164
  latitude        DECIMAL(9,6) NOT NULL,
  longitude       DECIMAL(9,6) NOT NULL,
  CONSTRAINT hotels_price_positive  CHECK (price_per_night > 0),
  CONSTRAINT hotels_rating_range    CHECK (rating BETWEEN 0 AND 5),
  CONSTRAINT hotels_max_guests_min  CHECK (max_guests >= 1),
  CONSTRAINT hotels_total_rooms_min CHECK (total_rooms >= 1),
  CONSTRAINT hotels_latitude_range  CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT hotels_longitude_range CHECK (longitude BETWEEN -180 AND 180)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
