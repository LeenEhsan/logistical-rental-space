-- LRS database schema. Run on an empty MySQL or MariaDB server:
--   mysql -u root -p < db/schema.sql
CREATE DATABASE IF NOT EXISTS logistical_rental_space CHARACTER SET utf8mb4;
USE logistical_rental_space;

CREATE TABLE IF NOT EXISTS users (
 id INT AUTO_INCREMENT PRIMARY KEY,
 fullname VARCHAR(120) NOT NULL,
 username VARCHAR(20) NOT NULL UNIQUE,
 password VARCHAR(255) NOT NULL,
 mobile VARCHAR(12) NOT NULL,
 user_type ENUM('Truck owner','Customer') NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS truck_ads (
 id INT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 truck_type VARCHAR(80) NOT NULL,
 truck_id VARCHAR(40),
 length DECIMAL(10,2), width DECIMAL(10,2), height DECIMAL(10,2),
 max_volume DECIMAL(12,3), max_weight DECIMAL(12,2),
 current_used_volume DECIMAL(12,3), current_used_weight DECIMAL(12,2),
 capacity DECIMAL(12,3),
 accepted_goods TEXT, restrictions VARCHAR(300),
 price DECIMAL(12,2),
 pickup_location VARCHAR(160) NOT NULL, dropoff_location VARCHAR(160) NOT NULL,
 district VARCHAR(160), final_request_date DATE, note VARCHAR(500),
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS truck_req (
 id INT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL,
 truck_type VARCHAR(80) NOT NULL,
 good_type VARCHAR(255), restrictions VARCHAR(500),
 good_weight DECIMAL(12,2), good_volume DECIMAL(12,3),
 quantity INT, packaging_method VARCHAR(40),
 pickup_location VARCHAR(160) NOT NULL, dropoff_location VARCHAR(160) NOT NULL,
 final_request_date DATE, note VARCHAR(500),
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bookings (
 id INT AUTO_INCREMENT PRIMARY KEY,
 customer_id INT NOT NULL, truck_ad_id INT NOT NULL,
 weight_requested DECIMAL(12,3), price DECIMAL(12,2) NOT NULL,
 pickup_location VARCHAR(160), dropoff_location VARCHAR(160),
 pickup_lat DECIMAL(10,7), pickup_lng DECIMAL(10,7),
 dropoff_lat DECIMAL(10,7), dropoff_lng DECIMAL(10,7),
 route_distance DECIMAL(12,2), trip_date DATE NOT NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'Pending',
 booking_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY (truck_ad_id) REFERENCES truck_ads(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS offers (
 id INT AUTO_INCREMENT PRIMARY KEY,
 owner_id INT NOT NULL, truck_req_id INT NOT NULL,
 fullname VARCHAR(120) NOT NULL, truck_id VARCHAR(40) NOT NULL,
 truck_type VARCHAR(80) NOT NULL, truck_departure_date DATE NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY (truck_req_id) REFERENCES truck_req(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS chat_rooms (
 id INT AUTO_INCREMENT PRIMARY KEY,
 room_code VARCHAR(80) NOT NULL UNIQUE,
 owner_id INT NOT NULL, customer_id INT NOT NULL,
 truck_ad_id INT, booking_id INT,
 current_offer DECIMAL(12,2), deal_status VARCHAR(20) NOT NULL DEFAULT 'Pending',
 customer_accepted BOOLEAN NOT NULL DEFAULT FALSE,
 owner_accepted BOOLEAN NOT NULL DEFAULT FALSE,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS chat_messages (
 id INT AUTO_INCREMENT PRIMARY KEY,
 room_code VARCHAR(80) NOT NULL, sender_id INT NOT NULL,
 message_type VARCHAR(20) NOT NULL DEFAULT 'text', message_text TEXT NOT NULL,
 client_msg_id VARCHAR(80), delivered_to_receiver BOOLEAN NOT NULL DEFAULT FALSE,
 is_seen BOOLEAN NOT NULL DEFAULT FALSE, seen_at DATETIME,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_room (room_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS notifications (
 id INT AUTO_INCREMENT PRIMARY KEY,
 user_id INT NOT NULL, sender_id INT,
 type VARCHAR(40) NOT NULL, body TEXT,
 room_code VARCHAR(80), booking_id INT, truck_ad_id INT, offer_id INT,
 is_read BOOLEAN NOT NULL DEFAULT FALSE,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_user (user_id, is_read)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shipment_tracking (
 shipment_id INT PRIMARY KEY,
 lat DECIMAL(10,7) NOT NULL, lng DECIMAL(10,7) NOT NULL,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lrs_cargo_profiles (
 id INT AUTO_INCREMENT PRIMARY KEY,
 source_type ENUM('request','truck_ad') NOT NULL,
 source_id INT NOT NULL,
 category VARCHAR(60) NOT NULL,
 subcategory VARCHAR(120) NOT NULL,
 description VARCHAR(300) DEFAULT NULL,
 temperature_min DECIMAL(6,2) DEFAULT NULL,
 temperature_max DECIMAL(6,2) DEFAULT NULL,
 hazard_status ENUM('unknown','yes','no') DEFAULT 'unknown',
 un_number VARCHAR(12) DEFAULT NULL,
 handling TEXT DEFAULT NULL,
 verification_status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending',
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY unique_source (source_type,source_id),
 INDEX category_index (category,subcategory)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lrs_request_cargo_items (
 id INT AUTO_INCREMENT PRIMARY KEY,
 request_id INT NOT NULL,
 category VARCHAR(60) NOT NULL,
 subcategory VARCHAR(120) NOT NULL,
 other_name VARCHAR(120),
 description VARCHAR(300),
 weight DECIMAL(12,2) NOT NULL,
 volume DECIMAL(12,3) NOT NULL,
 quantity INT NOT NULL,
 packaging VARCHAR(40) NOT NULL,
 temperature_min DECIMAL(6,2),
 temperature_max DECIMAL(6,2),
 hazard_status ENUM('unknown','yes','no') DEFAULT 'unknown',
 un_number VARCHAR(12),
 handling TEXT,
 review_status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending',
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_request(request_id),
 CONSTRAINT fk_lrs_request_items FOREIGN KEY (request_id) REFERENCES truck_req(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lrs_truck_capabilities (
 id INT AUTO_INCREMENT PRIMARY KEY, truck_ad_id INT NOT NULL UNIQUE,
 refrigeration BOOLEAN NOT NULL DEFAULT FALSE, partitions BOOLEAN NOT NULL DEFAULT FALSE,
 lift BOOLEAN NOT NULL DEFAULT FALSE, restraints BOOLEAN NOT NULL DEFAULT FALSE,
 temperature_min DECIMAL(6,2) NULL, temperature_max DECIMAL(6,2) NULL,
 compartments INT NOT NULL DEFAULT 1, equipment_notes VARCHAR(300),
 verification_status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS lrs_truck_accepted_goods (
 id INT AUTO_INCREMENT PRIMARY KEY, truck_ad_id INT NOT NULL,
 category VARCHAR(60) NOT NULL, subcategory VARCHAR(120) NOT NULL,
 UNIQUE KEY unique_accepted (truck_ad_id,category,subcategory)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS lrs_truck_current_cargo (
 id INT AUTO_INCREMENT PRIMARY KEY, truck_ad_id INT NOT NULL,
 category VARCHAR(60) NOT NULL, subcategory VARCHAR(120) NOT NULL,
 weight DECIMAL(12,3) NOT NULL, volume DECIMAL(12,3) NOT NULL,
 notes VARCHAR(300), review_status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

