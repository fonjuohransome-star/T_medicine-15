const express = require('express')
const router = express.Router()
const pool = require('../database')
const { createNotification } = require('./notifications')
const jwt = require('jsonwebtoken')

const JWT_SECRET = process.env.JWT_SECRET || 'telemedicine_secret_key'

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

// POST /api/appointments - Book an appointment
router.post('/', authMiddleware, async (req, res) => {
  const { doctor_id, appointment_date, appointment_time, reason } = req.body
  const patient_id = req.user.id

  if (!doctor_id || !appointment_date || !appointment_time) {
    return res.status(400).json({ error: 'Doctor, date and time are required.' })
  }

  try {
    const doctor = await pool.query(
      `SELECT u.id, u.first_name, u.last_name, d.specialty 
       FROM "user" u
       JOIN doctors d ON d.user_id = u.id
       WHERE u.id = $1 AND u.role = 'doctor'`,
      [doctor_id]
    )
    if (doctor.rows.length === 0) {
      return res.status(404).json({ error: 'Doctor not found.' })
    }

    const existing = await pool.query(
      `SELECT id FROM appointments 
       WHERE doctor_id = $1 AND appointment_date = $2 AND appointment_time = $3
       AND status != 'cancelled'`,
      [doctor_id, appointment_date, appointment_time]
    )
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'This time slot is already booked.' })
    }

    const result = await pool.query(
      `INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, reason, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       RETURNING *`,
      [patient_id, doctor_id, appointment_date, appointment_time, reason || null]
    )

    await createNotification(
      doctor_id,
      '📅 New Appointment Booked',
      `A patient has booked an appointment with you on ${appointment_date} at ${appointment_time}.`,
      'appointment',
      result.rows[0].id,
      'appointment'
    )

    await createNotification(
      patient_id,
      '✅ Appointment Booked',
      `Your appointment has been booked for ${appointment_date} at ${appointment_time}.`,
      'appointment',
      result.rows[0].id,
      'appointment'
    )

    return res.status(201).json({
      message: 'Appointment booked successfully!',
      appointment: result.rows[0]
    })

  } catch (err) {
    console.error('Appointment error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/appointments - Get appointments for logged in user
router.get('/', authMiddleware, async (req, res) => {
  try {
    let result

    if (req.user.role === 'patient') {
      result = await pool.query(
        `SELECT a.id, a.patient_id, a.doctor_id, a.appointment_date,
          a.appointment_time, a.reason, a.status, a.notes,
          a.appointment_type, a.room_name,
          u.first_name AS doctor_first_name, 
          u.last_name AS doctor_last_name,
          d.specialty AS doctor_specialty
         FROM appointments a
         JOIN "user" u ON a.doctor_id = u.id
         JOIN doctors d ON d.user_id = u.id
         WHERE a.patient_id = $1
         ORDER BY a.appointment_date DESC, a.appointment_time DESC`,
        [req.user.id]
      )
    } else if (req.user.role === 'doctor') {
      result = await pool.query(
        `SELECT a.id, a.patient_id, a.doctor_id, a.appointment_date,
          a.appointment_time, a.reason, a.status, a.notes,
          a.appointment_type, a.room_name,
          u.first_name AS patient_first_name, 
          u.last_name AS patient_last_name,
          u.phone AS patient_phone
         FROM appointments a
         JOIN "user" u ON a.patient_id = u.id
         WHERE a.doctor_id = $1
         ORDER BY a.appointment_date DESC, a.appointment_time DESC`,
        [req.user.id]
      )
    }

    return res.status(200).json({ appointments: result.rows })

  } catch (err) {
    console.error('Get appointments error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// PATCH /api/appointments/:id - Update appointment status
router.patch('/:id', authMiddleware, async (req, res) => {
  const { status } = req.body
  const { id } = req.params

  const validStatuses = ['confirmed', 'cancelled', 'completed']
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' })
  }

  try {
    let result

    if (status === 'confirmed') {
      const roomName = `te-medicine-${id}-${Date.now()}`
      result = await pool.query(
        `UPDATE appointments SET status = $1, room_name = $2, updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [status, roomName, id]
      )
    } else {
      result = await pool.query(
        `UPDATE appointments SET status = $1, updated_at = NOW()
         WHERE id = $2 RETURNING *`,
        [status, id]
      )
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Appointment not found.' })
    }

    const appointment = result.rows[0]
    const notifyUserId = req.user.role === 'doctor'
      ? appointment.patient_id
      : appointment.doctor_id

    await createNotification(
      notifyUserId,
      `📋 Appointment ${status.charAt(0).toUpperCase() + status.slice(1)}`,
      `Your appointment on ${appointment.appointment_date} has been ${status}.`,
      'appointment',
      appointment.id,
      'appointment'
    )

    return res.status(200).json({
      message: 'Appointment updated.',
      appointment: result.rows[0]
    })

  } catch (err) {
    console.error('Update appointment error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

module.exports = router