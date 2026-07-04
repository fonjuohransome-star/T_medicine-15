-- ============================================
-- STEP 1: Create the new patients table
-- ============================================
CREATE TABLE patients (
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

-- ============================================
-- STEP 2: Create the new doctors table
-- ============================================
CREATE TABLE doctors (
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

-- ============================================
-- STEP 3: Move existing patient data
-- ============================================
INSERT INTO patients (user_id, dob, gender, address, quarter, neighborhood, medical_history, created_at)
SELECT 
    id,
    dob,
    gender,
    address,
    quarter,
    neighborhood,
    medical_history,
    created_at
FROM "user"
WHERE role = 'patient';

-- ============================================
-- STEP 4: Move existing doctor data
-- ============================================
INSERT INTO doctors (user_id, specialty, license_number, credentials_path, years_of_experience, quarter, clinic_address, neighborhood, created_at)
SELECT 
    id,
    specialty,
    license_number,
    credentials_path,
    years_of_experience,
    d_quarter,
    clinic_address,
    d_neighborhood,
    created_at
FROM "user"
WHERE role = 'doctor';

-- ============================================
-- STEP 5: Remove old columns from user table
-- ============================================
ALTER TABLE "user"
    DROP COLUMN IF EXISTS dob,
    DROP COLUMN IF EXISTS gender,
    DROP COLUMN IF EXISTS address,
    DROP COLUMN IF EXISTS quarter,
    DROP COLUMN IF EXISTS neighborhood,
    DROP COLUMN IF EXISTS medical_history,
    DROP COLUMN IF EXISTS specialty,
    DROP COLUMN IF EXISTS license_number,
    DROP COLUMN IF EXISTS credentials_path,
    DROP COLUMN IF EXISTS years_of_experience,
    DROP COLUMN IF EXISTS d_quarter,
    DROP COLUMN IF EXISTS clinic_address,
    DROP COLUMN IF EXISTS d_neighborhood;

-- ============================================
-- STEP 6: Add missing columns to user table
-- ============================================
ALTER TABLE "user" 
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- ============================================
-- STEP 7: Add appointment improvements
-- ============================================
ALTER TABLE appointments 
    ADD COLUMN IF NOT EXISTS appointment_type VARCHAR(20) DEFAULT 'video';

ALTER TABLE appointments 
    ADD CONSTRAINT check_status 
    CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed', 'no_show'));

-- ============================================
-- STEP 8: Verify everything looks correct
-- ============================================
SELECT 'user table' AS table_name, count(*) AS total_rows FROM "user"
UNION ALL
SELECT 'patients table', count(*) FROM patients
UNION ALL
SELECT 'doctors table', count(*) FROM doctors
UNION ALL
SELECT 'appointments table', count(*) FROM appointments;