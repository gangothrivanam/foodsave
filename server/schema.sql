-- FoodSave schema for MySQL 8.0.16+
CREATE DATABASE IF NOT EXISTS foodsave CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE foodsave;

-- Accounts
CREATE TABLE roles (
  id TINYINT UNSIGNED PRIMARY KEY,
  name VARCHAR(20) NOT NULL UNIQUE
);
INSERT INTO roles VALUES (1,'DONOR'),(2,'NGO'),(3,'VOLUNTEER'),(4,'ADMIN');

CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role_id TINYINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(20),
  password_hash VARCHAR(100) NOT NULL,
  preferred_language ENUM('en','te') NOT NULL DEFAULT 'en',
  email_verified_at DATETIME,
  phone_verified_at DATETIME,
  status ENUM('ACTIVE','SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE email_verification_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE password_reset_tokens LIKE email_verification_tokens;
ALTER TABLE password_reset_tokens ADD FOREIGN KEY (user_id) REFERENCES users(id);

-- Donor businesses and NGOs
CREATE TABLE organizations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  type ENUM('DONOR','NGO') NOT NULL,
  name VARCHAR(160) NOT NULL,
  address VARCHAR(300) NOT NULL,
  latitude DECIMAL(9,6) NOT NULL,
  longitude DECIMAL(9,6) NOT NULL,
  daily_capacity_servings INT UNSIGNED,
  verification_status ENUM('PENDING','VERIFIED','REJECTED') NOT NULL DEFAULT 'PENDING',
  verified_by BIGINT UNSIGNED,
  verified_at DATETIME,
  INDEX (type, verification_status, latitude, longitude),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE organization_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  document_type VARCHAR(60) NOT NULL,
  file_url VARCHAR(500) NOT NULL,
  status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  uploaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Donations
CREATE TABLE food_categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL UNIQUE,
  max_hours_after_preparation SMALLINT UNSIGNED,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO food_categories (name) VALUES ('Cooked meals'),('Fruits'),('Vegetables'),
('Bakery products'),('Packaged food'),('Dairy products'),('Catering surplus'),('Other eligible food');

CREATE TABLE food_donations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donor_id BIGINT UNSIGNED NOT NULL,
  category_id INT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT,
  quantity DECIMAL(10,2) NOT NULL,
  remaining_quantity DECIMAL(10,2) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  estimated_servings INT UNSIGNED,
  is_vegetarian BOOLEAN NOT NULL,
  prepared_at DATETIME NOT NULL,
  pickup_deadline DATETIME NOT NULL,
  storage_conditions VARCHAR(300) NOT NULL,
  allergen_info VARCHAR(300),
  packaging_info VARCHAR(300),
  pickup_address VARCHAR(300) NOT NULL,
  latitude DECIMAL(9,6) NOT NULL,
  longitude DECIMAL(9,6) NOT NULL,
  special_instructions VARCHAR(500),
  status ENUM('DRAFT','AVAILABLE','PARTIALLY_RESERVED','RESERVED','COMPLETED',
              'EXPIRED','CANCELLED','REJECTED') NOT NULL DEFAULT 'DRAFT',
  version INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (quantity > 0),
  CHECK (remaining_quantity >= 0 AND remaining_quantity <= quantity),
  CHECK (pickup_deadline > prepared_at),
  INDEX (status, pickup_deadline),
  INDEX (latitude, longitude),
  FOREIGN KEY (donor_id) REFERENCES organizations(id),
  FOREIGN KEY (category_id) REFERENCES food_categories(id)
);

CREATE TABLE donation_images (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donation_id BIGINT UNSIGNED NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  FOREIGN KEY (donation_id) REFERENCES food_donations(id)
);

