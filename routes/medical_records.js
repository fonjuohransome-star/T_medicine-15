const express = require('express')
const router = express.Router()
const pool = require('../database')
const jwt = require('jsonwebtoken')

const JWT_SECRET = process.env.JWT_SECRET || 'telemedicine_secret_key'

// Middleware to verify token
function authMiddleware(req, res, next) {
  const authHeader = req.headers['authorization']
  const token = authHeader && authHeader.split(' ')[1]
  if (!token) return res.status(401).json({ error: 'Access denied.' })
  try {
    const decoded = jwt.verify(token, JWT_SECRET)
    req.user = decoded
    next()
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token.' })
  }
}

// POST /api/medical-records - Doctor adds a manual record
router.post('/', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can add medical records.' })
  }

  const { patient_id, record_type, title, description, date_recorded, severity, status } = req.body

  if (!patient_id || !record_type || !title) {
    return res.status(400).json({ error: 'Patient, record type and title are required.' })
  }

  try {
    const result = await pool.query(
      `INSERT INTO medical_records (
        patient_id, doctor_id, record_type, title,
        description, date_recorded, severity, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *`,
      [
        patient_id,
        req.user.id,
        record_type,
        title,
        description || null,
        date_recorded || new Date().toISOString().split('T')[0],
        severity || 'mild',
        status || 'active'
      ]
    )

    return res.status(201).json({
      message: 'Medical record added successfully!',
      record: result.rows[0]
    })

  } catch (err) {
    console.error('Medical record error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/medical-records - Get full medical history for patient
router.get('/', authMiddleware, async (req, res) => {
  try {
    const patientId = req.user.role === 'patient'
      ? req.user.id
      : req.query.patient_id

    if (!patientId) {
      return res.status(400).json({ error: 'Patient ID is required.' })
    }

    // Get manual medical records
    const manualRecords = await pool.query(
      `SELECT mr.*,
        du.first_name AS doctor_first_name,
        du.last_name AS doctor_last_name,
        d.specialty AS doctor_specialty
       FROM medical_records mr
       JOIN "user" du ON mr.doctor_id = du.id
       JOIN doctors d ON d.user_id = du.id
       WHERE mr.patient_id = $1
       ORDER BY mr.date_recorded DESC`,
      [patientId]
    )

    // Get consultation history
    const consultations = await pool.query(
      `SELECT c.*,
        du.first_name AS doctor_first_name,
        du.last_name AS doctor_last_name,
        d.specialty AS doctor_specialty,
        a.appointment_date, a.appointment_time, a.reason
       FROM consultations c
       JOIN "user" du ON c.doctor_id = du.id
       JOIN doctors d ON d.user_id = du.id
       JOIN appointments a ON c.appointment_id = a.id
       WHERE c.patient_id = $1
       ORDER BY c.created_at DESC`,
      [patientId]
    )

    // Get prescription history
    const prescriptions = await pool.query(
      `SELECT p.*,
        du.first_name AS doctor_first_name,
        du.last_name AS doctor_last_name,
        d.specialty AS doctor_specialty
       FROM prescriptions p
       JOIN "user" du ON p.doctor_id = du.id
       JOIN doctors d ON d.user_id = du.id
       WHERE p.patient_id = $1
       ORDER BY p.created_at DESC`,
      [patientId]
    )

    // Get prescription items for each prescription
    const prescriptionsWithItems = await Promise.all(
      prescriptions.rows.map(async (prescription) => {
        const items = await pool.query(
          `SELECT * FROM prescription_items WHERE prescription_id = $1`,
          [prescription.id]
        )
        return { ...prescription, items: items.rows }
      })
    )

    // Get patient info
    const patientInfo = await pool.query(
      `SELECT u.first_name, u.last_name, u.email, u.phone,
              p.dob, p.gender, p.address, p.medical_history
       FROM "user" u
       JOIN patients p ON p.user_id = u.id
       WHERE u.id = $1`,
      [patientId]
    )

    return res.status(200).json({
      patient: patientInfo.rows[0],
      manual_records: manualRecords.rows,
      consultations: consultations.rows,
      prescriptions: prescriptionsWithItems
    })

  } catch (err) {
    console.error('Get medical records error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/medical-records/patients - Doctor gets list of their patients
router.get('/patients', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can view patient lists.' })
  }

  try {
    const result = await pool.query(
  `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.phone,
          p.dob, p.gender, p.medical_history
   FROM "user" u
   JOIN patients p ON p.user_id = u.id
   JOIN appointments a ON a.patient_id = u.id
   WHERE a.doctor_id = $1
   AND a.status IN ('confirmed', 'completed')
   ORDER BY u.first_name`,
  [req.user.id]
)

    return res.status(200).json({ patients: result.rows })

  } catch (err) {
    console.error('Get patients error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// PATCH /api/medical-records/:id - Update a medical record
router.patch('/:id', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can update medical records.' })
  }

  const { title, description, severity, status } = req.body
  const { id } = req.params

  try {
    const result = await pool.query(
      `UPDATE medical_records
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           severity = COALESCE($3, severity),
           status = COALESCE($4, status),
           updated_at = NOW()
       WHERE id = $5 AND doctor_id = $6
       RETURNING *`,
      [title, description, severity, status, id, req.user.id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Record not found.' })
    }

    return res.status(200).json({
      message: 'Record updated.',
      record: result.rows[0]
    })

  } catch (err) {
    console.error('Update record error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

module.exports = router