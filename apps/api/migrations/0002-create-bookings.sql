-- KAN-10: bookings table. One column per Booking schema field (packages/mcp-hotel), in snake_case.
CREATE TABLE bookings (
  id          CHAR(36)     NOT NULL PRIMARY KEY,
  hotel_id    CHAR(36)     NOT NULL,
  guest_name  VARCHAR(255) NOT NULL,
  guest_email VARCHAR(254) NOT NULL,
  check_in    DATE         NOT NULL,
  check_out   DATE         NOT NULL,
  guests      INT          NOT NULL,
  total_price INT          NOT NULL,  -- integer pennies, GBP
  status      ENUM('pending', 'confirmed', 'cancelled') NOT NULL DEFAULT 'pending',
  created_at  DATETIME(3)  NOT NULL,  -- UTC
  CONSTRAINT bookings_hotel_fk       FOREIGN KEY (hotel_id) REFERENCES hotels (id)
                                     ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT bookings_dates_order    CHECK (check_out > check_in),
  CONSTRAINT bookings_guests_min     CHECK (guests >= 1),
  CONSTRAINT bookings_price_positive CHECK (total_price > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
