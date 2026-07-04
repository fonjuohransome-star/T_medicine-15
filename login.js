const express = require('express')
const router = express.Router()
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const pool = require('../db')

const JWT_SECRET = process.env.JWT_SECRET || 'telemedicine_secret_key_change_in_production'

// POST /api/login
router.post('/', async (req, res) => {
  const { contact, password } = req.body

  if (!contact || !password) {
    return res.status(400).json({ error: 'Email/phone and password are required.' })
  }

  try {
    // Find user by email or phone
    const result = await pool.query(
      'SELECT * FROM "user" WHERE email = $1 OR phone = $1',
      [contact]
    )

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials.' })
    }

    const user = result.rows[0]

    // Compare password
    const isMatch = await bcrypt.compare(password, user.password_hash)
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials.' })
    }

    // Generate JWT token
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    )

    return res.status(200).json({
      message: 'Login successful!',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        region: user.region,
      },
    })
  } catch (err) {
    console.error('Login error:', err.message)
    return res.status(500).json({ error: 'Server error. Please try again.' })
  }
})

module.exports = router


