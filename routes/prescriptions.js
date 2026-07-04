const express = require('express')
const router = express.Router()
const pool = require('../database')
const { createNotification } = require('./notifications')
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

// POST /api/prescriptions - Doctor creates a prescription
router.post('/', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can create prescriptions.' })
  }

  const {
    consultation_id, warnings, contraindications,
    notes, digital_signature, medications
  } = req.body

  if (!consultation_id || !medications || medications.length === 0) {
    return res.status(400).json({ error: 'Consultation ID and at least one medication are required.' })
  }

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // Check consultation exists and belongs to this doctor
    const consultation = await client.query(
      `SELECT * FROM consultations WHERE id = $1 AND doctor_id = $2`,
      [consultation_id, req.user.id]
    )

    if (consultation.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Consultation not found.' })
    }

    // Check prescription does not already exist
    const existing = await client.query(
      `SELECT id FROM prescriptions WHERE consultation_id = $1`,
      [consultation_id]
    )
    if (existing.rows.length > 0) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Prescription already exists for this consultation.' })
    }

    // Create prescription
    const prescriptionResult = await client.query(
      `INSERT INTO prescriptions (
        consultation_id, doctor_id, patient_id, warnings,
        contraindications, notes, digital_signature, issue_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE)
      RETURNING *`,
      [
        consultation_id,
        req.user.id,
        consultation.rows[0].patient_id,
        warnings || null,
        contraindications || null,
        notes || null,
        digital_signature || null
      ]
    )

    const prescription = prescriptionResult.rows[0]

    // Insert each medication
    const medicationPromises = medications.map(med =>
      client.query(
        `INSERT INTO prescription_items (
          prescription_id, medication_name, dosage,
          frequency, duration, instructions, refills_allowed
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *`,
        [
          prescription.id,
          med.medication_name,
          med.dosage || null,
          med.frequency || null,
          med.duration || null,
          med.instructions || null,
          med.refills_allowed || 0
        ]
      )
    )

    const medicationResults = await Promise.all(medicationPromises)
    const items = medicationResults.map(r => r.rows[0])

    await client.query('COMMIT')

    return res.status(201).json({
      message: 'Prescription created successfully!',
      prescription: { ...prescription, items }
    })
    // Notify patient about new prescription
await createNotification(
  consultation.rows[0].patient_id,
  '💊 New Prescription',
  `Your doctor has written a prescription for you. Check your prescriptions page.`,
  'prescription',
  prescription.id,
  'prescription'
)

  } catch (err) {
    await client.query('ROLLBACK')
    console.error('Prescription error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  } finally {
    client.release()
  }
})

// GET /api/prescriptions - Get all prescriptions for logged in user
router.get('/', authMiddleware, async (req, res) => {
  try {
    let prescriptions

    if (req.user.role === 'doctor') {
      const result = await pool.query(
        `SELECT p.*,
          pu.first_name AS patient_first_name,
          pu.last_name AS patient_last_name,
          pu.email AS patient_email,
          pat.dob AS patient_dob,
          pat.gender AS patient_gender
         FROM prescriptions p
         JOIN "user" pu ON p.patient_id = pu.id
         JOIN patients pat ON pat.user_id = pu.id
         WHERE p.doctor_id = $1
         ORDER BY p.created_at DESC`,
        [req.user.id]
      )
      prescriptions = result.rows
    } else if (req.user.role === 'patient') {
      const result = await pool.query(
        `SELECT p.*,
          du.first_name AS doctor_first_name,
          du.last_name AS doctor_last_name,
          du.email AS doctor_email,
          d.specialty AS doctor_specialty,
          d.license_number AS doctor_license,
          d.clinic_address AS doctor_clinic
         FROM prescriptions p
         JOIN "user" du ON p.doctor_id = du.id
         JOIN doctors d ON d.user_id = du.id
         WHERE p.patient_id = $1
         ORDER BY p.created_at DESC`,
        [req.user.id]
      )
      prescriptions = result.rows
    }

    // Get medications for each prescription
    const prescriptionsWithItems = await Promise.all(
      prescriptions.map(async (prescription) => {
        const items = await pool.query(
          `SELECT * FROM prescription_items WHERE prescription_id = $1`,
          [prescription.id]
        )
        return { ...prescription, items: items.rows }
      })
    )

    return res.status(200).json({ prescriptions: prescriptionsWithItems })

  } catch (err) {
    console.error('Get prescriptions error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/prescriptions/:id - Get single prescription
router.get('/:id', authMiddleware, async (req, res) => {
  const { id } = req.params

  try {
    const result = await pool.query(
      `SELECT p.*,
        du.first_name AS doctor_first_name,
        du.last_name AS doctor_last_name,
        du.email AS doctor_email,
        du.phone AS doctor_phone,
        d.specialty AS doctor_specialty,
        d.license_number AS doctor_license,
        d.clinic_address AS doctor_clinic,
        d.years_of_experience,
        pu.first_name AS patient_first_name,
        pu.last_name AS patient_last_name,
        pu.email AS patient_email,
        pu.phone AS patient_phone,
        pat.dob AS patient_dob,
        pat.gender AS patient_gender,
        pat.address AS patient_address
       FROM prescriptions p
       JOIN "user" du ON p.doctor_id = du.id
       JOIN doctors d ON d.user_id = du.id
       JOIN "user" pu ON p.patient_id = pu.id
       JOIN patients pat ON pat.user_id = pu.id
       WHERE p.id = $1`,
      [id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Prescription not found.' })
    }

    const prescription = result.rows[0]

    // Get medications
    const items = await pool.query(
      `SELECT * FROM prescription_items WHERE prescription_id = $1`,
      [id]
    )

    return res.status(200).json({
      prescription: { ...prescription, items: items.rows }
    })

  } catch (err) {
    console.error('Get prescription error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// PATCH /api/prescriptions/:id - Update prescription status
router.patch('/:id', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can update prescriptions.' })
  }

  const { status } = req.body
  const { id } = req.params

  const validStatuses = ['active', 'expired', 'cancelled']
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' })
  }

  try {
    const result = await pool.query(
      `UPDATE prescriptions SET status = $1, updated_at = NOW()
       WHERE id = $2 AND doctor_id = $3
       RETURNING *`,
      [status, id, req.user.id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Prescription not found.' })
    }

    return res.status(200).json({
      message: 'Prescription updated.',
      prescription: result.rows[0]
    })

  } catch (err) {
    console.error('Update prescription error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

module.exports = router