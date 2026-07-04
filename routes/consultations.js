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

// POST /api/consultations - Doctor starts a consultation
router.post('/', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can start consultations.' })
  }

  const { appointment_id, type, notes, diagnosis, duration_minutes } = req.body

  if (!appointment_id) {
    return res.status(400).json({ error: 'Appointment ID is required.' })
  }

  try {
    // Check appointment exists and belongs to this doctor
    const appointment = await pool.query(
      `SELECT * FROM appointments WHERE id = $1 AND doctor_id = $2`,
      [appointment_id, req.user.id]
    )

    if (appointment.rows.length === 0) {
      return res.status(404).json({ error: 'Appointment not found.' })
    }

    if (appointment.rows[0].status === 'cancelled') {
      return res.status(400).json({ error: 'Cannot start consultation for a cancelled appointment.' })
    }

    // Check consultation does not already exist for this appointment
    const existing = await pool.query(
      `SELECT id FROM consultations WHERE appointment_id = $1`,
      [appointment_id]
    )
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Consultation already exists for this appointment.' })
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      // Create consultation
      const result = await client.query(
        `INSERT INTO consultations (
          appointment_id, doctor_id, patient_id, type,
          notes, diagnosis, duration_minutes, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ongoing')
        RETURNING *`,
        [
          appointment_id,
          req.user.id,
          appointment.rows[0].patient_id,
          type || 'video',
          notes || null,
          diagnosis || null,
          duration_minutes || null
        ]
      )

      // Update appointment status to confirmed
      await client.query(
        `UPDATE appointments SET status = 'confirmed', updated_at = NOW()
         WHERE id = $1`,
        [appointment_id]
      )

      await client.query('COMMIT')
      // Notify patient that consultation has started
await createNotification(
  appointment.rows[0].patient_id,
  '🩺 Consultation Started',
  `Your doctor has started your consultation. Please be ready.`,
  'consultation',
  result.rows[0].id,
  'consultation'
)

      return res.status(201).json({
        message: 'Consultation started successfully!',
        consultation: result.rows[0]
      })

    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }

  } catch (err) {
    console.error('Consultation error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/consultations - Get all consultations for logged in user
router.get('/', authMiddleware, async (req, res) => {
  try {
    let result

    if (req.user.role === 'doctor') {
      result = await pool.query(
        `SELECT c.*,
          u.first_name AS patient_first_name,
          u.last_name AS patient_last_name,
          a.appointment_date, a.appointment_time
         FROM consultations c
         JOIN "user" u ON c.patient_id = u.id
         JOIN appointments a ON c.appointment_id = a.id
         WHERE c.doctor_id = $1
         ORDER BY c.created_at DESC`,
        [req.user.id]
      )
    } else if (req.user.role === 'patient') {
      result = await pool.query(
        `SELECT c.*,
          u.first_name AS doctor_first_name,
          u.last_name AS doctor_last_name,
          d.specialty AS doctor_specialty,
          a.appointment_date, a.appointment_time
         FROM consultations c
         JOIN "user" u ON c.doctor_id = u.id
         JOIN doctors d ON d.user_id = u.id
         JOIN appointments a ON c.appointment_id = a.id
         WHERE c.patient_id = $1
         ORDER BY c.created_at DESC`,
        [req.user.id]
      )
    }

    return res.status(200).json({ consultations: result.rows })

  } catch (err) {
    console.error('Get consultations error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// PATCH /api/consultations/:id - Doctor updates or completes a consultation
router.patch('/:id', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can update consultations.' })
  }

  const { notes, diagnosis, duration_minutes, status } = req.body
  const { id } = req.params

  try {
    const result = await pool.query(
      `UPDATE consultations 
       SET notes = COALESCE($1, notes),
           diagnosis = COALESCE($2, diagnosis),
           duration_minutes = COALESCE($3, duration_minutes),
           status = COALESCE($4, status),
           updated_at = NOW()
       WHERE id = $5 AND doctor_id = $6
       RETURNING *`,
      [notes, diagnosis, duration_minutes, status, id, req.user.id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Consultation not found.' })
    }

    // If consultation is completed, mark appointment as completed too
    if (status === 'completed') {
      await pool.query(
        `UPDATE appointments SET status = 'completed', updated_at = NOW()
         WHERE id = $1`,
        [result.rows[0].appointment_id]
      )
    }

    return res.status(200).json({
      message: 'Consultation updated.',
      consultation: result.rows[0]
    })

  } catch (err) {
    console.error('Update consultation error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/consultations/:id - Get single consultation
router.get('/:id', authMiddleware, async (req, res) => {
  const { id } = req.params

  try {
    const result = await pool.query(
      `SELECT c.*,
        du.first_name AS doctor_first_name,
        du.last_name AS doctor_last_name,
        d.specialty AS doctor_specialty,
        pu.first_name AS patient_first_name,
        pu.last_name AS patient_last_name,
        a.appointment_date, a.appointment_time, a.reason
       FROM consultations c
       JOIN "user" du ON c.doctor_id = du.id
       JOIN doctors d ON d.user_id = du.id
       JOIN "user" pu ON c.patient_id = pu.id
       JOIN appointments a ON c.appointment_id = a.id
       WHERE c.id = $1`,
      [id]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Consultation not found.' })
    }

    return res.status(200).json({ consultation: result.rows[0] })

  } catch (err) {
    console.error('Get consultation error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

module.exports = router