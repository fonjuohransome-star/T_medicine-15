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

// Helper function to create a notification
async function createNotification(user_id, title, message, type, related_id, related_type) {
  try {
    await pool.query(
      `INSERT INTO notifications (user_id, title, message, type, related_id, related_type)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [user_id, title, message, type, related_id || null, related_type || null]
    )
    console.log('Notification created for user:', user_id)
  } catch (err) {
    console.error('Notification creation error:', err.message)
  }
}

// GET /api/notifications - Get all notifications
router.get('/', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.user.id]
    )
    const unreadCount = result.rows.filter(n => !n.is_read).length
    return res.status(200).json({
      notifications: result.rows,
      unread_count: unreadCount
    })
  } catch (err) {
    console.error('Get notifications error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// ── Static routes MUST come before /:id routes ──────────

// PATCH /api/notifications/read-all
router.patch('/read-all', authMiddleware, async (req, res) => {
  try {
    await pool.query(
      `UPDATE notifications SET is_read = TRUE
       WHERE user_id = $1 AND is_read = FALSE`,
      [req.user.id]
    )
    return res.status(200).json({ message: 'All notifications marked as read.' })
  } catch (err) {
    console.error('Mark all read error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// POST /api/notifications/test
router.post('/test', authMiddleware, async (req, res) => {
  try {
    await createNotification(
      req.user.id,
      '🧪 Test Notification',
      'This is a test notification.',
      'general',
      null,
      null
    )
    return res.status(200).json({ message: 'Test notification created!' })
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
})

// ── Dynamic /:id routes MUST come after static routes ───

// PATCH /api/notifications/:id/read
router.patch('/:id/read', authMiddleware, async (req, res) => {
  const { id } = req.params
  try {
    const result = await pool.query(
      `UPDATE notifications SET is_read = TRUE
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [id, req.user.id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Notification not found.' })
    }
    return res.status(200).json({ message: 'Notification marked as read.' })
  } catch (err) {
    console.error('Mark read error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

// DELETE /api/notifications/:id
router.delete('/:id', authMiddleware, async (req, res) => {
  const { id } = req.params
  try {
    await pool.query(
      `DELETE FROM notifications WHERE id = $1 AND user_id = $2`,
      [id, req.user.id]
    )
    return res.status(200).json({ message: 'Notification deleted.' })
  } catch (err) {
    console.error('Delete notification error:', err.message)
    return res.status(500).json({ error: 'Server error: ' + err.message })
  }
})

module.exports = { router, createNotification }