-- Requests and reservations
CREATE TABLE donation_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donation_id BIGINT UNSIGNED NOT NULL,
  ngo_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(10,2) NOT NULL,
  status ENUM('PENDING','ACCEPTED','REJECTED','CANCELLED','EXPIRED',
              'PICKUP_SCHEDULED','COMPLETED') NOT NULL DEFAULT 'PENDING',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- NULL for closed requests, so an NGO has only one open request per donation
  open_flag TINYINT GENERATED ALWAYS AS
    (IF(status IN ('PENDING','ACCEPTED','PICKUP_SCHEDULED'), 1, NULL)) STORED,
  UNIQUE (donation_id, ngo_id, open_flag),
  CHECK (quantity > 0),
  FOREIGN KEY (donation_id) REFERENCES food_donations(id),
  FOREIGN KEY (ngo_id) REFERENCES organizations(id)
);

CREATE TABLE donation_reservations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL UNIQUE,
  quantity DECIMAL(10,2) NOT NULL,
  reserved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  released_at DATETIME,
  CHECK (quantity > 0),
  FOREIGN KEY (request_id) REFERENCES donation_requests(id)
);

-- Volunteers and delivery
CREATE TABLE volunteers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  service_latitude DECIMAL(9,6),
  service_longitude DECIMAL(9,6),
  service_radius_km DECIMAL(5,1),
  identity_document_url VARCHAR(500),
  verification_status ENUM('PENDING','VERIFIED','REJECTED') NOT NULL DEFAULT 'PENDING',
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE volunteer_availability (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  volunteer_id BIGINT UNSIGNED NOT NULL,
  day_of_week TINYINT UNSIGNED NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  CHECK (day_of_week BETWEEN 1 AND 7),
  FOREIGN KEY (volunteer_id) REFERENCES volunteers(id)
);

CREATE TABLE delivery_tasks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL,
  method ENUM('VOLUNTEER','SELF_PICKUP') NOT NULL,
  volunteer_id BIGINT UNSIGNED,
  status ENUM('WAITING_FOR_ASSIGNMENT','ASSIGNED','ACCEPTED','REACHED_PICKUP',
              'FOOD_COLLECTED','IN_TRANSIT','DELIVERED','CONFIRMED',
              'FAILED','CANCELLED') NOT NULL DEFAULT 'WAITING_FOR_ASSIGNMENT',
  scheduled_at DATETIME,
  notes VARCHAR(500),
  INDEX (volunteer_id, status),
  FOREIGN KEY (request_id) REFERENCES donation_requests(id),
  FOREIGN KEY (volunteer_id) REFERENCES volunteers(id)
);

CREATE TABLE delivery_verifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  task_id BIGINT UNSIGNED NOT NULL,
  stage ENUM('PICKUP','DELIVERY') NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  verified_at DATETIME,
  UNIQUE (task_id, stage),
  FOREIGN KEY (task_id) REFERENCES delivery_tasks(id)
);

-- Feedback, records and audit
CREATE TABLE notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  type VARCHAR(50) NOT NULL,
  message VARCHAR(500) NOT NULL,
  read_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (user_id, read_at, created_at),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL,
  reviewer_id BIGINT UNSIGNED NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment VARCHAR(1000),
  UNIQUE (request_id, reviewer_id),
  CHECK (rating BETWEEN 1 AND 5),
  FOREIGN KEY (request_id) REFERENCES donation_requests(id),
  FOREIGN KEY (reviewer_id) REFERENCES users(id)
);

CREATE TABLE complaints (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reporter_id BIGINT UNSIGNED NOT NULL,
  donation_id BIGINT UNSIGNED,
  description TEXT NOT NULL,
  status ENUM('OPEN','INVESTIGATING','RESOLVED','DISMISSED') NOT NULL DEFAULT 'OPEN',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (reporter_id) REFERENCES users(id),
  FOREIGN KEY (donation_id) REFERENCES food_donations(id)
);

CREATE TABLE beneficiary_records (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL UNIQUE,
  estimated_beneficiaries INT UNSIGNED NOT NULL,
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (request_id) REFERENCES donation_requests(id)
);

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id BIGINT UNSIGNED,
  details JSON,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (entity_type, entity_id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
