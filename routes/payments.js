const express = require('express')
const router = express.Router()
const pool = require('../database')
const jwt = require('jsonwebtoken')
const { createNotification } = require('./notifications')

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

// POST /api/payments - Create payment
router.post('/', authMiddleware, async (req, res) => {
  const { appointment_id, amount, payment_method, notes } = req.body

  if (!appointment_id || !amount) {
    return res.status(400).json({ error: 'Appointment ID and amount are required.' })
  }

  try {
    const appointment = await pool.query(
      `SELECT a.*, d.consultation_fee
       FROM appointments a
       JOIN doctors d ON d.user_id = a.doctor_id
       WHERE a.id = $1`,
      [appointment_id]
    )

    if (appointment.rows.length === 0) {
      return res.status(404).json({ error: 'Appointment not found.' })
    }

    const existing = await pool.query(
      `SELECT id FROM payments WHERE appointment_id = $1`,
      [appointment_id]
    )
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Payment already exists for this appointment.' })
    }

    const result = await pool.query(
      `INSERT INTO payments (
        appointment_id, patient_id, doctor_id,
        amount, payment_method, notes
      ) VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *`,
      [
        appointment_id,
        appointment.rows[0].patient_id,
        appointment.rows[0].doctor_id,
        amount,
        payment_method || 'mobile_money',
        notes || null
      ]
    )

    await createNotification(
      appointment.rows[0].patient_id,
      '💳 Payment Required',
      `Please complete your payment of ${amount} XAF for your appointment.`,
      'general',
      result.rows[0].id,
      'payment'
    )

    return res.status(201).json({
      message: 'Payment record created successfully!',
      payment: result.rows[0]
    })

  } catch (err) {
    console.error('Payment error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/payments/summary - MUST be before /:id
router.get('/summary', authMiddleware, async (req, res) => {
  if (req.user.role !== 'doctor') {
    return res.status(403).json({ error: 'Only doctors can view payment summary.' })
  }

  try {
    const result = await pool.query(
      `SELECT
        COUNT(*)::int AS total_payments,
        COUNT(CASE WHEN payment_status = 'completed' THEN 1 END)::int AS completed_payments,
        COUNT(CASE WHEN payment_status = 'pending' THEN 1 END)::int AS pending_payments,
        COALESCE(SUM(CASE WHEN payment_status = 'completed' THEN amount END), 0) AS total_earned,
        COALESCE(SUM(CASE WHEN payment_status = 'pending' THEN amount END), 0) AS total_pending
       FROM payments
       WHERE doctor_id = $1`,
      [req.user.id]
    )

    return res.status(200).json({ summary: result.rows[0] })

  } catch (err) {
    console.error('Payment summary error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/payments - Get all payments
router.get('/', authMiddleware, async (req, res) => {
  try {
    let result

    if (req.user.role === 'patient') {
      result = await pool.query(
        `SELECT p.*,
          u.first_name AS doctor_first_name,
          u.last_name AS doctor_last_name,
          d.specialty AS doctor_specialty,
          a.appointment_date, a.appointment_time
         FROM payments p
         JOIN "user" u ON p.doctor_id = u.id
         JOIN doctors d ON d.user_id = u.id
         JOIN appointments a ON p.appointment_id = a.id
         WHERE p.patient_id = $1
         ORDER BY p.created_at DESC`,
        [req.user.id]
      )
    } else if (req.user.role === 'doctor') {
      result = await pool.query(
        `SELECT p.*,
          u.first_name AS patient_first_name,
          u.last_name AS patient_last_name,
          a.appointment_date, a.appointment_time
         FROM payments p
         JOIN "user" u ON p.patient_id = u.id
         JOIN appointments a ON p.appointment_id = a.id
         WHERE p.doctor_id = $1
         ORDER BY p.created_at DESC`,
        [req.user.id]
      )
    }

    let totalEarnings = 0
    let totalPending = 0
    if (req.user.role === 'doctor') {
      result.rows.forEach(p => {
        if (p.payment_status === 'completed') totalEarnings += parseFloat(p.amount)
        if (p.payment_status === 'pending') totalPending += parseFloat(p.amount)
      })
    }

    return res.status(200).json({
      payments: result.rows,
      total_earnings: totalEarnings,
      total_pending: totalPending
    })

  } catch (err) {
    console.error('Get payments error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// PATCH /api/payments/:id - Update payment status
router.patch('/:id', authMiddleware, async (req, res) => {
  const { payment_status, transaction_id, notes } = req.body
  const id = parseInt(req.params.id)

  const validStatuses = ['pending', 'completed', 'failed', 'refunded']
  if (!validStatuses.includes(payment_status)) {
    return res.status(400).json({ error: 'Invalid payment status.' })
  }

  try {
    let result

    if (payment_status === 'completed') {
      result = await pool.query(
        `UPDATE payments
         SET payment_status = $1,
             transaction_id = COALESCE($2, transaction_id),
             notes = COALESCE($3, notes),
             paid_at = NOW(),
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [payment_status, transaction_id || null, notes || null, id]
      )
    } else {
      result = await pool.query(
        `UPDATE payments
         SET payment_status = $1,
             transaction_id = COALESCE($2, transaction_id),
             notes = COALESCE($3, notes),
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [payment_status, transaction_id || null, notes || null, id]
      )
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Payment not found.' })
    }

    const payment = result.rows[0]

    if (payment_status === 'completed') {
      await createNotification(
        payment.doctor_id,
        '💰 Payment Received',
        `Payment of ${payment.amount} XAF has been completed for your appointment.`,
        'general',
        payment.id,
        'payment'
      )

      await createNotification(
        payment.patient_id,
        '✅ Payment Confirmed',
        `Your payment of ${payment.amount} XAF has been confirmed successfully.`,
        'general',
        payment.id,
        'payment'
      )
    }

    return res.status(200).json({
      message: 'Payment updated successfully!',
      payment: result.rows[0]
    })

  } catch (err) {
    console.error('Update payment error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

module.exports = router