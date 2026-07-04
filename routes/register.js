const express = require('express')
const router = express.Router()
const bcrypt = require('bcryptjs')
const multer = require('multer')
const path = require('path')
const fs = require('fs')
const jwt = require('jsonwebtoken')
const pool = require('../database')

const JWT_SECRET = process.env.JWT_SECRET || 'telemedicine_secret_key'

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../uploads')
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true })
    cb(null, uploadDir)
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9)
    cb(null, unique + path.extname(file.originalname))
  },
})
const upload = multer({ storage })

router.post('/', upload.single('credentials'), async (req, res) => {
  console.log('BODY RECEIVED:', req.body)
  const {
    role, first_name, last_name, username, email, phone,
    password, confirm_password, region, country,
    dob, gender, address, quarter, neighborhood, medical_history,
    specialty, license, experience, d_quarter, clinic_address, d_neighborhood
  } = req.body

  // ── Validation ──────────────────────────────────────────
  if (!username || !email || !password || !confirm_password) {
    return res.status(400).json({ error: 'Username, email, and password are required.' })
  }
  if (password !== confirm_password) {
    return res.status(400).json({ error: 'Passwords do not match.' })
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' })
  }

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // ── Check for duplicate email or username ────────────
    const existing = await client.query(
      'SELECT id FROM "user" WHERE email = $1 OR username = $2',
      [email, username]
    )
    if (existing.rows.length > 0) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Email or username already in use.' })
    }

    const password_hash = await bcrypt.hash(password, 10)
    const credentials_path = req.file ? req.file.filename : null
    const userRole = role || 'patient'

    // ── STEP 1: Insert into user table (shared fields) ───
    const userResult = await client.query(
      `INSERT INTO "user" (
        role, first_name, last_name, username, email, phone,
        password_hash, region, country, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW()
      ) RETURNING id, username, email, role`,
      [
        userRole, first_name || null, last_name || null,
        username, email, phone || null,
        password_hash, region || 'West', country || 'Cameroon'
      ]
    )

    const newUser = userResult.rows[0]

    // ── STEP 2: Insert into patients or doctors table ────
    if (userRole === 'patient') {
      await client.query(
        `INSERT INTO patients (
          user_id, dob, gender, address, quarter, neighborhood, medical_history
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          newUser.id,
          dob || null, gender || null, address || null,
          quarter || null, neighborhood || null, medical_history || null
        ]
      )
    } else if (userRole === 'doctor') {
      await client.query(
        `INSERT INTO doctors (
          user_id, specialty, license_number, credentials_path,
          years_of_experience, quarter, clinic_address, neighborhood
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          newUser.id,
          specialty || null, license || null, credentials_path,
          experience ? parseInt(experience) : null,
          d_quarter || null, clinic_address || null, d_neighborhood || null
        ]
      )
    }

    await client.query('COMMIT')

    // ── Generate JWT token ───────────────────────────────
    const token = jwt.sign(
      { id: newUser.id, role: newUser.role, username: newUser.username },
      JWT_SECRET,
      { expiresIn: '7d' }
    )

    return res.status(201).json({
      message: 'Registration successful!',
      token,
      user: newUser
    })

  } catch (err) {
    await client.query('ROLLBACK')
    console.error('Registration error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  } finally {
    client.release()
  }
})

module.exports = router