const express = require('express')
const router = express.Router()
const pool = require('../database')
const jwt = require('jsonwebtoken')
const { createNotification } = require('./notifications')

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

// POST /api/reviews - Patient submits a review
router.post('/', authMiddleware, async (req, res) => {
  if (req.user.role !== 'patient') {
    return res.status(403).json({ error: 'Only patients can submit reviews.' })
  }

  const { consultation_id, rating, comment } = req.body

  if (!consultation_id || !rating) {
    return res.status(400).json({ error: 'Consultation ID and rating are required.' })
  }

  if (rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5.' })
  }

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // Check consultation exists and belongs to this patient
    const consultation = await client.query(
      `SELECT * FROM consultations WHERE id = $1 AND patient_id = $2`,
      [consultation_id, req.user.id]
    )

    if (consultation.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Consultation not found.' })
    }

    if (consultation.rows[0].status !== 'completed') {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'Can only review completed consultations.' })
    }

    // Check review doesn't already exist
    const existing = await client.query(
      `SELECT id FROM reviews WHERE consultation_id = $1 AND patient_id = $2`,
      [consultation_id, req.user.id]
    )
    if (existing.rows.length > 0) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'You have already reviewed this consultation.' })
    }

    // Create review
    const result = await client.query(
      `INSERT INTO reviews (patient_id, doctor_id, consultation_id, rating, comment)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        req.user.id,
        consultation.rows[0].doctor_id,
        consultation_id,
        rating,
        comment || null
      ]
    )

    // Update doctor's average rating
    await client.query(
      `UPDATE doctors SET rating = (
        SELECT ROUND(AVG(rating)::numeric, 2)
        FROM reviews
        WHERE doctor_id = $1
      ) WHERE user_id = $1`,
      [consultation.rows[0].doctor_id]
    )

    await client.query('COMMIT')

    // Notify doctor about new review
    await createNotification(
      consultation.rows[0].doctor_id,
      '⭐ New Review Received',
      `A patient has left you a ${rating}-star review.`,
      'general',
      result.rows[0].id,
      'review'
    )

    return res.status(201).json({
      message: 'Review submitted successfully!',
      review: result.rows[0]
    })

  } catch (err) {
    await client.query('ROLLBACK')
    console.error('Review error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  } finally {
    client.release()
  }
})

// GET /api/reviews - Get reviews
router.get('/', authMiddleware, async (req, res) => {
  try {
    let result

    if (req.user.role === 'doctor') {
      // Doctor sees all their reviews
      result = await pool.query(
        `SELECT r.*,
          u.first_name AS patient_first_name,
          u.last_name AS patient_last_name,
          a.appointment_date
         FROM reviews r
         JOIN "user" u ON r.patient_id = u.id
         JOIN consultations c ON r.consultation_id = c.id
         JOIN appointments a ON c.appointment_id = a.id
         WHERE r.doctor_id = $1
         ORDER BY r.created_at DESC`,
        [req.user.id]
      )

      // Get average rating
      const avgResult = await pool.query(
        `SELECT ROUND(AVG(rating)::numeric, 2) AS average_rating, COUNT(*) AS total_reviews
         FROM reviews WHERE doctor_id = $1`,
        [req.user.id]
      )

      return res.status(200).json({
        reviews: result.rows,
        average_rating: avgResult.rows[0].average_rating || 0,
        total_reviews: avgResult.rows[0].total_reviews
      })

    } else if (req.user.role === 'patient') {
      // Patient sees their own reviews
      result = await pool.query(
        `SELECT r.*,
          u.first_name AS doctor_first_name,
          u.last_name AS doctor_last_name,
          d.specialty AS doctor_specialty,
          a.appointment_date
         FROM reviews r
         JOIN "user" u ON r.doctor_id = u.id
         JOIN doctors d ON d.user_id = u.id
         JOIN consultations c ON r.consultation_id = c.id
         JOIN appointments a ON c.appointment_id = a.id
         WHERE r.patient_id = $1
         ORDER BY r.created_at DESC`,
        [req.user.id]
      )

      return res.status(200).json({ reviews: result.rows })
    }

  } catch (err) {
    console.error('Get reviews error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/reviews/doctor/:id - Get reviews for a specific doctor
router.get('/doctor/:id', authMiddleware, async (req, res) => {
  const { id } = req.params

  try {
    const result = await pool.query(
      `SELECT r.*,
        u.first_name AS patient_first_name,
        u.last_name AS patient_last_name,
        a.appointment_date
       FROM reviews r
       JOIN "user" u ON r.patient_id = u.id
       JOIN consultations c ON r.consultation_id = c.id
       JOIN appointments a ON c.appointment_id = a.id
       WHERE r.doctor_id = $1
       ORDER BY r.created_at DESC`,
      [id]
    )

    const avgResult = await pool.query(
      `SELECT ROUND(AVG(rating)::numeric, 2) AS average_rating, COUNT(*) AS total_reviews
       FROM reviews WHERE doctor_id = $1`,
      [id]
    )

    return res.status(200).json({
      reviews: result.rows,
      average_rating: avgResult.rows[0].average_rating || 0,
      total_reviews: avgResult.rows[0].total_reviews
    })

  } catch (err) {
    console.error('Get doctor reviews error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// GET /api/reviews/check/:consultation_id - Check if patient already reviewed
router.get('/check/:consultation_id', authMiddleware, async (req, res) => {
  const { consultation_id } = req.params

  try {
    const result = await pool.query(
      `SELECT * FROM reviews WHERE consultation_id = $1 AND patient_id = $2`,
      [consultation_id, req.user.id]
    )

    return res.status(200).json({
      reviewed: result.rows.length > 0,
      review: result.rows[0] || null
    })

  } catch (err) {
    console.error('Check review error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

module.exports = router