const express = require('express')
const cors = require('cors')
const path = require('path')
const pool = require('./database')

const registerRoute = require('./routes/register')
const loginRoute = require('./routes/login')
const dashboardRoute = require('./routes/dashboard')
const appointmentsRoute = require('./routes/appointments')
const consultationsRoute = require('./routes/consultations')
const prescriptionsRoute = require('./routes/prescriptions')
const medicalRecordsRoute = require('./routes/medical_records')
const { router: notificationsRoute, createNotification } = require('./routes/notifications')
const reviewsRoute = require('./routes/reviews')
const paymentsRoute = require('./routes/payments')
const app = express()
const PORT = process.env.PORT || 3000

// Middleware
app.use(cors())
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// API Routes - must come before static files
app.use('/api/register', registerRoute)
app.use('/api/login', loginRoute)
app.use('/api/dashboard', dashboardRoute)
app.use('/api/appointments', appointmentsRoute)
app.use('/api/consultations', consultationsRoute)
app.use('/api/prescriptions', prescriptionsRoute)
app.use('/api/medical-records', medicalRecordsRoute)
app.use('/api/notifications', notificationsRoute)
app.use('/api/reviews', reviewsRoute)
app.use('/api/payments', paymentsRoute)
// DEBUG - remove later
app.get('/api/test', (req, res) => {
  res.json({ message: 'API is working' })
})

// Get all doctors — fixed to use JOIN with doctors table
app.get('/api/users/doctors', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.first_name, u.last_name, 
              d.specialty, d.years_of_experience, d.clinic_address
       FROM "user" u
       JOIN doctors d ON d.user_id = u.id
       WHERE u.role = 'doctor'`
    )
    return res.status(200).json({ doctors: result.rows })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

// Serve HTML files from public folder
app.use(express.static(path.join(__dirname, 'public')))

// Serve uploaded doctor credentials
app.use('/uploads', express.static(path.join(__dirname, 'uploads')))

// Fallback route
app.get('/{*path}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'registration.html'))
})

app.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`)
})