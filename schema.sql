-- TE Medicine Database Schema
-- Run this on Railway PostgreSQL to set up all tables

-- Users table
CREATE TABLE IF NOT EXISTS "user" (
    id SERIAL PRIMARY KEY,
    role VARCHAR(20) NOT NULL DEFAULT 'patient',
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    username VARCHAR(100) NOT NULL UNIQUE,
    email VARCHAR(255) NOT NULL UNIQUE,
    phone VARCHAR(20),
    password_hash TEXT NOT NULL,
    region VARCHAR(100),
    country VARCHAR(100) DEFAULT 'Cameroon',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Patients table
CREATE TABLE IF NOT EXISTS patients (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    dob DATE,
    gender VARCHAR(20),
    address TEXT,
    quarter VARCHAR(100),
    neighborhood VARCHAR(100),
    medical_history TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Doctors table
CREATE TABLE IF NOT EXISTS doctors (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    specialty VARCHAR(100),
    license_number VARCHAR(100),
    credentials_path TEXT,
    years_of_experience INTEGER,
    quarter VARCHAR(100),
    clinic_address TEXT,
    neighborhood VARCHAR(100),
    consultation_fee NUMERIC(10,2) DEFAULT 0.00,
    rating NUMERIC(3,2) DEFAULT 0.00,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Appointments table
CREATE TABLE IF NOT EXISTS appointments (
    id SERIAL PRIMARY KEY,
    patient_id INTEGER NOT NULL REFERENCES "user"(id),
    doctor_id INTEGER NOT NULL REFERENCES "user"(id),
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    reason TEXT,
    status VARCHAR(20) DEFAULT 'pending',
    notes TEXT,
    appointment_type VARCHAR(20) DEFAULT 'video',
    room_name VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_status
        CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed', 'no_show'))
);

-- Consultations table
CREATE TABLE IF NOT EXISTS consultations (
    id SERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    doctor_id INTEGER NOT NULL REFERENCES "user"(id),
    patient_id INTEGER NOT NULL REFERENCES "user"(id),
    consultation_date TIMESTAMP DEFAULT NOW(),
    type VARCHAR(20) DEFAULT 'video',
    notes TEXT,
    diagnosis TEXT,
    status VARCHAR(20) DEFAULT 'ongoing',
    duration_minutes INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_consultation_status
        CHECK (status IN ('ongoing', 'completed', 'cancelled'))
);

-- Prescriptions table
CREATE TABLE IF NOT EXISTS prescriptions (
    id SERIAL PRIMARY KEY,
    consultation_id INTEGER NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
    doctor_id INTEGER NOT NULL REFERENCES "user"(id),
    patient_id INTEGER NOT NULL REFERENCES "user"(id),
    issue_date DATE DEFAULT CURRENT_DATE,
    warnings TEXT,
    contraindications TEXT,
    notes TEXT,
    digital_signature VARCHAR(255),
    status VARCHAR(20) DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_prescription_status
        CHECK (status IN ('active', 'expired', 'cancelled'))
);

-- Prescription items table
CREATE TABLE IF NOT EXISTS prescription_items (
    id SERIAL PRIMARY KEY,
    prescription_id INTEGER NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
    medication_name VARCHAR(255) NOT NULL,
    dosage VARCHAR(100),
    frequency VARCHAR(100),
    duration VARCHAR(100),
    instructions TEXT,
    refills_allowed INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Medical records table
CREATE TABLE IF NOT EXISTS medical_records (
    id SERIAL PRIMARY KEY,
    patient_id INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    doctor_id INTEGER NOT NULL REFERENCES "user"(id),
    record_type VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    date_recorded DATE DEFAULT CURRENT_DATE,
    severity VARCHAR(20) DEFAULT 'mild',
    status VARCHAR(20) DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_record_type
        CHECK (record_type IN ('allergy', 'chronic_condition', 'surgery', 'vaccination', 'lab_result', 'other')),
    CONSTRAINT check_severity
        CHECK (severity IN ('mild', 'moderate', 'severe')),
    CONSTRAINT check_record_status
        CHECK (status IN ('active', 'resolved', 'monitoring'))
);

-- Notifications table
CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) DEFAULT 'general',
    is_read BOOLEAN DEFAULT FALSE,
    related_id INTEGER,
    related_type VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_notification_type
        CHECK (type IN ('appointment', 'consultation', 'prescription', 'medical_record', 'general'))
);

-- Reviews table
CREATE TABLE IF NOT EXISTS reviews (
    id SERIAL PRIMARY KEY,
    patient_id INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    doctor_id INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    consultation_id INTEGER NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL,
    comment TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_rating CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT unique_review UNIQUE (patient_id, consultation_id)
);

-- Payments table
CREATE TABLE IF NOT EXISTS payments (
    id SERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    patient_id INTEGER NOT NULL REFERENCES "user"(id),
    doctor_id INTEGER NOT NULL REFERENCES "user"(id),
    amount NUMERIC(10,2) NOT NULL,
    currency VARCHAR(10) DEFAULT 'XAF',
    payment_method VARCHAR(50) DEFAULT 'mobile_money',
    payment_status VARCHAR(20) DEFAULT 'pending',
    transaction_id VARCHAR(255),
    paid_at TIMESTAMP,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_payment_status
        CHECK (payment_status IN ('pending', 'completed', 'failed', 'refunded')),
    CONSTRAINT check_payment_method
        CHECK (payment_method IN ('mobile_money', 'cash', 'card', 'bank_transfer'))
);