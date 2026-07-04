
console.log('login.js loaded')
const loginForm = document.getElementById('login-form')
const loginMessage = document.getElementById('login-message')

loginForm.addEventListener('submit', async (event) => {
  console.log('Form submitted')
  event.preventDefault()

  const contact = document.getElementById('login-contact').value.trim()
  const password = document.getElementById('login-password').value

  if (!contact || !password) {
    loginMessage.textContent = 'Please enter your email/phone and password.'
    loginMessage.style.color = 'red'
    return
  }

  loginMessage.textContent = 'Logging in...'
  loginMessage.style.color = ''

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contact, password }),
    })

    const data = await response.json()

    if (!response.ok) {
      loginMessage.textContent = data.error || 'Login failed.'
      loginMessage.style.color = 'red'
      return
    }

    localStorage.setItem('token', data.token)
    localStorage.setItem('user', JSON.stringify(data.user))

    loginMessage.textContent = '✅ Login successful! Redirecting...'
    loginMessage.style.color = 'green'

    setTimeout(() => {
      window.location.href = 'dashboard.html'
    }, 800)

  } catch (error) {
    console.error(error)
    loginMessage.textContent = '❌ Unable to connect to the server.'
    loginMessage.style.color = 'red'
  }
})