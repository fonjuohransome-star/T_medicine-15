const express = require('express')
const router = express.Router()
const jwt = require('jsonwebtoken')
const pool = require('../database')

const JWT_SECRET = process.env.JWT_SECRET || 'telemedicine_secret_key'

// Middleware to verify token
function authMiddleware(req, res, next) {
  const authHeader = req.headers['authorization']
  const token = authHeader && authHeader.split(' ')[1]

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' })
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET)
    req.user = decoded
    next()
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token.' })
  }
}

// GET /api/dashboard
router.get('/', authMiddleware, async (req, res) => {
  console.log('Dashboard route hit for user:', req.user.id)
  try {
    let result

    if (req.user.role === 'patient') {
      result = await pool.query(
        `SELECT u.id, u.role, u.first_name, u.last_name, u.username, 
                u.email, u.phone, u.region, u.country, u.created_at,
                p.dob, p.gender, p.address, p.quarter, 
                p.neighborhood, p.medical_history
         FROM "user" u
         JOIN patients p ON p.user_id = u.id
         WHERE u.id = $1`,
        [req.user.id]
      )
    } else if (req.user.role === 'doctor') {
      result = await pool.query(
        `SELECT u.id, u.role, u.first_name, u.last_name, u.username,
                u.email, u.phone, u.region, u.country, u.created_at,
                d.specialty, d.license_number, d.years_of_experience,
                d.clinic_address, d.quarter, d.neighborhood,
                d.consultation_fee, d.rating
         FROM "user" u
         JOIN doctors d ON d.user_id = u.id
         WHERE u.id = $1`,
        [req.user.id]
      )
    }

    if (!result || result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' })
    }

    return res.status(200).json({ user: result.rows[0] })

  } catch (err) {
    console.error('Dashboard error:', err)
    return res.status(500).json({ error: 'Server error.' })
  }
})

module.exports = router